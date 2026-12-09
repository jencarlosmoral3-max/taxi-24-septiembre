begin;
select plan(143);

-- Usuarios (ids de 2 hex): pasajeros a1..d1; conductores e1 (taxi válido), e2 (moto válido), e3 (taxi SOAT vencido),
-- e4 (taxi sin inspección), e5 (pendiente, para vehículos); ad (admin); f1 (anónimo).
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591700' || lpad(n::text, 5, '0'), p = 'f1'
from unnest(array['a1','b1','c1','d1','e1','e2','e3','e4','e5','ad','f1']) with ordinality as t(p, n);
insert into public.profiles (id, full_name) select pg_temp.id(p), 'U ' || p from unnest(array['a1','b1','c1','d1','e1','e2','e3','e4','e5','ad']) p
on conflict (id) do update set full_name = excluded.full_name;
insert into private.contact_phones (profile_id, phone)
select p.id, '591700' || lpad(row_number() over (order by p.id)::text, 5, '0') from public.profiles p;
insert into public.drivers (profile_id, status, union_member_number, license_number, ci_number) values
  (pg_temp.id('e1'), 'approved', 'S-1', 'LIC-999', 'CI-999'), (pg_temp.id('e2'), 'approved', 'S-2', null, null),
  (pg_temp.id('e3'), 'approved', 'S-3', null, null), (pg_temp.id('e4'), 'approved', 'S-4', null, null),
  (pg_temp.id('e5'), 'pending', null, null, null);
insert into public.vehicles (driver_id, plate, brand, model, color, kind, ownership, owner_name, ruat, soat_expires_at, inspection_expires_at) values
  (pg_temp.id('e1'), '1111AAA', 'Toyota', 'Yaris', 'Blanco', 'taxi', 'hired', 'Dueño Secreto', 'R-123', current_date + 365, current_date + 365),
  (pg_temp.id('e2'), '2222BBB', 'Honda', 'XR150', 'Rojo', 'moto', 'owner', null, 'R-456', current_date + 365, current_date + 365),
  (pg_temp.id('e3'), '3333CCC', 'Suzuki', 'Alto', 'Gris', 'taxi', 'owner', null, null, current_date - 3, current_date + 365),
  (pg_temp.id('e4'), '4444DDD', 'Kia', 'Rio', 'Negro', 'taxi', 'owner', null, 'R-789', current_date + 365, null);
-- Centro -63.18,-17.78; ~1 km = 0.0095 grados de longitud. Todos en línea en el centro.
insert into public.driver_locations (driver_id, location, is_online, updated_at)
select pg_temp.id(p), 'SRID=4326;POINT(-63.180 -17.780)', true, now() from unnest(array['e1','e2','e3','e4']) p;

create function pg_temp.login(u uuid, app_role text default null, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon,
    'app_metadata', json_build_object('role', app_role))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.put(k text, v uuid) returns uuid language sql as $$ select set_config('t.' || k, v::text, true)::uuid $$;
create function pg_temp.g(k text) returns uuid language sql as $$ select current_setting('t.' || k)::uuid $$;
-- private.ride_pins no es legible por authenticated: helpers definer solo para las pruebas.
create function pg_temp.pin(r uuid) returns text language sql security definer as $$ select pin from private.ride_pins where ride_id = r $$;
create function pg_temp.wrong_pin(r uuid) returns text language sql security definer as $$
  select case when pin = '0000' then '1111' else '0000' end from private.ride_pins where ride_id = r $$;
create function pg_temp.attempts(r uuid) returns int language sql security definer as $$ select failed_attempts::int from private.ride_pins where ride_id = r $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, text, boolean), pg_temp.put(text, uuid), pg_temp.g(text),
  pg_temp.pin(uuid), pg_temp.wrong_pin(uuid), pg_temp.attempts(uuid) to public;

-- Catálogo y privilegios (6)
select ok('inspection' = any(enum_range(null::public.document_type)::text[]), 'document_type incluye inspection');
select ok(has_function_privilege('authenticated', 'public.quote_fare(public.vehicle_kind,double precision,double precision,double precision,double precision,integer,integer)', 'execute')
  and not has_function_privilege('anon', 'public.quote_fare(public.vehicle_kind,double precision,double precision,double precision,double precision,integer,integer)', 'execute'), 'privilegios de quote_fare');
select ok(not has_function_privilege('authenticated', 'private.fare_zone_for(extensions.geography,extensions.geography)', 'execute')
  and not has_function_privilege('authenticated', 'private.active_vehicle(uuid)', 'execute'), 'helpers private no ejecutables por authenticated');
select ok(not has_table_privilege('authenticated', 'private.ride_pins', 'select') and not has_table_privilege('authenticated', 'private.trusted_contacts', 'select')
  and not has_table_privilege('anon', 'private.ride_pins', 'select'), 'ride_pins y trusted_contacts sin acceso por API');
select ok((select bool_and(not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('get_ride_offers', 'get_my_ride_pin', 'start_ride',
  'set_my_trusted_contact', 'get_my_trusted_contact', 'clear_my_trusted_contact', 'admin_get_sos_contact', 'create_ride')), 'privilegios de las RPC nuevas');
select is((select long_stop_s from public.app_config), 300, 'app_config.long_stop_s por defecto 300');

-- Zonas (8)
select is(private.fare_zone_for('SRID=4326;POINT(-63.180 -17.780)'::extensions.geography, 'SRID=4326;POINT(-63.190 -17.790)'::extensions.geography), 'urban'::public.fare_zone, 'zona urbana');
select is(private.fare_zone_for('SRID=4326;POINT(-63.180 -17.780)'::extensions.geography, 'SRID=4326;POINT(-63.400 -17.780)'::extensions.geography), 'intermunicipal'::public.fare_zone, 'destino fuera del área urbana = intermunicipal');
select is(private.fare_zone_for('SRID=4326;POINT(-63.400 -17.780)'::extensions.geography, 'SRID=4326;POINT(-63.180 -17.780)'::extensions.geography), 'intermunicipal'::public.fare_zone, 'origen fuera del área urbana = intermunicipal');
select is(private.fare_zone_for('SRID=4326;POINT(-63.250 -17.340)'::extensions.geography, 'SRID=4326;POINT(-63.170 -17.510)'::extensions.geography), 'intermunicipal'::public.fare_zone, 'Montero a Warnes = intermunicipal');
select is(private.fare_zone_for('SRID=4326;POINT(-63.180 -17.780)'::extensions.geography, 'SRID=4326;POINT(-63.1354 -17.6448)'::extensions.geography), 'express'::public.fare_zone, 'destino en el aeropuerto = expreso');
select is(private.fare_zone_for('SRID=4326;POINT(-63.1354 -17.6448)'::extensions.geography, 'SRID=4326;POINT(-63.400 -17.780)'::extensions.geography), 'express'::public.fare_zone, 'origen en el aeropuerto = expreso (gana sobre intermunicipal)');
select is(private.fare_zone_for('SRID=4326;POINT(-66.157 -17.389)'::extensions.geography, 'SRID=4326;POINT(-66.170 -17.400)'::extensions.geography), 'urban'::public.fare_zone, 'ambos en Cochabamba = urbana');
select is(private.fare_zone_for('SRID=4326;POINT(-63.180 -17.780)'::extensions.geography, 'SRID=4326;POINT(-66.170 -17.400)'::extensions.geography), 'intermunicipal'::public.fare_zone, 'Santa Cruz urbano a Cochabamba = intermunicipal');
select is(private.fare_zone_for('SRID=4326;POINT(-66.170 -17.400)'::extensions.geography, 'SRID=4326;POINT(-63.180 -17.780)'::extensions.geography), 'intermunicipal'::public.fare_zone, 'Cochabamba a Santa Cruz urbano = intermunicipal');

-- quote_fare (8): aritmética entera, mínimo por tipo x zona
select pg_temp.login(pg_temp.id('a1'));
select results_eq($$select * from public.quote_fare('taxi', -63.18, -17.78, -63.19, -17.79, 5000, 600)$$, $$values (2500, 'urban'::public.fare_zone, 1000)$$, 'taxi urbano 5 km 10 min: 500 + 1500 + 500');
select results_eq($$select * from public.quote_fare('moto', -63.18, -17.78, -63.19, -17.79, 5000, 600)$$, $$values (1000, 'urban'::public.fare_zone, 500)$$, 'moto urbano 5 km 10 min: 300 + 500 + 200');
select results_eq($$select * from public.quote_fare('moto', -63.18, -17.78, -63.19, -17.79, 1000, 60)$$, $$values (500, 'urban'::public.fare_zone, 500)$$, 'moto urbano corto: sube al mínimo de la moto (no al global)');
select results_eq($$select * from public.quote_fare('taxi', -63.18, -17.78, -63.1354, -17.6448, 2000, 300)$$, $$values (5000, 'express'::public.fare_zone, 5000)$$, 'taxi al aeropuerto: expreso con su mínimo');
select results_eq($$select * from public.quote_fare('moto', -63.18, -17.78, -63.40, -17.78, 30000, 2400)$$, $$values (5800, 'intermunicipal'::public.fare_zone, 1000)$$, 'moto intermunicipal 30 km 40 min');
select results_eq($$select * from public.quote_fare('taxi', -63.18, -17.78, -63.19, -17.79, 0, 0)$$, $$values (1000, 'urban'::public.fare_zone, 1000)$$, 'distancia 0: mínimo de la zona');
select throws_ok($$select * from public.quote_fare('taxi', -63.18, -17.78, -63.19, -17.79, 200001, 600)$$, 'P0001', 'invalid_route', 'ruta > 200 km rechazada');
select throws_ok($$select * from public.quote_fare('taxi', -63.18, 95, -63.19, -17.79, 5000, 600)$$, 'P0001', 'invalid_coordinates', 'coordenadas inválidas rechazadas');
select throws_ok($$select * from public.quote_fare('taxi', -63.18, -17.78, -63.19, -17.79, 5000, 21601)$$, 'P0001', 'invalid_route', 'duración > 6 h rechazada');

-- create_ride (11)
select throws_ok($$select public.create_ride(-63.18, -17.78, -63.18, -17.7801, 'o', 'd', 1000)$$, 'P0001', 'invalid_route', 'origen y destino a menos de 100 m rechazados');
select throws_ok($$select public.create_ride(-63.18, -17.78, -63.19, -17.79, 'o', 'd', 999)$$, 'P0001', 'fare_below_minimum', 'taxi urbano bajo su mínimo');
select throws_ok($$select public.create_ride(-63.18, -17.78, -63.19, -17.79, 'o', 'd', 499, 1::smallint, null, 'moto')$$, 'P0001', 'fare_below_minimum', 'moto urbana bajo su mínimo');
select throws_ok($$select public.create_ride(-63.18, -17.78, -63.19, -17.79, 'o', 'd', 1000, 2::smallint, null, 'moto')$$, 'P0001', 'invalid_passenger_count', 'moto con 2 pasajeros rechazada');
select throws_ok($$select public.create_ride(-63.18, -17.78, -63.19, -17.79, 'o', 'd', 1000, 5::smallint, null, 'taxi')$$, 'P0001', 'invalid_passenger_count', 'taxi con 5 pasajeros rechazado');
select throws_ok($$select public.create_ride(-63.18, -17.78, -63.1354, -17.6448, 'o', 'd', 4999)$$, 'P0001', 'fare_below_minimum', 'taxi expreso bajo su mínimo');
select lives_ok($$select pg_temp.put('ra', public.create_ride(-63.2038, -17.78, -63.18, -17.79, 'Casa', 'Centro', 1000))$$, 'taxi urbano en su mínimo');
select pg_temp.login(pg_temp.id('b1'));
select lives_ok($$select pg_temp.put('rb', public.create_ride(-63.2038, -17.78, -63.18, -17.79, 'Casa', 'Centro', 500, 1::smallint, null, 'moto'))$$, 'moto urbana en su mínimo (bajo el mínimo global)');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok($$select pg_temp.put('rc', public.create_ride(-63.40, -17.78, -63.42, -17.78, 'Lejos', 'Más lejos', 1000, 1::smallint, null, 'moto'))$$, 'moto intermunicipal');
select pg_temp.login(pg_temp.id('d1'));
select lives_ok($$select pg_temp.put('rd', public.create_ride(-63.40, -17.78, -63.1354, -17.6448, 'Lejos', 'Aeropuerto', 5000))$$, 'taxi expreso en su mínimo');
reset role;
select results_eq(format($$select id, service_kind::text, fare_zone::text from public.rides where id in (%L, %L, %L, %L) order by service_kind, fare_zone, id$$,
  pg_temp.g('ra'), pg_temp.g('rb'), pg_temp.g('rc'), pg_temp.g('rd')),
  format($$values (%L::uuid, 'moto', 'intermunicipal'), (%L::uuid, 'moto', 'urban'), (%L::uuid, 'taxi', 'express'), (%L::uuid, 'taxi', 'urban')$$,
  pg_temp.g('rc'), pg_temp.g('rb'), pg_temp.g('rd'), pg_temp.g('ra')), 'tipo y zona guardados por el servidor');
select is((select count(*)::int from realtime.messages where event = 'ride_requested' and payload->>'ride_id' = pg_temp.g('rb')::text), 1, 'solo el conductor de moto fue notificado del pedido de moto');

-- Cercanos: tipo, radio por tipo, documentos y recargo (12)
select is((select array_agg(driver_id) from private.nearby_driver_ids(pg_temp.g('ra'))), array[pg_temp.id('e1')], 'pedido taxi: solo e1 (no la moto, ni SOAT vencido ni sin inspección)');
select is((select array_agg(driver_id) from private.nearby_driver_ids(pg_temp.g('rb'))), array[pg_temp.id('e2')], 'pedido moto: solo la moto');
select pg_temp.login(pg_temp.id('e1'));
select is((select array_agg(j->>'service_kind') from public.get_nearby_requests() j), array['taxi'], 'el taxi solo ve pedidos de taxi dentro de su radio');
select results_eq($$select j->>'fare_zone', (j->>'pickup_surcharge_cents')::int from public.get_nearby_requests() j$$, $$values ('urban', 500)$$, 'recargo de recogida taxi: ~1,5 km sobre el km libre x Bs 3 = Bs 5');
select ok((select (j->>'expires_in_s')::int from public.get_nearby_requests() j) between 1 and 3600, 'get_nearby_requests informa expires_in_s con el reloj del servidor');
select pg_temp.login(pg_temp.id('e2'));
select is((select array_agg(j->>'service_kind') from public.get_nearby_requests() j), array['moto'], 'la moto solo ve pedidos de moto');
select is((select (j->>'pickup_surcharge_cents')::int from public.get_nearby_requests() j), 200, 'recargo de recogida moto: ~1,5 km x Bs 1 = Bs 2');
select pg_temp.login(pg_temp.id('e3'));
select is((select count(*)::int from public.get_nearby_requests()), 0, 'SOAT vencido: no ve pedidos');
select pg_temp.login(pg_temp.id('e4'));
select is((select count(*)::int from public.get_nearby_requests()), 0, 'sin inspección: no ve pedidos');
reset role;
update public.service_kinds set search_radius_m = 1000 where kind = 'moto'; -- radio por tipo: la moto baja a 1 km
select pg_temp.login(pg_temp.id('e2'));
select is((select count(*)::int from public.get_nearby_requests()), 0, 'radio de la moto reducido: el pedido a 2,5 km ya no aparece');
select pg_temp.login(pg_temp.id('e1'));
select is((select count(*)::int from public.get_nearby_requests()), 1, 'el radio del taxi no cambia');
reset role;
select is((select count(*)::int from private.nearby_driver_ids(pg_temp.g('rb'))), 0, 'nearby_driver_ids usa el radio del tipo');
update public.service_kinds set search_radius_m = 3000 where kind = 'moto';

-- Documentos vencidos y reglas de oferta (14)
select pg_temp.login(pg_temp.id('e4'));
select throws_ok(format($$select public.make_offer(%L, 1200)$$, pg_temp.g('ra')), 'P0001', 'documents_expired', 'sin inspección: no puede ofertar');
-- Los documentos solo se exigen al pasar de fuera de línea a en línea, no en cada latido.
select pg_temp.login(pg_temp.id('e3'));
select lives_ok($$select public.upsert_driver_location(-63.18, -17.78)$$, 'ya en línea con SOAT vencido: el latido no falla (el matching ya lo filtra)');
select lives_ok($$select public.upsert_driver_location(-63.18, -17.78, null, null, false)$$, 'SOAT vencido: puede ponerse fuera de línea');
select throws_ok($$select public.upsert_driver_location(-63.18, -17.78)$$, 'P0001', 'documents_expired', 'SOAT vencido: no puede volver a ponerse en línea');
select pg_temp.login(pg_temp.id('e4'));
select lives_ok($$select public.upsert_driver_location(-63.18, -17.78, null, null, false)$$, 'sin inspección: puede ponerse fuera de línea');
select throws_ok($$select public.upsert_driver_location(-63.18, -17.78)$$, 'P0001', 'documents_expired', 'sin inspección: no puede ponerse en línea');
select pg_temp.login(pg_temp.id('e1'));
select lives_ok($$select public.upsert_driver_location(-63.18, -17.78)$$, 'documentos vigentes: se pone en línea');
select throws_ok(format($$select public.make_offer(%L, 999)$$, pg_temp.g('ra')), 'P0001', 'fare_below_minimum', 'oferta bajo el mínimo del tipo x zona');
reset role;
delete from public.fare_rates where kind = 'taxi' and zone = 'urban';
select pg_temp.login(pg_temp.id('e1'));
select throws_ok(format($$select public.make_offer(%L, 1200)$$, pg_temp.g('ra')), 'P0001', 'config_missing', 'sin tarifa para (tipo, zona): config_missing');
reset role;
insert into public.fare_rates (kind, zone, base_cents, per_km_cents, per_min_cents, min_fare_cents) values ('taxi', 'urban', 500, 300, 50, 1000);
select pg_temp.login(pg_temp.id('e2'));
select throws_ok(format($$select public.make_offer(%L, 1200)$$, pg_temp.g('ra')), 'P0001', 'vehicle_kind_mismatch', 'la moto no oferta a un pedido de taxi');
select throws_ok(format($$select public.make_offer(%L, 499)$$, pg_temp.g('rb')), 'P0001', 'fare_below_minimum', 'oferta de moto bajo su mínimo');
select lives_ok(format($$select public.make_offer(%L, 500)$$, pg_temp.g('rb')), 'la moto oferta en su mínimo (bajo el mínimo global)');
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select pg_temp.put('oe1', public.make_offer(%L, 1200))$$, pg_temp.g('ra')), 'e1 oferta al pedido de taxi');
reset role;
-- Oferta de e3 (SOAT vencido) colada directamente: accept_offer la rechaza.
insert into public.ride_offers (id, ride_id, driver_id, price_cents, expires_at)
values (pg_temp.id('c3'), pg_temp.g('ra'), pg_temp.id('e3'), 1100, now() + interval '45 s');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.accept_offer(%L)$$, pg_temp.id('c3')), 'P0001', 'documents_expired', 'accept_offer rechaza al conductor con SOAT vencido');

-- get_ride_offers (9)
select is((select count(*)::int from public.get_ride_offers(pg_temp.g('ra'))), 1, 'el pasajero ve solo la oferta con documentos vigentes (la de SOAT vencido se oculta)');
select results_eq(format($$select (j->>'offer_id')::uuid, (j->>'price_cents')::int, j->>'vehicle_kind', j->>'ownership', (j->>'soat_valid')::bool,
  (j->>'inspection_valid')::bool, (j->>'ruat_registered')::bool, j->>'union_member_number', j->>'vehicle_plate'
  from public.get_ride_offers(%L) j where (j->>'offer_id')::uuid = %L$$, pg_temp.g('ra'), pg_temp.g('oe1')),
  $$values (pg_temp.g('oe1'), 1200, 'taxi', 'hired', true, true, true, 'S-1', '1111AAA')$$, 'insignias del conductor válido (booleanas)');
select is((select count(*)::int from public.get_ride_offers(pg_temp.g('ra')) j where (j->>'offer_id')::uuid = pg_temp.id('c3')), 0, 'oferta de conductor con SOAT vencido no se lista');
select ok(not exists (select 1 from public.get_ride_offers(pg_temp.g('ra')) j
  where j ?| array['ruat', 'owner_name', 'soat_expires_at', 'inspection_expires_at', 'ci_number', 'license_number']), 'sin claves crudas');
select ok(not exists (select 1 from public.get_ride_offers(pg_temp.g('ra')) j
  where j::text ~ '(R-123|Secreto|LIC-999|CI-999)'), 'sin valores crudos (RUAT, dueño, licencia, CI)');
select pg_temp.login(pg_temp.id('b1'));
select throws_ok(format($$select * from public.get_ride_offers(%L)$$, pg_temp.g('ra')), '42501', 'not_allowed', 'otro pasajero no ve las ofertas');
select pg_temp.login(pg_temp.id('e1'));
select throws_ok(format($$select * from public.get_ride_offers(%L)$$, pg_temp.g('ra')), '42501', 'not_allowed', 'el conductor no usa get_ride_offers');
select throws_ok($$select owner_name from public.vehicles$$, '42501', null, 'owner_name no legible por API');
select throws_ok($$select inspection_expires_at from public.vehicles$$, '42501', null, 'inspection_expires_at no legible por API');

-- Recargo 0 bajo el km libre; tipo del vehículo activo cambiado tras la oferta (los documentos se reponen: cambiar el tipo los anula)
reset role;
update public.service_kinds set pickup_free_m = 5000 where kind = 'taxi';
select pg_temp.login(pg_temp.id('e1'));
select is((select (j->>'pickup_surcharge_cents')::int from public.get_nearby_requests() j), 0, 'distancia < pickup_free_m: recargo 0');
reset role;
update public.service_kinds set pickup_free_m = 1000 where kind = 'taxi';
update public.vehicles set kind = 'taxi' where plate = '2222BBB';
update public.vehicles set soat_expires_at = current_date + 365, inspection_expires_at = current_date + 365 where plate = '2222BBB';
select pg_temp.login(pg_temp.id('b1'));
select is((select count(*)::int from public.get_ride_offers(pg_temp.g('rb'))), 0, 'oferta de un conductor cuyo vehículo activo cambió de tipo: oculta');
select throws_ok(format($$select public.accept_offer(%L)$$, (select id from public.ride_offers where ride_id = pg_temp.g('rb') and driver_id = pg_temp.id('e2'))),
  'P0001', 'vehicle_kind_mismatch', 'accept_offer rechaza si el tipo del vehículo activo difiere del pedido');
reset role;
update public.vehicles set kind = 'moto' where plate = '2222BBB';
update public.vehicles set soat_expires_at = current_date + 365, inspection_expires_at = current_date + 365 where plate = '2222BBB';

-- PIN de abordaje (15)
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('oe1')), 'a1 acepta la oferta de e1');
reset role;
select ok(pg_temp.pin(pg_temp.g('ra')) ~ '^[0-9]{4}$', 'el PIN de 4 dígitos se generó al aceptar');
select pg_temp.login(pg_temp.id('e1'));
select throws_ok($$select * from private.ride_pins$$, '42501', null, 'el conductor no lee el PIN por tabla');
select throws_ok(format($$select public.get_my_ride_pin(%L)$$, pg_temp.g('ra')), '42501', 'not_allowed', 'el conductor no obtiene el PIN por RPC');
select pg_temp.login(pg_temp.id('b1'));
select throws_ok(format($$select public.get_my_ride_pin(%L)$$, pg_temp.g('ra')), '42501', 'not_allowed', 'otro pasajero no obtiene el PIN');
select pg_temp.login(pg_temp.id('a1'));
select is(public.get_my_ride_pin(pg_temp.g('ra')), pg_temp.pin(pg_temp.g('ra')), 'el pasajero obtiene su PIN');
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select public.driver_arrived(%L)$$, pg_temp.g('ra')), 'e1 llegó');
select is(public.start_ride(pg_temp.g('ra'), pg_temp.wrong_pin(pg_temp.g('ra'))), '{"ok": false, "error": "invalid_pin", "attempts_left": 4}'::jsonb, 'PIN incorrecto: invalid_pin con 4 intentos restantes');
select is(pg_temp.attempts(pg_temp.g('ra')), 1, 'el intento fallido quedó contado (no se revierte)');
select is((select array_agg(public.start_ride(pg_temp.g('ra'), pg_temp.wrong_pin(pg_temp.g('ra')))->>'error' order by g) from generate_series(1, 4) g),
  array['invalid_pin', 'invalid_pin', 'invalid_pin', 'pin_locked'], 'el 5.º fallo bloquea');
select is(public.start_ride(pg_temp.g('ra'), pg_temp.pin(pg_temp.g('ra'))), '{"ok": false, "error": "pin_locked", "attempts_left": 0}'::jsonb, 'bloqueado: ni el PIN correcto inicia');
reset role;
select is((select status::text from public.rides where id = pg_temp.g('ra')), 'driver_arrived', 'el viaje sigue sin iniciar');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.cancel_ride(%L, 'PIN bloqueado')$$, pg_temp.g('ra')), 'el pasajero aún puede cancelar');
-- Camino feliz con PIN correcto.
select lives_ok($$select pg_temp.put('ra2', public.create_ride(-63.2038, -17.78, -63.18, -17.79, 'Casa', 'Centro', 1000))$$, 'a1 pide otro viaje');
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select pg_temp.put('oe2', public.make_offer(%L, 1200))$$, pg_temp.g('ra2')), 'e1 oferta');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('oe2')), 'a1 acepta');
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select public.driver_arrived(%L)$$, pg_temp.g('ra2')), 'e1 llegó otra vez');
select is(public.start_ride(pg_temp.g('ra2'), pg_temp.pin(pg_temp.g('ra2'))), '{"ok": true}'::jsonb, 'PIN correcto: inicia el viaje');
reset role;
select is((select status::text from public.rides where id = pg_temp.g('ra2')), 'in_progress', 'viaje en curso');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.get_my_ride_pin(%L)$$, pg_temp.g('ra2')), 'P0001', 'invalid_transition', 'en curso ya no se entrega el PIN');

-- Contacto de confianza (14)
select lives_ok($$select public.set_my_trusted_contact('Mamá', '+591 7123-4567')$$, 'a1 guarda su contacto de confianza');
select results_eq($$select * from public.get_my_trusted_contact()$$, $$values ('Mamá', '59171234567')$$, 'get devuelve el contacto normalizado');
select lives_ok($$select public.set_my_trusted_contact('Papá', '61234567')$$, 'a1 lo reemplaza con formato local');
select results_eq($$select * from public.get_my_trusted_contact()$$, $$values ('Papá', '59161234567')$$, 'queda uno solo, el nuevo');
select throws_ok($$select public.set_my_trusted_contact('Papá', '123')$$, 'P0001', 'invalid_phone', 'teléfono inválido rechazado');
select throws_ok($$select public.set_my_trusted_contact('  ', '71234567')$$, 'P0001', 'invalid_input', 'nombre vacío rechazado');
select throws_ok($$select public.set_my_trusted_contact(repeat('x', 61), '71234567')$$, 'P0001', 'invalid_input', 'nombre > 60 rechazado');
select pg_temp.login(pg_temp.id('b1'));
select is((select count(*)::int from public.get_my_trusted_contact()), 0, 'otro usuario no ve el contacto ajeno');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select pg_temp.put('sos', public.trigger_sos(-63.18, -17.78, '11111111-1111-1111-1111-111111111111'))$$, 'a1 dispara un SOS');
select throws_ok(format($$select * from public.admin_get_sos_contact(%L)$$, pg_temp.g('sos')), '42501', 'not_allowed', 'un no-admin no lee el contacto del SOS');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select results_eq(format($$select * from public.admin_get_sos_contact(%L)$$, pg_temp.g('sos')), $$values ('Papá', '59161234567')$$, 'el admin lee el contacto de confianza del SOS');
select throws_ok($$select * from public.admin_get_sos_contact(gen_random_uuid())$$, 'P0001', 'sos_not_found', 'SOS inexistente');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select public.clear_my_trusted_contact()$$, 'a1 borra su contacto');
select is((select count(*)::int from public.get_my_trusted_contact()), 0, 'sin contacto tras borrar');

-- Cuentas anónimas rechazadas (7)
reset role;
select pg_temp.login(pg_temp.id('f1'), null, true);
select throws_ok($$select * from public.quote_fare('taxi', -63.18, -17.78, -63.19, -17.79, 5000, 600)$$, '42501', 'not_allowed', 'anon: quote_fare');
select throws_ok($$select public.set_my_trusted_contact('Mamá', '71234567')$$, '42501', 'not_allowed', 'anon: set_my_trusted_contact');
select throws_ok($$select * from public.get_my_trusted_contact()$$, '42501', 'not_allowed', 'anon: get_my_trusted_contact');
select throws_ok($$select public.clear_my_trusted_contact()$$, '42501', 'not_allowed', 'anon: clear_my_trusted_contact');
select throws_ok($$select * from public.get_ride_offers(gen_random_uuid())$$, '42501', 'not_allowed', 'anon: get_ride_offers');
select throws_ok($$select public.get_my_ride_pin(gen_random_uuid())$$, '42501', 'not_allowed', 'anon: get_my_ride_pin');
select throws_ok($$select * from public.admin_get_sos_contact(gen_random_uuid())$$, '42501', 'not_allowed', 'anon: admin_get_sos_contact');

-- Escritura de configuración y vehículos (9)
reset role;
select pg_temp.login(pg_temp.id('a1'));
with u as (update public.service_kinds set search_radius_m = 5000 returning 1) select is((select count(*) from u), 0::bigint, 'no-admin no escribe service_kinds');
with u as (update public.fare_rates set per_km_cents = 1 returning 1) select is((select count(*) from u), 0::bigint, 'no-admin no escribe fare_rates');
select throws_ok($$insert into public.fare_zones (kind, name, area) values ('airport', 'x', 'SRID=4326;POLYGON((0 0, 0 1, 1 1, 0 0))')$$, '42501', null, 'fare_zones sin escritura por API');
select pg_temp.login(pg_temp.id('ad'), 'admin');
with u as (update public.fare_rates set per_km_cents = 310 where kind = 'taxi' and zone = 'urban' returning 1) select is((select count(*) from u), 1::bigint, 'el admin edita fare_rates');
reset role;
select is((select count(*)::int from public.config_audit where new->>'kind' = 'taxi' and new->>'zone' = 'urban' and (new->>'per_km_cents')::int = 310
  and (old->>'per_km_cents')::int = 300), 1, 'el cambio quedó en config_audit');
-- Vehículos: e5 (pendiente) registra una moto como chofer.
select pg_temp.login(pg_temp.id('e5'));
select throws_ok($$insert into public.vehicles (driver_id, plate, kind, ownership, owner_name)
  values (pg_temp.id('e5'), '5555EEE', 'moto', 'hired', 'Don Pedro')$$, '42501', null, 'el conductor no inserta vehículos directo (va por submit_driver_application)');
select throws_ok($$insert into public.vehicles (driver_id, plate, soat_expires_at) values (pg_temp.id('e5'), '7777GGG', current_date + 100)$$, '42501', null, 'insertar soat_expires_at desde la app: permission denied');
select throws_ok($$insert into public.vehicles (driver_id, plate, inspection_expires_at) values (pg_temp.id('e5'), '7777GGG', current_date + 100)$$, '42501', null, 'insertar inspection_expires_at desde la app: permission denied');
reset role;
insert into public.vehicles (driver_id, plate, kind, ownership, owner_name) values (pg_temp.id('e5'), '5555EEE', 'moto', 'hired', 'Don Pedro');
select throws_ok($$insert into public.vehicles (driver_id, plate, ownership) values (pg_temp.id('e5'), '6666FFF', 'hired')$$, '23514', null, 'chofer sin nombre del dueño rechazado (CHECK)');
select pg_temp.login(pg_temp.id('e5'));
select is((select kind::text || '/' || ownership::text from public.vehicles where plate = '5555EEE'), 'moto/hired', 'kind y ownership legibles por el conductor');

-- Vigencia de documentos: solo admin (12)
reset role;
select pg_temp.login(pg_temp.id('e1'));
select throws_ok($$update public.vehicles set soat_expires_at = current_date + 900 where plate = '1111AAA'$$, '42501', null, 'el conductor no cambia soat_expires_at');
select throws_ok($$update public.vehicles set inspection_expires_at = current_date + 900 where plate = '1111AAA'$$, '42501', null, 'el conductor no cambia inspection_expires_at');
select throws_ok(format($$select * from public.admin_get_vehicle_docs(%L)$$, gen_random_uuid()), '42501', 'not_allowed', 'un no-admin no lee los documentos del vehículo');
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, current_date + 30, current_date + 30)$$, gen_random_uuid()), '42501', 'not_allowed', 'un no-admin no fija las fechas');
select pg_temp.login(pg_temp.id('f1'), null, true);
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, current_date + 30, current_date + 30)$$, gen_random_uuid()), '42501', 'not_allowed', 'anon: admin_set_vehicle_docs');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select results_eq($$select ruat, kind::text, ownership::text, owner_name from public.admin_get_vehicle_docs((select id from public.vehicles where plate = '1111AAA'))$$,
  $$values ('R-123', 'taxi', 'hired', 'Dueño Secreto')$$, 'el admin lee ruat, tipo, propiedad y dueño');
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, null, current_date + 30)$$, gen_random_uuid()), 'P0001', 'invalid_input', 'fecha nula rechazada');
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, current_date + 30, current_date + 4000)$$, gen_random_uuid()), 'P0001', 'invalid_input', 'fecha absurda (> 10 años) rechazada');
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, current_date + 30, current_date + 30)$$, gen_random_uuid()), 'P0001', 'vehicle_not_found', 'vehículo inexistente');
select lives_ok($$select public.admin_set_vehicle_docs((select id from public.vehicles where plate = '3333CCC'), current_date + 60, current_date + 90)$$, 'el admin renueva los documentos de e3');
select results_eq($$select soat_expires_at - current_date, inspection_expires_at - current_date from public.admin_get_vehicle_docs((select id from public.vehicles where plate = '3333CCC'))$$,
  $$values (60, 90)$$, 'las fechas quedaron fijadas');
reset role;
-- e2 deja vencer su SOAT estando en línea: el latido sigue sin error pero deja de ser emparejado.
update public.vehicles set soat_expires_at = current_date - 2 where plate = '2222BBB';
select pg_temp.login(pg_temp.id('e2'));
select lives_ok($$select public.upsert_driver_location(-63.18, -17.78)$$, 'e2 en línea con SOAT recién vencido: el latido no falla');
reset role;
select is((select count(*)::int from private.nearby_driver_ids(pg_temp.g('rb'))), 0, 'y ya no es emparejado');

-- Vehículo sin fechas (alta desde la app): no se empareja hasta que el admin las fija.
update public.drivers set status = 'approved', union_member_number = 'S-5' where profile_id = pg_temp.id('e5');
insert into public.driver_locations (driver_id, location, is_online, updated_at) values (pg_temp.id('e5'), 'SRID=4326;POINT(-63.180 -17.780)', true, now());
select is((select count(*)::int from private.nearby_driver_ids(pg_temp.g('rb')) where driver_id = pg_temp.id('e5')), 0, 'vehículo sin fechas: no emparejado');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select public.admin_set_vehicle_docs((select id from public.vehicles where plate = '5555EEE'), current_date + 60, current_date + 60);
reset role;
select is((select count(*)::int from private.nearby_driver_ids(pg_temp.g('rb')) where driver_id = pg_temp.id('e5')), 1, 'tras admin_set_vehicle_docs: emparejado');
-- Cambiar la placa invalida la vigencia (el conductor no escribe vehicles directo: solo vía submit_driver_application).
update public.drivers set status = 'pending' where profile_id = pg_temp.id('e5');
select pg_temp.login(pg_temp.id('e5'));
select throws_ok($$update public.vehicles set plate = '5555EEF' where plate = '5555EEE'$$, '42501', null, 'el conductor no edita la placa directo');
reset role;
update public.vehicles set plate = '5555EEF' where plate = '5555EEE';
select is((select count(*)::int from public.vehicles where plate = '5555EEF' and soat_expires_at is null and inspection_expires_at is null), 1, 'cambiar la placa deja las vigencias en NULL');
-- Sin fila en service_kinds: config_missing (no un NULL silencioso).
delete from public.service_kinds where kind = 'moto';
select pg_temp.login(pg_temp.id('a1'));
select throws_ok($$select public.create_ride(-63.2038, -17.78, -63.18, -17.79, 'Casa', 'Centro', 500, 1::smallint, null, 'moto')$$, 'P0001', 'config_missing', 'sin service_kinds: config_missing');
reset role;

select * from finish();
rollback;
