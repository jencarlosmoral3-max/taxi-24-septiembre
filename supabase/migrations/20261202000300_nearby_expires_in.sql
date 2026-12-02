-- get_nearby_requests: agrega expires_in_s (segundos que quedan según el reloj del servidor) para que la app no dependa del reloj del teléfono.
-- Mismo cuerpo vigente (20261201000100) + esa clave.
create or replace function public.get_nearby_requests() returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_uid is null or not exists (select 1 from public.drivers d where d.profile_id = v_uid and d.status = 'approved') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select jsonb_build_object(
      'ride_id', r.id, 'origin_text', r.origin_text, 'destination_text', r.destination_text,
      'origin_lng', extensions.st_x(r.origin::extensions.geometry), 'origin_lat', extensions.st_y(r.origin::extensions.geometry),
      'dest_lng', extensions.st_x(r.destination::extensions.geometry), 'dest_lat', extensions.st_y(r.destination::extensions.geometry),
      'offered_fare_cents', r.offered_fare_cents, 'passenger_count', r.passenger_count, 'comment', r.comment,
      'distance_m', x.dist, 'expires_at', r.expires_at,
      'expires_in_s', greatest(0, floor(extract(epoch from (r.expires_at - now()))))::integer,
      'service_kind', r.service_kind, 'fare_zone', r.fare_zone,
      'pickup_surcharge_cents', (ceil(greatest(0, x.dist - sk.pickup_free_m) / 1000.0 * fr.per_km_cents / 100.0) * 100)::integer)
    from public.driver_locations dl
    cross join lateral private.active_vehicle(v_uid) v
    join public.rides r on r.status = 'requested' and r.expires_at > now() and r.passenger_id <> v_uid and r.service_kind = v.kind
    join public.service_kinds sk on sk.kind = r.service_kind
    join public.fare_rates fr on fr.kind = r.service_kind and fr.zone = r.fare_zone
    cross join lateral (select round(extensions.st_distance(dl.location, r.origin)::numeric)::integer as dist) x
    where dl.driver_id = v_uid and dl.is_online and dl.updated_at > now() - private.location_max_age()
      and extensions.st_dwithin(r.origin, dl.location, sk.search_radius_m)
      and private.vehicle_docs_valid(v.soat_expires_at, v.inspection_expires_at)
      and not exists (select 1 from public.rides a where a.driver_id = v_uid and a.status in ('assigned', 'driver_arrived', 'in_progress'))
    order by r.created_at desc
    limit 50;
end $$;
revoke all on function public.get_nearby_requests() from public, anon;
grant execute on function public.get_nearby_requests() to authenticated;
