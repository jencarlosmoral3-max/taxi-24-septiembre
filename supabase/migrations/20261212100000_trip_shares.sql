-- Viaje en vivo por link: el pasajero comparte un token y cualquiera con el link ve el viaje sin app ni cuenta.
-- get_shared_trip es la PRIMERA función ejecutable por anon: devuelve una lista cerrada de campos y nada más.

-- 1. Tabla: solo el hash del token (128 bits); sin políticas ni grants, solo la tocan las RPC definer.
create table private.trip_shares (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index trip_shares_ride_idx on private.trip_shares (ride_id);
alter table private.trip_shares enable row level security;
revoke all on private.trip_shares from public, anon, authenticated;

-- 2. Crear link: devuelve el token una única vez (hex de 16 bytes); solo el pasajero y con el viaje en curso.
create function public.create_trip_share(p_ride_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_ride public.rides;
  v_token text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_ride from public.rides where id = p_ride_id for update; -- el lock serializa el tope de links
  if not found then raise exception 'ride_not_found' using errcode = 'P0001'; end if;
  if auth.uid() is null or auth.uid() <> v_ride.passenger_id then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_ride.status not in ('assigned', 'driver_arrived', 'in_progress') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if (select count(*) from private.trip_shares where ride_id = p_ride_id and revoked_at is null and created_at > now() - interval '12 hours') >= 5 then
    raise exception 'too_many_shares' using errcode = 'P0001';
  end if;
  insert into private.trip_shares (ride_id, token_hash) values (p_ride_id, extensions.digest(v_token, 'sha256'));
  return v_token;
end $$;
revoke all on function public.create_trip_share(uuid) from public, anon;
grant execute on function public.create_trip_share(uuid) to authenticated;

-- 3. Revocar todos los links del viaje: idempotente y en cualquier estado.
create function public.revoke_trip_shares(p_ride_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_passenger uuid;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select passenger_id into v_passenger from public.rides where id = p_ride_id;
  if not found then raise exception 'ride_not_found' using errcode = 'P0001'; end if;
  if auth.uid() is null or auth.uid() <> v_passenger then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update private.trip_shares set revoked_at = now() where ride_id = p_ride_id and revoked_at is null;
end $$;
revoke all on function public.revoke_trip_shares(uuid) from public, anon;
grant execute on function public.revoke_trip_shares(uuid) to authenticated;

-- 4. Lectura pública. Token malformado, inexistente, revocado o vencido: null, sin distinguir.
-- Un link sirve como mucho 12 h desde que se creó (un viaje abandonado en assigned no lo cierra el cron) y el tope de 5 cuenta solo los vigentes.
create function public.get_shared_trip(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ride public.rides;
  v_live boolean;
  v_final timestamptz;
  v_name text;
  v_veh record;
  v_member text;
  v_lng double precision;
  v_lat double precision;
  v_upd timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return null; end if;
  select r.* into v_ride
  from private.trip_shares s join public.rides r on r.id = s.ride_id
  where s.token_hash = extensions.digest(p_token, 'sha256') and s.revoked_at is null and s.created_at > now() - interval '12 hours';
  if not found then return null; end if;

  v_live := v_ride.status in ('assigned', 'driver_arrived', 'in_progress');
  -- Terminado: estado final durante 2 h. Sin sello de fin no se sirve. ('requested'/'expired' no tienen link: crear exige assigned o más y ningún estado vuelve atrás.)
  v_final := coalesce(v_ride.completed_at, v_ride.cancelled_at, '-infinity');
  if not v_live and v_final < now() - interval '2 hours' then return null; end if;

  select split_part(btrim(p.full_name), ' ', 1) into v_name from public.profiles p where p.id = v_ride.driver_id;
  select v.brand, v.model, v.color, v.plate into v_veh from public.vehicles v where v.id = v_ride.vehicle_id;
  select d.union_member_number into v_member from public.drivers d where d.profile_id = v_ride.driver_id;
  if v_live then
    select extensions.st_x(dl.location::extensions.geometry), extensions.st_y(dl.location::extensions.geometry), dl.updated_at
    into v_lng, v_lat, v_upd from public.driver_locations dl where dl.driver_id = v_ride.driver_id;
  end if;

  return jsonb_build_object(
    'status', case when v_live then v_ride.status::text when v_ride.status = 'completed' then 'completed' else 'cancelled' end, -- cierres del sindicato y cancelaciones: sin motivo ni parte
    'driver_name', nullif(v_name, ''),
    'vehicle_brand', v_veh.brand,
    'vehicle_model', v_veh.model,
    'vehicle_color', v_veh.color,
    'plate', v_veh.plate,
    'member_number', v_member,
    'destination_text', case when v_live then v_ride.destination_text end,
    'destination', case when v_live then jsonb_build_object(
      'lng', extensions.st_x(v_ride.destination::extensions.geometry), 'lat', extensions.st_y(v_ride.destination::extensions.geometry)) end,
    'position', case when v_live and v_lng is not null then jsonb_build_object('lng', v_lng, 'lat', v_lat, 'updated_at', v_upd) end,
    'server_time', now());
end $$;
revoke all on function public.get_shared_trip(text) from public;
grant execute on function public.get_shared_trip(text) to anon, authenticated;

-- 5. cancel_ride: 'admin_closed' y 'auto_closed' son códigos del sindicato/cron; un cliente no puede hacerlos pasar por suyos.
-- Se parte de la definición vigente y se inserta el rechazo antes del tope de longitud.
do $$
declare
  d text := pg_get_functiondef('public.cancel_ride(uuid, text)'::regprocedure);
  n text;
begin
  n := replace(d, E'  if char_length(p_reason) > 500 then',
    E'  if p_reason in (''admin_closed'', ''auto_closed'') then\n    raise exception ''invalid_input'' using errcode = ''P0001'';\n  end if;\n  if char_length(p_reason) > 500 then');
  if n = d then raise exception 'rechazo no insertado en cancel_ride'; end if;
  execute n;
end $$;
