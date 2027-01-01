-- Vyro opera como empresa: ya no hay un número de socio que el conductor traiga. Si la solicitud llega sin número, lo asigna el servidor.
-- Los APK anteriores siguen mandando el suyo y se acepta igual. Única diferencia con 20261203000200: el manejo de v_union.
create sequence private.driver_number_seq start 1001;

create or replace function public.submit_driver_application(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_status public.driver_status;
  v_veh jsonb := p -> 'vehicle';
  v_docs jsonb := p -> 'documents';
  v_name text := nullif(btrim(coalesce(p ->> 'full_name', '')), '');
  v_ci text := upper(btrim(coalesce(p ->> 'ci_number', '')));
  v_union text := nullif(btrim(coalesce(p ->> 'union_member_number', '')), ''); -- opcional: sin él lo asigna el servidor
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
  v_soat date;
  v_insp date;
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles pd where pd.id = v_uid and pd.deleted_at is not null) then raise exception 'not_allowed' using errcode = '42501'; end if; -- cuenta eliminada
  if p is null or jsonb_typeof(p) <> 'object' or jsonb_typeof(v_veh) is distinct from 'object' or jsonb_typeof(v_docs) is distinct from 'object' then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  -- Validación (antes de tocar nada) -----------------------------------------------------------------------------------
  if v_name is not null and char_length(v_name) not between 3 and 120 then raise exception 'invalid_name' using errcode = 'P0001'; end if;
  if v_name is null and not exists (select 1 from public.profiles pr where pr.id = v_uid and nullif(btrim(coalesce(pr.full_name, '')), '') is not null) then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  if v_ci !~ '^[0-9]{5,10}(-[0-9][A-Z])?$' then raise exception 'invalid_ci' using errcode = 'P0001'; end if;
  if v_union is not null and v_union !~ '^[A-Za-z0-9-]{1,20}$' then raise exception 'invalid_union_number' using errcode = 'P0001'; end if;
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

  -- Fechas propuestas (opcionales, 'AAAA-MM-DD'): Vyro las confirma o corrige al revisar (admin_set_vehicle_docs).
  begin
    if nullif(p ->> 'soat_expires_at', '') is not null then
      if p ->> 'soat_expires_at' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid_vehicle_dates' using errcode = 'P0001'; end if;
      v_soat := (p ->> 'soat_expires_at')::date;
    end if;
    if nullif(p ->> 'inspection_expires_at', '') is not null then
      if p ->> 'inspection_expires_at' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid_vehicle_dates' using errcode = 'P0001'; end if;
      v_insp := (p ->> 'inspection_expires_at')::date;
    end if;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'invalid_vehicle_dates' using errcode = 'P0001';
  end;
  if v_soat < private.today_bo() or v_soat > private.today_bo() + 3650 or v_insp < private.today_bo() or v_insp > private.today_bo() + 3650 then
    raise exception 'invalid_vehicle_dates' using errcode = 'P0001';
  end if;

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
  if v_union is null then
    -- Reenvío: conserva su número, salvo que ya sea el de otro conductor aprobado (con ese no se podría aprobar nunca).
    select d.union_member_number into v_union from public.drivers d where d.profile_id = v_uid
      and not exists (select 1 from public.drivers o where o.union_member_number = d.union_member_number and o.status = 'approved');
    while v_union is null loop
      v_union := nextval('private.driver_number_seq')::text;
      if exists (select 1 from public.drivers o where o.union_member_number = v_union) then v_union := null; end if;
    end loop;
  end if;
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
  -- Propuestas (las fechas reales las fija el admin). Si el documento de SOAT o de inspección cambia de ruta (o el anterior fue
  -- rechazado), la fecha real confirmada ya no corresponde a lo que se sube: se anula y Vyro la confirma de nuevo.
  update public.vehicles set proposed_soat_expires_at = v_soat, proposed_inspection_expires_at = v_insp,
    soat_expires_at = case when exists (select 1 from public.driver_documents dd where dd.driver_id = v_uid and dd.type = 'soat'
      and dd.status in ('pending', 'approved') and dd.storage_path = v_docs ->> 'soat') then soat_expires_at end,
    inspection_expires_at = case when exists (select 1 from public.driver_documents dd where dd.driver_id = v_uid and dd.type = 'inspection'
      and dd.status in ('pending', 'approved') and dd.storage_path = v_docs ->> 'inspection') then inspection_expires_at end
    where id = (select av.id from private.active_vehicle(v_uid) av);

  -- Documentos: el pendiente con otra ruta se borra; el de la misma ruta se conserva.
  foreach v_type in array enum_range(null::public.document_type) loop
    v_path := v_docs ->> v_type::text;
    if exists (select 1 from public.driver_documents dd where dd.driver_id = v_uid and dd.type = v_type
               and dd.status in ('pending', 'approved') and dd.storage_path = v_path) then continue; end if;
    delete from public.driver_documents where driver_id = v_uid and type = v_type and status = 'pending';
    insert into public.driver_documents (driver_id, type, storage_path) values (v_uid, v_type, v_path);
  end loop;
end $$;
