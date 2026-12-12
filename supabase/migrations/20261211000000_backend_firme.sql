-- Backend firme para producción (auditoría docs/auditoria-produccion-backend.md). Solo cambios aditivos: ninguna fila existente se reescribe.
-- Cada create or replace parte de la definición vigente (pg_get_functiondef) y conserva la guarda private.is_anon().

create or replace function public.cancel_ride(p_ride_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides;
  v_new public.ride_status;
  v_other record;
  v_payload jsonb;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then raise exception 'ride_not_found' using errcode = 'P0001'; end if;
  if v_uid is null or v_uid not in (v_ride.passenger_id, coalesce(v_ride.driver_id, v_ride.passenger_id)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Idempotente: si el viaje ya quedó como lo dejaría esta misma parte (reintento, doble toque, carrera con el cron), no es error.
  if (v_ride.status = 'cancelled_passenger' and v_uid = v_ride.passenger_id)
     or (v_ride.status = 'cancelled_driver' and v_uid = v_ride.driver_id)
     or (v_ride.status = 'expired' and v_uid = v_ride.passenger_id) then
    return;
  end if;
  if v_ride.status not in ('requested', 'assigned', 'driver_arrived') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  v_new := case when v_uid = v_ride.passenger_id then 'cancelled_passenger' else 'cancelled_driver' end;
  if char_length(p_reason) > 500 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.rides set status = v_new, cancelled_at = now(), cancel_reason = p_reason where id = p_ride_id;
  v_payload := jsonb_build_object('ride_id', p_ride_id, 'status', v_new, 'reason', p_reason);

  if v_ride.status = 'requested' then -- ofertas vivas ya no tienen sentido
    for v_other in
      with u as (update public.ride_offers set status = 'expired' where ride_id = p_ride_id and status = 'active' returning driver_id)
      select * from u
    loop
      perform private.notify('driver:' || v_other.driver_id, 'ride_cancelled', v_payload);
    end loop;
  elsif v_new = 'cancelled_passenger' then
    perform private.notify('driver:' || v_ride.driver_id, 'ride_cancelled', v_payload);
  else
    perform private.notify('rider:' || v_ride.passenger_id, 'ride_cancelled', v_payload);
  end if;
  perform private.notify('trip:' || p_ride_id, 'ride_cancelled', v_payload);
end $function$;

create or replace function public.accept_offer(p_offer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_ride_id uuid;
  v_ride public.rides;
  v_offer public.ride_offers;
  v_veh public.vehicles;
  v_other record;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select o.ride_id into v_ride_id from public.ride_offers o where o.id = p_offer_id;
  if not found then
    raise exception 'offer_not_found' using errcode = 'P0001';
  end if;

  select * into v_ride from public.rides where id = v_ride_id for update; -- lock 1: ride
  if v_ride.passenger_id <> v_uid then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_ride.accepted_offer_id = p_offer_id and v_ride.status in ('assigned', 'driver_arrived', 'in_progress', 'completed') then
    return v_ride.id; -- idempotente ante reintentos (no si el viaje se canceló)
  end if;
  if v_ride.status <> 'requested' or v_ride.expires_at <= clock_timestamp() then
    raise exception 'ride_not_open' using errcode = 'P0001';
  end if;

  -- Lectura sin lock a propósito (ver 20261126060000): el UPDATE final con status = 'active' re-valida bajo el lock de la fila.
  select * into v_offer from public.ride_offers where id = p_offer_id;
  if v_offer.status = 'expired' or (v_offer.status = 'active' and v_offer.expires_at <= clock_timestamp()) then
    raise exception 'offer_expired' using errcode = 'P0001';
  elsif v_offer.status <> 'active' then
    raise exception 'offer_not_active' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.drivers d where d.profile_id = v_offer.driver_id and d.status = 'approved') then
    raise exception 'driver_unavailable' using errcode = 'P0001';
  end if;
  select * into v_veh from private.active_vehicle(v_offer.driver_id);
  if v_veh.id is null then
    raise exception 'driver_has_no_vehicle' using errcode = 'P0001';
  end if;
  if not private.vehicle_docs_valid(v_veh.soat_expires_at, v_veh.inspection_expires_at) then
    raise exception 'documents_expired' using errcode = 'P0001';
  end if;
  if v_veh.kind <> v_ride.service_kind then
    raise exception 'vehicle_kind_mismatch' using errcode = 'P0001';
  end if;
  -- Mismo criterio que make_offer: un conductor que cerró la app tras ofertar no puede ser asignado.
  if not exists (select 1 from public.driver_locations dl where dl.driver_id = v_offer.driver_id and dl.is_online
                 and dl.updated_at > now() - private.location_max_age()) then
    raise exception 'driver_unavailable' using errcode = 'P0001';
  end if;

  begin
    update public.rides set status = 'assigned', driver_id = v_offer.driver_id, accepted_offer_id = p_offer_id,
      vehicle_id = v_veh.id, assigned_at = now()
    where id = v_ride.id;
  exception when unique_violation then -- rides_one_active_per_driver: el conductor ya tiene otro viaje activo
    raise exception 'driver_busy' using errcode = 'P0001';
  end;
  insert into private.ride_pins (ride_id, pin) values (v_ride.id, private.new_pin()) on conflict (ride_id) do nothing;

  update public.ride_offers set status = 'accepted' where id = p_offer_id and status = 'active' and expires_at > clock_timestamp();
  if not found then
    raise exception 'offer_expired' using errcode = 'P0001'; -- caducó/se retiró entre la lectura y el lock
  end if;

  for v_other in
    with u as (update public.ride_offers set status = 'rejected'
               where id in (select o.id from public.ride_offers o where o.ride_id = v_ride.id and o.status = 'active'
                            and o.id <> p_offer_id for update skip locked)
               returning driver_id, id)
    select * from u
  loop
    perform private.notify('driver:' || v_other.driver_id, 'offer_rejected', jsonb_build_object('ride_id', v_ride.id, 'offer_id', v_other.id));
  end loop;
  -- Las ofertas del conductor en otros pedidos dejan de tener sentido.
  update public.ride_offers set status = 'expired'
  where id in (select o.id from public.ride_offers o where o.driver_id = v_offer.driver_id and o.status = 'active'
               and o.ride_id <> v_ride.id for update skip locked);

  perform private.notify('driver:' || v_offer.driver_id, 'offer_accepted', jsonb_build_object(
    'ride_id', v_ride.id, 'offer_id', p_offer_id, 'price_cents', v_offer.price_cents));
  perform private.notify('rider:' || v_ride.passenger_id, 'ride_assigned', jsonb_build_object(
    'ride_id', v_ride.id, 'offer_id', p_offer_id, 'driver_id', v_offer.driver_id, 'vehicle_id', v_veh.id));
  return v_ride.id;
end $function$;

create or replace function public.make_offer(p_ride_id uuid, p_price_cents integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_cfg public.app_config;
  v_ride public.rides;
  v_veh public.vehicles;
  v_min integer;
  v_id uuid;
  v_other record;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_uid is null or not exists (select 1 from public.drivers d where d.profile_id = v_uid and d.status = 'approved') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('offer:' || v_uid, 0)); -- dos ofertas simultáneas del mismo conductor no dejan dos activas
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
  -- Una sola oferta viva por conductor: retira las de otros pedidos. skip locked (como accept_offer) evita esperar filas de otro viaje: sin deadlock.
  for v_other in
    with u as (update public.ride_offers set status = 'withdrawn'
               where id in (select o.id from public.ride_offers o where o.driver_id = v_uid and o.status = 'active'
                            and o.ride_id <> p_ride_id for update skip locked)
               returning ride_id, id)
    select u.ride_id, u.id, r.passenger_id from u join public.rides r on r.id = u.ride_id
  loop
    perform private.notify('rider:' || v_other.passenger_id, 'offer_withdrawn',
      jsonb_build_object('ride_id', v_other.ride_id, 'offer_id', v_other.id, 'driver_id', v_uid));
  end loop;
  insert into public.ride_offers (ride_id, driver_id, price_cents, expires_at)
  values (p_ride_id, v_uid, p_price_cents, least(now() + make_interval(secs => v_cfg.offer_ttl_s), v_ride.expires_at))
  returning id into v_id;

  perform private.notify('rider:' || v_ride.passenger_id, 'offer_made', jsonb_build_object(
    'ride_id', p_ride_id, 'offer_id', v_id, 'driver_id', v_uid, 'price_cents', p_price_cents,
    'expires_at', least(now() + make_interval(secs => v_cfg.offer_ttl_s), v_ride.expires_at)));
  return v_id;
end $function$;

create or replace function public.create_ride(p_origin_lng double precision, p_origin_lat double precision, p_dest_lng double precision, p_dest_lat double precision, p_origin_text text, p_dest_text text, p_offered_fare_cents integer, p_passenger_count smallint DEFAULT 1, p_comment text DEFAULT NULL::text, p_service_kind vehicle_kind DEFAULT 'taxi'::vehicle_kind)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_cfg public.app_config;
  v_id uuid;
  v_near record;
  v_origin extensions.geography;
  v_dest extensions.geography;
  v_zone public.fare_zone;
  v_min integer;
  v_max_pax smallint;
  v_dist double precision;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_uid is null or not exists (select 1 from public.profiles p where p.id = v_uid and p.deleted_at is null for share) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from private.contact_phones where profile_id = v_uid) then
    raise exception 'phone_required' using errcode = 'P0001';
  end if;
  if p_origin_lng is null or p_origin_lat is null or p_dest_lng is null or p_dest_lat is null
     or p_origin_lng not between -180 and 180 or p_dest_lng not between -180 and 180
     or p_origin_lat not between -90 and 90 or p_dest_lat not between -90 and 90 then
    raise exception 'invalid_coordinates' using errcode = 'P0001';
  end if;
  if p_service_kind is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  v_dist := extensions.st_distance(
       extensions.st_setsrid(extensions.st_makepoint(p_origin_lng, p_origin_lat), 4326)::extensions.geography,
       extensions.st_setsrid(extensions.st_makepoint(p_dest_lng, p_dest_lat), 4326)::extensions.geography);
  if v_dist < 100 or v_dist > 150000 then
    raise exception 'invalid_route' using errcode = 'P0001'; -- a menos de 100 m, o más de 150 km en línea recta (tope de quote_fare)
  end if;
  select sk.max_passengers into v_max_pax from public.service_kinds sk where sk.kind = p_service_kind;
  if v_max_pax is null then
    raise exception 'config_missing' using errcode = 'P0001';
  end if;
  if p_passenger_count is null or p_passenger_count not between 1 and 8 or p_passenger_count > v_max_pax then
    raise exception 'invalid_passenger_count' using errcode = 'P0001';
  end if;

  v_origin := extensions.st_setsrid(extensions.st_makepoint(p_origin_lng, p_origin_lat), 4326)::extensions.geography;
  v_dest := extensions.st_setsrid(extensions.st_makepoint(p_dest_lng, p_dest_lat), 4326)::extensions.geography;
  v_zone := private.fare_zone_for(v_origin, v_dest); -- la zona la decide el servidor, nunca el cliente
  select fr.min_fare_cents into v_min from public.fare_rates fr where fr.kind = p_service_kind and fr.zone = v_zone;
  if v_min is null then
    raise exception 'config_missing' using errcode = 'P0001';
  end if;
  if p_offered_fare_cents is null or p_offered_fare_cents < v_min then
    raise exception 'fare_below_minimum' using errcode = 'P0001';
  end if;
  select * into v_cfg from public.app_config;

  -- Un pedido propio vencido no debe bloquear el nuevo aunque el cron no haya corrido (ride primero, ofertas después).
  update public.rides set status = 'expired' where passenger_id = v_uid and status = 'requested' and expires_at <= now();
  update public.ride_offers set status = 'expired' where status = 'active'
    and ride_id in (select r.id from public.rides r where r.passenger_id = v_uid and r.status = 'expired');

  if (select count(*) from public.rides r where r.passenger_id = v_uid and r.status <> 'cancelled_driver' and r.created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.rides r where r.passenger_id = v_uid and r.created_at > now() - interval '10 minutes') >= 15 then
    raise exception 'rate_limited' using errcode = 'P0001'; -- tope absoluto, incluidos los cancelled_driver
  end if;

  begin
    insert into public.rides (passenger_id, origin, destination, origin_text, destination_text, offered_fare_cents,
                              passenger_count, comment, expires_at, service_kind, fare_zone)
    values (v_uid, v_origin, v_dest, p_origin_text, p_dest_text, p_offered_fare_cents, p_passenger_count, p_comment,
            now() + make_interval(secs => v_cfg.ride_ttl_s), p_service_kind, v_zone)
    returning id into v_id;
  exception
    when unique_violation then -- único índice único (aparte de la PK uuid): rides_one_open_per_passenger
      raise exception 'passenger_has_open_ride' using errcode = 'P0001';
    when check_violation then -- longitudes de texto
      raise exception 'invalid_input' using errcode = 'P0001';
  end;

  for v_near in select * from private.nearby_driver_ids(v_id) loop
    perform private.notify('driver:' || v_near.driver_id, 'ride_requested', jsonb_build_object(
      'ride_id', v_id, 'origin_text', p_origin_text, 'destination_text', p_dest_text,
      'offered_fare_cents', p_offered_fare_cents, 'distance_m', round(v_near.distance_m::numeric),
      'service_kind', p_service_kind, 'fare_zone', v_zone));
  end loop;
  return v_id;
end $function$;

create or replace function public.upsert_driver_location(p_lng double precision, p_lat double precision, p_heading real DEFAULT NULL::real, p_speed real DEFAULT NULL::real, p_is_online boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_loc extensions.geography;
  v_prev public.driver_locations;
  v_status public.ride_status;
  v_ride uuid;
  v_veh public.vehicles;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_uid is null or not exists (select 1 from public.drivers d where d.profile_id = v_uid and d.status = 'approved' for share) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_lng is null or p_lat is null or p_lng not between -180 and 180 or p_lat not between -90 and 90
     or p_is_online is null then
    raise exception 'invalid_coordinates' using errcode = 'P0001';
  end if;
  -- not between también rechaza NaN e Infinity.
  if (p_heading is not null and p_heading not between 0 and 360) or (p_speed is not null and p_speed not between 0 and 100) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  select r.id, r.status into v_ride, v_status from public.rides r
  where r.driver_id = v_uid and r.status in ('assigned', 'driver_arrived', 'in_progress');
  if v_ride is not null and not p_is_online then
    raise exception 'driver_busy' using errcode = 'P0001';
  end if;
  select * into v_prev from public.driver_locations where driver_id = v_uid for update;
  if p_is_online and v_ride is null and (v_prev.driver_id is null or not v_prev.is_online) then
    select * into v_veh from private.active_vehicle(v_uid);
    if v_veh.id is null then
      raise exception 'driver_has_no_vehicle' using errcode = 'P0001';
    end if;
    if not private.vehicle_docs_valid(v_veh.soat_expires_at, v_veh.inspection_expires_at) then
      raise exception 'documents_expired' using errcode = 'P0001';
    end if;
  end if;

  v_loc := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  if v_prev.driver_id is not null then
    if not p_is_online or v_prev.updated_at > now() - interval '5 seconds' then
      if v_prev.is_online is distinct from p_is_online then
        update public.driver_locations set is_online = p_is_online where driver_id = v_uid;
      end if;
      return;
    end if;
    -- Ancla de más de 5 min y sin viaje: se acepta y se reancla (un teléfono apagado no debe quedar invisible). No impide saltar entre
    -- ciudades: solo lo acota a un salto cada 5 min. Con viaje activo la regla se mantiene para no falsear la ruta.
    if extensions.st_distance(v_prev.location, v_loc) / extract(epoch from now() - v_prev.updated_at) * 3.6 > 120
       and not (v_ride is null and v_prev.updated_at < now() - interval '5 minutes') then
      raise exception 'implausible_location' using errcode = 'P0001';
    end if;
  end if;

  insert into public.driver_locations (driver_id, location, heading, speed, is_online, updated_at)
  values (v_uid, v_loc, p_heading, p_speed, p_is_online, now())
  on conflict (driver_id) do update
    set location = excluded.location, heading = excluded.heading, speed = excluded.speed,
        is_online = excluded.is_online, updated_at = excluded.updated_at;

  if v_ride is not null then
    perform private.notify('trip:' || v_ride, 'pos', jsonb_build_object(
      'lng', p_lng, 'lat', p_lat, 'heading', p_heading, 'at', now()));
    if v_status = 'in_progress' then
      insert into public.ride_track_points (ride_id, recorded_at, location) values (v_ride, now(), v_loc)
      on conflict do nothing;
    end if;
  end if;
end $function$;

create or replace function public.register_push_token(p_token text, p_platform text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles pd where pd.id = v_uid and pd.deleted_at is not null) then raise exception 'not_allowed' using errcode = '42501'; end if; -- cuenta eliminada
  if p_token is null or char_length(p_token) not between 20 and 4096 or p_token ~ '\s' or p_platform is distinct from 'android' then -- iOS aún sin APNs
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if exists (select 1 from private.push_tokens where token = p_token and user_id = v_uid and updated_at > clock_timestamp() - interval '1 hour') then return; end if; -- sin escritura: evita bloat si el cliente reincide
  insert into private.push_tokens (token, user_id, platform) values (p_token, v_uid, p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = clock_timestamp();
  delete from private.push_tokens where user_id = v_uid
    and token not in (select t.token from private.push_tokens t where t.user_id = v_uid order by t.updated_at desc limit 5);
end $function$;

create or replace function private.notify(p_topic text, p_event text, p_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_kind text; -- vyro.skip_push (set_config local) = solo broadcast, sin FCM
begin
  if p_topic ~ '^(driver|rider):[0-9a-f-]{36}$' then
    v_kind := case
      when p_topic like 'driver:%' and p_event in ('ride_requested', 'offer_accepted', 'ride_cancelled', 'driver_approved', 'driver_rejected') then p_event
      when p_topic like 'rider:%' and p_event = 'offer_made' then 'offer_received'
      when p_topic like 'rider:%' and p_event in ('ride_assigned', 'driver_arrived', 'ride_cancelled') then p_event
    end;
    if v_kind is not null and current_setting('vyro.skip_push', true) is distinct from '1' then
      begin
        insert into private.push_outbox (user_id, kind, payload)
        select t.user_id, v_kind, p_payload
        from (select distinct user_id from private.push_tokens where user_id = split_part(p_topic, ':', 2)::uuid) t;
      exception when others then
        raise warning 'push enqueue % % failed: %', p_topic, p_event, sqlerrm;
      end;
    end if;
  end if;

  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return;
  end if;
  begin
    perform realtime.send(p_payload, p_event, p_topic, true);
  exception when others then
    raise warning 'notify % % failed: %', p_topic, p_event, sqlerrm;
  end;
end $function$;

create or replace function public.raise_ride_fare(p_ride_id uuid, p_fare_cents integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides;
  v_cfg public.app_config;
  v_near record;
  v_hot uuid[];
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
  with u as (update public.ride_offers set status = 'expired' where ride_id = p_ride_id and status = 'active' returning driver_id)
  select array_agg(driver_id) into v_hot from u;

  -- Broadcast a todos; push FCM solo a quienes tenían oferta viva (interesados, quizá en segundo plano): evita hasta 10 subidas x 25 conductores.
  for v_near in select * from private.nearby_driver_ids(p_ride_id) loop
    perform set_config('vyro.skip_push', case when v_near.driver_id = any (coalesce(v_hot, '{}')) then '' else '1' end, true);
    perform private.notify('driver:' || v_near.driver_id, 'ride_requested', jsonb_build_object(
      'ride_id', p_ride_id, 'origin_text', v_ride.origin_text, 'destination_text', v_ride.destination_text,
      'offered_fare_cents', p_fare_cents, 'distance_m', round(v_near.distance_m::numeric),
      'service_kind', v_ride.service_kind, 'fare_zone', v_ride.fare_zone));
  end loop;
  perform set_config('vyro.skip_push', '', true);
  perform private.notify('rider:' || v_uid, 'fare_raised', jsonb_build_object('ride_id', p_ride_id, 'offered_fare_cents', p_fare_cents));
end $function$;

create or replace function public.trigger_sos(p_lng double precision, p_lat double precision, p_client_event_id uuid, p_ride_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_ride uuid;
  v_loc extensions.geography;
  v_lt text := current_setting('lock_timeout');
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_uid is null or not exists (select 1 from public.profiles p where p.id = v_uid and p.deleted_at is null) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_client_event_id is null or (p_lng is null) <> (p_lat is null)
     or p_lng not between -180 and 180 or p_lat not between -90 and 90 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sos:' || v_uid, 0)); -- serializa reintentos y el rate limit por usuario
  select s.id into v_id from public.sos_events s where s.user_id = v_uid and s.client_event_id = p_client_event_id;
  if found then return v_id; end if; -- reintento: mismo id, sin duplicar ni volver a notificar

  if (select count(*) from public.sos_events s where s.user_id = v_uid and s.created_at > now() - interval '10 minutes') >= 5 then
    select s.id into v_id from public.sos_events s where s.user_id = v_uid order by s.created_at desc, s.id desc limit 1;
    return v_id;
  end if;

  select r.id into v_ride from public.rides r
  where v_uid in (r.passenger_id, r.driver_id)
    and (r.id = p_ride_id or (p_ride_id is null and r.status in ('assigned', 'driver_arrived', 'in_progress')))
  order by (r.id = p_ride_id) desc nulls last limit 1;
  if p_lng is not null then
    v_loc := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  end if;

  insert into public.sos_events (ride_id, user_id, location, client_event_id) values (v_ride, v_uid, v_loc, p_client_event_id)
  returning id into v_id;

  -- Push a cada admin con token. El payload solo lleva ids (pasa por servidores de Google). Un fallo aquí nunca rompe el SOS.
  begin
    perform set_config('lock_timeout', '1000', true); -- el insert toma KEY SHARE sobre el perfil del admin: no esperar más de 1 s (el SOS ya está guardado)
    insert into private.push_outbox (user_id, kind, payload)
    select u.id, 'sos', jsonb_build_object('event_id', v_id, 'ride_id', v_ride)
    from auth.users u
    where u.raw_app_meta_data ->> 'role' = 'admin' and exists (select 1 from private.push_tokens t where t.user_id = u.id);
  exception when others then
    raise warning 'sos push enqueue failed: %', sqlerrm;
  end;
  perform set_config('lock_timeout', v_lt, true);
  perform private.notify('admin:sos', 'sos', jsonb_build_object(
    'event_id', v_id, 'user_id', v_uid, 'ride_id', v_ride, 'lat', p_lat, 'lng', p_lng));
  return v_id;
end $function$;

create or replace function public.expire_stale()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ride record;
  v_rides int := 0;
  v_offers int;
  v_drivers int;
  v_closed int := 0;
  v_payload jsonb;
begin
  for v_ride in
    with u as (
      update public.rides set status = 'expired'
      where id in (select r.id from public.rides r where r.status = 'requested' and r.expires_at <= now() for update skip locked)
      returning id, passenger_id)
    select * from u
  loop
    v_rides := v_rides + 1;
    perform private.notify('rider:' || v_ride.passenger_id, 'ride_expired', jsonb_build_object('ride_id', v_ride.id));
  end loop;

  -- Viajes en curso abandonados (conductor sin batería, app borrada): bloquean al pasajero para siempre. Se cierran como cancelación del
  -- conductor (los CHECK de rides lo permiten: conserva driver_id/accepted_offer_id) y NO como completed, para no sumar ganancias.
  for v_ride in
    with u as (
      update public.rides set status = 'cancelled_driver', cancelled_at = now(), cancel_reason = 'auto_closed' -- código fijo: la app lo traduce
      -- no key update con for update chocaba con upsert_driver_location por la FK de ride_track_points
      where id in (select r.id from public.rides r where r.status = 'in_progress' and r.started_at < now() - interval '12 hours' for no key update skip locked)
      returning id, passenger_id, driver_id, status, cancel_reason)
    select * from u
  loop
    v_closed := v_closed + 1;
    v_payload := jsonb_build_object('ride_id', v_ride.id, 'status', v_ride.status, 'reason', v_ride.cancel_reason);
    perform private.notify('rider:' || v_ride.passenger_id, 'ride_cancelled', v_payload);
    perform private.notify('driver:' || v_ride.driver_id, 'ride_cancelled', v_payload);
    perform private.notify('trip:' || v_ride.id, 'ride_cancelled', v_payload);
  end loop;

  update public.ride_offers set status = 'expired'
  where id in (select o.id from public.ride_offers o where o.status = 'active' and o.expires_at <= now() for update skip locked);
  get diagnostics v_offers = row_count;

  update public.driver_locations set is_online = false where is_online and updated_at < now() - interval '2 minutes';
  get diagnostics v_drivers = row_count;
  return jsonb_build_object('rides_expired', v_rides, 'offers_expired', v_offers, 'drivers_offline', v_drivers, 'rides_closed', v_closed);
end $function$;

-- Retirar oferta (solo el dueño). Orden de locks ride -> ofertas, como make_offer/accept_offer/cancel_ride.
create function public.withdraw_offer(p_offer_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_ride_id uuid;
  v_offer public.ride_offers;
  v_passenger uuid;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select o.ride_id into v_ride_id from public.ride_offers o where o.id = p_offer_id and o.driver_id = v_uid;
  if not found then raise exception 'offer_not_found' using errcode = 'P0001'; end if; -- ajena o inexistente: no se distingue
  select r.passenger_id into v_passenger from public.rides r where r.id = v_ride_id for update; -- lock 1: ride
  select * into v_offer from public.ride_offers where id = p_offer_id for update; -- lock 2: oferta
  if v_offer.status = 'accepted' then raise exception 'offer_accepted' using errcode = 'P0001'; end if; -- el viaje ya fue asignado
  if v_offer.status <> 'active' then return; end if; -- idempotente
  update public.ride_offers set status = 'withdrawn' where id = p_offer_id;
  perform private.notify('rider:' || v_passenger, 'offer_withdrawn',
    jsonb_build_object('ride_id', v_ride_id, 'offer_id', p_offer_id, 'driver_id', v_uid));
end $$;
revoke all on function public.withdraw_offer(uuid) from public, anon;
grant execute on function public.withdraw_offer(uuid) to authenticated;

-- Cierre manual de un viaje atascado por un admin (auditado). Termina como cancelled_driver, nunca completed (no suma a ganancias).
create function public.admin_close_ride(p_ride_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_ride public.rides;
  v_reason text := btrim(p_reason);
  v_payload jsonb;
begin
  perform private.require_admin();
  if v_reason is null or char_length(v_reason) < 10 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if char_length(v_reason) > 500 then raise exception 'invalid_input' using errcode = 'P0001'; end if;
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then raise exception 'ride_not_found' using errcode = 'P0001'; end if;
  if v_ride.status not in ('assigned', 'driver_arrived', 'in_progress') then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  update public.rides set status = 'cancelled_driver', cancelled_at = now(), cancel_reason = 'admin_closed' where id = p_ride_id; -- el texto libre solo va a admin_audit
  insert into private.admin_audit (admin_id, action, target, detail)
  values (auth.uid(), 'ride_closed', p_ride_id, jsonb_build_object('reason', v_reason, 'from_status', v_ride.status));
  v_payload := jsonb_build_object('ride_id', p_ride_id, 'status', 'cancelled_driver', 'reason', 'admin_closed');
  perform private.notify('rider:' || v_ride.passenger_id, 'ride_cancelled', v_payload);
  perform private.notify('driver:' || v_ride.driver_id, 'ride_cancelled', v_payload);
  perform private.notify('trip:' || p_ride_id, 'ride_cancelled', v_payload);
end $$;
revoke all on function public.admin_close_ride(uuid, text) from public, anon;
grant execute on function public.admin_close_ride(uuid, text) to authenticated;

-- get_ride_offers: solo ofertas de conductores en línea con ubicación fresca.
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

-- push_claim: un aviso 'sos' va primero, vale 30 min, hasta 30 intentos y su reclamo dura 45 s (> timeout HTTP de 30 s; con el cron de 60 s, un intento por minuto); el resto sigue en 2 min / 5 intentos.
create or replace function public.push_claim(p_limit integer default 50)
returns table (id bigint, kind text, payload jsonb, tokens text[], sent_tokens text[])
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.push_outbox where created_at < now() - interval '1 day';
  return query
  with c as (
    update private.push_outbox o set claimed_at = now(), attempts = o.attempts + 1
    where o.id in (select x.id from private.push_outbox x
                   where x.sent_at is null
                     and x.attempts < case when x.kind = 'sos' then 30 else 5 end
                     and x.created_at > now() - case when x.kind = 'sos' then interval '30 minutes' else interval '2 minutes' end
                     and (x.claimed_at is null or x.claimed_at < now() - case when x.kind = 'sos' then interval '45 seconds' else interval '1 minute' end)
                   order by (x.kind = 'sos') desc, x.id limit least(greatest(p_limit, 1), 200) for update skip locked)
    returning o.id, o.user_id, o.kind, o.payload, o.sent_tokens
  ), t as (
    select c.id, c.kind, c.payload, c.sent_tokens, array(select pt.token from private.push_tokens pt where pt.user_id = c.user_id) as tokens from c
  ), skipped as (
    update private.push_outbox o set sent_at = now() from t where o.id = t.id and cardinality(t.tokens) = 0 returning o.id
  )
  select t.id, t.kind, t.payload, t.tokens, t.sent_tokens from t where cardinality(t.tokens) > 0;
end $$;

-- Reintento de SOS: solo llama a la Edge Function si hay un SOS pendiente (sin filas no hay tráfico). Sin config no hace nada.
create function private.push_kick_sos() returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from private.push_outbox o where o.kind = 'sos' and o.sent_at is null and o.attempts < 30
                 and o.created_at > now() - interval '30 minutes' and (o.claimed_at is null or o.claimed_at < now() - interval '45 seconds')) then
    return;
  end if;
  select value into v_url from private.push_config where key = 'url';
  select value into v_secret from private.push_config where key = 'secret';
  if v_url is not null and v_secret is not null then
    perform net.http_post(url := v_url, body := '{}'::jsonb, timeout_milliseconds := 30000,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret));
  end if;
end $$;
revoke all on function private.push_kick_sos() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('vyro-push-sos', '* * * * *', 'select private.push_kick_sos()');
  else
    raise notice 'pg_cron no disponible: los SOS fallidos solo se reintentan con el siguiente evento';
  end if;
end $$;
