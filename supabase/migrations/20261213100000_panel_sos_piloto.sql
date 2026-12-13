-- Panel del sindicato para el piloto.
--  * admin_get_sos_phones: teléfonos de quien activó el SOS y de los dos del viaje (el panel solo mostraba el contacto de confianza).
--  * admin_set_vehicle_docs: audita valor anterior y nuevo y rechaza fechas pasadas (date_in_past).
--  * admin_list_drivers: no lista cuentas eliminadas; admin_set_driver_status las rechaza con invalid_state (antes account_deleted solo al aprobar).
-- Cada create or replace parte de la definición vigente y conserva firma, atributos, grants y guardas.

-- Solo admin: teléfonos para llamar de inmediato. Una fila por persona distinta: rol en el viaje (passenger/driver; reporter si no es
-- ninguno de los dos o no hay viaje), nombre y si fue quien activó el SOS. Quien no tiene teléfono (o borró la cuenta) no aparece.
-- La auditoría guarda quién consultó y cuántos teléfonos, nunca los números.
create function public.admin_get_sos_phones(p_sos_id uuid) returns table (role text, name text, phone text, is_reporter boolean)
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_passenger uuid; v_driver uuid; v_rows jsonb;
begin
  perform private.require_admin();
  select s.user_id, r.passenger_id, r.driver_id into v_user, v_passenger, v_driver
  from public.sos_events s left join public.rides r on r.id = s.ride_id where s.id = p_sos_id;
  if not found then raise exception 'sos_not_found' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('role', q.role, 'name', q.name, 'phone', q.phone, 'is_reporter', q.is_reporter)
                            order by q.ord), '[]')
  into v_rows
  from (select case when u.id = v_passenger then 'passenger' when u.id = v_driver then 'driver' else 'reporter' end as role,
               case when u.id = v_passenger then 1 when u.id = v_driver then 2 else 3 end as ord,
               p.full_name as name, cp.phone, u.id = v_user as is_reporter
        from (select distinct x as id from unnest(array[v_user, v_passenger, v_driver]) x where x is not null) u
        join public.profiles p on p.id = u.id and p.deleted_at is null
        join private.contact_phones cp on cp.profile_id = u.id) q;
  insert into private.admin_audit (admin_id, action, target, detail)
  values (auth.uid(), 'sos_phones_viewed', p_sos_id, jsonb_build_object('phones', jsonb_array_length(v_rows)));
  return query select x.role, x.name, x.phone, x.is_reporter
    from jsonb_to_recordset(v_rows) x(role text, name text, phone text, is_reporter boolean);
end $$;

revoke all on function public.admin_get_sos_phones(uuid) from public, anon;
grant execute on function public.admin_get_sos_phones(uuid) to authenticated;

-- Vigencias: audita anterior/nuevo y no admite fechas anteriores a hoy (hora de Bolivia).
create or replace function public.admin_set_vehicle_docs(p_vehicle_id uuid, p_soat_expires_at date, p_inspection_expires_at date) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old_soat date; v_old_insp date;
begin
  if private.is_anon() or not private.is_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_soat_expires_at is null or p_inspection_expires_at is null
     or p_soat_expires_at > private.today_bo() + 3650 or p_inspection_expires_at > private.today_bo() + 3650 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if p_soat_expires_at < private.today_bo() or p_inspection_expires_at < private.today_bo() then
    raise exception 'date_in_past' using errcode = 'P0001';
  end if;
  select v.soat_expires_at, v.inspection_expires_at into v_old_soat, v_old_insp from public.vehicles v where v.id = p_vehicle_id for update;
  if not found then raise exception 'vehicle_not_found' using errcode = 'P0001'; end if;
  update public.vehicles set soat_expires_at = p_soat_expires_at, inspection_expires_at = p_inspection_expires_at where id = p_vehicle_id;
  insert into private.admin_audit (admin_id, action, target, detail)
  values (auth.uid(), 'vehicle_docs_set', p_vehicle_id, jsonb_build_object(
    'from', jsonb_build_object('soat', v_old_soat, 'inspection', v_old_insp),
    'to', jsonb_build_object('soat', p_soat_expires_at, 'inspection', p_inspection_expires_at)));
end $$;

-- Padrón: sin cuentas eliminadas (siguen figurando como suspendidas tras la baja).
create or replace function public.admin_list_drivers(p_kind public.vehicle_kind default null)
returns table (driver_id uuid, full_name text, phone text, union_member_number text, status public.driver_status, vehicle_id uuid,
  kind public.vehicle_kind, ownership public.vehicle_ownership, owner_name text, brand text, model text, year smallint, color text,
  plate text, soat_expires_at date, inspection_expires_at date, completed_rides bigint, rating_avg numeric)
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
    where d.status in ('approved', 'suspended') and p.deleted_at is null and (p_kind is null or v.kind = p_kind)
    order by p.full_name nulls last, d.profile_id;
end $$;

-- Una cuenta eliminada no cambia de estado: invalid_state en cualquier sentido (reemplaza el account_deleted de solo-aprobar).
create or replace function public.admin_set_driver_status(p_driver_id uuid, p_status public.driver_status) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old public.driver_status; v_union text;
begin
  perform private.require_admin();
  if p_status not in ('approved', 'suspended') then raise exception 'invalid_input' using errcode = 'P0001'; end if;
  select d.status, d.union_member_number into v_old, v_union from public.drivers d where d.profile_id = p_driver_id for update;
  if not found then raise exception 'driver_not_found' using errcode = 'P0001'; end if;
  if v_old not in ('approved', 'suspended') or v_old = p_status
     or exists (select 1 from public.profiles pd where pd.id = p_driver_id and pd.deleted_at is not null) then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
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
