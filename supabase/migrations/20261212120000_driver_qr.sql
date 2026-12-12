-- Cobro con QR: el conductor aprobado sube el QR de su banco a un bucket privado y se lo muestra al pasajero al terminar el viaje.
-- Vyro NO procesa ni confirma pagos: payment_method solo es lo que el conductor declara.
-- Aditiva: viajes viejos quedan con payment_method null y el APK instalado sigue funcionando.
--
-- Diseño:
--  * El QR vigente vive en private.driver_qr (sin grants): el pasajero nunca puede leer la ruta por RLS de otra tabla; la obtiene por
--    get_ride_qr(), que aplica la misma regla que la política de Storage. Quitar el QR deja path = null (la fecha se conserva).
--  * SQL no puede borrar objetos de Storage (storage.protect_delete): la app borra los viejos con la API antes de subir otro, y el tope
--    de 3 objetos por conductor acota el abuso. Un objeto que ya no es el vigente no lo lee nadie salvo su dueño y los admins.
--  * delete_my_account borra la fila y devuelve también las rutas del bucket con prefijo 'qr:' para que delete-account las borre.
--    La función vieja las ignora (intenta quitar 'qr:<ruta>' de driver-docs: no existe, no pasa nada) y el archivo queda huérfano
--    pero ilegible para pasajeros: las rutas quedan en admin_audit para borrarlas a mano.

set local lock_timeout = '5s';

-- 1. Bucket privado, 1 MB, solo jpeg/png.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('driver-qr', 'driver-qr', false, 1048576, array['image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 2. QR vigente por conductor.
create table private.driver_qr (
  driver_id uuid primary key references public.drivers (profile_id),
  path text unique,
  obj_id uuid,       -- identidad del objeto de Storage cuando se fijó: borrar y resubir el mismo nombre cambia el id
  obj_version text,  -- storage.objects.version: un upsert sobre el mismo nombre lo cambia
  updated_at timestamptz not null default now()
);
alter table private.driver_qr enable row level security;
revoke all on private.driver_qr from public, anon, authenticated;
grant select on private.driver_qr to service_role;

alter table public.rides add column payment_method text check (payment_method in ('cash', 'qr'));
grant select (payment_method) on public.rides to authenticated;

-- 3. Helpers de las políticas de Storage.
create function private.can_upload_driver_qr() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and not private.is_anon()
    and exists (select 1 from public.drivers d where d.profile_id = (select auth.uid()) and d.status = 'approved')
    and not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.deleted_at is not null)
$$;
create function private.my_driver_qr_object_count() returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from storage.objects
  where bucket_id = 'driver-qr' and (storage.foldername(name))[1] = (select auth.uid())::text
$$;
-- Pasajero de un viaje in_progress, o completed hace menos de 24 h, con el conductor aprobado y ESTE objeto como QR vigente.
-- Además el objeto actual debe ser el mismo (id y versión) que el dueño fijó con set_my_qr: si cambió su contenido sin pasar por set_my_qr, no se sirve.
create function private.can_read_driver_qr(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not private.is_anon() and exists (
    select 1 from private.driver_qr q
    join storage.objects so on so.bucket_id = 'driver-qr' and so.name = q.path and so.id = q.obj_id and so.version is not distinct from q.obj_version
    join public.drivers d on d.profile_id = q.driver_id and d.status = 'approved'
    join public.rides r on r.driver_id = q.driver_id
    where q.path = p_name and r.passenger_id = (select auth.uid())
      and (r.status = 'in_progress' or (r.status = 'completed' and r.completed_at > now() - interval '24 hours')))
$$;
revoke all on function private.can_upload_driver_qr(), private.my_driver_qr_object_count(), private.can_read_driver_qr(text) from public, anon;
grant execute on function private.can_upload_driver_qr(), private.my_driver_qr_object_count(), private.can_read_driver_qr(text) to authenticated;

-- 4. Políticas (todas piden cuenta no anónima; las restrictivas no_anon_driver_docs_* solo cubren driver-docs).
create policy driver_qr_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'driver-qr'
    and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$')
    and (select private.can_upload_driver_qr())
    and (select private.my_driver_qr_object_count()) < 3
  );
create policy driver_qr_select on storage.objects for select to authenticated
  using (
    bucket_id = 'driver-qr' and not (select private.is_anon())
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()) or private.can_read_driver_qr(name))
  );
-- El dueño borra los suyos aunque ya no esté aprobado (la API de Storage activa storage.allow_delete_query).
create policy driver_qr_delete on storage.objects for delete to authenticated
  using (bucket_id = 'driver-qr' and not (select private.is_anon()) and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 5. RPC del conductor.
create function public.set_my_qr(p_path text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_old text;
  v_oid uuid;
  v_ver text;
  v_at timestamptz := now();
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.can_upload_driver_qr() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_path is null or p_path !~ ('^' || v_uid::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select o.id, o.version into v_oid, v_ver from storage.objects o where o.bucket_id = 'driver-qr' and o.name = p_path;
  if v_oid is null or v_ver is null then -- sin versión no hay con qué detectar un cambio de contenido: falla en cerrado
    raise exception 'file_not_found' using errcode = 'P0001';
  end if;
  select path into v_old from private.driver_qr where driver_id = v_uid for update;
  insert into private.driver_qr (driver_id, path, obj_id, obj_version, updated_at) values (v_uid, p_path, v_oid, v_ver, v_at)
  on conflict (driver_id) do update set path = excluded.path, obj_id = excluded.obj_id, obj_version = excluded.obj_version, updated_at = excluded.updated_at;
  insert into private.admin_audit (admin_id, action, target, detail)
  values (null, 'driver_qr_set', v_uid, jsonb_build_object('path', p_path, 'previous', v_old));
  return v_at;
end $$;

create function public.clear_my_qr() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_old text;
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.can_upload_driver_qr() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select path into v_old from private.driver_qr where driver_id = v_uid for update;
  if v_old is null then return; end if;
  update private.driver_qr set path = null, obj_id = null, obj_version = null, updated_at = now() where driver_id = v_uid;
  insert into private.admin_audit (admin_id, action, target, detail)
  values (null, 'driver_qr_cleared', v_uid, jsonb_build_object('path', v_old));
end $$;

create function public.get_my_qr() returns table (path text, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query select q.path, q.updated_at from private.driver_qr q where q.driver_id = auth.uid() and q.path is not null;
end $$;

-- 6. Pasajero: ruta del QR vigente del conductor de su viaje, o null (misma regla que la política de Storage).
create function public.get_ride_qr(p_ride_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_driver uuid;
  v_path text;
begin
  if auth.uid() is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select r.driver_id into v_driver from public.rides r where r.id = p_ride_id and r.passenger_id = auth.uid();
  if v_driver is null then return null; end if;
  select q.path into v_path from private.driver_qr q where q.driver_id = v_driver;
  if v_path is not null and private.can_read_driver_qr(v_path) then return v_path; end if;
  return null;
end $$;

-- 7. Cobro declarado por el conductor: 'cash' | 'qr'. Idempotente y corregible hasta 24 h después de terminar.
create function public.confirm_payment(p_ride_id uuid, p_method text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_ride public.rides;
begin
  if auth.uid() is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_method is null or p_method not in ('cash', 'qr') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then raise exception 'ride_not_found' using errcode = 'P0001'; end if;
  if v_ride.driver_id is distinct from auth.uid() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_ride.status <> 'completed' or v_ride.completed_at is null or v_ride.completed_at <= now() - interval '24 hours' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if v_ride.payment_method is distinct from p_method then
    update public.rides set payment_method = p_method where id = p_ride_id;
  end if;
end $$;

-- 8. Panel: QR vigente y fecha del último cambio (también si lo quitó) de cada conductor.
create function public.admin_driver_qrs() returns table (driver_id uuid, path text, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query select q.driver_id, q.path, q.updated_at from private.driver_qr q;
end $$;

revoke all on function public.set_my_qr(text), public.clear_my_qr(), public.get_my_qr(), public.get_ride_qr(uuid),
  public.confirm_payment(uuid, text), public.admin_driver_qrs() from public, anon;
grant execute on function public.set_my_qr(text), public.clear_my_qr(), public.get_my_qr(), public.get_ride_qr(uuid),
  public.confirm_payment(uuid, text), public.admin_driver_qrs() to authenticated;

-- 9. delete_my_account: borra la fila del QR y devuelve sus objetos como 'qr:<ruta>' (delete-account los quita del bucket driver-qr).
do $$
declare
  d text := pg_get_functiondef('public.delete_my_account()'::regprocedure);
  n text;
begin
  n := replace(d, E'  if exists (select 1 from public.drivers where profile_id = v_uid) then\n',
    E'  v_paths := v_paths || coalesce((select array_agg(''qr:'' || o.name order by o.name) from storage.objects o\n' ||
    E'    where o.bucket_id = ''driver-qr'' and (storage.foldername(o.name))[1] = v_uid::text), ''{}'');\n' ||
    E'  delete from private.driver_qr where driver_id = v_uid;\n' ||
    E'  if exists (select 1 from public.drivers where profile_id = v_uid) then\n');
  if n = d then raise exception 'ancla no encontrada en delete_my_account'; end if;
  execute n;
end $$;
