begin;
select plan(107);

-- Usuarios: pasajeros a1 b1 c1 d1; conductores e1 e2; ad admin con token; ae admin sin token; b2 no admin con token; f1 anónimo.
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous, raw_app_meta_data)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591700' || lpad(n::text, 5, '0'), p = 'f1',
       case when p in ('ad', 'ae') then '{"role":"admin"}'::jsonb else '{}'::jsonb end
from unnest(array['a1','b1','c1','d1','e1','e2','ad','ae','b2','f1','a2']) with ordinality as t(p, n);
insert into public.profiles (id, full_name) select pg_temp.id(p), 'U ' || p from unnest(array['a1','b1','c1','d1','e1','e2','ad','ae','b2','a2']) p
on conflict (id) do update set full_name = excluded.full_name;
insert into private.contact_phones (profile_id, phone)
select p.id, '591700' || lpad(row_number() over (order by p.id)::text, 5, '0') from public.profiles p;
insert into public.drivers (profile_id, status, union_member_number, license_number, ci_number) values
  (pg_temp.id('e1'), 'approved', 'S-1', 'LIC-1', 'CI-1'), (pg_temp.id('e2'), 'approved', 'S-2', 'LIC-2', 'CI-2');
insert into public.vehicles (driver_id, plate, soat_expires_at, inspection_expires_at) values
  (pg_temp.id('e1'), '1111EEE', current_date + 365, current_date + 365), (pg_temp.id('e2'), '2222EEE', current_date + 365, current_date + 365);
insert into public.driver_locations (driver_id, location, is_online, updated_at) values
  (pg_temp.id('e1'), 'SRID=4326;POINT(-63.180 -17.780)', true, now()), (pg_temp.id('e2'), 'SRID=4326;POINT(-63.185 -17.780)', true, now());
insert into private.push_tokens (token, user_id, platform) values
  (repeat('1', 40), pg_temp.id('e1'), 'android'), (repeat('a', 40), pg_temp.id('ad'), 'android'),
  (repeat('x', 40), pg_temp.id('b2'), 'android'), (repeat('p', 40), pg_temp.id('a1'), 'android'), (repeat('2', 40), pg_temp.id('e2'), 'android');

create function pg_temp.login(u uuid, app_role text default null, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon,
    'app_metadata', json_build_object('role', app_role))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.put(k text, v uuid) returns uuid language sql as $$ select set_config('t.' || k, v::text, true)::uuid $$;
create function pg_temp.g(k text) returns uuid language sql as $$ select current_setting('t.' || k)::uuid $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, text, boolean), pg_temp.put(text, uuid), pg_temp.g(text) to public;

-- Privilegios
select ok(has_function_privilege('authenticated', 'public.withdraw_offer(uuid)', 'execute') and not has_function_privilege('anon', 'public.withdraw_offer(uuid)', 'execute'), 'privilegios de withdraw_offer');
select ok(has_function_privilege('authenticated', 'public.admin_close_ride(uuid,text)', 'execute') and not has_function_privilege('anon', 'public.admin_close_ride(uuid,text)', 'execute'), 'privilegios de admin_close_ride');
select ok(not has_function_privilege('authenticated', 'private.push_kick_sos()', 'execute') and not has_function_privilege('anon', 'private.push_kick_sos()', 'execute'), 'push_kick_sos no es ejecutable por clientes');

-- create_ride: tope de 150 km (7)
select pg_temp.login(pg_temp.id('a1'));
select throws_ok($$select public.create_ride(-63.18, -17.78, -61.00, -17.78, 'Casa', 'Lejos', 5000)$$, 'P0001', 'invalid_route', 'más de 150 km en línea recta: invalid_route');
select lives_ok($$select pg_temp.put('r1', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500))$$, 'a1 crea el pedido r1');
select pg_temp.login(pg_temp.id('b1'));
select lives_ok($$select pg_temp.put('r2', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500))$$, 'b1 crea el pedido r2');

-- make_offer: una sola oferta activa por conductor entre pedidos (6)
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select pg_temp.put('o1', public.make_offer(%L, 1500))$$, pg_temp.g('r1')), 'e1 oferta a r1');
select lives_ok(format($$select pg_temp.put('o2', public.make_offer(%L, 1500))$$, pg_temp.g('r2')), 'e1 oferta a r2');
reset role;
select results_eq(format($$select id, status::text from public.ride_offers where driver_id = %L order by price_cents, created_at$$, pg_temp.id('e1')),
  format($$values (%L::uuid, 'withdrawn'), (%L::uuid, 'active')$$, pg_temp.g('o1'), pg_temp.g('o2')), 'la oferta de r1 quedó retirada y la de r2 activa');
select is((select count(*)::int from public.ride_offers where driver_id = pg_temp.id('e1') and status = 'active'), 1, 'una sola oferta activa por conductor');
select is((select count(*)::int from realtime.messages where event = 'offer_withdrawn' and topic = 'rider:' || pg_temp.id('a1') and payload->>'offer_id' = pg_temp.g('o1')::text), 1, 'a1 recibe offer_withdrawn');
select is((select count(*)::int from realtime.messages where event = 'offer_withdrawn' and topic = 'rider:' || pg_temp.id('b1')), 0, 'b1 (pedido de la oferta nueva) no recibe aviso');

-- withdraw_offer (10)
select pg_temp.login(pg_temp.id('e2'));
select throws_ok(format($$select public.withdraw_offer(%L)$$, pg_temp.g('o2')), 'P0001', 'offer_not_found', 'otro conductor no retira la oferta ajena');
select pg_temp.login(pg_temp.id('b1'));
select throws_ok(format($$select public.withdraw_offer(%L)$$, pg_temp.g('o2')), 'P0001', 'offer_not_found', 'el pasajero no retira ofertas');
select pg_temp.login(pg_temp.id('f1'), null, true);
select throws_ok(format($$select public.withdraw_offer(%L)$$, pg_temp.g('o2')), '42501', 'not_allowed', 'anónimo no retira');
select pg_temp.login(pg_temp.id('e1'));
select throws_ok($$select public.withdraw_offer('99999999-9999-9999-9999-999999999999')$$, 'P0001', 'offer_not_found', 'oferta inexistente');
select lives_ok(format($$select public.withdraw_offer(%L)$$, pg_temp.g('o2')), 'el dueño retira su oferta activa');
select lives_ok(format($$select public.withdraw_offer(%L)$$, pg_temp.g('o2')), 'retirar de nuevo es idempotente');
select lives_ok(format($$select public.withdraw_offer(%L)$$, pg_temp.g('o1')), 'retirar una ya retirada no falla');
reset role;
select is((select status::text from public.ride_offers where id = pg_temp.g('o2')), 'withdrawn', 'oferta retirada');
select is((select count(*)::int from realtime.messages where event = 'offer_withdrawn' and topic = 'rider:' || pg_temp.id('b1') and payload->>'offer_id' = pg_temp.g('o2')::text), 1, 'b1 recibe offer_withdrawn una sola vez');
select is((select count(*)::int from private.push_outbox where user_id in (pg_temp.id('a1'), pg_temp.id('b1')) and kind like 'offer_with%'), 0, 'offer_withdrawn no genera push');

-- accept_offer exige conductor en línea con ubicación fresca (4)
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select pg_temp.put('o3', public.make_offer(%L, 1500))$$, pg_temp.g('r1')), 'e1 oferta de nuevo a r1');
reset role;
update public.driver_locations set is_online = false where driver_id = pg_temp.id('e1');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('o3')), 'P0001', 'driver_unavailable', 'conductor offline: driver_unavailable');
reset role;
update public.driver_locations set is_online = true, updated_at = now() - interval '5 minutes' where driver_id = pg_temp.id('e1');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('o3')), 'P0001', 'driver_unavailable', 'ubicación vieja: driver_unavailable');
reset role;
update public.driver_locations set updated_at = now() where driver_id = pg_temp.id('e1');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('o3')), 'en línea y fresco: se acepta');

-- withdraw sobre oferta aceptada (1)
select pg_temp.login(pg_temp.id('e1'));
select throws_ok(format($$select public.withdraw_offer(%L)$$, pg_temp.g('o3')), 'P0001', 'offer_accepted', 'oferta aceptada: offer_accepted');

-- upsert_driver_location (4): con viaje activo la regla se mantiene aunque el ancla sea vieja; sin viaje y ancla > 2 min se reancla
reset role;
update public.driver_locations set updated_at = now() - interval '6 minutes' where driver_id = pg_temp.id('e1');
select pg_temp.login(pg_temp.id('e1'));
select throws_ok($$select public.upsert_driver_location(-62.5, -17.78)$$, 'P0001', 'implausible_location', 'con viaje activo y ancla de 6 min: sigue rechazado');
reset role;
update public.driver_locations set updated_at = now() - interval '10 seconds' where driver_id = pg_temp.id('e2');
select pg_temp.login(pg_temp.id('e2'));
select throws_ok($$select public.upsert_driver_location(-62.5, -17.78)$$, 'P0001', 'implausible_location', 'ancla de 10 s: salto rechazado');
reset role;
update public.driver_locations set updated_at = now() - interval '4 minutes' where driver_id = pg_temp.id('e2');
select pg_temp.login(pg_temp.id('e2'));
select throws_ok($$select public.upsert_driver_location(-62.5, -17.78)$$, 'P0001', 'implausible_location', 'ancla de 4 min: no se relaja (umbral 5 min)');
reset role;
update public.driver_locations set updated_at = now() - interval '6 minutes' where driver_id = pg_temp.id('e2');
select pg_temp.login(pg_temp.id('e2'));
select lives_ok($$select public.upsert_driver_location(-62.5, -17.78)$$, 'ancla de 6 min sin viaje: se acepta');
reset role;
select ok((select extensions.st_x(location::extensions.geometry) from public.driver_locations where driver_id = pg_temp.id('e2')) > -62.6 and (select updated_at > now() - interval '5 seconds' from public.driver_locations where driver_id = pg_temp.id('e2')), 'el ancla se reseteó a la posición nueva');
update public.driver_locations set location = 'SRID=4326;POINT(-63.185 -17.780)', updated_at = now() where driver_id = pg_temp.id('e2');

-- cancel_ride idempotente (7)
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select public.cancel_ride(%L, 'se averió')$$, pg_temp.g('r1')), 'e1 cancela el viaje asignado');
select lives_ok(format($$select public.cancel_ride(%L)$$, pg_temp.g('r1')), 'el conductor cancela de nuevo: idempotente');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.cancel_ride(%L)$$, pg_temp.g('r1')), 'P0001', 'invalid_transition', 'el pasajero no cancela un cancelled_driver');
select pg_temp.login(pg_temp.id('b1'));
select lives_ok(format($$select public.cancel_ride(%L)$$, pg_temp.g('r2')), 'b1 cancela r2');
select lives_ok(format($$select public.cancel_ride(%L)$$, pg_temp.g('r2')), 'b1 cancela otra vez: idempotente');
reset role;
update public.rides set status = 'expired' where id = pg_temp.g('r2');
select pg_temp.login(pg_temp.id('b1'));
select lives_ok(format($$select public.cancel_ride(%L)$$, pg_temp.g('r2')), 'el pasajero cancela un pedido ya vencido: idempotente');
select pg_temp.login(pg_temp.id('f1'), null, true);
select throws_ok(format($$select public.cancel_ride(%L)$$, pg_temp.g('r2')), '42501', 'not_allowed', 'anónimo no cancela');

-- create_ride: cancelled_driver no cuenta en el límite de 5 por 10 min (3)
reset role;
insert into public.rides (passenger_id, origin, destination, offered_fare_cents, status, created_at, expires_at, cancelled_at)
select pg_temp.id('c1'), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 1000, 'cancelled_passenger', now() - interval '5 minutes' + i * interval '1 second', now() + interval '1 minute', now()
from generate_series(1, 4) i;
-- c1 tiene 4 cancelados propios; r1 (a1, cancelled_driver) cuenta 0 para a1: a1 con 4 cancelled_passenger + r1 sigue pudiendo crear.
insert into public.rides (passenger_id, origin, destination, offered_fare_cents, status, created_at, expires_at, cancelled_at)
select pg_temp.id('a1'), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 1000, 'cancelled_passenger', now() - interval '5 minutes' + i * interval '1 second', now() + interval '1 minute', now()
from generate_series(1, 4) i;
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select pg_temp.put('r5', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500))$$, '4 cancelados propios + 1 cancelled_driver: no hay rate_limited');
select lives_ok(format($$select public.cancel_ride(%L)$$, pg_temp.g('r5')), 'a1 cancela r5');
select throws_ok($$select public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500)$$, 'P0001', 'rate_limited', 'con 5 propios no cancelled_driver sí hay rate_limited');

-- create_ride: tope absoluto de 15 por 10 min contando también cancelled_driver (3)
reset role;
do $$
declare i int; v_r uuid; v_o uuid;
begin
  for i in 1..14 loop
    insert into public.rides (passenger_id, origin, destination, offered_fare_cents, expires_at)
    values (pg_temp.id('a2'), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 1000, now() + interval '1 minute') returning id into v_r;
    insert into public.ride_offers (ride_id, driver_id, price_cents, expires_at) values (v_r, pg_temp.id('e2'), 1000, now() + interval '1 minute') returning id into v_o;
    update public.ride_offers set status = 'accepted' where id = v_o;
    update public.rides set status = 'cancelled_driver', driver_id = pg_temp.id('e2'), accepted_offer_id = v_o, cancelled_at = now() where id = v_r;
  end loop;
end $$;
select pg_temp.login(pg_temp.id('a2'));
select lives_ok($$select pg_temp.put('r6', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500))$$, '14 cancelled_driver no activan el límite de 5: el pedido 15 pasa');
select lives_ok(format($$select public.cancel_ride(%L)$$, pg_temp.g('r6')), 'a2 cancela r6');
select throws_ok($$select public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500)$$, 'P0001', 'rate_limited', 'con 15 pedidos en 10 min (todos contados): rate_limited');

-- get_ride_offers solo muestra conductores en línea con ubicación fresca (3)
reset role;
update public.driver_locations set updated_at = now() where driver_id = pg_temp.id('e2');
select pg_temp.login(pg_temp.id('b1'));
select lives_ok($$select pg_temp.put('r7', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500))$$, 'b1 crea r7');
select pg_temp.login(pg_temp.id('e2'));
select lives_ok(format($$select public.make_offer(%L, 1500)$$, pg_temp.g('r7')), 'e2 oferta a r7');
select pg_temp.login(pg_temp.id('b1'));
select is((select count(*)::int from public.get_ride_offers(pg_temp.g('r7'))), 1, 'e2 en línea: su oferta se lista');
reset role;
update public.driver_locations set updated_at = now() - interval '5 minutes' where driver_id = pg_temp.id('e2');
select pg_temp.login(pg_temp.id('b1'));
select is((select count(*)::int from public.get_ride_offers(pg_temp.g('r7'))), 0, 'e2 con ubicación vieja: no se lista');
select lives_ok(format($$select public.cancel_ride(%L)$$, pg_temp.g('r7')), 'b1 cancela r7');
reset role;
update public.driver_locations set updated_at = now() where driver_id = pg_temp.id('e2');

-- register_push_token (3)
reset role;
update private.push_tokens set updated_at = now() - interval '10 minutes' where token = repeat('p', 40);
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select public.register_push_token(repeat('p', 40), 'android')$$, 'token actualizado hace 10 min');
reset role;
select ok((select updated_at < now() - interval '9 minutes' from private.push_tokens where token = repeat('p', 40)), 'dentro de la hora: no escribe');
update private.push_tokens set updated_at = now() - interval '2 hours' where token = repeat('p', 40);
select pg_temp.login(pg_temp.id('a1'));
select public.register_push_token(repeat('p', 40), 'android');
reset role;
select ok((select updated_at > now() - interval '1 minute' from private.push_tokens where token = repeat('p', 40)), 'pasada la hora: renueva updated_at');

-- raise_ride_fare: broadcast a todos; push solo a quien tenía oferta viva (5)
reset role;
update public.driver_locations set updated_at = now() where driver_id in (pg_temp.id('e1'), pg_temp.id('e2'));
select pg_temp.login(pg_temp.id('c1'));
select lives_ok($$select pg_temp.put('r3', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500))$$, 'c1 crea r3 (aviso a e1 y e2 con token)');
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select public.make_offer(%L, 1500)$$, pg_temp.g('r3')), 'e1 oferta a r3 (e2 no)');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.raise_ride_fare(%L, 1700)$$, pg_temp.g('r3')), 'c1 sube la tarifa');
reset role;
select is((select array_agg(user_id order by user_id) from private.push_outbox where kind = 'ride_requested' and payload->>'ride_id' = pg_temp.g('r3')::text),
  array[pg_temp.id('e1'), pg_temp.id('e1'), pg_temp.id('e2')]::uuid[], 'push: creación a e1 y e2; la subida solo a e1 (tenía oferta viva)');
select is((select count(*)::int from realtime.messages where event = 'ride_requested' and topic in ('driver:' || pg_temp.id('e1'), 'driver:' || pg_temp.id('e2'))
  and payload->>'ride_id' = pg_temp.g('r3')::text), 4, 'el broadcast sale a ambos en creación y subida');

-- Viajes atascados: expire_stale cierra in_progress de más de 12 h; admin_close_ride (10 + 5)
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select pg_temp.put('o4', public.make_offer(%L, 1700))$$, pg_temp.g('r3')), 'e1 oferta a r3');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('o4')), 'c1 acepta');
reset role;
update public.rides set status = 'in_progress', started_at = now() - interval '11 hours' where id = pg_temp.g('r3');
select is(public.expire_stale() ->> 'rides_closed', '0', 'in_progress de 11 h: no se cierra');
update public.rides set started_at = now() - interval '13 hours' where id = pg_temp.g('r3');
select is(public.expire_stale() ->> 'rides_closed', '1', 'in_progress de 13 h: se cierra');
select results_eq(format($$select status::text, cancel_reason, cancelled_at is not null, final_fare_cents is null from public.rides where id = %L$$, pg_temp.g('r3')),
  $$values ('cancelled_driver', 'auto_closed', true, true)$$, 'cancelación (no completed) con motivo');
select is((select count(*)::int from realtime.messages where event = 'ride_cancelled' and payload->>'ride_id' = pg_temp.g('r3')::text
  and topic in ('rider:' || pg_temp.id('c1'), 'driver:' || pg_temp.id('e1'), 'trip:' || pg_temp.g('r3'))), 3, 'notifica a pasajero, conductor y trip');
select is((select count(*)::int from private.push_outbox where kind = 'ride_cancelled' and user_id = pg_temp.id('e1')), 1, 'el conductor con token recibe push de cancelación');
select is((select payload->>'reason' from realtime.messages where event = 'ride_cancelled' and topic = 'rider:' || pg_temp.id('c1')), 'auto_closed', 'el payload lleva el código auto_closed');
select is((select count(*)::int from public.rides where passenger_id = pg_temp.id('c1') and status = 'completed'), 0, 'no suma como viaje completado');

-- Retención del rastro GPS: 30 días. Con r3 ya cerrado (reset role: se inserta como dueño).
insert into public.ride_track_points (ride_id, recorded_at, location) values
  (pg_temp.g('r3'), now() - interval '31 days', 'SRID=4326;POINT(-63.18 -17.78)'),
  (pg_temp.g('r3'), now() - interval '29 days', 'SRID=4326;POINT(-63.18 -17.78)');
select is(public.expire_stale() ->> 'track_points_purged', '1', 'expire_stale reporta 1 punto GPS purgado');
select is((select count(*)::int from public.ride_track_points where ride_id = pg_temp.g('r3') and recorded_at < now() - interval '30 days'), 0, 'el punto de 31 días se borra');
select is((select count(*)::int from public.ride_track_points where ride_id = pg_temp.g('r3')), 1, 'el punto de 29 días se queda');
select is(public.expire_stale() ->> 'track_points_purged', '0', 'sin puntos viejos: no purga nada');

-- admin_close_ride: viaje de d1 asignado con e1
select pg_temp.login(pg_temp.id('d1'));
select lives_ok($$select pg_temp.put('r4', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500))$$, 'd1 crea r4');
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select pg_temp.put('o5', public.make_offer(%L, 1500))$$, pg_temp.g('r4')), 'e1 oferta a r4');
select pg_temp.login(pg_temp.id('d1'));
select lives_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('o5')), 'd1 acepta');
select pg_temp.login(pg_temp.id('b2'));
select throws_ok(format($$select public.admin_close_ride(%L, 'conductor desaparecido hace horas')$$, pg_temp.g('r4')), '42501', 'not_allowed', 'no admin: not_allowed');
select pg_temp.login(pg_temp.id('f1'), 'admin', true);
select throws_ok(format($$select public.admin_close_ride(%L, 'conductor desaparecido hace horas')$$, pg_temp.g('r4')), '42501', 'not_allowed', 'anónimo con rol admin: not_allowed');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select throws_ok(format($$select public.admin_close_ride(%L, 'corto')$$, pg_temp.g('r4')), 'P0001', 'reason_required', 'motivo menor a 10 caracteres');
select throws_ok(format($$select public.admin_close_ride(%L, %L)$$, pg_temp.g('r4'), repeat('x', 501)), 'P0001', 'invalid_input', 'motivo mayor a 500 caracteres');
select throws_ok(format($$select public.admin_close_ride(%L, 'conductor desaparecido hace horas')$$, pg_temp.g('r2')), 'P0001', 'invalid_transition', 'viaje vencido: no se cierra');
select throws_ok($$select public.admin_close_ride('99999999-9999-9999-9999-999999999999', 'conductor desaparecido hace horas')$$, 'P0001', 'ride_not_found', 'viaje inexistente');
select lives_ok(format($$select public.admin_close_ride(%L, 'conductor desaparecido hace horas')$$, pg_temp.g('r4')), 'admin cierra el viaje asignado');
reset role;
select results_eq(format($$select status::text, cancel_reason, final_fare_cents is null from public.rides where id = %L$$, pg_temp.g('r4')),
  $$values ('cancelled_driver', 'admin_closed', true)$$, 'queda cancelled_driver con código fijo (el texto libre no va en rides)');
select is((select detail->>'reason' from private.admin_audit where action = 'ride_closed' and target = pg_temp.g('r4')), 'conductor desaparecido hace horas', 'el motivo libre queda solo en admin_audit');
select is((select count(*)::int from realtime.messages where payload::text like '%desaparecido%'), 0, 'ningún payload realtime lleva el texto del admin');
select is((select count(*)::int from private.admin_audit where action = 'ride_closed' and target = pg_temp.g('r4') and admin_id = pg_temp.id('ad')
  and detail->>'from_status' = 'assigned'), 1, 'auditado');
select is((select count(*)::int from realtime.messages where event = 'ride_cancelled' and payload->>'ride_id' = pg_temp.g('r4')::text
  and topic in ('rider:' || pg_temp.id('d1'), 'driver:' || pg_temp.id('e1'), 'trip:' || pg_temp.g('r4'))), 3, 'notifica a pasajero, conductor y trip');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select throws_ok(format($$select public.admin_close_ride(%L, 'conductor desaparecido hace horas')$$, pg_temp.g('r4')), 'P0001', 'invalid_transition', 'ya cerrado: invalid_transition');

-- SOS por push (13)
reset role;
delete from private.push_outbox;
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select pg_temp.put('s1', public.trigger_sos(-63.18, -17.78, '33333333-0000-0000-0000-000000000001'))$$, 'a1 dispara un SOS');
select lives_ok($$select public.trigger_sos(-63.18, -17.78, '33333333-0000-0000-0000-000000000001')$$, 'reintento con el mismo client_event_id');
reset role;
select is((select array_agg(user_id) from private.push_outbox where kind = 'sos'), array[pg_temp.id('ad')], 'solo el admin con token recibe el aviso (no ae sin token, ni b2, ni el pasajero)');
select is((select count(*)::int from private.push_outbox where kind = 'sos'), 1, 'el reintento no duplica el aviso');
select results_eq($$select array_agg(k order by k) from private.push_outbox o, jsonb_object_keys(o.payload) k where o.kind = 'sos'$$, $$values (array['event_id', 'ride_id'])$$, 'el payload solo lleva event_id y ride_id');
select is((select payload->>'event_id' from private.push_outbox where kind = 'sos'), pg_temp.g('s1')::text, 'event_id es el del SOS');
-- Plazo y tope de intentos de push_claim
update private.push_outbox set created_at = now() - interval '20 minutes' where kind = 'sos';
insert into private.push_outbox (user_id, kind, payload, created_at) values (pg_temp.id('e1'), 'ride_cancelled', '{}', now() - interval '20 minutes');
select is((select array_agg(kind) from public.push_claim(10)), array['sos'], 'a los 20 min solo se reclama el sos; el aviso normal ya caducó');
update private.push_outbox set claimed_at = now() - interval '2 minutes', attempts = 29 where kind = 'sos';
select is((select count(*)::int from public.push_claim(10)), 1, 'sos con 29 intentos se reintenta');
update private.push_outbox set claimed_at = now() - interval '2 minutes' where kind = 'sos';
select is((select count(*)::int from public.push_claim(10)), 0, 'sos con 30 intentos ya no');
update private.push_outbox set attempts = 0, created_at = now() - interval '31 minutes' where kind = 'sos';
select is((select count(*)::int from public.push_claim(10)), 0, 'sos de más de 30 min no se reclama');
-- push_claim da prioridad al sos aunque haya 50 avisos comunes anteriores
delete from private.push_outbox;
insert into private.push_outbox (user_id, kind, payload) select pg_temp.id('e1'), 'ride_cancelled', '{}' from generate_series(1, 50);
insert into private.push_outbox (user_id, kind, payload) values (pg_temp.id('ad'), 'sos', '{}');
select ok((select 'sos' = any (array_agg(kind)) from public.push_claim(50)), 'con 50 avisos comunes previos, push_claim(50) incluye el sos');
delete from private.push_outbox;
insert into private.push_outbox (user_id, kind, payload) select pg_temp.id('e1'), 'ride_cancelled', '{}' from generate_series(1, 5);
insert into private.push_outbox (user_id, kind, payload) values (pg_temp.id('ad'), 'sos', '{}');
select is((select kind from public.push_claim(1)), 'sos', 'el sos se reclama primero');
-- Cron condicional: solo despacha si hay SOS pendiente (sin config no hace nada ni falla)
select is((select count(*)::int from cron.job where jobname = 'vyro-push-sos' and schedule = '* * * * *'), 1, 'job pg_cron de reintento de SOS cada minuto');
select lives_ok($$select private.push_kick_sos()$$, 'push_kick_sos sin config no falla');
-- Con config: encola una llamada HTTP solo si hay un SOS vigente y sin reclamo reciente
delete from private.push_outbox;
insert into private.push_config values ('url', 'http://127.0.0.1:1/push'), ('secret', 'x') on conflict (key) do update set value = excluded.value;
insert into private.push_outbox (user_id, kind, payload) values (pg_temp.id('ad'), 'sos', '{}');
delete from net.http_request_queue; -- el insert anterior ya disparó el trigger de despacho
select private.push_kick_sos();
select is((select count(*)::int from net.http_request_queue), 1, 'SOS vigente: el cron encola una llamada a la Edge Function');
delete from net.http_request_queue;
update private.push_outbox set claimed_at = now() - interval '10 seconds';
select private.push_kick_sos();
select is((select count(*)::int from net.http_request_queue), 0, 'SOS reclamado hace 10 s (< 45 s): no se despacha');
update private.push_outbox set claimed_at = now() - interval '50 seconds';
select private.push_kick_sos();
select is((select count(*)::int from net.http_request_queue), 1, 'reclamo de 50 s (> 45 s): se reintenta');
delete from net.http_request_queue;
update private.push_outbox set claimed_at = null, created_at = now() - interval '31 minutes';
select private.push_kick_sos();
select is((select count(*)::int from net.http_request_queue), 0, 'SOS vencido (31 min): no se despacha');
delete from private.push_config;
-- Un fallo al encolar nunca rompe trigger_sos
alter table private.push_outbox add constraint t_no_sos check (kind <> 'sos') not valid;
select pg_temp.login(pg_temp.id('b1'));
select lives_ok($$select pg_temp.put('s2', public.trigger_sos(-63.18, -17.78, '33333333-0000-0000-0000-000000000002'))$$, 'si el encolado falla, trigger_sos igual responde');
reset role;
select is((select count(*)::int from public.sos_events where id = pg_temp.g('s2')), 1, 'y el SOS queda guardado');

select * from finish();
rollback;
