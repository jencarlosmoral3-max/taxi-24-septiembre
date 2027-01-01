begin;
select plan(54);

-- Pasajeros a1..a9; conductores e1..e6 e8 e9 (aprobados), e7 (suspendido), b1 (pendiente), b2 (rechazado); ad ae af admins con token;
-- d1 cuenta eliminada; f1 anónimo.
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, is_anonymous, raw_app_meta_data)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p = 'f1',
       case when p in ('ad', 'ae', 'af') then '{"role":"admin"}'::jsonb else '{}'::jsonb end
from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','e1','e2','e3','e4','e5','e6','e7','e8','e9','b1','b2','ad','ae','af','d1','f1']) p;
insert into public.profiles (id, full_name) select id, 'U ' || right(id::text, 2) from auth.users
on conflict (id) do update set full_name = excluded.full_name;
update public.profiles set deleted_at = now(), full_name = null where id = pg_temp.id('d1');
insert into private.contact_phones (profile_id, phone)
select pg_temp.id(p), '591700000' || lpad(n::text, 2, '0') from unnest(array['a1','a2','a3','a4','a5','a6','e1','e2','e3','e4','e5','e6']) with ordinality as t(p, n);
insert into public.drivers (profile_id, status)
select pg_temp.id(p), (case p when 'e7' then 'suspended' when 'b1' then 'pending' when 'b2' then 'rejected' else 'approved' end)::public.driver_status
from unnest(array['e1','e2','e3','e4','e5','e6','e7','e8','e9','b1','b2']) p;
insert into private.push_tokens (token, user_id, platform)
select repeat(p, 20), pg_temp.id(p), 'android' from unnest(array['ad','ae','af']) p;

create function pg_temp.login(u uuid, app_role text default null, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon,
    'app_metadata', json_build_object('role', app_role))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.put(k text, v text) returns text language sql as $$ select set_config('t.' || k, v, true) $$;
create function pg_temp.g(k text) returns text language sql as $$ select current_setting('t.' || k) $$;
-- Viaje ya aceptado hace p_edad (pedido, oferta aceptada y viaje como los deja accept_offer).
create function pg_temp.viaje(p_pas text, p_cond text, p_estado public.ride_status, p_edad interval) returns void language plpgsql as $$
declare v_ride uuid; v_offer uuid;
begin
  insert into public.rides (passenger_id, origin, destination, offered_fare_cents, expires_at)
  values (pg_temp.id(p_pas), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 1500, now() + interval '5 min') returning id into v_ride;
  insert into public.ride_offers (ride_id, driver_id, price_cents, expires_at)
  values (v_ride, pg_temp.id(p_cond), 1500, now() + interval '1 min') returning id into v_offer;
  update public.ride_offers set status = 'accepted' where id = v_offer;
  update public.rides set status = p_estado, driver_id = pg_temp.id(p_cond), accepted_offer_id = v_offer, assigned_at = now() - p_edad where id = v_ride;
  perform pg_temp.put('r_' || p_cond, v_ride::text);
end $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, text, boolean), pg_temp.put(text, text), pg_temp.g(text) to public;

-- ============ admin_set_contact_phone ============
select ok(has_function_privilege('authenticated', 'public.admin_set_contact_phone(uuid,text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_set_contact_phone(uuid,text)', 'execute'), 'privilegios de admin_set_contact_phone');
set local role anon;
select throws_ok($$select public.admin_set_contact_phone('00000000-0000-0000-0000-0000000000e1', '71111111')$$, '42501', null, 'anon no ejecuta');
reset role;
select pg_temp.login(pg_temp.id('a1'));
select throws_ok($$select public.admin_set_contact_phone(pg_temp.id('e1'), '71111111')$$, '42501', 'not_allowed', 'usuario común: not_allowed');
select pg_temp.login(pg_temp.id('e1'));
select throws_ok($$select public.admin_set_contact_phone(pg_temp.id('e1'), '71111111')$$, '42501', 'not_allowed', 'conductor: not_allowed');
select pg_temp.login(pg_temp.id('f1'), 'admin', true);
select throws_ok($$select public.admin_set_contact_phone(pg_temp.id('e1'), '71111111')$$, '42501', 'not_allowed', 'anónimo con rol admin: not_allowed');
select pg_temp.login(pg_temp.id('a1'), 'admin');
select throws_ok($$select public.admin_set_contact_phone(pg_temp.id('e1'), '71111111')$$, '42501', 'not_allowed', 'JWT admin sin rol vigente en la base: not_allowed');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select throws_ok($$select public.admin_set_contact_phone(gen_random_uuid(), '71111111')$$, 'P0001', 'target_not_found', 'cuenta inexistente');
select throws_ok($$select public.admin_set_contact_phone(null, '71111111')$$, 'P0001', 'target_not_found', 'sin cuenta');
select throws_ok($$select public.admin_set_contact_phone(pg_temp.id('d1'), '71111111')$$, 'P0001', 'account_deleted', 'cuenta eliminada');
select throws_ok($$select public.admin_set_contact_phone(pg_temp.id('e1'), '31111111')$$, 'P0001', 'invalid_phone', 'fijo: invalid_phone');
select throws_ok($$select public.admin_set_contact_phone(pg_temp.id('e1'), null)$$, 'P0001', 'invalid_phone', 'null: invalid_phone');
select lives_ok($$select public.admin_set_contact_phone(pg_temp.id('e1'), ' +591 7111-1111 ')$$, 'admin corrige el celular de un conductor aprobado');
select lives_ok($$select public.admin_set_contact_phone(pg_temp.id('e1'), '71111111')$$, 'repetir el mismo número no falla');
select lives_ok($$select public.admin_set_contact_phone(pg_temp.id('a7'), '61111111')$$, 'cuenta sin teléfono: se crea');
reset role;
select is((select array_agg(phone order by phone) from private.contact_phones where profile_id in (pg_temp.id('e1'), pg_temp.id('a7'))),
  array['59161111111', '59171111111'], 'normalizados con 591');
select is((select count(*)::int from private.contact_phones where profile_id = pg_temp.id('d1')), 0, 'la cuenta eliminada sigue sin teléfono');
select is((select count(*)::int from private.admin_audit where action = 'contact_phone_changed' and target = pg_temp.id('e1') and admin_id = pg_temp.id('ad')), 1,
  'auditado una vez (sin cambio no se audita)');
select is((select count(*)::int from private.admin_audit a where a::text ~ '7111|6111'), 0, 'la auditoría no guarda el número');

-- ============ nombre del conductor ============
select pg_temp.login(pg_temp.id('e1'));
select throws_ok($$update public.profiles set full_name = 'Otro Nombre' where id = pg_temp.id('e1')$$, 'P0001', 'name_locked', 'aprobado no cambia su nombre');
select throws_ok($$update public.profiles set full_name = null where id = pg_temp.id('e1')$$, 'P0001', 'name_locked', 'ni lo borra');
select lives_ok($$update public.profiles set full_name = 'U e1', avatar_path = 'x' where id = pg_temp.id('e1')$$, 'mismo nombre y otras columnas: permitido');
select pg_temp.login(pg_temp.id('e7'));
select throws_ok($$update public.profiles set full_name = 'Otro Nombre' where id = pg_temp.id('e7')$$, 'P0001', 'name_locked', 'suspendido tampoco');
select pg_temp.login(pg_temp.id('b1'));
select throws_ok($$update public.profiles set full_name = 'Nombre B1' where id = pg_temp.id('b1')$$, 'P0001', 'name_locked', 'pendiente tampoco');
reset role;
update public.profiles set full_name = null where id = pg_temp.id('b1');
update public.profiles set full_name = '   ' where id = pg_temp.id('e2');
select pg_temp.login(pg_temp.id('b1'));
select lives_ok($$update public.profiles set full_name = 'Nombre B1' where id = pg_temp.id('b1')$$, 'nombre nulo: se completa');
select throws_ok($$update public.profiles set full_name = 'Otra vez' where id = pg_temp.id('b1')$$, 'P0001', 'name_locked', 'ya completado: fijo');
select pg_temp.login(pg_temp.id('e2'));
select lives_ok($$update public.profiles set full_name = 'Nombre E2' where id = pg_temp.id('e2')$$, 'nombre en blanco: se completa');
select pg_temp.login(pg_temp.id('b2'));
select lives_ok($$update public.profiles set full_name = 'Nombre B2' where id = pg_temp.id('b2')$$, 'rechazado sí');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$update public.profiles set full_name = 'Nombre A1' where id = pg_temp.id('a1')$$, 'pasajero sí');
reset role;
select is((select full_name from public.profiles where id = pg_temp.id('e1')), 'U e1', 'el nombre verificado no cambió');
select pg_temp.login(pg_temp.id('e6'));
select lives_ok($$select public.delete_my_account()$$, 'la baja de un conductor aprobado anula el nombre sin name_locked');
reset role;
select ok((select full_name is null and deleted_at is not null from public.profiles where id = pg_temp.id('e6')), 'e6 sin nombre');

-- ============ set_my_phone ============
select pg_temp.login(pg_temp.id('e7'));
select lives_ok($$select public.set_my_phone('72222222')$$, 'suspendido sin celular puede ponerlo');
select throws_ok($$select public.set_my_phone('73333333')$$, 'P0001', 'phone_locked', 'suspendido no cambia su celular');
select pg_temp.login(pg_temp.id('b1'));
select lives_ok($$select public.set_my_phone('73333333')$$, 'pendiente sí cambia su celular');
select pg_temp.login(pg_temp.id('b2'));
select lives_ok($$select public.set_my_phone('74444444')$$, 'rechazado sí cambia su celular');
reset role;

-- ============ expire_stale: assigned / driver_arrived ============
update public.drivers set status = 'approved' where profile_id in (pg_temp.id('e6'), pg_temp.id('e7'));
update public.profiles set deleted_at = null where id = pg_temp.id('e6');
select pg_temp.viaje('a1', 'e1', 'assigned', '3 hours');       -- con latido reciente: sigue
select pg_temp.viaje('a2', 'e2', 'assigned', '119 minutes');   -- sin latido pero < 2 h: sigue
select pg_temp.viaje('a3', 'e3', 'assigned', '3 hours');       -- latido de hace 31 min: se cierra
select pg_temp.viaje('a4', 'e4', 'driver_arrived', '3 hours'); -- sin fila de ubicación: se cierra
select pg_temp.viaje('a5', 'e5', 'driver_arrived', '13 hours');-- 12 h: se cierra aunque haya latido
select pg_temp.viaje('a6', 'e6', 'assigned', '3 hours');       -- latido de hace 29 min: sigue
select pg_temp.viaje('a8', 'e8', 'assigned', '3 hours');       -- sin latido pero con SOS abierto: sigue
select pg_temp.viaje('a9', 'e9', 'driver_arrived', '13 hours');-- SOS abierto y 12 h: se cierra igual
select pg_temp.viaje('b2', 'e7', 'assigned', '3 hours');       -- SOS atendido hace 1 h: sigue
insert into public.sos_events (ride_id, user_id, client_event_id, handled_at)
select pg_temp.g('r_' || c)::uuid, pg_temp.id(p), gen_random_uuid(), atendido
from (values ('a8', 'e8', null::timestamptz), ('a9', 'e9', null), ('a4', 'e4', now() - interval '3 hours'), ('b2', 'e7', now() - interval '1 hour')) v(p, c, atendido); -- el de e4, atendido hace 3 h, no frena
insert into public.driver_locations (driver_id, location, is_online, updated_at)
select pg_temp.id(p), 'SRID=4326;POINT(-63.18 -17.78)', true, now() - edad::interval
from (values ('e1', '10 seconds'), ('e3', '31 minutes'), ('e5', '10 seconds'), ('e6', '29 minutes')) v(p, edad);
select pg_temp.login(pg_temp.id('a3'));
select pg_temp.put('share', public.create_trip_share(pg_temp.g('r_e3')::uuid));
reset role;
delete from private.push_outbox;
insert into private.push_tokens (token, user_id, platform) values (repeat('3', 40), pg_temp.id('a3'), 'android');

select pg_temp.put('cron', public.expire_stale()::text);
select is(pg_temp.g('cron')::jsonb ->> 'rides_closed', '4', 'cierra los cuatro abandonados');
select results_eq($$select array_agg(k order by k) from jsonb_object_keys(pg_temp.g('cron')::jsonb) k$$,
  $$values (array['drivers_offline', 'locations_purged', 'offers_expired', 'rides_closed', 'rides_expired', 'track_points_purged'])$$, 'claves del retorno');
select is((select array_agg(right(driver_id::text, 2) order by driver_id) from public.rides where status = 'cancelled_driver' and cancel_reason = 'auto_closed'),
  array['e3', 'e4', 'e5', 'e9'], 'e3 (latido viejo), e4 (sin fila, SOS atendido), e5 y e9 (12 h, aun con SOS abierto)');
select is((select array_agg(right(driver_id::text, 2) order by driver_id) from public.rides where status in ('assigned', 'driver_arrived')),
  array['e1', 'e2', 'e6', 'e7', 'e8'], 'siguen: con latido, menos de 2 h, latido de 29 min, SOS atendido hace 1 h, SOS abierto');
select ok((select bool_and(cancelled_at is not null and final_fare_cents is null) from public.rides where cancel_reason = 'auto_closed'), 'cancelados, sin ganancia');
select is((select count(*)::int from public.ride_offers where status = 'accepted' and ride_id = pg_temp.g('r_e3')::uuid), 1, 'la oferta aceptada queda como en cancel_ride');
select is((select count(*)::int from realtime.messages where event = 'ride_cancelled' and payload->>'ride_id' = pg_temp.g('r_e3')
  and topic in ('rider:' || pg_temp.id('a3'), 'driver:' || pg_temp.id('e3'), 'trip:' || pg_temp.g('r_e3'))), 3, 'notifica a pasajero, conductor y trip');
select is((select payload->>'reason' from private.push_outbox where kind = 'ride_cancelled' and user_id = pg_temp.id('a3')), 'auto_closed', 'push con el mismo código');
select is(public.get_shared_trip(pg_temp.g('share')) ->> 'status', 'cancelled', 'el link compartido muestra cancelado');
select lives_ok($$select pg_temp.viaje('a3', 'e3', 'assigned', '1 minute')$$, 'pasajero y conductor quedan libres para otro viaje');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select public.get_ride_contact(pg_temp.g('r_e1')::uuid)$$, 'contacto del viaje vivo');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select lives_ok($$select public.admin_set_contact_phone(pg_temp.id('e1'), '72222222')$$, 'se corrige con viaje activo');
select pg_temp.login(pg_temp.id('a1'));
select is((select phone from public.get_ride_contact(pg_temp.g('r_e1')::uuid)), '59172222222', 'el pasajero ve el número corregido');
reset role;

-- ============ expire_stale: posiciones viejas ============
delete from public.driver_locations;
insert into public.driver_locations (driver_id, location, is_online, updated_at)
select pg_temp.id(p), 'SRID=4326;POINT(-63.18 -17.78)', en_linea, now() - edad::interval
from (values ('e2', false, '31 days'), ('e4', true, '31 days'), ('e5', false, '29 days')) v(p, en_linea, edad);
select is(public.expire_stale() ->> 'locations_purged', '2', 'borra las de más de 30 días (también la que quedó marcada en línea)');
select is((select array_agg(driver_id) from public.driver_locations), array[pg_temp.id('e5')], 'la de 29 días se queda');
insert into public.vehicles (driver_id, plate, soat_expires_at, inspection_expires_at) values (pg_temp.id('e2'), '2222CCC', current_date + 30, current_date + 30);
update public.rides set status = 'cancelled_driver', cancelled_at = now() where driver_id = pg_temp.id('e2');
select pg_temp.login(pg_temp.id('e2'));
select lives_ok($$select public.upsert_driver_location(-63.18, -17.78)$$, 'el conductor vuelve a crear su posición al conectarse');
reset role;

-- ============ SOS: el fallo de un admin no deja sin aviso a los demás ============
delete from private.push_outbox;
alter table private.push_outbox add constraint t_falla_ae check (user_id <> '00000000-0000-0000-0000-0000000000ae') not valid;
select pg_temp.login(pg_temp.id('a7'));
select lives_ok($$select pg_temp.put('sos', public.trigger_sos(-63.18, -17.78, gen_random_uuid())::text)$$, 'SOS con un admin que falla');
reset role;
select is((select array_agg(user_id order by user_id) from private.push_outbox where kind = 'sos' and payload->>'event_id' = pg_temp.g('sos')),
  array[pg_temp.id('ad'), pg_temp.id('af')], 'los otros dos admins reciben el push');
select is(current_setting('lock_timeout'), '0', 'lock_timeout restaurado');

select * from finish();
rollback;
