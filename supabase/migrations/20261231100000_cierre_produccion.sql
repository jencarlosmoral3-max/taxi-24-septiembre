-- Cierre de producción:
--  * trigger_sos encola el push admin por admin (uno bloqueado o con fallo no deja sin aviso a los demás).
--  * expire_stale cierra también viajes assigned/driver_arrived abandonados y borra posiciones de conductores offline de más de 30 días.
--  * admin_set_contact_phone: el sindicato corrige el celular (un conductor aprobado no puede: phone_locked).
--  * El nombre de un conductor (pendiente, aprobado o suspendido) queda fijo para la autoedición por la API (name_locked).
--  * set_my_phone: el conductor suspendido tampoco cambia su celular (phone_locked).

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
  v_admin uuid;
  v_t0 timestamptz;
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

  -- Push a cada admin con token, uno por uno: el bloqueo o fallo de uno no deja sin aviso a los demás. El payload solo lleva ids
  -- (pasa por servidores de Google). Un fallo aquí nunca rompe el SOS.
  begin
    perform set_config('lock_timeout', '1000', true);
    v_t0 := clock_timestamp();
    for v_admin in
      select u.id from auth.users u
      where u.raw_app_meta_data ->> 'role' = 'admin' and exists (select 1 from private.push_tokens t where t.user_id = u.id)
    loop
      begin
        -- El insert toma KEY SHARE sobre el perfil del admin. Espera hasta 1 s; pasados 2 s en total, 50 ms por admin (acota la suma).
        perform set_config('lock_timeout', case when clock_timestamp() - v_t0 < interval '2 seconds' then '1000' else '50' end, true);
        insert into private.push_outbox (user_id, kind, payload)
        values (v_admin, 'sos', jsonb_build_object('event_id', v_id, 'ride_id', v_ride));
      exception when others then
        raise warning 'sos push enqueue failed: %', sqlerrm;
      end;
    end loop;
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
  v_locations int;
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

  -- Viajes abandonados (conductor sin batería, app borrada): bloquean a las dos partes. Se cierran como cancelación del
  -- conductor (los CHECK de rides lo permiten: conserva driver_id/accepted_offer_id) y NO como completed, para no sumar ganancias.
  -- in_progress: a las 12 h de iniciado. assigned/driver_arrived: a las 2 h de aceptado sin latido del conductor en 30 min (salvo con
  -- un SOS del viaje sin atender o atendido hace menos de 2 h: cerrarlo corta el contacto y el enlace compartido), o a las 12 h en cualquier caso.
  for v_ride in
    with u as (
      update public.rides set status = 'cancelled_driver', cancelled_at = now(), cancel_reason = 'auto_closed' -- código fijo: la app lo traduce
      -- no key update con for update chocaba con upsert_driver_location por la FK de ride_track_points
      where id in (
        select r.id from public.rides r
        where (r.status = 'in_progress' and r.started_at < now() - interval '12 hours')
           or (r.status in ('assigned', 'driver_arrived')
               and (r.assigned_at < now() - interval '12 hours'
                    or (r.assigned_at < now() - interval '2 hours'
                        and not exists (select 1 from public.driver_locations dl
                                        where dl.driver_id = r.driver_id and dl.updated_at > now() - interval '30 minutes')
                        and not exists (select 1 from public.sos_events s where s.ride_id = r.id and (s.handled_at is null or s.handled_at > now() - interval '2 hours')))))
        for no key update skip locked)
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

  -- Última posición de un conductor offline: mismo plazo de 30 días. El siguiente upsert_driver_location la vuelve a crear.
  delete from public.driver_locations where driver_id in (
    select d.driver_id from public.driver_locations d
    where not d.is_online and d.updated_at < now() - interval '30 days' limit 5000 for update skip locked);
  get diagnostics v_locations = row_count;
  return jsonb_build_object('rides_expired', v_rides, 'offers_expired', v_offers, 'drivers_offline', v_drivers, 'rides_closed', v_closed,
    'track_points_purged', v_points, 'locations_purged', v_locations);
end $function$;

-- Celular corregido por el sindicato. Misma normalización que set_my_phone. Permitido con viaje activo: nada copia el número
-- (get_ride_contact lo lee en vivo) y es cuando más falta hace corregirlo. La auditoría registra que cambió, nunca el número.
create function public.admin_set_contact_phone(p_user_id uuid, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v text := regexp_replace(btrim(coalesce(p_phone, '')), '[\s-]|^\+', '', 'g');
  v_deleted timestamptz;
begin
  perform private.require_admin();
  -- El número anterior no queda en ningún lado: el rol debe seguir vigente en la base, no solo en el JWT (como admin_delete_account).
  if not exists (select 1 from auth.users where id = auth.uid() and raw_app_meta_data ->> 'role' = 'admin') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- for share: la baja de cuenta toma for update; sin esto podría quedar un teléfono en una cuenta recién eliminada.
  select p.deleted_at into v_deleted from public.profiles p where p.id = p_user_id for share;
  if not found then raise exception 'target_not_found' using errcode = 'P0001'; end if;
  if v_deleted is not null then raise exception 'account_deleted' using errcode = 'P0001'; end if;
  if v ~ '^[67][0-9]{7}$' then v := '591' || v; end if;
  if v !~ '^591[67][0-9]{7}$' then raise exception 'invalid_phone' using errcode = 'P0001'; end if;
  insert into private.contact_phones as cp (profile_id, phone) values (p_user_id, v)
    on conflict (profile_id) do update set phone = excluded.phone, updated_at = now() where cp.phone <> excluded.phone;
  if found then
    insert into private.admin_audit (admin_id, action, target) values (auth.uid(), 'contact_phone_changed', p_user_id);
  end if;
end $$;
revoke all on function public.admin_set_contact_phone(uuid, text) from public, anon;
grant execute on function public.admin_set_contact_phone(uuid, text) to authenticated;

-- El nombre que ve el pasajero es el que el sindicato verificó con el CI. Solo frena la autoedición por la API (current_user =
-- authenticated): submit_driver_application y la baja de cuenta son security definer y corren como su dueño. Ninguna RPC admin
-- escribe full_name: un nombre ya aprobado se corrige por SQL (docs/runbook-admin.md).
-- Incluye pending (si no, cambia entre que el admin lo lee y lo aprueba; stale_review no mira profiles) y suspended (si no, se
-- cambia estando suspendido y se reactiva con otro nombre). Un nombre vacío sí se puede completar (ProfileNameSync de la app).
create function private.lock_driver_name() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and btrim(coalesce(old.full_name, '')) <> ''
     and exists (select 1 from public.drivers d where d.profile_id = old.id and d.status in ('pending', 'approved', 'suspended')) then
    raise exception 'name_locked' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.lock_driver_name() from public, anon, authenticated;
create trigger profiles_name_lock before update of full_name on public.profiles
  for each row when (new.full_name is distinct from old.full_name) execute function private.lock_driver_name();

create or replace function public.set_my_phone(p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v text := regexp_replace(btrim(coalesce(p_phone, '')), '[\s-]|^\+', '', 'g');
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles p where p.id = v_uid and p.deleted_at is not null) then
    raise exception 'account_deleted' using errcode = 'P0001';
  end if;
  if v ~ '^[67][0-9]{7}$' then v := '591' || v; end if;
  if v !~ '^591[67][0-9]{7}$' then raise exception 'invalid_phone' using errcode = 'P0001'; end if;
  -- Conductor aprobado o suspendido: el teléfono queda fijo (lo corrige el sindicato con admin_set_contact_phone). Si no tiene
  -- ninguno puede ponerlo: sin celular la app no lo deja pasar de esa pantalla.
  if exists (select 1 from public.drivers d where d.profile_id = v_uid and d.status in ('approved', 'suspended'))
     and exists (select 1 from private.contact_phones c where c.profile_id = v_uid) then
    raise exception 'phone_locked' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rides r where v_uid in (r.passenger_id, r.driver_id)
             and r.status in ('assigned', 'driver_arrived', 'in_progress')) then
    raise exception 'phone_locked_active_ride' using errcode = 'P0001';
  end if;
  insert into private.contact_phones (profile_id, phone) values (v_uid, v)
    on conflict (profile_id) do update set phone = excluded.phone, updated_at = now();
end $$;
