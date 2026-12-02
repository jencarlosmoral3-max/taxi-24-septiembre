-- Subir la tarifa de un pedido abierto de forma atómica (antes el cliente hacía cancel_ride + create_ride:
-- no atómico, chocaba con el rate_limited de create_ride y ensuciaba historial y notificaciones de conductores).
alter table public.rides add column fare_raises smallint not null default 0;

create function public.raise_ride_fare(p_ride_id uuid, p_fare_cents integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides;
  v_cfg public.app_config;
  v_near record;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then raise exception 'ride_not_found' using errcode = 'P0001'; end if;
  if v_uid is null or v_uid <> v_ride.passenger_id then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_ride.status <> 'requested' or v_ride.expires_at <= now() then
    raise exception 'ride_not_open' using errcode = 'P0001';
  end if;
  if p_fare_cents is null or p_fare_cents <= v_ride.offered_fare_cents or p_fare_cents > 2 * v_ride.offered_fare_cents then
    raise exception 'invalid_fare' using errcode = 'P0001';
  end if;
  if v_ride.fare_raises >= 10 then raise exception 'fare_raise_limit' using errcode = 'P0001'; end if;

  select * into v_cfg from public.app_config;
  update public.rides set offered_fare_cents = p_fare_cents, fare_raises = fare_raises + 1,
    expires_at = now() + make_interval(secs => v_cfg.ride_ttl_s) where id = p_ride_id;
  -- Las ofertas vivas eran sobre la tarifa anterior: se vencen y los conductores vuelven a ofertar.
  update public.ride_offers set status = 'expired' where ride_id = p_ride_id and status = 'active';

  for v_near in select * from private.nearby_driver_ids(p_ride_id) loop
    perform private.notify('driver:' || v_near.driver_id, 'ride_requested', jsonb_build_object(
      'ride_id', p_ride_id, 'origin_text', v_ride.origin_text, 'destination_text', v_ride.destination_text,
      'offered_fare_cents', p_fare_cents, 'distance_m', round(v_near.distance_m::numeric),
      'service_kind', v_ride.service_kind, 'fare_zone', v_ride.fare_zone));
  end loop;
  perform private.notify('rider:' || v_uid, 'fare_raised', jsonb_build_object('ride_id', p_ride_id, 'offered_fare_cents', p_fare_cents));
end $$;
revoke all on function public.raise_ride_fare(uuid, integer) from public, anon;
grant execute on function public.raise_ride_fare(uuid, integer) to authenticated;

-- make_offer: mismo cuerpo vigente; el tope de ofertas por conductor sube con cada subida de tarifa
-- (raise_ride_fare vence las ofertas previas y estas cuentan en el tope de 5).
create or replace function public.make_offer(p_ride_id uuid, p_price_cents integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_cfg public.app_config;
  v_ride public.rides;
  v_veh public.vehicles;
  v_min integer;
  v_id uuid;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_uid is null or not exists (select 1 from public.drivers d where d.profile_id = v_uid and d.status = 'approved') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from private.contact_phones where profile_id = v_uid) then
    raise exception 'phone_required' using errcode = 'P0001';
  end if;
  select * into v_cfg from public.app_config;
  if p_price_cents is null then
    raise exception 'fare_below_minimum' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.driver_locations dl where dl.driver_id = v_uid and dl.is_online
                 and dl.updated_at > now() - private.location_max_age()) then
    raise exception 'driver_offline' using errcode = 'P0001';
  end if;
  select * into v_veh from private.active_vehicle(v_uid);
  if v_veh.id is null then
    raise exception 'driver_has_no_vehicle' using errcode = 'P0001';
  end if;
  if not private.vehicle_docs_valid(v_veh.soat_expires_at, v_veh.inspection_expires_at) then
    raise exception 'documents_expired' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rides a where a.driver_id = v_uid and a.status in ('assigned', 'driver_arrived', 'in_progress')) then
    raise exception 'driver_busy' using errcode = 'P0001';
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found or v_ride.status <> 'requested' or v_ride.expires_at <= now() then
    raise exception 'ride_not_open' using errcode = 'P0001';
  end if;
  if v_ride.passenger_id = v_uid then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_veh.kind <> v_ride.service_kind then
    raise exception 'vehicle_kind_mismatch' using errcode = 'P0001';
  end if;
  select fr.min_fare_cents into v_min from public.fare_rates fr where fr.kind = v_ride.service_kind and fr.zone = v_ride.fare_zone;
  if v_min is null then
    raise exception 'config_missing' using errcode = 'P0001';
  end if;
  if p_price_cents < v_min then
    raise exception 'fare_below_minimum' using errcode = 'P0001';
  end if;
  if p_price_cents > v_ride.offered_fare_cents::bigint * 5 then
    raise exception 'fare_too_high' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ride_offers o where o.ride_id = p_ride_id and o.driver_id = v_uid) >= 5 * (v_ride.fare_raises + 1) then
    raise exception 'too_many_offers' using errcode = 'P0001';
  end if;

  update public.ride_offers set status = 'withdrawn' where ride_id = p_ride_id and driver_id = v_uid and status = 'active';
  insert into public.ride_offers (ride_id, driver_id, price_cents, expires_at)
  values (p_ride_id, v_uid, p_price_cents, least(now() + make_interval(secs => v_cfg.offer_ttl_s), v_ride.expires_at))
  returning id into v_id;

  perform private.notify('rider:' || v_ride.passenger_id, 'offer_made', jsonb_build_object(
    'ride_id', p_ride_id, 'offer_id', v_id, 'driver_id', v_uid, 'price_cents', p_price_cents,
    'expires_at', least(now() + make_interval(secs => v_cfg.offer_ttl_s), v_ride.expires_at)));
  return v_id;
end $$;
