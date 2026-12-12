begin;
select plan(48);

-- Usuarios (ids hex): a1 pasajero del viaje, b1 otro pasajero, c1 conductor del viaje, d2 otro conductor, f1 anónimo.
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591710' || lpad(n::text, 5, '0'), p = 'f1'
from unnest(array['a1','b1','c1','d2','f1']) with ordinality as t(p, n);
insert into public.profiles (id, full_name) values (pg_temp.id('a1'), 'Pasa Jero Secreto'), (pg_temp.id('b1'), 'Otro Pasajero'),
  (pg_temp.id('c1'), 'Carlos Alberto Mamani Quispe'), (pg_temp.id('d2'), 'Dos Conductor')
on conflict (id) do update set full_name = excluded.full_name;
insert into private.contact_phones (profile_id, phone) select p.id, '591710' || lpad(row_number() over (order by p.id)::text, 5, '0') from public.profiles p;
insert into public.drivers (profile_id, status, union_member_number, license_number, ci_number) values
  (pg_temp.id('c1'), 'approved', 'S-77', 'LIC-1', 'CI-1'), (pg_temp.id('d2'), 'approved', 'S-78', 'LIC-2', 'CI-2');
insert into public.vehicles (driver_id, plate, brand, model, color, soat_expires_at, inspection_expires_at) values
  (pg_temp.id('c1'), '4321ABC', 'Toyota', 'Corolla', 'Blanco', current_date + 365, current_date + 365),
  (pg_temp.id('d2'), '9999ZZZ', 'Nissan', 'Sentra', 'Rojo', current_date + 365, current_date + 365);
insert into public.driver_locations (driver_id, location, heading, is_online, updated_at) values
  (pg_temp.id('c1'), 'SRID=4326;POINT(-63.180 -17.780)', 90, true, now()), (pg_temp.id('d2'), 'SRID=4326;POINT(-63.500 -17.500)', 10, true, now());

create function pg_temp.login(u uuid, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;
create function pg_temp.put(k text, v text) returns text language sql as $$ select set_config('t.' || k, v, true) $$;
create function pg_temp.g(k text) returns text language sql as $$ select current_setting('t.' || k) $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, boolean), pg_temp.as_anon(), pg_temp.put(text, text), pg_temp.g(text) to public;


-- Privilegios y esquema (6)
select ok(has_function_privilege('authenticated', 'public.send_ride_message(uuid, text, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.send_ride_message(uuid, text, uuid)', 'execute'), 'send_ride_message solo authenticated');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')), array['get_shared_trip'], 'anon solo ejecuta get_shared_trip');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p', 'f') and has_any_column_privilege('anon', c.oid, 'select')), 0, 'anon sin SELECT en public');
select ok(not has_table_privilege('authenticated', 'public.ride_messages', 'insert') and not has_table_privilege('authenticated', 'public.ride_messages', 'update')
  and not has_table_privilege('authenticated', 'public.ride_messages', 'delete'), 'nadie escribe directo');
select ok((select relrowsecurity from pg_class where oid = 'public.ride_messages'::regclass), 'ride_messages con RLS');
select throws_ok($$insert into public.ride_messages (id, ride_id, sender_id, code) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'otro')$$, '23514', null, 'el check cierra los códigos');

-- Tokens push para ver el encolado; d2 queda cerca para poder ofertar y no ser elegido
insert into private.push_tokens (token, user_id, platform) values (repeat('p', 40), pg_temp.id('a1'), 'android'), (repeat('c', 40), pg_temp.id('c1'), 'android');
update public.driver_locations set location = 'SRID=4326;POINT(-63.181 -17.781)', updated_at = now() where driver_id = pg_temp.id('d2');

-- Viaje en requested: nadie escribe (2)
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select pg_temp.put('r1', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa secreta', 'Plaza 24 de Septiembre', 1500)::text)$$, 'p1 crea el viaje');
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_transition', 'en requested no se manda');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select pg_temp.put('o1', public.make_offer(%L, 1500)::text)$$, pg_temp.g('r1')), 'c1 oferta');
select pg_temp.login(pg_temp.id('d2'));
select lives_ok(format($$select public.make_offer(%L, 1600)$$, pg_temp.g('r1')), 'd2 también oferta (no será elegido)');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('o1')), 'p1 acepta a c1');
reset role;
delete from private.push_outbox;
delete from realtime.messages;

-- Permisos y códigos (10)
select pg_temp.login(pg_temp.id('b1'));
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), '42501', 'not_allowed', 'tercero ajeno no manda');
select pg_temp.login(pg_temp.id('d2'));
select throws_ok(format($$select public.send_ride_message(%L, 'arriving', gen_random_uuid())$$, pg_temp.g('r1')), '42501', 'not_allowed', 'conductor no elegido no manda');
select pg_temp.login(pg_temp.id('f1'), true);
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), '42501', 'not_allowed', 'anónimo ajeno no manda');
select pg_temp.login(pg_temp.id('a1'), true);
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), '42501', 'not_allowed', 'el pasajero del viaje en sesión anónima tampoco');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.send_ride_message(%L, 'arriving', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_code', 'pasajero no usa códigos del conductor');
select throws_ok(format($$select public.send_ride_message(%L, 'hola', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_input', 'código desconocido');
select throws_ok(format($$select public.send_ride_message(%L, null, gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_input', 'código nulo');
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_code', 'conductor no usa códigos del pasajero');
select throws_ok($$select public.send_ride_message('99999999-9999-9999-9999-999999999999', 'arriving', gen_random_uuid())$$, 'P0001', 'ride_not_found', 'viaje inexistente');
reset role;
select is((select count(*)::int from public.ride_messages), 0, 'ningún intento rechazado guardó algo');

-- Envío en assigned, push y Broadcast (9)
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.send_ride_message(%L, 'arriving', %L)$$, pg_temp.g('r1'), pg_temp.id('e5')), 'conductor manda en assigned');
reset role;
select is((select count(*)::int from private.push_outbox where kind = 'ride_message' and user_id = pg_temp.id('a1')), 1, 'push encolado al pasajero');
select is((select payload from private.push_outbox where kind = 'ride_message'),
  jsonb_build_object('ride_id', pg_temp.g('r1'), 'message_id', pg_temp.id('e5'), 'code', 'arriving', 'from', 'driver'), 'payload mínimo, sin nombres ni direcciones');
select is((select count(*)::int from realtime.messages where event = 'ride_message' and topic = 'rider:' || pg_temp.id('a1') and payload ->> 'code' = 'arriving'), 1, 'Broadcast al canal del pasajero');
select is((select count(*)::int from realtime.messages where event = 'ride_message' and topic <> 'rider:' || pg_temp.id('a1')), 0, 'y a ningún otro canal');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.send_ride_message(%L, 'arriving', %L)$$, pg_temp.g('r1'), pg_temp.id('e5')), 'reintento con el mismo client_id: ok');
reset role;
select is((select count(*)::int from private.push_outbox where kind = 'ride_message') + (select count(*)::int from realtime.messages where event = 'ride_message'), 2, 'el reintento no duplica push ni Broadcast');
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'outside', %L)$$, pg_temp.g('r1'), pg_temp.id('e5')), 'P0001', 'invalid_input', 'mismo id con otro código: rechazo');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', %L)$$, pg_temp.g('r1'), pg_temp.id('e5')), 'P0001', 'invalid_input', 'el id de la otra parte no se reutiliza');

-- Límite de 5 s por remitente (4)
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'outside', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'message_rate_limited', 'segundo mensaje antes de 5 s');
reset role;
update public.ride_messages set created_at = clock_timestamp() - interval '4 seconds';
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'outside', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'message_rate_limited', 'a los 4 s sigue bloqueado');
reset role;
update public.ride_messages set created_at = clock_timestamp() - interval '6 seconds';
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.send_ride_message(%L, 'outside', %L)$$, pg_temp.g('r1'), pg_temp.id('e7')), 'a los 6 s pasa');
-- el límite es por remitente: el pasajero manda sin esperar (en driver_arrived)
reset role;
update public.rides set status = 'driver_arrived' where id = pg_temp.g('r1')::uuid;
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.send_ride_message(%L, 'coming_2min', %L)$$, pg_temp.g('r1'), pg_temp.id('e6')), 'pasajero manda en driver_arrived sin esperar al conductor');
reset role;
select is((select count(*)::int from private.push_outbox where kind = 'ride_message' and user_id = pg_temp.id('c1')), 1, 'push al conductor');

-- Lectura por RLS (5)
select pg_temp.login(pg_temp.id('a1'));
select is((select count(*)::int from public.ride_messages), 3, 'el pasajero lee todos');
select pg_temp.login(pg_temp.id('c1'));
select is((select count(*)::int from public.ride_messages), 3, 'el conductor lee todos');
select pg_temp.login(pg_temp.id('b1'));
select is((select count(*)::int from public.ride_messages), 0, 'ajeno no lee');
select pg_temp.login(pg_temp.id('d2'));
select is((select count(*)::int from public.ride_messages), 0, 'el conductor que ofertó y no fue elegido no lee');
select pg_temp.login(pg_temp.id('f1'), true);
select is((select count(*)::int from public.ride_messages), 0, 'anónimo ajeno no lee');

-- Tope de 20 por viaje y remitente (5): el 20 pasa, el 21 no, y el otro sigue pudiendo
reset role;
update public.ride_messages set created_at = clock_timestamp() - interval '1 hour';
insert into public.ride_messages (id, ride_id, sender_id, code, created_at)
select gen_random_uuid(), pg_temp.g('r1')::uuid, pg_temp.id('a1'), 'at_door', clock_timestamp() - interval '1 hour' from generate_series(1, 18); -- a1: e6 + 18 = 19
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), 'el mensaje 20 del pasajero pasa (el conductor tiene 2: no se suman)');
reset role;
update public.ride_messages set created_at = clock_timestamp() - interval '1 hour';
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'too_many_messages', 'el 21 topa');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.send_ride_message(%L, 'traffic', gen_random_uuid())$$, pg_temp.g('r1')), 'el conductor sigue pudiendo');
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', %L)$$, pg_temp.g('r1'), pg_temp.id('e6')), 'P0001', 'invalid_code', 'el tope no deja pasar códigos cruzados');
reset role;
-- viaje viejo de las mismas partes: un client_id ya usado en otro viaje no se reutiliza
insert into public.rides (id, passenger_id, driver_id, vehicle_id, accepted_offer_id, origin, destination, offered_fare_cents, final_fare_cents, status, expires_at, assigned_at, driver_arrived_at, started_at, completed_at)
select gen_random_uuid(), passenger_id, driver_id, vehicle_id, accepted_offer_id, origin, destination, offered_fare_cents, coalesce(final_fare_cents, offered_fare_cents), 'completed', expires_at, assigned_at, driver_arrived_at, started_at, now() from public.rides where id = pg_temp.g('r1')::uuid;
select pg_temp.put('r0', (select id::text from public.rides where status = 'completed' and passenger_id = pg_temp.id('a1')));
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.send_ride_message(%L, 'coming_2min', %L)$$, pg_temp.g('r0'), pg_temp.id('e6')), 'P0001', 'invalid_input', 'mismo id en otro viaje: rechazo');

-- Estados cerrados (3)
reset role;
update public.rides set status = 'in_progress' where id = pg_temp.g('r1')::uuid;
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'outside', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_transition', 'en in_progress no se manda');
reset role;
update public.rides set status = 'cancelled_passenger' where id = pg_temp.g('r1')::uuid;
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'outside', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_transition', 'cancelado no se manda');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r0')), 'P0001', 'invalid_transition', 'completado no se manda');

select * from finish();
rollback;
