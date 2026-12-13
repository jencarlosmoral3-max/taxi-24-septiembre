-- get_ride_offers: agrega expires_in_s (segundos que quedan según el reloj del servidor, nunca negativos) para que la app no dependa del reloj del teléfono.
-- Mismo cuerpo vigente (20261211000000) + esa clave; create or replace conserva los grants.
create or replace function public.get_ride_offers(p_ride_id uuid)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if auth.uid() is null or not exists (select 1 from public.rides r where r.id = p_ride_id and r.passenger_id = auth.uid()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select jsonb_build_object(
      'offer_id', o.id, 'price_cents', o.price_cents, 'expires_at', o.expires_at,
      'expires_in_s', greatest(0, floor(extract(epoch from (o.expires_at - now()))))::integer,
      'driver_full_name', p.full_name, 'rating_avg', p.rating_avg, 'rating_count', p.rating_count,
      'union_member_number', d.union_member_number,
      'vehicle_brand', v.brand, 'vehicle_model', v.model, 'vehicle_color', v.color, 'vehicle_plate', v.plate,
      'vehicle_kind', v.kind, 'ownership', v.ownership,
      'soat_valid', coalesce(v.soat_expires_at >= private.today_bo(), false),
      'inspection_valid', coalesce(v.inspection_expires_at >= private.today_bo(), false),
      'ruat_registered', coalesce(btrim(v.ruat) <> '', false))
    from public.ride_offers o
    join public.profiles p on p.id = o.driver_id
    join public.drivers d on d.profile_id = o.driver_id and d.status = 'approved'
    cross join lateral private.active_vehicle(o.driver_id) v
    where o.ride_id = p_ride_id and o.status = 'active' and o.expires_at > now()
      and v.kind = (select r.service_kind from public.rides r where r.id = p_ride_id)
      and private.vehicle_docs_valid(v.soat_expires_at, v.inspection_expires_at)
      -- mismo criterio que accept_offer: no mostrar lo que siempre fallaría con driver_unavailable
      and exists (select 1 from public.driver_locations dl where dl.driver_id = o.driver_id and dl.is_online
                  and dl.updated_at > now() - private.location_max_age())
    order by o.price_cents, o.created_at;
end $function$;

