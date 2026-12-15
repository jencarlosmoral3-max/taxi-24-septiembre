-- Retención de ride_track_points (30 días, por lotes en expire_stale) y SOS: el límite de 5 en 10 min solo aplica si el último sigue abierto.

create index if not exists ride_track_points_recorded_at_idx on public.ride_track_points (recorded_at);

create or replace function public.trigger_sos(p_lng double precision, p_lat double precision, p_client_event_id uuid, p_ride_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_open boolean;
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

  -- Límite: 5 en 10 min solo si el último SOS sigue abierto (si un admin ya lo atendió, el nuevo es real y se crea); tope duro de 20 por hora, también solo con el último abierto (cada SOS nuevo exige que un admin cierre el anterior).
  select s.id, s.handled_at is null into v_id, v_open from public.sos_events s where s.user_id = v_uid order by s.created_at desc, s.id desc limit 1;
  if found and v_open and (
       (select count(*) from public.sos_events s where s.user_id = v_uid and s.created_at > now() - interval '10 minutes') >= 5
    or (select count(*) from public.sos_events s where s.user_id = v_uid and s.created_at > now() - interval '1 hour') >= 20) then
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
  v_points int;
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

  -- Retención del rastro GPS: 30 días (ubicación personal; ningún cliente lo lee). Por lotes para no bloquear. Para cambiar el plazo: el interval de abajo.
  delete from public.ride_track_points where ctid in (
    select t.ctid from public.ride_track_points t where t.recorded_at < now() - interval '30 days' limit 5000);
  get diagnostics v_points = row_count;
  return jsonb_build_object('rides_expired', v_rides, 'offers_expired', v_offers, 'drivers_offline', v_drivers, 'rides_closed', v_closed, 'track_points_purged', v_points);
end $function$;
