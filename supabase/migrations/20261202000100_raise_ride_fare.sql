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
  if v_ride.fare_raises >= 10 then raise exception 'rate_limited' using errcode = 'P0001'; end if;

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
