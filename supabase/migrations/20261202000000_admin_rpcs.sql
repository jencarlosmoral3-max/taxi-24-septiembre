-- Fase B3: panel de administración real. RPC solo-admin (SECURITY DEFINER) para revisar solicitudes, padrón, viajes y SOS.
-- Plan: docs/plan-reunion-sindicato.md (B3).
--
-- Decisiones:
--  * Todas validan private.require_admin(): sin sesión, anónimo (demo) o sin app_metadata.role='admin' => 42501.
--  * Documentos obligatorios para aprobar: los tipos de document_type (licencia, CI x2, RUAT, SOAT, inspección, foto, selfie),
--    cada uno con un archivo pendiente/aprobado, y SOAT e inspección del vehículo activo vigentes (fechas fijadas antes con
--    admin_set_vehicle_docs).
--  * Un RPC que lanza revierte todo: los errores son códigos P0001 (documents_expired, missing_documents, reason_required, ...).
--  * private.admin_audit registra quién hizo qué sobre quién; no es legible por la API (solo definer/service_role).
--  * El SELECT de admin sobre storage.objects (driver-docs) ya existe (driver_docs_select); aquí solo se prueba.

create table private.admin_audit (
  id bigint generated always as identity primary key,
  admin_id uuid,
  action text not null,
  target uuid,
  detail jsonb,
  at timestamptz not null default now()
);
comment on table private.admin_audit is 'Acciones del panel admin (revisión de conductores, suspensiones, SOS). Sin acceso por API.';
alter table private.admin_audit enable row level security;
revoke all on private.admin_audit from public, anon, authenticated;
grant select on private.admin_audit to service_role;

-- Falta el índice de la FK sos_events.handled_by.
create index sos_events_handled_by_idx on public.sos_events (handled_by);

create function private.require_admin() returns void language plpgsql stable set search_path = '' as $$
begin
  if private.is_anon() or not private.is_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
end $$;
revoke all on function private.require_admin() from public, anon, authenticated;

-- Solicitudes pendientes -----------------------------------------------------------------------------------------------
create function public.admin_list_driver_applications() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.created_at) from (
      select d.profile_id as driver_id, d.created_at, d.updated_at, p.full_name, cp.phone, d.union_member_number, d.license_number, d.ci_number,
        (select to_jsonb(v) from (
          select av.id, av.plate, av.brand, av.model, av.color, av.year, av.ruat, av.kind, av.ownership, av.owner_name,
                 av.soat_expires_at, av.inspection_expires_at
          from private.active_vehicle(d.profile_id) av) v) as vehicle,
        coalesce((select jsonb_agg(jsonb_build_object('id', dd.id, 'type', dd.type, 'storage_path', dd.storage_path,
                  'status', dd.status, 'reason', dd.reason, 'created_at', dd.created_at) order by dd.created_at desc)
                  from public.driver_documents dd where dd.driver_id = d.profile_id), '[]'::jsonb) as documents
      from public.drivers d
      join public.profiles p on p.id = d.profile_id
      left join private.contact_phones cp on cp.profile_id = d.profile_id
      where d.status = 'pending') x), '[]'::jsonb);
end $$;

-- p_document_ids / p_seen_updated_at: lo que el admin vio al listar; si cambió (documento nuevo, datos editados) => stale_review.
create function public.admin_review_driver(p_driver_id uuid, p_approve boolean, p_reason text default null,
                                           p_document_ids uuid[] default null, p_seen_updated_at timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_status public.driver_status;
  v_union text;
  v_updated timestamptz;
  v_veh public.vehicles;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform private.require_admin();
  if p_approve is null then raise exception 'invalid_input' using errcode = 'P0001'; end if;
  select d.status, d.union_member_number, d.updated_at into v_status, v_union, v_updated
    from public.drivers d where d.profile_id = p_driver_id for update;
  if not found then raise exception 'driver_not_found' using errcode = 'P0001'; end if;
  if v_status <> 'pending' then raise exception 'invalid_state' using errcode = 'P0001'; end if;

  if p_approve then
    if p_document_ids is null or p_seen_updated_at is null or v_updated is distinct from p_seen_updated_at
       or (select coalesce(array_agg(dd.id order by dd.id), '{}') from public.driver_documents dd
           where dd.driver_id = p_driver_id and dd.status in ('pending', 'approved'))
          is distinct from (select coalesce(array_agg(distinct x order by x), '{}') from unnest(p_document_ids) x) then
      raise exception 'stale_review' using errcode = 'P0001';
    end if;
    if v_union is not null and exists (select 1 from public.drivers o where o.status = 'approved' and o.union_member_number = v_union
                                       and o.profile_id <> p_driver_id) then
      raise exception 'union_number_taken' using errcode = 'P0001';
    end if;
    select * into v_veh from private.active_vehicle(p_driver_id);
    if v_veh.id is null then raise exception 'no_vehicle' using errcode = 'P0001'; end if;
    if not private.vehicle_docs_valid(v_veh.soat_expires_at, v_veh.inspection_expires_at) then
      raise exception 'documents_expired' using errcode = 'P0001';
    end if;
    if exists (select 1 from unnest(enum_range(null::public.document_type)) t(type)
               where not exists (select 1 from public.driver_documents dd
                                 where dd.driver_id = p_driver_id and dd.type = t.type and dd.status in ('pending', 'approved'))) then
      raise exception 'missing_documents' using errcode = 'P0001';
    end if;
    update public.driver_documents set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), reason = null
      where driver_id = p_driver_id and status = 'pending' and id = any (p_document_ids);
    update public.drivers set status = 'approved', approved_at = now(), rejected_reason = null where profile_id = p_driver_id;
  else
    if v_reason is null or char_length(v_reason) < 10 or char_length(v_reason) > 500 then
      raise exception 'reason_required' using errcode = 'P0001';
    end if;
    if p_seen_updated_at is not null and v_updated is distinct from p_seen_updated_at then
      raise exception 'stale_review' using errcode = 'P0001'; -- el conductor reenvió mientras el admin revisaba
    end if;
    update public.driver_documents set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), reason = v_reason
      where driver_id = p_driver_id and status = 'pending';
    update public.drivers set status = 'rejected', approved_at = null, rejected_reason = v_reason where profile_id = p_driver_id;
  end if;

  insert into private.admin_audit (admin_id, action, target, detail)
  values (auth.uid(), case when p_approve then 'driver_approved' else 'driver_rejected' end, p_driver_id,
          case when p_approve then null else jsonb_build_object('reason', v_reason) end);
end $$;

-- Padrón ----------------------------------------------------------------------------------------------------------------
create function public.admin_set_driver_status(p_driver_id uuid, p_status public.driver_status) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old public.driver_status; v_union text;
begin
  perform private.require_admin();
  if p_status not in ('approved', 'suspended') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
  select d.status, d.union_member_number into v_old, v_union from public.drivers d where d.profile_id = p_driver_id for update;
  if not found then raise exception 'driver_not_found' using errcode = 'P0001'; end if;
  if v_old not in ('approved', 'suspended') or v_old = p_status then raise exception 'invalid_state' using errcode = 'P0001'; end if;
  if p_status = 'suspended' and exists (select 1 from public.rides r where r.driver_id = p_driver_id
                                        and r.status in ('assigned', 'driver_arrived', 'in_progress')) then
    raise exception 'driver_busy' using errcode = 'P0001'; -- suspender corta el rastreo en vivo del pasajero a mitad de viaje
  end if;
  if p_status = 'approved' and v_union is not null and exists (select 1 from public.drivers o where o.status = 'approved'
                                  and o.union_member_number = v_union and o.profile_id <> p_driver_id) then
    raise exception 'union_number_taken' using errcode = 'P0001';
  end if;
  update public.drivers set status = p_status where profile_id = p_driver_id;
  if p_status = 'suspended' then
    update public.driver_locations set is_online = false where driver_id = p_driver_id; -- deja de recibir pedidos al instante
  end if;
  insert into private.admin_audit (admin_id, action, target, detail)
  values (auth.uid(), 'driver_' || p_status::text, p_driver_id, jsonb_build_object('from', v_old));
end $$;

create function public.admin_list_drivers(p_kind public.vehicle_kind default null)
returns table (driver_id uuid, full_name text, phone text, union_member_number text, status public.driver_status,
               vehicle_id uuid, kind public.vehicle_kind, ownership public.vehicle_ownership, owner_name text,
               brand text, model text, year smallint, color text, plate text,
               soat_expires_at date, inspection_expires_at date, completed_rides bigint, rating_avg numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
    select d.profile_id, p.full_name, cp.phone, d.union_member_number, d.status,
           v.id, v.kind, v.ownership, v.owner_name, v.brand, v.model, v.year, v.color, v.plate,
           v.soat_expires_at, v.inspection_expires_at,
           (select count(*) from public.rides r where r.driver_id = d.profile_id and r.status = 'completed'), p.rating_avg
    from public.drivers d
    join public.profiles p on p.id = d.profile_id
    left join private.contact_phones cp on cp.profile_id = d.profile_id
    left join lateral private.active_vehicle(d.profile_id) v on true
    where d.status in ('approved', 'suspended') and (p_kind is null or v.kind = p_kind)
    order by p.full_name nulls last, d.profile_id;
end $$;

-- Viajes ----------------------------------------------------------------------------------------------------------------
create function public.admin_list_rides(p_status public.ride_status[] default null, p_limit integer default 50,
                                        p_before timestamptz default null, p_before_id uuid default null)
returns table (id uuid, created_at timestamptz, status public.ride_status, service_kind public.vehicle_kind,
               fare_zone public.fare_zone, passenger_name text, driver_name text, driver_union_number text,
               origin_text text, destination_text text, offered_fare_cents integer, final_fare_cents integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
    select r.id, r.created_at, r.status, r.service_kind, r.fare_zone, pp.full_name, dp.full_name, d.union_member_number,
           r.origin_text, r.destination_text, r.offered_fare_cents, r.final_fare_cents
    from public.rides r
    join public.profiles pp on pp.id = r.passenger_id
    left join public.profiles dp on dp.id = r.driver_id
    left join public.drivers d on d.profile_id = r.driver_id
    where (p_status is null or r.status = any (p_status)) and (p_before is null
          or case when p_before_id is null then r.created_at < p_before else (r.created_at, r.id) < (p_before, p_before_id) end)
    order by r.created_at desc, r.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

-- SOS -------------------------------------------------------------------------------------------------------------------
create function public.admin_list_sos(p_only_open boolean default true)
returns table (id uuid, created_at timestamptz, handled_at timestamptz, ride_id uuid, reporter_name text, passenger_name text,
               driver_name text, service_kind public.vehicle_kind, origin_text text, destination_text text,
               lat double precision, lng double precision)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
    select s.id, s.created_at, s.handled_at, s.ride_id, rp.full_name, pp.full_name, dp.full_name, r.service_kind, r.origin_text,
           r.destination_text, extensions.st_y(s.location::extensions.geometry), extensions.st_x(s.location::extensions.geometry)
    from public.sos_events s
    join public.profiles rp on rp.id = s.user_id
    left join public.rides r on r.id = s.ride_id
    left join public.profiles pp on pp.id = r.passenger_id
    left join public.profiles dp on dp.id = r.driver_id
    where (not coalesce(p_only_open, true)) or s.handled_at is null
    order by (s.handled_at is null) desc, s.created_at desc, s.id desc
    limit 200;
end $$;

-- Idempotente: atender dos veces no cambia quién ni cuándo la atendió.
create function public.admin_resolve_sos(p_sos_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if not exists (select 1 from public.sos_events s where s.id = p_sos_id) then raise exception 'sos_not_found' using errcode = 'P0001'; end if;
  update public.sos_events set handled_by = auth.uid(), handled_at = now() where id = p_sos_id and handled_at is null;
  if found then
    insert into private.admin_audit (admin_id, action, target) values (auth.uid(), 'sos_resolved', p_sos_id);
  end if;
end $$;

revoke all on function public.admin_list_driver_applications(), public.admin_review_driver(uuid, boolean, text, uuid[], timestamptz),
  public.admin_set_driver_status(uuid, public.driver_status), public.admin_list_drivers(public.vehicle_kind),
  public.admin_list_rides(public.ride_status[], integer, timestamptz, uuid), public.admin_list_sos(boolean),
  public.admin_resolve_sos(uuid) from public, anon;
grant execute on function public.admin_list_driver_applications(), public.admin_review_driver(uuid, boolean, text, uuid[], timestamptz),
  public.admin_set_driver_status(uuid, public.driver_status), public.admin_list_drivers(public.vehicle_kind),
  public.admin_list_rides(public.ride_status[], integer, timestamptz, uuid), public.admin_list_sos(boolean),
  public.admin_resolve_sos(uuid) to authenticated;
