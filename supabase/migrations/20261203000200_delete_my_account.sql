-- Eliminación de cuenta (requisito de Google Play): public.delete_my_account().
--
-- Decisión: ANONIMIZAR, no borrar auth.users. rides, ratings, sos_events, ride_offers, vehicles y driver_documents referencian
-- public.profiles / public.drivers con ON DELETE RESTRICT, y profiles referencia auth.users con RESTRICT (init_schema): borrar la
-- fila de auth.users perdería el historial de viajes que el sindicato conserva por seguridad y auditoría. Entonces:
--   * profiles: se nulifican full_name, avatar_path, push_token y se marca deleted_at (la fila y su id se conservan).
--   * auth.users: se vacían email/teléfono/metadata, se borran identidades (Google), sesiones y flujos OAuth pendientes, y se bloquea
--     el acceso con banned_until a 100 años (GoTrue no lee 'infinity'). Como la identidad se borra, volver a entrar con la misma
--     cuenta de Google crea un usuario NUEVO.
--   * Se borran tokens push, contacto de confianza, teléfono de contacto y la ubicación del conductor; se anulan los comentarios que
--     el usuario escribió (rides.comment como pasajero, ratings.comment como calificador).
--   * Conductor: pasa a 'suspended' (nunca recibe viajes), offline, sin ofertas activas; se borran CI/licencia/n.º de socio, el
--     nombre del propietario del vehículo y las filas de driver_documents.
-- Se conservan viajes (origen/destino, ruta), calificaciones y SOS, sin vínculo con un nombre.
-- Archivos de driver-docs: SQL no puede borrarlos (borrar filas de storage.objects deja el archivo huérfano), así que la función
-- DEVUELVE las rutas y la Edge Function delete-account las borra con la API de Storage. Las rutas quedan además en
-- private.admin_audit (detail.storage_paths) para reintentar a mano si Storage falla.
-- Tras eliminar, la cuenta queda inerte aunque conserve un JWT vigente (≤1 h): las RPC de escritura rechazan deleted_at y las
-- políticas de profiles/Storage también. admin_audit.admin_id queda NULL: no fue un admin.
-- Pendiente conocido: la placa del vehículo sigue ocupada (unique) por el conductor eliminado.

create function public.delete_my_account() returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_paths text[];
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;

  -- Bloquea al usuario: create_ride / upsert_driver_location toman `for share` sobre estas filas.
  perform 1 from public.profiles where id = v_uid for update;
  perform 1 from public.drivers where profile_id = v_uid for update;
  -- Primero se retiran las ofertas vivas del conductor: una accept_offer concurrente espera aquí y, al fallar su oferta, no crea
  -- un viaje nuevo que el chequeo siguiente no vería.
  update public.ride_offers set status = 'withdrawn' where driver_id = v_uid and status = 'active';
  if exists (
    select 1 from public.rides r
    where (r.passenger_id = v_uid or r.driver_id = v_uid)
      and r.status in ('requested', 'assigned', 'driver_arrived', 'in_progress')
  ) then
    raise exception 'active_ride' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(o.name order by o.name), '{}') into v_paths from storage.objects o
  where o.bucket_id = 'driver-docs' and (storage.foldername(o.name))[1] = v_uid::text;

  if exists (select 1 from public.drivers where profile_id = v_uid) then
    update public.drivers set status = 'suspended', approved_at = null, rejected_reason = 'account_deleted',
      ci_number = null, license_number = null, union_member_number = null where profile_id = v_uid;
    update public.vehicles set owner_name = null where driver_id = v_uid;
    delete from public.driver_locations where driver_id = v_uid;
    delete from public.driver_documents where driver_id = v_uid;
  end if;

  delete from private.push_tokens where user_id = v_uid;
  delete from private.push_outbox where user_id = v_uid;
  delete from private.trusted_contacts where user_id = v_uid;
  delete from private.contact_phones where profile_id = v_uid;
  update public.rides set comment = null where passenger_id = v_uid and comment is not null;
  update public.ratings set comment = null where rater_id = v_uid and comment is not null;
  update public.profiles set full_name = null, avatar_path = null, push_token = null, deleted_at = now() where id = v_uid;

  delete from auth.identities where user_id = v_uid;
  delete from auth.sessions where user_id = v_uid; -- los refresh tokens caen en cascada
  delete from auth.flow_state where user_id = v_uid;
  update auth.users set email = null, phone = null, email_change = '', phone_change = '', raw_user_meta_data = '{}'::jsonb,
    banned_until = now() + interval '100 years' where id = v_uid;

  insert into private.admin_audit (admin_id, action, target, detail)
  values (null, 'account_deleted', v_uid, jsonb_build_object('storage_paths', v_paths));
  return v_paths;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Cuenta eliminada: sin autoedición del perfil ni subida de documentos con un JWT que aún no venció ------------------------------
alter policy profiles_update on public.profiles
  using (id = (select auth.uid()) and deleted_at is null) with check (id = (select auth.uid()) and deleted_at is null);

create or replace function private.can_upload_driver_doc() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and not private.is_anon()
    and not exists (select 1 from public.drivers d where d.profile_id = (select auth.uid()) and d.status in ('approved', 'suspended'))
    and not exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.deleted_at is not null)
$$;

-- create_ride: igual que la vigente salvo `for share` sobre el perfil (frente a delete_my_account, que lo bloquea for update).
create or replace function public.create_ride(
  p_origin_lng double precision, p_origin_lat double precision,
  p_dest_lng double precision, p_dest_lat double precision,
  p_origin_text text, p_dest_text text,
  p_offered_fare_cents integer, p_passenger_count smallint default 1, p_comment text default null,
  p_service_kind public.vehicle_kind default 'taxi')
returns uuid language plpgsql security definer set search_path = '' as $$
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
  if extensions.st_distance(
       extensions.st_setsrid(extensions.st_makepoint(p_origin_lng, p_origin_lat), 4326)::extensions.geography,
       extensions.st_setsrid(extensions.st_makepoint(p_dest_lng, p_dest_lat), 4326)::extensions.geography) < 100 then
    raise exception 'invalid_route' using errcode = 'P0001'; -- origen y destino a menos de 100 m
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

  if (select count(*) from public.rides r where r.passenger_id = v_uid and r.created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'rate_limited' using errcode = 'P0001';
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
end $$;

-- upsert_driver_location: igual que la vigente salvo `for share` sobre la fila del conductor.
create or replace function public.upsert_driver_location(
  p_lng double precision, p_lat double precision, p_heading real default null, p_speed real default null,
  p_is_online boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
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
    if extensions.st_distance(v_prev.location, v_loc) / extract(epoch from now() - v_prev.updated_at) * 3.6 > 120 then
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
end $$;

-- rate_ride: igual que la vigente salvo el rechazo de cuentas eliminadas.
create or replace function public.rate_ride(p_ride_id uuid, p_stars smallint, p_comment text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides;
  v_ratee uuid;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if; -- guarda inyectada por anon_demo_guard
  select * into v_ride from public.rides where id = p_ride_id;
  if not found then raise exception 'ride_not_found' using errcode = 'P0001'; end if;
  if v_uid is null or (v_uid is distinct from v_ride.passenger_id and v_uid is distinct from v_ride.driver_id) then -- ojo: driver_id puede ser null
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles pd where pd.id = v_uid and pd.deleted_at is not null) then raise exception 'not_allowed' using errcode = '42501'; end if; -- cuenta eliminada
  if v_ride.status <> 'completed' then raise exception 'ride_not_completed' using errcode = 'P0001'; end if;
  if p_stars is null or p_stars not between 1 and 5 or char_length(p_comment) > 280 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if now() > v_ride.completed_at + interval '7 days' then
    raise exception 'rating_window_closed' using errcode = 'P0001';
  end if;

  v_ratee := case when v_uid = v_ride.passenger_id then v_ride.driver_id else v_ride.passenger_id end;
  perform 1 from public.profiles where id = v_ratee for update;
  begin
    insert into public.ratings (ride_id, rater_id, ratee_id, stars, comment) values (p_ride_id, v_uid, v_ratee, p_stars, p_comment);
  exception when unique_violation then
    raise exception 'already_rated' using errcode = 'P0001';
  end;
  update public.profiles p set (rating_avg, rating_count) =
    (select round(avg(stars), 2), count(*) from public.ratings where ratee_id = v_ratee)
  where p.id = v_ratee;
end $$;

-- admin_set_driver_status: igual que la vigente salvo que no se puede aprobar una cuenta eliminada.
create or replace function public.admin_set_driver_status(p_driver_id uuid, p_status public.driver_status) returns void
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
  if p_status = 'approved' and exists (select 1 from public.profiles pd where pd.id = p_driver_id and pd.deleted_at is not null) then
    raise exception 'account_deleted' using errcode = 'P0001';
  end if;
  update public.drivers set status = p_status where profile_id = p_driver_id;
  if p_status = 'suspended' then
    update public.driver_locations set is_online = false where driver_id = p_driver_id; -- deja de recibir pedidos al instante
  end if;
  insert into private.admin_audit (admin_id, action, target, detail)
  values (auth.uid(), 'driver_' || p_status::text, p_driver_id, jsonb_build_object('from', v_old));
end $$;

-- register_push_token: igual que la vigente salvo el rechazo de cuentas eliminadas.
create or replace function public.register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles pd where pd.id = v_uid and pd.deleted_at is not null) then raise exception 'not_allowed' using errcode = '42501'; end if; -- cuenta eliminada
  if p_token is null or char_length(p_token) not between 20 and 4096 or p_token ~ '\s' or p_platform is distinct from 'android' then -- iOS aún sin APNs
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  insert into private.push_tokens (token, user_id, platform) values (p_token, v_uid, p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = clock_timestamp();
  delete from private.push_tokens where user_id = v_uid
    and token not in (select t.token from private.push_tokens t where t.user_id = v_uid order by t.updated_at desc limit 5);
end $$;

-- submit_driver_application: igual que la de 20261203000100 (fechas propuestas) salvo el rechazo de cuentas eliminadas.
create or replace function public.submit_driver_application(p jsonb) returns void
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

  -- Fechas propuestas (opcionales, 'AAAA-MM-DD'): el sindicato las confirma o corrige al revisar (admin_set_vehicle_docs).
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
  -- rechazado), la fecha real confirmada ya no corresponde a lo que se sube: se anula y el sindicato la confirma de nuevo.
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
