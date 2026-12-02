-- Reunión con el Sindicato 24 (2026-12-01): tipos de servicio (taxi/moto), tarifas por tipo x zona, radio por tipo,
-- recargo de recogida, documentos vigentes, propietario/chofer, y seguridad (PIN de abordaje, contacto de confianza).
-- Plan: docs/plan-reunion-sindicato.md (A1).
--
-- Decisiones de diseño (sin ellas el código parece arbitrario):
--  * "Vehículo del conductor" = el MÁS RECIENTE (created_at desc, id desc), el mismo criterio que ya usa accept_offer.
--    private.active_vehicle() lo centraliza: tipo, documentos vigentes y radio salen de ESE vehículo en toda la puja.
--  * Documento vigente = SOAT e inspección con fecha >= hoy en hora de Bolivia (America/La_Paz). NULL = no vigente
--    (los fixtures de pruebas se actualizaron con fechas; en producción aún no hay conductores reales).
--  * Un RPC que lanza revierte todo, así que el contador de intentos del PIN NO puede vivir en una excepción:
--    start_ride devuelve un jsonb {ok, error, attempts_left} para los fallos de PIN (el contador se confirma) y solo
--    lanza para errores sin efecto de estado.
--  * Las tarifas/zonas de los datos semilla son PLACEHOLDERS salvo lo dictado en la reunión (taxi urbano 3 Bs/km,
--    moto ~1 Bs/km); confirmar el resto con el sindicato.

create type public.vehicle_kind as enum ('taxi', 'moto');
create type public.fare_zone as enum ('urban', 'intermunicipal', 'express');
create type public.vehicle_ownership as enum ('owner', 'hired');

-- Vehículos -------------------------------------------------------------------------------------------------------------
alter table public.vehicles
  add column kind public.vehicle_kind not null default 'taxi',
  add column ownership public.vehicle_ownership not null default 'owner',
  add column owner_name text,
  add column inspection_expires_at date,
  add constraint vehicles_owner_name_len check (owner_name is null or char_length(owner_name) <= 120),
  add constraint vehicles_hired_needs_owner check (ownership <> 'hired' or (owner_name is not null and btrim(owner_name) <> ''));
comment on column public.vehicles.owner_name is 'Nombre del dueño cuando el conductor es chofer (hired). Solo admin/service_role lo leen.';
comment on column public.vehicles.inspection_expires_at is 'Vencimiento de la inspección vehicular. No legible por API: se expone como booleano (get_ride_offers).';

-- kind/ownership son públicos (los ve la contraparte como el resto de columnas); owner_name e inspection_expires_at no, como ruat/soat.
grant select (kind, ownership) on public.vehicles to authenticated;
grant insert (kind, ownership, owner_name) on public.vehicles to authenticated;
grant update (kind, ownership, owner_name) on public.vehicles to authenticated;
-- Las fechas de vigencia NO se insertan ni se editan desde la app: solo el admin las fija (admin_set_vehicle_docs) tras revisar los
-- documentos subidos, y en cada renovación. Un vehículo nuevo nace con fechas NULL (inválido) y no se empareja hasta entonces.
-- OJO: los vehículos existentes también tienen NULL en inspection_expires_at y soat_expires_at pudo ser autodeclarado; quedan fuera
-- del emparejamiento hasta que el sindicato fije las fechas (el remoto tenía 0 conductores el 2026-12-01).
revoke insert (soat_expires_at), update (soat_expires_at) on public.vehicles from authenticated;

-- Tipos de servicio y tarifas -------------------------------------------------------------------------------------------
create table public.service_kinds (
  kind public.vehicle_kind primary key,
  search_radius_m integer not null check (search_radius_m between 500 and 20000),
  pickup_free_m integer not null check (pickup_free_m between 0 and 5000),
  max_passengers smallint not null check (max_passengers between 1 and 8),
  updated_at timestamptz not null default now()
);
comment on table public.service_kinds is 'Radio de búsqueda, km de recogida sin recargo y pasajeros máximos por tipo de servicio. Escritura solo admin (auditada).';
insert into public.service_kinds (kind, search_radius_m, pickup_free_m, max_passengers) values
  ('taxi', 3000, 1000, 4),
  ('moto', 3000, 1000, 1); -- placeholders salvo el km libre de recogida (1 km, decisión del CTO)

create table public.fare_rates (
  kind public.vehicle_kind not null,
  zone public.fare_zone not null,
  base_cents integer not null check (base_cents between 0 and 100000),
  per_km_cents integer not null check (per_km_cents between 0 and 100000),
  per_min_cents integer not null check (per_min_cents between 0 and 100000),
  min_fare_cents integer not null check (min_fare_cents between 1 and 1000000),
  updated_at timestamptz not null default now(),
  primary key (kind, zone)
);
comment on table public.fare_rates is 'Tarifa por tipo x zona (centavos de Bs). Escritura solo admin (auditada). Con service_kinds, rige los pedidos: app_config.min_fare_cents y search_radius_m ya no gobiernan viajes (solo suggest_fare/legado).';
-- PLACEHOLDERS a confirmar con el sindicato, salvo lo dictado en la reunión 2026-12-01: taxi urbano 3 Bs/km (300) y moto ~1 Bs/km (100).
insert into public.fare_rates (kind, zone, base_cents, per_km_cents, per_min_cents, min_fare_cents) values
  ('taxi', 'urban',          500, 300, 50, 1000),
  ('taxi', 'intermunicipal', 800, 350, 50, 2000),
  ('taxi', 'express',       1000, 300, 50, 5000),
  ('moto', 'urban',          300, 100, 20,  500),
  ('moto', 'intermunicipal', 500, 150, 20, 1000),
  ('moto', 'express',        500, 120, 20, 2500);

create trigger service_kinds_updated_at before update on public.service_kinds for each row execute function public.set_updated_at();
create trigger fare_rates_updated_at before update on public.fare_rates for each row execute function public.set_updated_at();
-- Auditoría: se reutiliza el trigger genérico de app_config (to_jsonb(old/new) a config_audit).
create trigger service_kinds_audit after update on public.service_kinds for each row execute function private.audit_app_config();
create trigger fare_rates_audit after update on public.fare_rates for each row execute function private.audit_app_config();

alter table public.service_kinds enable row level security;
alter table public.fare_rates enable row level security;
grant select on public.service_kinds, public.fare_rates to authenticated;
grant update (search_radius_m, pickup_free_m, max_passengers) on public.service_kinds to authenticated;
grant update (base_cents, per_km_cents, per_min_cents, min_fare_cents) on public.fare_rates to authenticated;
create policy service_kinds_select on public.service_kinds for select to authenticated using (true);
create policy fare_rates_select on public.fare_rates for select to authenticated using (true);
create policy service_kinds_update on public.service_kinds for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy fare_rates_update on public.fare_rates for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
-- Cuentas anónimas (demo): mismas restrictivas que app_config.
do $$
declare
  t text;
  c text;
begin
  foreach t in array array['service_kinds', 'fare_rates'] loop
    foreach c in array array['insert', 'update', 'delete'] loop
      execute format(
        'create policy %I on public.%I as restrictive for %s to authenticated %s (not (select private.is_anon()))',
        'no_anon_' || c, t, c, case c when 'insert' then 'with check' else 'using' end);
    end loop;
  end loop;
end $$;

-- app_config: umbral de parada larga (alerta "¿todo bien?" del viaje).
alter table public.app_config add column long_stop_s integer not null default 300 check (long_stop_s between 60 and 3600);
grant select (long_stop_s) on public.app_config to authenticated;
grant update (long_stop_s) on public.app_config to authenticated;
comment on column public.app_config.min_fare_cents is 'LEGADO: ya no gobierna los viajes (rige fare_rates por tipo x zona); solo suggest_fare.';
comment on column public.app_config.search_radius_m is 'LEGADO: ya no gobierna los viajes (rige service_kinds por tipo); solo suggest_fare/código legado.';

-- Zonas geográficas ------------------------------------------------------------------------------------------------------
create table public.fare_zones (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('urban_area', 'airport')),
  name text not null,
  area extensions.geography(Polygon, 4326) not null
);
create index fare_zones_area_gist on public.fare_zones using gist (area);
comment on table public.fare_zones is 'Geocercas de tarifa: urban_area (fuera = intermunicipal) y airport (dentro = expreso). Sin escritura por API: las edita un admin por SQL.';
alter table public.fare_zones enable row level security;
grant select on public.fare_zones to authenticated;
create policy fare_zones_select on public.fare_zones for select to authenticated using (true);

-- APROXIMADO, NO VERIFICADO: polígono grosero del área urbana de Santa Cruz de la Sierra (hasta ~8.º-9.º anillo). Confirmar con el sindicato.
insert into public.fare_zones (kind, name, area) values (
  'urban_area', 'Santa Cruz de la Sierra (aproximado)',
  extensions.st_geogfromtext('SRID=4326;POLYGON((-63.180 -17.700, -63.130 -17.715, -63.100 -17.755, -63.100 -17.810, -63.125 -17.850,
    -63.180 -17.865, -63.235 -17.850, -63.265 -17.810, -63.265 -17.755, -63.235 -17.715, -63.180 -17.700))'));
-- NO VERIFICADO: círculo de ~2,5 km alrededor de las coordenadas aproximadas del aeropuerto Viru Viru (-63.1354, -17.6448). Confirmar.
insert into public.fare_zones (kind, name, area) values (
  'airport', 'Aeropuerto Viru Viru (aproximado)',
  extensions.st_buffer(extensions.st_setsrid(extensions.st_makepoint(-63.1354, -17.6448), 4326)::extensions.geography, 2500)::extensions.geography(Polygon, 4326));

-- Pedido: tipo y zona ---------------------------------------------------------------------------------------------------
alter table public.rides
  add column service_kind public.vehicle_kind not null default 'taxi',
  add column fare_zone public.fare_zone not null default 'urban';
grant select (service_kind, fare_zone) on public.rides to authenticated;

-- Helpers privados -------------------------------------------------------------------------------------------------------
-- Zona: expreso si origen o destino tocan el aeropuerto; si no, intermunicipal si alguno cae fuera del área urbana; si no, urbana.
create function private.fare_zone_for(p_origin extensions.geography, p_dest extensions.geography)
returns public.fare_zone language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.fare_zones z where z.kind = 'airport'
                 and (extensions.st_intersects(z.area, p_origin) or extensions.st_intersects(z.area, p_dest))) then 'express'::public.fare_zone
    when exists (select 1 from public.fare_zones z where z.kind = 'urban_area' and extensions.st_intersects(z.area, p_origin))
     and exists (select 1 from public.fare_zones z where z.kind = 'urban_area' and extensions.st_intersects(z.area, p_dest)) then 'urban'::public.fare_zone
    else 'intermunicipal'::public.fare_zone
  end
$$;

-- Vehículo que cuenta del conductor: el más reciente (mismo criterio que accept_offer desde siempre).
create function private.active_vehicle(p_driver_id uuid) returns setof public.vehicles
language sql stable security definer set search_path = '' as $$
  select v.* from public.vehicles v where v.driver_id = p_driver_id order by v.created_at desc, v.id desc limit 1
$$;

create function private.today_bo() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'America/La_Paz')::date
$$;

-- Documentos vigentes: SOAT e inspección con fecha, y no vencidos (NULL = no vigente).
create function private.vehicle_docs_valid(p_soat date, p_inspection date) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(p_soat >= private.today_bo() and p_inspection >= private.today_bo(), false)
$$;

-- PIN de abordaje de 4 dígitos con fuente criptográfica (pgcrypto); el módulo sobre 2^32 deja un sesgo despreciable.
create function private.new_pin() returns text language sql volatile set search_path = '' as $$
  select lpad((((get_byte(b, 0)::bigint << 24) + (get_byte(b, 1)::bigint << 16) + (get_byte(b, 2)::bigint << 8) + get_byte(b, 3)) % 10000)::text, 4, '0')
  from (select extensions.gen_random_bytes(4) as b) s
$$;

revoke all on function private.fare_zone_for(extensions.geography, extensions.geography), private.active_vehicle(uuid), private.today_bo(),
  private.vehicle_docs_valid(date, date), private.new_pin() from public, anon, authenticated;

-- PIN y contacto de confianza (tablas privadas: solo definer/service_role) --------------------------------------------------
create table private.ride_pins (
  ride_id uuid primary key references public.rides (id) on delete cascade,
  pin text not null check (pin ~ '^[0-9]{4}$'),
  failed_attempts smallint not null default 0 check (failed_attempts between 0 and 5)
);
alter table private.ride_pins enable row level security;
revoke all on private.ride_pins from public, anon, authenticated;

-- Anonimización: la fila se borra en cascada con el perfil (es dato personal de un tercero; no debe sobrevivir al usuario).
create table private.trusted_contacts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  phone text not null check (phone ~ '^591[67][0-9]{7}$'), -- mismo formato que private.contact_phones
  updated_at timestamptz not null default now()
);
alter table private.trusted_contacts enable row level security;
revoke all on private.trusted_contacts from public, anon, authenticated;
grant select, insert, update, delete on private.trusted_contacts to service_role;

-- Cotización -------------------------------------------------------------------------------------------------------------
-- Misma aritmética entera que suggest_fare: cents = base + per_km*dist_m/1000 + per_min*dur_s/60; x60000 todo entero;
-- /6000000 = Bs, ceil = Bs enteros hacia arriba; nunca menor al mínimo de (tipo, zona).
create function public.quote_fare(
  p_kind public.vehicle_kind,
  p_origin_lng double precision, p_origin_lat double precision,
  p_dest_lng double precision, p_dest_lat double precision,
  p_distance_m integer, p_duration_s integer)
returns table (fare_cents integer, zone public.fare_zone, min_fare_cents integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_zone public.fare_zone;
  v_rate public.fare_rates;
begin
  if private.is_anon() or auth.uid() is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_kind is null or p_distance_m is null or p_duration_s is null or p_distance_m < 0 or p_duration_s < 0
     or p_distance_m > 200000 or p_duration_s > 21600 then
    raise exception 'invalid_route' using errcode = 'P0001';
  end if;
  if p_origin_lng is null or p_origin_lat is null or p_dest_lng is null or p_dest_lat is null
     or p_origin_lng not between -180 and 180 or p_dest_lng not between -180 and 180
     or p_origin_lat not between -90 and 90 or p_dest_lat not between -90 and 90 then
    raise exception 'invalid_coordinates' using errcode = 'P0001';
  end if;
  v_zone := private.fare_zone_for(
    extensions.st_setsrid(extensions.st_makepoint(p_origin_lng, p_origin_lat), 4326)::extensions.geography,
    extensions.st_setsrid(extensions.st_makepoint(p_dest_lng, p_dest_lat), 4326)::extensions.geography);
  select * into v_rate from public.fare_rates r where r.kind = p_kind and r.zone = v_zone;
  if not found then raise exception 'config_missing' using errcode = 'P0001'; end if;
  return query select
    greatest(ceil((v_rate.base_cents::bigint * 60000 + v_rate.per_km_cents::bigint * p_distance_m * 60
                   + v_rate.per_min_cents::bigint * p_duration_s * 1000) / 6000000.0) * 100, v_rate.min_fare_cents)::integer,
    v_zone, v_rate.min_fare_cents;
end $$;
revoke all on function public.quote_fare(public.vehicle_kind, double precision, double precision, double precision, double precision, integer, integer) from public, anon;
grant execute on function public.quote_fare(public.vehicle_kind, double precision, double precision, double precision, double precision, integer, integer) to authenticated;

-- Conductores a notificar (B-05): mismo tipo de vehículo que el pedido, radio del tipo, documentos vigentes.
create or replace function private.nearby_driver_ids(p_ride_id uuid) returns table (driver_id uuid, distance_m double precision)
language sql stable security definer set search_path = '' as $$
  select dl.driver_id, extensions.st_distance(dl.location, r.origin)
  from public.rides r
  join public.service_kinds sk on sk.kind = r.service_kind
  join public.driver_locations dl on extensions.st_dwithin(dl.location, r.origin, sk.search_radius_m)
  join public.drivers d on d.profile_id = dl.driver_id and d.status = 'approved'
  cross join lateral private.active_vehicle(dl.driver_id) v
  where r.id = p_ride_id
    and v.kind = r.service_kind
    and private.vehicle_docs_valid(v.soat_expires_at, v.inspection_expires_at)
    and dl.is_online
    and dl.updated_at > now() - private.location_max_age()
    and dl.driver_id <> r.passenger_id
    and not exists (select 1 from public.rides a where a.driver_id = dl.driver_id
                    and a.status in ('assigned', 'driver_arrived', 'in_progress'))
  order by dl.location operator(extensions.<->) r.origin
  limit 25
$$;

-- create_ride: se reemplaza (firma nueva con p_service_kind al final; se borra la anterior) ------------------------------
drop function public.create_ride(double precision, double precision, double precision, double precision, text, text, integer, smallint, text);
create function public.create_ride(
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
  if v_uid is null or not exists (select 1 from public.profiles p where p.id = v_uid and p.deleted_at is null) then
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
revoke all on function public.create_ride(double precision, double precision, double precision, double precision, text, text, integer, smallint, text, public.vehicle_kind) from public, anon;
grant execute on function public.create_ride(double precision, double precision, double precision, double precision, text, text, integer, smallint, text, public.vehicle_kind) to authenticated;

-- Pedidos cercanos del conductor: solo los de su tipo, radio por tipo, con recargo de recogida ------------------------------
-- pickup_surcharge_cents = km de recogida por encima de pickup_free_m x per_km(tipo, zona del pedido), a Bs enteros hacia arriba.
-- Es informativo para el conductor: la tarifa del pasajero no cambia.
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

-- make_offer: mismo cuerpo vigente + mínimo por (tipo, zona) del pedido, vehículo del tipo y documentos vigentes -------------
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
  if (select count(*) from public.ride_offers o where o.ride_id = p_ride_id and o.driver_id = v_uid) >= 5 then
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

-- accept_offer: mismo cuerpo vigente + vehículo con documentos vigentes y del tipo del pedido + genera el PIN de abordaje -----
create or replace function public.accept_offer(p_offer_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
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
end $$;

-- upsert_driver_location: mismo cuerpo vigente + al ponerse en línea (transición offline -> online, sin viaje activo) exige
-- vehículo con documentos vigentes. No se exige en cada latido: un conductor ya en línea cuyos documentos vencen sigue enviando
-- su posición sin error (el matching ya lo filtra por documentos vigentes) y al reconectar sí debe estar al día.
-- Con viaje activo no se exige: un vencimiento a mitad de viaje no debe cortar el seguimiento.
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
  if v_uid is null or not exists (select 1 from public.drivers d where d.profile_id = v_uid and d.status = 'approved') then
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

-- Ofertas para el pasajero ---------------------------------------------------------------------------------------------------
-- Solo el pasajero del pedido. Insignias BOOLEANAS: nunca el nº de RUAT, fechas, propietario, CI ni licencia.
create function public.get_ride_offers(p_ride_id uuid) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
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
    order by o.price_cents, o.created_at;
end $$;
revoke all on function public.get_ride_offers(uuid) from public, anon;
grant execute on function public.get_ride_offers(uuid) to authenticated;

-- PIN de abordaje -----------------------------------------------------------------------------------------------------------
create function public.get_my_ride_pin(p_ride_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_status public.ride_status;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select r.status into v_status from public.rides r where r.id = p_ride_id and r.passenger_id = auth.uid();
  if not found then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_status not in ('assigned', 'driver_arrived') then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  return (select p.pin from private.ride_pins p where p.ride_id = p_ride_id);
end $$;
revoke all on function public.get_my_ride_pin(uuid) from public, anon;
grant execute on function public.get_my_ride_pin(uuid) to authenticated;

-- start_ride(ride, pin): 5 intentos por viaje. Un fallo NO puede lanzar (revertiría el contador): devuelve jsonb.
--   {"ok": true}                                          -> viaje iniciado
--   {"ok": false, "error": "invalid_pin", "attempts_left": n}
--   {"ok": false, "error": "pin_locked", "attempts_left": 0}  -> el 5.º fallo y todo intento posterior (aunque el PIN sea correcto)
-- Bloqueado no hay desbloqueo en el MVP: el pasajero puede cancelar (cancel_ride) y pedir otro viaje.
-- Los demás errores (no es el conductor, estado inválido) siguen lanzando: no tocan ningún estado.
-- CLIENTES: un PIN incorrecto responde HTTP 200 con {ok:false,...}; tratar todo `ok !== true` como fallo, nunca como éxito.
drop function public.start_ride(uuid);
create function public.start_ride(p_ride_id uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides;
  v_pin private.ride_pins;
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_ride from public.rides where id = p_ride_id for update;
  if not found then raise exception 'ride_not_found' using errcode = 'P0001'; end if;
  if v_uid is null or v_ride.driver_id is distinct from v_uid then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_ride.status <> 'driver_arrived' then raise exception 'invalid_transition' using errcode = 'P0001'; end if;

  select * into v_pin from private.ride_pins where ride_id = p_ride_id for update;
  if not found then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  if v_pin.failed_attempts >= 5 then
    return jsonb_build_object('ok', false, 'error', 'pin_locked', 'attempts_left', 0);
  end if;
  if p_pin is distinct from v_pin.pin then
    update private.ride_pins set failed_attempts = failed_attempts + 1 where ride_id = p_ride_id
    returning * into v_pin;
    if v_pin.failed_attempts >= 5 then
      return jsonb_build_object('ok', false, 'error', 'pin_locked', 'attempts_left', 0);
    end if;
    return jsonb_build_object('ok', false, 'error', 'invalid_pin', 'attempts_left', 5 - v_pin.failed_attempts);
  end if;

  update public.rides set status = 'in_progress', started_at = now() where id = p_ride_id;
  perform private.notify('rider:' || v_ride.passenger_id, 'ride_started', jsonb_build_object('ride_id', p_ride_id));
  perform private.notify('trip:' || p_ride_id, 'ride_started', jsonb_build_object('ride_id', p_ride_id));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.start_ride(uuid, text) from public, anon;
grant execute on function public.start_ride(uuid, text) to authenticated;

-- Contacto de confianza ------------------------------------------------------------------------------------------------------
-- La app abre WhatsApp con el mensaje prearmado (no hay SMS automático). El teléfono lo ve el sindicato en el SOS del panel.
create function public.set_my_trusted_contact(p_name text, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v text := regexp_replace(btrim(coalesce(p_phone, '')), '[\s-]|^\+', '', 'g'); -- misma normalización que set_my_phone
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_uid is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles p where p.id = v_uid and p.deleted_at is not null)
     or not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'account_deleted' using errcode = 'P0001';
  end if;
  if char_length(v_name) not between 1 and 60 then raise exception 'invalid_input' using errcode = 'P0001'; end if;
  if v ~ '^[67][0-9]{7}$' then v := '591' || v; end if;
  if v !~ '^591[67][0-9]{7}$' then raise exception 'invalid_phone' using errcode = 'P0001'; end if;
  insert into private.trusted_contacts (user_id, name, phone) values (v_uid, v_name, v)
    on conflict (user_id) do update set name = excluded.name, phone = excluded.phone, updated_at = now();
end $$;

create function public.get_my_trusted_contact() returns table (name text, phone text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query select t.name, t.phone from private.trusted_contacts t where t.user_id = auth.uid();
end $$;

create function public.clear_my_trusted_contact() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from private.trusted_contacts where user_id = auth.uid();
end $$;

-- Solo admin: el contacto de confianza del usuario que disparó el SOS (para que el sindicato lo llame).
create function public.admin_get_sos_contact(p_sos_id uuid) returns table (name text, phone text)
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid;
begin
  if private.is_anon() or not private.is_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select s.user_id into v_user from public.sos_events s where s.id = p_sos_id;
  if not found then raise exception 'sos_not_found' using errcode = 'P0001'; end if;
  return query select t.name, t.phone from private.trusted_contacts t where t.user_id = v_user;
end $$;

revoke all on function public.set_my_trusted_contact(text, text), public.get_my_trusted_contact(), public.clear_my_trusted_contact(),
  public.admin_get_sos_contact(uuid) from public, anon;
grant execute on function public.set_my_trusted_contact(text, text), public.get_my_trusted_contact(), public.clear_my_trusted_contact(),
  public.admin_get_sos_contact(uuid) to authenticated;

-- Vigencia de documentos: solo admin ------------------------------------------------------------------------------------------
-- Lectura para el sindicato (el conductor no puede leer ruat ni fechas por API). El vehículo es cualquiera, no solo el activo.
create function public.admin_get_vehicle_docs(p_vehicle_id uuid)
returns table (ruat text, soat_expires_at date, inspection_expires_at date, kind public.vehicle_kind,
               ownership public.vehicle_ownership, owner_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.is_anon() or not private.is_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query select v.ruat, v.soat_expires_at, v.inspection_expires_at, v.kind, v.ownership, v.owner_name
    from public.vehicles v where v.id = p_vehicle_id;
  if not found then raise exception 'vehicle_not_found' using errcode = 'P0001'; end if;
end $$;

-- El sindicato fija las fechas tras revisar los documentos subidos y en cada renovación.
create function public.admin_set_vehicle_docs(p_vehicle_id uuid, p_soat_expires_at date, p_inspection_expires_at date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_anon() or not private.is_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_soat_expires_at is null or p_inspection_expires_at is null
     or p_soat_expires_at > private.today_bo() + 3650 or p_inspection_expires_at > private.today_bo() + 3650 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.vehicles set soat_expires_at = p_soat_expires_at, inspection_expires_at = p_inspection_expires_at
  where id = p_vehicle_id;
  if not found then raise exception 'vehicle_not_found' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.admin_get_vehicle_docs(uuid), public.admin_set_vehicle_docs(uuid, date, date) from public, anon;
grant execute on function public.admin_get_vehicle_docs(uuid), public.admin_set_vehicle_docs(uuid, date, date) to authenticated;

-- Cambiar tipo, placa, RUAT o propiedad invalida la vigencia: el sindicato debe reconfirmarla (admin_set_vehicle_docs solo toca las fechas).
create function private.reset_vehicle_docs() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind is distinct from old.kind or new.plate is distinct from old.plate
     or new.ruat is distinct from old.ruat or new.ownership is distinct from old.ownership then
    new.soat_expires_at := null;
    new.inspection_expires_at := null;
  end if;
  return new;
end $$;
revoke all on function private.reset_vehicle_docs() from public, anon, authenticated;
create trigger vehicles_reset_docs before update on public.vehicles for each row execute function private.reset_vehicle_docs();

-- Backfill: viajes ya asignados antes de esta migración necesitan su PIN de abordaje (en remoto no hay ninguno; inocuo).
insert into private.ride_pins (ride_id, pin) select id, private.new_pin() from public.rides where status in ('assigned', 'driver_arrived')
on conflict do nothing;
