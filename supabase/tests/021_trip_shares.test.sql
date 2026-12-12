begin;
select plan(60);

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

-- Privilegios (6)
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')), array['get_shared_trip'], 'anon solo ejecuta get_shared_trip en public');
select ok(has_function_privilege('authenticated', 'public.get_shared_trip(text)', 'execute'), 'authenticated ejecuta get_shared_trip');
select ok(has_function_privilege('authenticated', 'public.create_trip_share(uuid)', 'execute') and not has_function_privilege('anon', 'public.create_trip_share(uuid)', 'execute'), 'create_trip_share solo authenticated');
select ok(has_function_privilege('authenticated', 'public.revoke_trip_shares(uuid)', 'execute') and not has_function_privilege('anon', 'public.revoke_trip_shares(uuid)', 'execute'), 'revoke_trip_shares solo authenticated');
select ok(not has_table_privilege('anon', 'private.trip_shares', 'select') and not has_table_privilege('authenticated', 'private.trip_shares', 'select'), 'trip_shares sin grants a clientes');
select ok((select relrowsecurity from pg_class where oid = 'private.trip_shares'::regclass), 'trip_shares con RLS');

select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p', 'f') and has_any_column_privilege('anon', c.oid, 'select')), 0, 'anon sin SELECT en ninguna tabla ni vista de public');

-- Viaje: p1 pide, d1 oferta, p1 acepta -> assigned
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select pg_temp.put('r1', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa secreta', 'Plaza 24 de Septiembre', 1500)::text)$$, 'p1 crea el viaje');
select throws_ok(format($$select public.create_trip_share(%L)$$, pg_temp.g('r1')), 'P0001', 'invalid_transition', 'en requested no se comparte');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select pg_temp.put('o1', public.make_offer(%L, 1500)::text)$$, pg_temp.g('r1')), 'd1 oferta');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.accept_offer(%L)$$, pg_temp.g('o1')), 'p1 acepta');

-- create_trip_share: permisos (4)
select pg_temp.login(pg_temp.id('b1'));
select throws_ok(format($$select public.create_trip_share(%L)$$, pg_temp.g('r1')), '42501', 'not_allowed', 'otro pasajero no crea');
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.create_trip_share(%L)$$, pg_temp.g('r1')), '42501', 'not_allowed', 'el conductor no crea');
select pg_temp.login(pg_temp.id('f1'), true);
select throws_ok(format($$select public.create_trip_share(%L)$$, pg_temp.g('r1')), '42501', 'not_allowed', 'anónimo no crea');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok($$select public.create_trip_share('99999999-9999-9999-9999-999999999999')$$, 'P0001', 'ride_not_found', 'viaje inexistente');

-- Crear en assigned (3)
select lives_ok(format($$select pg_temp.put('t1', public.create_trip_share(%L))$$, pg_temp.g('r1')), 'p1 crea el link en assigned');
select ok(pg_temp.g('t1') ~ '^[0-9a-f]{32}$', 'token de 32 hex (128 bits)');
reset role;
select is((select count(*)::int from private.trip_shares where token_hash = extensions.digest(pg_temp.g('t1'), 'sha256') and position(pg_temp.g('t1') in encode(token_hash, 'hex')) = 0), 1, 'solo se guarda el hash del token');

-- get_shared_trip en assigned: claves exactas, contenido y nada sensible (9)
select pg_temp.as_anon();
select is((select array_agg(k::text order by k) from jsonb_object_keys(public.get_shared_trip(pg_temp.g('t1'))) k),
  array['destination','destination_text','driver_name','member_number','plate','position','server_time','status','vehicle_brand','vehicle_color','vehicle_model'],
  'claves exactas del jsonb en assigned');
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'status', 'assigned', 'status assigned');
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'driver_name', 'Carlos', 'solo nombre de pila');
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'plate', '4321ABC', 'placa');
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'member_number', 'S-77', 'n.º de socio');
select is(public.get_shared_trip(pg_temp.g('t1')) -> 'position' ->> 'lng', '-63.18', 'posición del conductor del viaje (no la del d2)');
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'destination_text', 'Plaza 24 de Septiembre', 'destino en texto');
select ok(public.get_shared_trip(pg_temp.g('t1'))::text !~* 'Mamani|Quispe|Secreto|Casa secreta|591710|1500', 'sin apellidos, pasajero, origen, teléfono ni tarifa');
select ok((public.get_shared_trip(pg_temp.g('t1')) ->> 'server_time') is not null, 'hora del servidor');

-- Token inválido: todo null (6)
select is(public.get_shared_trip(repeat('0', 32)), null, 'token inventado: null');
select is(public.get_shared_trip('abc'), null, 'token corto: null');
select is(public.get_shared_trip(null), null, 'token null: null');
select is(public.get_shared_trip(upper(pg_temp.g('t1')) || 'x'), null, 'token mal formado: null');
select is(public.get_shared_trip(pg_temp.g('t1') || ' '), null, 'token con espacio: null');
select is(public.get_shared_trip(''' or 1=1 --'), null, 'inyección: null');
-- Lo mismo con un usuario normal (authenticated)
select pg_temp.login(pg_temp.id('b1'));
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'status', 'assigned', 'otro usuario con el link también lo ve');

-- Estados y posición (6)
reset role;
update public.rides set status = 'driver_arrived', driver_arrived_at = now() where id = pg_temp.g('r1')::uuid;
select pg_temp.as_anon();
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'status', 'driver_arrived', 'driver_arrived');
reset role;
update public.rides set status = 'in_progress', started_at = now() where id = pg_temp.g('r1')::uuid;
select pg_temp.as_anon();
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'status', 'in_progress', 'in_progress');
select ok(public.get_shared_trip(pg_temp.g('t1')) -> 'position' is not null and public.get_shared_trip(pg_temp.g('t1')) -> 'destination' is not null, 'en curso: posición y destino');

-- Tope de 5 links vivos (2)
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.create_trip_share(%L) from generate_series(1, 4)$$, pg_temp.g('r1')), 'hasta 5 links vivos');
select throws_ok(format($$select public.create_trip_share(%L)$$, pg_temp.g('r1')), 'P0001', 'too_many_shares', 'el sexto: too_many_shares');

-- Conductor con cuenta eliminada: sin nombre, el resto sigue (2)
reset role;
update public.profiles set full_name = null, deleted_at = now() where id = pg_temp.id('c1');
select pg_temp.as_anon();
select ok(jsonb_typeof(public.get_shared_trip(pg_temp.g('t1')) -> 'driver_name') = 'null', 'cuenta eliminada: driver_name null');
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'plate', '4321ABC', 'cuenta eliminada: la placa sigue');
reset role;
update public.profiles set full_name = 'Carlos Alberto Mamani Quispe', deleted_at = null where id = pg_temp.id('c1');

-- Vencimiento absoluto a las 12 h; el tope de 5 cuenta solo los vigentes (3)
update private.trip_shares set created_at = now() - interval '13 hours' where ride_id = pg_temp.g('r1')::uuid and token_hash <> extensions.digest(pg_temp.g('t1'), 'sha256');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select pg_temp.put('t2', public.create_trip_share(%L))$$, pg_temp.g('r1')), 'los vencidos no cuentan para el tope');
reset role;
update private.trip_shares set created_at = now() - interval '12 hours 1 minute' where token_hash = extensions.digest(pg_temp.g('t2'), 'sha256');
select pg_temp.as_anon();
select is(public.get_shared_trip(pg_temp.g('t2')), null, 'link de más de 12 h: null aunque el viaje siga abierto');
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'status', 'in_progress', 'el link vigente sigue sirviendo');

-- Terminado: estado final sin posición ni destino (5)
reset role;
update public.rides set status = 'completed', completed_at = now(), final_fare_cents = 1500 where id = pg_temp.g('r1')::uuid;
discard plans;
select pg_temp.as_anon();
select is((select array_agg(k::text order by k) from jsonb_object_keys(public.get_shared_trip(pg_temp.g('t1'))) k),
  array['destination','destination_text','driver_name','member_number','plate','position','server_time','status','vehicle_brand','vehicle_color','vehicle_model'],
  'claves exactas del jsonb en estado final');
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'status', 'completed', 'completado: estado final');
select ok(jsonb_typeof(public.get_shared_trip(pg_temp.g('t1')) -> 'position') = 'null', 'completado: sin posición');
select ok(jsonb_typeof(public.get_shared_trip(pg_temp.g('t1')) -> 'destination') = 'null' and jsonb_typeof(public.get_shared_trip(pg_temp.g('t1')) -> 'destination_text') = 'null', 'completado: sin destino');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.create_trip_share(%L)$$, pg_temp.g('r1')), 'P0001', 'invalid_transition', 'terminado: no se crean links');

-- Vencido: pasadas 2 h del final, null (1)
reset role;
update public.rides set completed_at = now() - interval '121 minutes' where id = pg_temp.g('r1')::uuid;
discard plans;
select pg_temp.as_anon();
select is(public.get_shared_trip(pg_temp.g('t1')), null, 'terminado hace más de 2 h: null');

-- Cierres reservados se presentan como cancelado sin motivo (2) y la cancelación del pasajero también (2)
reset role;
update public.rides set status = 'cancelled_driver', completed_at = null, cancelled_at = now(), cancel_reason = 'admin_closed' where id = pg_temp.g('r1')::uuid;
discard plans;
select pg_temp.as_anon();
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'status', 'cancelled', 'admin_closed se muestra como cancelado');
select ok(public.get_shared_trip(pg_temp.g('t1'))::text !~* 'closed|cancelled_', 'sin motivo ni parte que cancela');
reset role;
update public.rides set status = 'cancelled_passenger', cancel_reason = 'cambio_de_planes' where id = pg_temp.g('r1')::uuid;
discard plans;
select pg_temp.as_anon();
select is(public.get_shared_trip(pg_temp.g('t1')) ->> 'status', 'cancelled', 'cancelado por el pasajero: cancelled');
select ok(jsonb_typeof(public.get_shared_trip(pg_temp.g('t1')) -> 'position') = 'null' and jsonb_typeof(public.get_shared_trip(pg_temp.g('t1')) -> 'destination') = 'null'
  and public.get_shared_trip(pg_temp.g('t1'))::text !~* 'cambio_de_planes', 'cancelado: sin posición, destino ni motivo');

-- Revocar (4)
reset role;
update public.rides set status = 'in_progress', cancelled_at = null, cancel_reason = null where id = pg_temp.g('r1')::uuid;
select pg_temp.login(pg_temp.id('b1'));
select throws_ok(format($$select public.revoke_trip_shares(%L)$$, pg_temp.g('r1')), '42501', 'not_allowed', 'otro pasajero no revoca');
select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.revoke_trip_shares(%L)$$, pg_temp.g('r1')), 'p1 revoca');
select lives_ok(format($$select public.revoke_trip_shares(%L)$$, pg_temp.g('r1')), 'revocar de nuevo es idempotente');
select pg_temp.as_anon();
select is(public.get_shared_trip(pg_temp.g('t1')), null, 'revocado: null');

-- cancel_ride rechaza los motivos reservados (2)
reset role;
update public.rides set status = 'assigned' where id = pg_temp.g('r1')::uuid;
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.cancel_ride(%L, 'admin_closed')$$, pg_temp.g('r1')), 'P0001', 'invalid_input', 'el conductor no puede enviar admin_closed');
select throws_ok(format($$select public.cancel_ride(%L, 'auto_closed')$$, pg_temp.g('r1')), 'P0001', 'invalid_input', 'ni auto_closed');

select * from finish();
rollback;
