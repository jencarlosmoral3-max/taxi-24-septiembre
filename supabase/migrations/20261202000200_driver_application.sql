-- Fase B2 (BD): solicitud de conductor atómica. Un solo RPC crea/actualiza drivers + vehículo activo + driver_documents
-- a partir de archivos que el cliente ya subió a driver-docs, y get_my_driver_application() devuelve todo lo que la app necesita.
--
-- Decisiones:
--  * submit_driver_application(p jsonb): el formulario tiene ~15 campos y evoluciona; un jsonb evita cambiar la firma en cada ajuste.
--    Claves: full_name?, ci_number, union_member_number, license_number?, vehicle{kind,plate,brand,model,color,year,ruat,ownership,owner_name?},
--    documents{<document_type>: '<uid>/<archivo>.<ext>'} con TODOS los tipos de document_type (la misma lista que exige admin_review_driver).
--  * Permitido sin fila (alta), pending (editar/reenviar) o rejected (volver a postular => pending, sin motivo). approved/suspended => invalid_state.
--  * Un documento pendiente (nunca revisado) que se reemplaza se BORRA; los rechazados por el admin quedan como historial.
--  * Las tablas drivers/vehicles/driver_documents ya no admiten INSERT/UPDATE directo desde la app: todo entra por este RPC.
--  * El número de socio es único solo entre aprobados (índice parcial de rls_policies; la unicidad global ya se eliminó allí): varios
--    pendientes pueden declarar el mismo número y la revisión admin lanza union_number_taken. Cualquier unique_violation residual
--    sobre drivers se mapea al mismo código estable.
--  * Subida a storage: se permite sin fila de conductor (el solicitante sube antes de enviar) salvo aprobados/suspendidos; el dueño puede
--    borrar sus objetos no referenciados por un documento pendiente/aprobado (el tope de 20 no lo deja bloqueado tras rechazos).
--  * Las fechas de SOAT/inspección NO las fija el conductor (solo admin_set_vehicle_docs): el vehículo nace/queda con fechas NULL si cambian
--    tipo, placa, RUAT o propiedad (trigger vehicles_reset_docs).
--  * Un RPC que lanza revierte todo: es atómico sin más trabajo.

create function public.submit_driver_application(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_status public.driver_status;
  v_veh jsonb := p -> 'vehicle';
  v_docs jsonb := p -> 'documents';
  v_name text := nullif(btrim(coalesce(p ->> 'full_name', '')), '');
  v_ci text := upper(btrim(coalesce(p ->> 'ci_number', '')));
  v_union text := btrim(coalesce(p ->> 'union_member_number', ''));
  v_license text := nullif(btrim(coalesce(p ->> 'license_number', '')), '');
  v_kind public.vehicle_kind;
  v_plate text;
  v_brand text; v_model text; v_color text; v_ruat text;
  v_year int;
  v_own public.vehicle_ownership;
  v_owner text;
  v_type public.document_type;
  v_path text;
  v_vid uuid;
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p is null or jsonb_typeof(p) <> 'object' or jsonb_typeof(v_veh) is distinct from 'object' or jsonb_typeof(v_docs) is distinct from 'object' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  -- Validación (antes de tocar nada) -----------------------------------------------------------------------------------
  if v_name is not null and char_length(v_name) not between 3 and 120 then raise exception 'invalid_name' using errcode = 'P0001'; end if;
  if v_name is null and not exists (select 1 from public.profiles pr where pr.id = v_uid and nullif(btrim(coalesce(pr.full_name, '')), '') is not null) then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  if v_ci !~ '^[0-9]{5,10}(-[0-9][A-Z])?$' then raise exception 'invalid_ci' using errcode = 'P0001'; end if;
  if v_union !~ '^[A-Za-z0-9-]{1,20}$' then raise exception 'invalid_union_number' using errcode = 'P0001'; end if;
  if v_license is not null and char_length(v_license) > 30 then raise exception 'invalid_license' using errcode = 'P0001'; end if;

  if coalesce(v_veh ->> 'kind', '') not in ('taxi', 'moto') then raise exception 'invalid_kind' using errcode = 'P0001'; end if;
  v_kind := (v_veh ->> 'kind')::public.vehicle_kind;
  v_plate := upper(regexp_replace(coalesce(v_veh ->> 'plate', ''), '[\s-]', '', 'g'));
  if v_plate !~ '^[A-Z0-9]{5,8}$' then raise exception 'invalid_plate' using errcode = 'P0001'; end if;
  v_brand := btrim(coalesce(v_veh ->> 'brand', '')); v_model := btrim(coalesce(v_veh ->> 'model', ''));
  v_color := btrim(coalesce(v_veh ->> 'color', '')); v_ruat := btrim(coalesce(v_veh ->> 'ruat', ''));
  if char_length(v_brand) not between 1 and 40 or char_length(v_model) not between 1 and 40 or char_length(v_color) not between 1 and 40
     or char_length(v_ruat) not between 1 and 30 then
    raise exception 'invalid_vehicle' using errcode = 'P0001';
  end if;
  if coalesce(v_veh ->> 'year', '') !~ '^[0-9]{4}$' then raise exception 'invalid_year' using errcode = 'P0001'; end if;
  v_year := (v_veh ->> 'year')::int;
  if v_year < 1980 or v_year > extract(year from private.today_bo())::int + 1 then raise exception 'invalid_year' using errcode = 'P0001'; end if;
  if coalesce(v_veh ->> 'ownership', '') not in ('owner', 'hired') then raise exception 'invalid_ownership' using errcode = 'P0001'; end if;
  v_own := (v_veh ->> 'ownership')::public.vehicle_ownership;
  v_owner := nullif(btrim(coalesce(v_veh ->> 'owner_name', '')), '');
  if v_own = 'hired' and (v_owner is null or char_length(v_owner) not between 2 and 120) then
    raise exception 'owner_name_required' using errcode = 'P0001';
  end if;
  if v_own = 'owner' and v_owner is not null then raise exception 'owner_name_not_allowed' using errcode = 'P0001'; end if;

  -- Documentos: todos los tipos, ruta propia y objeto realmente subido.
  if exists (select 1 from jsonb_object_keys(v_docs) k where k not in (select t::text from unnest(enum_range(null::public.document_type)) t)) then
    raise exception 'invalid_document_type' using errcode = 'P0001';
  end if;
  foreach v_type in array enum_range(null::public.document_type) loop
    if jsonb_typeof(v_docs -> v_type::text) is distinct from 'string' then raise exception 'missing_documents' using errcode = 'P0001'; end if;
    v_path := v_docs ->> v_type::text;
    if v_path !~ ('^' || v_uid::text || '/[A-Za-z0-9_-]+\.(jpg|jpeg|png|pdf)$') then raise exception 'invalid_document_path' using errcode = 'P0001'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'driver-docs' and o.name = v_path) then
      raise exception 'document_not_found' using errcode = 'P0001';
    end if;
  end loop;
  if (select count(distinct value) from jsonb_each_text(v_docs)) <> (select count(*) from jsonb_each_text(v_docs)) then
    raise exception 'duplicate_document' using errcode = 'P0001';
  end if;

  -- Conductor --------------------------------------------------------------------------------------------------------
  insert into public.drivers (profile_id) values (v_uid) on conflict (profile_id) do nothing;
  select d.status into v_status from public.drivers d where d.profile_id = v_uid for update;
  if v_status not in ('pending', 'rejected') then raise exception 'invalid_state' using errcode = 'P0001'; end if;
  begin
    update public.drivers set status = 'pending', rejected_reason = null, approved_at = null,
      union_member_number = v_union, license_number = v_license, ci_number = v_ci
      where profile_id = v_uid;
  exception when unique_violation then
    raise exception 'union_number_taken' using errcode = 'P0001';
  end;
  if v_name is not null then update public.profiles set full_name = v_name where id = v_uid; end if;

  -- Vehículo activo (el más reciente): se actualiza en sitio; si no hay, se crea.
  begin
    select av.id into v_vid from private.active_vehicle(v_uid) av;
    if v_vid is null then
      insert into public.vehicles (driver_id, kind, plate, brand, model, color, year, ruat, ownership, owner_name)
      values (v_uid, v_kind, v_plate, v_brand, v_model, v_color, v_year, v_ruat, v_own, v_owner);
    else
      update public.vehicles set kind = v_kind, plate = v_plate, brand = v_brand, model = v_model, color = v_color, year = v_year,
        ruat = v_ruat, ownership = v_own, owner_name = v_owner where id = v_vid;
    end if;
  exception when unique_violation then
    raise exception 'plate_taken' using errcode = 'P0001';
  end;

  -- Documentos: el pendiente con otra ruta se borra; el de la misma ruta se conserva.
  foreach v_type in array enum_range(null::public.document_type) loop
    v_path := v_docs ->> v_type::text;
    if exists (select 1 from public.driver_documents dd where dd.driver_id = v_uid and dd.type = v_type
               and dd.status in ('pending', 'approved') and dd.storage_path = v_path) then continue; end if;
    delete from public.driver_documents where driver_id = v_uid and type = v_type and status = 'pending';
    insert into public.driver_documents (driver_id, type, storage_path) values (v_uid, v_type, v_path);
  end loop;
end $$;
revoke all on function public.submit_driver_application(jsonb) from public, anon;
grant execute on function public.submit_driver_application(jsonb) to authenticated;

-- Storage / permisos ---------------------------------------------------------------------------------------------------
-- El solicitante nuevo no tiene fila en drivers hasta enviar la solicitud: puede subir salvo aprobados/suspendidos (anónimos, nunca).
create or replace function private.can_upload_driver_doc() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and not private.is_anon()
    and not exists (select 1 from public.drivers d where d.profile_id = (select auth.uid()) and d.status in ('approved', 'suspended'))
$$;

-- Borrar: solo mi carpeta, mientras no esté aprobado/suspendido, y nunca un objeto referenciado por un documento pendiente/aprobado.
create function private.can_delete_driver_doc(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select private.can_upload_driver_doc())
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and not exists (select 1 from public.driver_documents dd where dd.driver_id = (select auth.uid()) and dd.storage_path = p_name
                    and dd.status in ('pending', 'approved'))
$$;
revoke all on function private.can_delete_driver_doc(text) from public, anon;
grant execute on function private.can_delete_driver_doc(text) to authenticated;
create policy driver_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'driver-docs' and (select private.can_delete_driver_doc(name)));

-- Sin escritura directa: drivers, vehicles y driver_documents solo se escriben por RPC (SECURITY DEFINER).
revoke insert, update on public.drivers, public.vehicles, public.driver_documents from authenticated;
-- Las políticas de escritura y sus helpers quedan muertos (sin privilegio de tabla no se evalúan): se eliminan.
drop policy drivers_insert on public.drivers;
drop policy drivers_update on public.drivers;
drop policy vehicles_insert on public.vehicles;
drop policy vehicles_update on public.vehicles;
drop policy driver_documents_insert on public.driver_documents;
drop function private.my_vehicle_count();
drop function private.vehicle_in_use(uuid);

-- Mi solicitud: se amplía (misma función, columnas previas al inicio) con datos de edición, vehículo y documentos.
-- Solo datos propios: el conductor ve su ruat/owner_name/fechas aquí (no por la API directa).
drop function public.get_my_driver_application();
create function public.get_my_driver_application()
returns table (status public.driver_status, rejected_reason text, approved_at timestamptz, union_member_number text,
               ci_number text, license_number text, updated_at timestamptz, vehicle jsonb, documents jsonb)
language sql stable security definer set search_path = '' as $$
  select d.status, d.rejected_reason, d.approved_at, d.union_member_number, d.ci_number, d.license_number, d.updated_at,
    (select to_jsonb(v) from (
       select av.id, av.kind, av.plate, av.brand, av.model, av.color, av.year, av.ruat, av.ownership, av.owner_name,
              av.soat_expires_at, av.inspection_expires_at
       from private.active_vehicle(d.profile_id) av) v),
    coalesce((select jsonb_agg(jsonb_build_object('id', dd.id, 'type', dd.type, 'storage_path', dd.storage_path, 'status', dd.status,
                'reason', dd.reason, 'created_at', dd.created_at) order by dd.created_at desc, dd.id)
              from public.driver_documents dd
              where dd.driver_id = d.profile_id), '[]'::jsonb)
  from public.drivers d where d.profile_id = (select auth.uid())
$$;
revoke all on function public.get_my_driver_application() from public, anon;
grant execute on function public.get_my_driver_application() to authenticated;
