-- Baja de cuenta pedida al sindicato (Play exige poder pedirla sin la app).
--  * El cuerpo de delete_my_account pasa a private.delete_account(p_uid): mismo comportamiento y mismo retorno (incluye 'qr:<ruta>').
--  * delete_my_account() queda como envoltorio (misma firma, mismos grants, mismos errores).
--  * public.admin_delete_account(p_user, p_reason): solo admin, no anónimo, motivo de 3 a 300, no a sí mismo ni a otro admin,
--    idempotente (si ya está borrada devuelve los archivos que sigan en Storage para reintentar), con auditoría quién/a quién/motivo.
--  * public.admin_find_account(p_query): búsqueda exacta por teléfono de contacto, correo o UUID (para reintentar una cuenta ya borrada); nunca una lista abierta.
--    Cada búsqueda queda en la auditoría (tipo y ids hallados, sin el teléfono ni el correo buscados).
--  * La baja exige el rol admin vigente en auth.users (no solo en el JWT) porque es irreversible.

-- Archivos de la cuenta en Storage (driver-docs sin prefijo, driver-qr con 'qr:') -------------------------------------------
create function private.account_files(p_uid uuid) returns text[]
language sql stable set search_path = '' as $$
  select coalesce((select array_agg(o.name order by o.name) from storage.objects o
                   where o.bucket_id = 'driver-docs' and (storage.foldername(o.name))[1] = p_uid::text), '{}')
      || coalesce((select array_agg('qr:' || o.name order by o.name) from storage.objects o
                   where o.bucket_id = 'driver-qr' and (storage.foldername(o.name))[1] = p_uid::text), '{}')
$$;
revoke all on function private.account_files(uuid) from public, anon, authenticated;

-- Cuerpo de la baja (igual al vigente de delete_my_account) ------------------------------------------------------------------
create function private.delete_account(p_uid uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := p_uid;
  v_paths text[];
begin
  -- Bloquea al usuario: create_ride / upsert_driver_location toman `for share` sobre estas filas.
  perform 1 from public.profiles where id = v_uid for update;
  perform 1 from public.drivers where profile_id = v_uid for update;
  update public.ride_offers set status = 'withdrawn' where driver_id = v_uid and status = 'active';
  if exists (
    select 1 from public.rides r
    where (r.passenger_id = v_uid or r.driver_id = v_uid)
      and r.status in ('requested', 'assigned', 'driver_arrived', 'in_progress')
  ) then
    raise exception 'active_ride' using errcode = 'P0001';
  end if;

  v_paths := private.account_files(v_uid);
  delete from private.driver_qr where driver_id = v_uid;
  if exists (select 1 from public.drivers where profile_id = v_uid) then
    update public.drivers set status = 'suspended', approved_at = null, rejected_reason = 'account_deleted',
      ci_number = null, license_number = null, union_member_number = null where profile_id = v_uid;
    update public.vehicles set owner_name = null where driver_id = v_uid;
    delete from public.driver_locations where driver_id = v_uid;
    delete from public.driver_documents where driver_id = v_uid;
  end if;

  delete from private.push_tokens where user_id = v_uid;
  delete from private.push_outbox where user_id = v_uid;
  delete from private.trusted_contacts where user_id = v_uid;
  delete from private.contact_phones where profile_id = v_uid;
  update public.rides set comment = null where passenger_id = v_uid and comment is not null;
  update public.ratings set comment = null where rater_id = v_uid and comment is not null;
  update public.profiles set full_name = null, avatar_path = null, push_token = null, deleted_at = now() where id = v_uid;

  delete from auth.identities where user_id = v_uid;
  delete from auth.sessions where user_id = v_uid; -- los refresh tokens caen en cascada
  delete from auth.flow_state where user_id = v_uid;
  update auth.users set email = null, phone = null, email_change = '', phone_change = '', raw_user_meta_data = '{}'::jsonb,
    banned_until = now() + interval '100 years' where id = v_uid;

  insert into private.admin_audit (admin_id, action, target, detail)
  values (null, 'account_deleted', v_uid, jsonb_build_object('storage_paths', v_paths));
  return v_paths;
end $$;
revoke all on function private.delete_account(uuid) from public, anon, authenticated;

create or replace function public.delete_my_account() returns text[]
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return private.delete_account(v_uid);
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Baja por el sindicato ------------------------------------------------------------------------------------------------------
create function public.admin_delete_account(p_user uuid, p_reason text) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_paths text[];
begin
  perform private.require_admin(); -- rechaza no admin y anónimos
  -- Irreversible: el rol debe seguir vigente en la base, no solo en el JWT (que vive hasta 1 h tras quitarlo).
  if not exists (select 1 from auth.users where id = v_admin and raw_app_meta_data ->> 'role' = 'admin') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(v_reason) not between 3 and 300 then raise exception 'reason_invalid' using errcode = 'P0001'; end if;
  if p_user = v_admin then raise exception 'self_delete' using errcode = 'P0001'; end if;
  perform 1 from public.profiles where id = p_user for update;
  if not found then raise exception 'target_not_found' using errcode = 'P0001'; end if;
  if exists (select 1 from auth.users where id = p_user and raw_app_meta_data ->> 'role' = 'admin') then
    raise exception 'target_is_admin' using errcode = 'P0001';
  end if;
  -- Ya borrada: no se repite; se devuelven los archivos que sigan en Storage por si el borrado anterior falló (el reintento se audita).
  if exists (select 1 from public.profiles where id = p_user and deleted_at is not null) then
    v_paths := private.account_files(p_user);
    insert into private.admin_audit (admin_id, action, target, detail)
    values (v_admin, 'account_files_retry', p_user, jsonb_build_object('reason', v_reason, 'storage_paths', v_paths));
    return v_paths;
  end if;

  v_paths := private.delete_account(p_user);
  insert into private.admin_audit (admin_id, action, target, detail)
  values (v_admin, 'account_deleted_by_admin', p_user, jsonb_build_object('reason', v_reason, 'storage_paths', v_paths));
  return v_paths;
end $$;

-- Una sola cuenta por teléfono de contacto (con o sin 591), correo o UUID exactos -----------------------------------------------
-- No es stable: audita cada búsqueda. El detalle lleva solo el tipo y los ids hallados; el teléfono o correo buscados no se guardan.
create function public.admin_find_account(p_query text)
returns table (id uuid, full_name text, phone text, email text, is_driver boolean, is_admin boolean, deleted boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_q text := lower(btrim(coalesce(p_query, '')));
  v_digits text := regexp_replace(v_q, '\D', '', 'g');
  v_kind text;
  v_ids uuid[];
begin
  perform private.require_admin();
  if v_q = '' then return; end if;
  v_kind := case when v_q ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then 'uuid'
                 when position('@' in v_q) > 0 then 'email' else 'phone' end;
  select coalesce(array_agg(x.id), '{}') into v_ids from (
    select p.id from public.profiles p
    join auth.users u on u.id = p.id
    left join private.contact_phones cp on cp.profile_id = p.id
    where (v_kind = 'uuid' and p.id::text = v_q)
       or (v_kind = 'email' and lower(u.email) = v_q)
       or (v_kind = 'phone' and length(v_digits) >= 8 and cp.phone in (v_digits, '591' || v_digits))
    limit 5) x;
  insert into private.admin_audit (admin_id, action, target, detail)
  values (auth.uid(), 'account_search', case when cardinality(v_ids) = 1 then v_ids[1] end, jsonb_build_object('kind', v_kind, 'found', to_jsonb(v_ids)));
  return query
    select p.id, p.full_name, cp.phone, u.email::text, exists (select 1 from public.drivers d where d.profile_id = p.id),
           coalesce(u.raw_app_meta_data ->> 'role' = 'admin', false), p.deleted_at is not null
    from public.profiles p
    join auth.users u on u.id = p.id
    left join private.contact_phones cp on cp.profile_id = p.id
    where p.id = any (v_ids);
end $$;

revoke all on function public.admin_delete_account(uuid, text), public.admin_find_account(text) from public, anon;
grant execute on function public.admin_delete_account(uuid, text), public.admin_find_account(text) to authenticated;
