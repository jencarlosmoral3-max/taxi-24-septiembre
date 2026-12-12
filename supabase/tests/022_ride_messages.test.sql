begin;
select plan(35);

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

-- Tokens push para ver el encolado
insert into private.push_tokens (token, user_id, platform) values (repeat('p', 40), pg_temp.id('a1'), 'android'), (repeat('c', 40), pg_temp.id('c1'), 'android');

-- Viaje en requested: nadie escribe
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select pg_temp.put('r1', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa secreta', 'Plaza 24 de Septiembre', 1500)::text)$$, 'p1 crea el viaje');
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_transition', 'en requested no se manda');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select pg_temp.put('o1', public.make_offer(%L, 1500)::text)$$, pg_temp.g('r1')), 'd1 oferta');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('o1')), 'p1 acepta');
reset role;
delete from private.push_outbox;

-- Permisos y códigos (8)
select pg_temp.login(pg_temp.id('b1'));
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), '42501', 'not_allowed', 'tercero ajeno no manda');
select pg_temp.login(pg_temp.id('d2'));
select throws_ok(format($$select public.send_ride_message(%L, 'arriving', gen_random_uuid())$$, pg_temp.g('r1')), '42501', 'not_allowed', 'otro conductor no manda');
select pg_temp.login(pg_temp.id('f1'), true);
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), '42501', 'not_allowed', 'anónimo no manda');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.send_ride_message(%L, 'arriving', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_code', 'pasajero no usa códigos del conductor');
select throws_ok(format($$select public.send_ride_message(%L, 'hola', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_input', 'código desconocido');
select throws_ok(format($$select public.send_ride_message(%L, null, gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_input', 'código nulo');
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_code', 'conductor no usa códigos del pasajero');
select throws_ok($$select public.send_ride_message('99999999-9999-9999-9999-999999999999', 'arriving', gen_random_uuid())$$, 'P0001', 'ride_not_found', 'viaje inexistente');

-- Envío en assigned + push (7)
select lives_ok(format($$select public.send_ride_message(%L, 'arriving', %L)$$, pg_temp.g('r1'), pg_temp.id('e5')), 'conductor manda en assigned');
reset role;
select is((select count(*)::int from private.push_outbox where kind = 'ride_message' and user_id = pg_temp.id('a1')), 1, 'push encolado al pasajero');
reset role;
select is((select payload from private.push_outbox where kind = 'ride_message'),
  jsonb_build_object('ride_id', pg_temp.g('r1'), 'message_id', pg_temp.id('e5'), 'code', 'arriving', 'from', 'driver'), 'payload mínimo, sin nombres ni direcciones');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.send_ride_message(%L, 'arriving', %L)$$, pg_temp.g('r1'), pg_temp.id('e5')), 'reintento con el mismo client_id: ok');
reset role;
select is((select count(*)::int from private.push_outbox where kind = 'ride_message'), 1, 'el reintento no duplica el push');
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'outside', %L)$$, pg_temp.g('r1'), pg_temp.id('e5')), 'P0001', 'invalid_input', 'mismo id con otro código: rechazo');
select throws_ok(format($$select public.send_ride_message(%L, 'outside', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'message_rate_limited', 'segundo mensaje antes de 5 s');
reset role;
select is((select count(*)::int from public.ride_messages), 1, 'solo una fila guardada');

-- Pasajero responde en driver_arrived; tope de 5 s por remitente, no global (4)
update public.rides set status = 'driver_arrived' where id = pg_temp.g('r1')::uuid;
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.send_ride_message(%L, 'coming_2min', %L)$$, pg_temp.g('r1'), pg_temp.id('e6')), 'pasajero manda en driver_arrived (el límite es por remitente)');
reset role;
select is((select count(*)::int from private.push_outbox where kind = 'ride_message' and user_id = pg_temp.id('c1')), 1, 'push al conductor');
-- Lectura por RLS (4)
select pg_temp.login(pg_temp.id('a1'));
select is((select count(*)::int from public.ride_messages), 2, 'el pasajero lee ambos');
select pg_temp.login(pg_temp.id('c1'));
select is((select count(*)::int from public.ride_messages), 2, 'el conductor lee ambos');
select pg_temp.login(pg_temp.id('b1'));
select is((select count(*)::int from public.ride_messages), 0, 'ajeno no lee');
select pg_temp.login(pg_temp.id('d2'));
select is((select count(*)::int from public.ride_messages), 0, 'otro conductor no lee');

-- Tope de 20 por viaje y remitente (2)
reset role;
update public.ride_messages set created_at = now() - interval '1 hour';
insert into public.ride_messages (id, ride_id, sender_id, code, created_at)
select gen_random_uuid(), pg_temp.g('r1')::uuid, pg_temp.id('a1'), 'at_door', now() - interval '1 hour' from generate_series(1, 19);
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.send_ride_message(%L, 'at_door', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'too_many_messages', 'pasajero con 20 mensajes: el 21 topa');
reset role;

-- Estados cerrados (2)
update public.rides set status = 'in_progress' where id = pg_temp.g('r1')::uuid;
update public.ride_messages set created_at = now() - interval '1 hour';
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'outside', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_transition', 'en in_progress no se manda');
reset role;
update public.rides set status = 'cancelled_passenger' where id = pg_temp.g('r1')::uuid;
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.send_ride_message(%L, 'outside', gen_random_uuid())$$, pg_temp.g('r1')), 'P0001', 'invalid_transition', 'cancelado no se manda');

select * from finish();
rollback;
