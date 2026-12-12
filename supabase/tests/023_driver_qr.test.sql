begin;
select plan(102);

-- Ids hex (g1=a2, h1=b2, i1=c2, j1=d3, k1=e2, l1=f2, m1=a3, n1=b3 en el código). a1 pasajero (completado hace 1 h con c1), b1 pasajero sin viaje con c1, c1 conductor aprobado dueño del QR,
-- d2 otro conductor (oferta en un pedido de a1), e1 conductor pendiente, f1 anónimo con fila de conductor aprobado, g1 admin,
-- h1 pasajero con viaje cancelado, i1 en curso, j1 completado hace 24 h 1 min, k1 completado hace 23 h 59 min, c2 con el viaje pasado a asignado,
-- m1 conductor aprobado que borrará su cuenta, n1 conductor suspendido.
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591720' || lpad(n::text, 5, '0'), p = 'f1'
from unnest(array['a1','b1','c1','d2','e1','f1','a2','b2','c2','d3','e2','f2','a3','b3']) with ordinality as t(p, n);
insert into public.profiles (id, full_name) select pg_temp.id(p), 'U ' || p from unnest(array['a1','b1','c1','d2','e1','f1','a2','b2','c2','d3','e2','f2','a3','b3']) p
on conflict (id) do update set full_name = excluded.full_name;
insert into public.drivers (profile_id, status, union_member_number, license_number, ci_number)
select pg_temp.id(p), s::public.driver_status, 'S-' || p, 'L-' || p, 'CI-' || p
from (values ('c1', 'approved'), ('d2', 'approved'), ('e1', 'pending'), ('f1', 'approved'), ('a3', 'approved'), ('b3', 'suspended')) v(p, s);
insert into public.vehicles (driver_id, plate) values (pg_temp.id('c1'), 'QR1111');

create function pg_temp.login(u uuid, anon boolean default false, app jsonb default '{}') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon, 'app_metadata', app)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;
create function pg_temp.put(k text, v text) returns text language sql as $$ select set_config('t.' || k, v, true) $$;
create function pg_temp.g(k text) returns text language sql as $$ select current_setting('t.' || k) $$;
create function pg_temp.affected(q text) returns int language plpgsql as $$
declare n int; begin execute q; get diagnostics n = row_count; return n; end $$;
-- Objetos del bucket que ve el rol actual con ese nombre.
create function pg_temp.seen(p text) returns int language sql as $$ select count(*)::int from storage.objects where bucket_id = 'driver-qr' and name = p $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, boolean, jsonb), pg_temp.as_anon(), pg_temp.put(text, text), pg_temp.g(text),
  pg_temp.affected(text), pg_temp.seen(text) to public;

-- Storage real asigna storage.objects.version en cada subida; el test lo imita para los inserts directos.
create function public.t_qr_version() returns trigger language plpgsql as $$ begin new.version := coalesce(new.version, 'v0'); return new; end $$;
create trigger t_qr_version before insert on storage.objects for each row execute function public.t_qr_version();

-- Viajes: c1 conductor de todos salvo el de d2 (requested con oferta de d2).
create function pg_temp.mkride(rid text, pax text, drv text, st public.ride_status, done interval default null) returns void language plpgsql as $$
declare o uuid := gen_random_uuid();
begin
  insert into public.rides (id, passenger_id, origin, destination, offered_fare_cents, expires_at, created_at)
  values (pg_temp.id(rid), pg_temp.id(pax), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 1500, now() + interval '1 hour', now() - interval '3 days');
  insert into public.ride_offers (id, ride_id, driver_id, price_cents, status, expires_at) values (o, pg_temp.id(rid), pg_temp.id(drv), 1500, 'accepted', now() + interval '1 hour');
  update public.rides set driver_id = pg_temp.id(drv), vehicle_id = (select id from public.vehicles where driver_id = pg_temp.id(drv)), accepted_offer_id = o, status = st,
    assigned_at = now() - interval '3 days', final_fare_cents = case when st = 'completed' then 1500 end,
    completed_at = case when st = 'completed' then now() - done end, cancelled_at = case when st = 'cancelled_driver' then now() end where id = pg_temp.id(rid);
end $$;
select pg_temp.mkride('a0', 'a1', 'c1', 'completed', interval '1 hour');
select pg_temp.mkride('b4', 'b2', 'c1', 'cancelled_driver');
select pg_temp.mkride('c4', 'c2', 'c1', 'in_progress');
select pg_temp.mkride('d4', 'd3', 'c1', 'completed', interval '24 hours 1 minute');
select pg_temp.mkride('e4', 'e2', 'c1', 'completed', interval '23 hours 59 minutes');
insert into public.rides (id, passenger_id, origin, destination, offered_fare_cents, expires_at)
values (pg_temp.id('b0'), pg_temp.id('b1'), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 1500, now() + interval '1 hour');
insert into public.ride_offers (id, ride_id, driver_id, price_cents, status, expires_at) values (pg_temp.id('c9'), pg_temp.id('b0'), pg_temp.id('c1'), 1500, 'active', now() + interval '1 hour');

-- Rutas de objetos
create function pg_temp.p(u text, n int, ext text default 'png') returns text language sql immutable as $$
  select pg_temp.id(u)::text || '/00000000-0000-4000-8000-00000000000' || n || '.' || ext $$;
grant execute on function pg_temp.p(text, int, text) to public;

-- Privilegios y esquema (10)
select is((select public from storage.buckets where id = 'driver-qr'), false, 'driver-qr es privado');
select is((select file_size_limit from storage.buckets where id = 'driver-qr'), 1048576::bigint, 'tope de 1 MB');
select is((select allowed_mime_types from storage.buckets where id = 'driver-qr'), array['image/jpeg', 'image/png'], 'solo jpeg y png');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')), array['get_shared_trip'], 'anon solo ejecuta get_shared_trip en public');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p', 'f') and has_any_column_privilege('anon', c.oid, 'select')), 0, 'anon sin SELECT en ninguna tabla de public');
select ok(not has_table_privilege('authenticated', 'private.driver_qr', 'select') and not has_table_privilege('anon', 'private.driver_qr', 'select')
  and not has_table_privilege('authenticated', 'private.driver_qr', 'insert'), 'driver_qr sin grants a clientes');
select ok((select relrowsecurity from pg_class where oid = 'private.driver_qr'::regclass), 'driver_qr con RLS');
select ok(has_function_privilege('authenticated', 'public.set_my_qr(text)', 'execute') and has_function_privilege('authenticated', 'public.clear_my_qr()', 'execute')
  and has_function_privilege('authenticated', 'public.get_my_qr()', 'execute') and has_function_privilege('authenticated', 'public.get_ride_qr(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.confirm_payment(uuid, text)', 'execute') and has_function_privilege('authenticated', 'public.admin_driver_qrs()', 'execute'),
  'las 6 RPC las ejecuta authenticated');
select ok(not has_function_privilege('anon', 'public.set_my_qr(text)', 'execute') and not has_function_privilege('anon', 'public.confirm_payment(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.get_ride_qr(uuid)', 'execute') and not has_function_privilege('anon', 'public.admin_driver_qrs()', 'execute'),
  'anon no ejecuta ninguna');
select throws_ok($$update public.rides set payment_method = 'tarjeta' where id = '00000000-0000-0000-0000-0000000000a0'$$, '23514', null, 'payment_method solo cash|qr');

-- Subida: formato de ruta, estado y tope (16)
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('c1', 1)), 'conductor aprobado sube un .png a su carpeta');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('c1', 2, 'jpg')), 'y un .jpg');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('d2', 1)), '42501', null, 'no sube a la carpeta de otro');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('c1', 3, 'jpeg')), '42501', null, '.jpeg rechazado');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('c1', 3, 'gif')), '42501', null, '.gif rechazado');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('c1', 3, 'JPG')), '42501', null, '.JPG rechazado');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.id('c1')::text || '/qr.png'), '42501', null, 'nombre que no es uuid rechazado');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.id('c1')::text || '/a/00000000-0000-4000-8000-000000000003.png'), '42501', null, 'ruta anidada rechazada');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('c1', 3)), 'llega a 3 objetos');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('c1', 4)), '42501', null, 'el 4.º se rechaza (tope de 3)');
select is(pg_temp.affected(format($$update storage.objects set name = %L where bucket_id = 'driver-qr'$$, pg_temp.p('c1', 5))), 0, 'el dueño no renombra objetos (sin política UPDATE)');
select pg_temp.login(pg_temp.id('e1'));
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('e1', 1)), '42501', null, 'conductor pendiente no sube');
select pg_temp.login(pg_temp.id('b3'));
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('b3', 1)), '42501', null, 'conductor suspendido no sube');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('a1', 1)), '42501', null, 'pasajero no sube');
select pg_temp.login(pg_temp.id('f1'), true);
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('f1', 1)), '42501', null, 'cuenta anónima (aun con fila de conductor aprobado) no sube');
select pg_temp.as_anon();
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('driver-qr', %L)$$, pg_temp.p('c1', 6)), '42501', null, 'rol anon no sube');
reset role;
-- Para las lecturas: c1 tiene 3 objetos (1, 2, 3) y d2 uno (1).
insert into storage.objects (bucket_id, name) values ('driver-qr', pg_temp.p('d2', 1));

-- set_my_qr / get_my_qr / clear_my_qr (16)
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('c1', 7)), 'P0001', 'file_not_found', 'set_my_qr exige que el objeto exista');
select throws_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('d2', 1)), 'P0001', 'invalid_input', 'set_my_qr rechaza la carpeta de otro aunque exista');
select throws_ok($$select public.set_my_qr('cualquier/cosa.png')$$, 'P0001', 'invalid_input', 'set_my_qr rechaza rutas mal formadas');
select throws_ok($$select public.set_my_qr(null)$$, 'P0001', 'invalid_input', 'set_my_qr rechaza null');
select is((select count(*)::int from public.get_my_qr()), 0, 'antes de subir get_my_qr no devuelve nada');
select lives_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('c1', 1)), 'set_my_qr del objeto 1');
select is((select path from public.get_my_qr()), pg_temp.p('c1', 1), 'get_my_qr devuelve la ruta vigente');
reset role;
update storage.objects set version = null where bucket_id = 'driver-qr' and name = pg_temp.p('c1', 3);
select pg_temp.login(pg_temp.id('c1'));
select throws_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('c1', 3)), 'P0001', 'file_not_found', 'un objeto sin versión no se fija (falla en cerrado)');
select pg_temp.login(pg_temp.id('e1'));
select throws_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('e1', 1)), '42501', 'not_allowed', 'pendiente no fija QR');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('a1', 1)), '42501', 'not_allowed', 'pasajero no fija QR');
select pg_temp.login(pg_temp.id('f1'), true);
select throws_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('f1', 1)), '42501', 'not_allowed', 'anónimo no fija QR');
select throws_ok($$select public.get_my_qr()$$, '42501', 'not_allowed', 'anónimo no llama get_my_qr');
select pg_temp.login(pg_temp.id('b3'));
select throws_ok($$select public.clear_my_qr()$$, '42501', 'not_allowed', 'suspendido no usa clear_my_qr');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('c1', 2, 'jpg')), 'cambiar al objeto 2 (el 1 queda como viejo)');
reset role;
select is((select count(*)::int from private.admin_audit where action = 'driver_qr_set' and target = pg_temp.id('c1')), 2, 'cada cambio queda en admin_audit');
select is((select detail ->> 'previous' from private.admin_audit where action = 'driver_qr_set' and target = pg_temp.id('c1') order by id desc limit 1), pg_temp.p('c1', 1), 'la auditoría guarda la ruta anterior');

-- Lectura de storage.objects por rol y estado (21). Vigente de c1 = objeto 2; viejo = objeto 1.
select pg_temp.login(pg_temp.id('c1'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')) + pg_temp.seen(pg_temp.p('c1', 1)), 2, 'el dueño ve el vigente y el viejo');
select pg_temp.login(pg_temp.id('a2'), false, '{"role":"admin"}');
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')) + pg_temp.seen(pg_temp.p('c1', 1)), 2, 'admin ve ambos');
select pg_temp.login(pg_temp.id('a2'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'una cuenta sin app_metadata admin no ve');
select pg_temp.login(pg_temp.id('a1'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 1, 'pasajero con viaje completado hace 1 h ve el vigente de su conductor');
select is(pg_temp.seen(pg_temp.p('c1', 1)), 0, 'pero no un objeto viejo del mismo conductor');
select is(pg_temp.seen(pg_temp.p('d2', 1)), 0, 'ni el de otro conductor');
select pg_temp.login(pg_temp.id('c2'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 1, 'pasajero con el viaje in_progress lo ve');
select pg_temp.login(pg_temp.id('e2'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 1, 'completado hace 23 h 59 min: lo ve');
select pg_temp.login(pg_temp.id('d3'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'completado hace 24 h 1 min: no lo ve');
select pg_temp.login(pg_temp.id('b2'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'viaje cancelado: no lo ve');
reset role;
update public.rides set status = 'assigned' where id = pg_temp.id('c4'); -- un conductor solo tiene un viaje activo: se reutiliza el de c2
select pg_temp.login(pg_temp.id('c2'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'viaje asignado sin iniciar: no lo ve');
select pg_temp.login(pg_temp.id('b1'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'pasajero cuyo pedido recibió oferta de c1 (sin asignar): no lo ve');
select pg_temp.login(pg_temp.id('d2'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'otro conductor no lo ve');
select pg_temp.login(pg_temp.id('f1'), true);
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'anónimo no lo ve');
select pg_temp.login(pg_temp.id('a1'), true);
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'ni el pasajero del viaje en sesión anónima');
select pg_temp.as_anon();
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'rol anon no lo ve');
select throws_ok(format($$select public.get_ride_qr(%L)$$, pg_temp.id('a0')), '42501', null, 'rol anon no ejecuta get_ride_qr');
select pg_temp.login(pg_temp.id('a1'));
select is(public.get_ride_qr(pg_temp.id('a0')), pg_temp.p('c1', 2, 'jpg'), 'get_ride_qr da la ruta al pasajero del viaje');
select pg_temp.login(pg_temp.id('b1'));
select is(public.get_ride_qr(pg_temp.id('a0')), null, 'get_ride_qr no la da a otro pasajero');
select pg_temp.login(pg_temp.id('d3'));
select is(public.get_ride_qr(pg_temp.id('d4')), null, 'ni pasadas las 24 h');
select pg_temp.login(pg_temp.id('c1'));
select is(public.get_ride_qr(pg_temp.id('a0')), null, 'ni al conductor (no es el pasajero)');
select pg_temp.login(pg_temp.id('e2'));
select is(public.get_ride_qr(pg_temp.id('a0')), null, 'ni a otro pasajero que sí puede leer el QR de ese conductor, pidiendo un viaje ajeno');

-- Borrado por la API (4): el trigger exige storage.allow_delete_query; la política decide quién.
select pg_temp.login(pg_temp.id('d2'));
select set_config('storage.allow_delete_query', 'true', true);
select is(pg_temp.affected(format($$delete from storage.objects where bucket_id = 'driver-qr' and name = %L$$, pg_temp.p('c1', 1))), 0, 'otro conductor no borra objetos ajenos');
select pg_temp.login(pg_temp.id('a1'));
select is(pg_temp.affected(format($$delete from storage.objects where bucket_id = 'driver-qr' and name = %L$$, pg_temp.p('c1', 2, 'jpg'))), 0, 'el pasajero, que sí lo ve, no lo borra');
select pg_temp.login(pg_temp.id('c1'));
select is(pg_temp.affected(format($$delete from storage.objects where bucket_id = 'driver-qr' and name = %L$$, pg_temp.p('c1', 1))), 1, 'el dueño borra el viejo');
select pg_temp.login(pg_temp.id('f1'), true);
select is(pg_temp.affected(format($$delete from storage.objects where bucket_id = 'driver-qr' and name = %L$$, pg_temp.p('d2', 1))), 0, 'anónimo no borra');
reset role;

-- Integridad del QR vigente (7): el contenido del objeto fijado no puede cambiar sin pasar por set_my_qr.
-- (a) upsert sobre el mismo nombre: Storage cambia storage.objects.version
update storage.objects set version = 'otra-version' where bucket_id = 'driver-qr' and name = pg_temp.p('c1', 2, 'jpg');
select pg_temp.login(pg_temp.id('a1'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'upsert tras fijar el QR: el pasajero ya no lo lee (versión distinta)');
select is(public.get_ride_qr(pg_temp.id('a0')), null, 'ni get_ride_qr');
select pg_temp.login(pg_temp.id('c1'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 1, 'el dueño sí sigue viéndolo');
select lives_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('c1', 2, 'jpg')), 'fijar de nuevo toma la versión actual');
select pg_temp.login(pg_temp.id('a1'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 1, 'y el pasajero lo vuelve a leer');
-- (b) borrar y resubir con el mismo nombre: cambia el id del objeto
reset role;
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'driver-qr' and name = pg_temp.p('c1', 2, 'jpg');
insert into storage.objects (bucket_id, name, version) values ('driver-qr', pg_temp.p('c1', 2, 'jpg'), 'otra-version'); -- misma versión, otro id
select pg_temp.login(pg_temp.id('a1'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'borrar y resubir el mismo nombre: el pasajero ya no lo lee');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('c1', 2, 'jpg')), 'fijar de nuevo lo habilita');
reset role;

-- Dejar de estar aprobado o quitar el QR corta la lectura (4)
update public.drivers set status = 'suspended' where profile_id = pg_temp.id('c1');
select pg_temp.login(pg_temp.id('a1'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'conductor suspendido: el pasajero ya no lo lee');
select is(public.get_ride_qr(pg_temp.id('a0')), null, 'ni get_ride_qr');
reset role;
update public.drivers set status = 'approved' where profile_id = pg_temp.id('c1');
discard plans;
select pg_temp.login(pg_temp.id('c1'));
select lives_ok($$select public.clear_my_qr()$$, 'clear_my_qr');
select lives_ok($$select public.clear_my_qr()$$, 'y es idempotente');
select pg_temp.login(pg_temp.id('a1'));
select is(pg_temp.seen(pg_temp.p('c1', 2, 'jpg')), 0, 'sin QR vigente el pasajero no lee el objeto que aún no se borró');
reset role;
select is((select count(*)::int from private.admin_audit where action = 'driver_qr_cleared' and target = pg_temp.id('c1')), 1, 'quitar el QR queda auditado una vez');

-- Panel (3)
select pg_temp.login(pg_temp.id('a2'), false, '{"role":"admin"}');
select ok((select path is null and updated_at > now() - interval '1 minute' from public.admin_driver_qrs() where driver_id = pg_temp.id('c1')), 'admin ve la fecha del último cambio aunque lo quitó');
select pg_temp.login(pg_temp.id('c1'));
select throws_ok($$select * from public.admin_driver_qrs()$$, '42501', 'not_allowed', 'el conductor no usa admin_driver_qrs');
select pg_temp.login(pg_temp.id('a2'), true, '{"role":"admin"}');
select throws_ok($$select * from public.admin_driver_qrs()$$, '42501', 'not_allowed', 'admin anónimo tampoco');

-- confirm_payment (14). c4 queda con sello de fin pero sin estar completado.
reset role;
update public.rides set completed_at = now() where id = pg_temp.id('c4');
select pg_temp.login(pg_temp.id('c1'));
select lives_ok(format($$select public.confirm_payment(%L, 'cash')$$, pg_temp.id('a0')), 'el conductor registra efectivo');
select lives_ok(format($$select public.confirm_payment(%L, 'cash')$$, pg_temp.id('a0')), 'idempotente');
select lives_ok(format($$select public.confirm_payment(%L, 'qr')$$, pg_temp.id('a0')), 'corrige a qr dentro de las 24 h');
select is((select payment_method from public.rides where id = pg_temp.id('a0')), 'qr', 'queda qr');
select throws_ok(format($$select public.confirm_payment(%L, 'tarjeta')$$, pg_temp.id('a0')), 'P0001', 'invalid_input', 'método inválido');
select throws_ok(format($$select public.confirm_payment(%L, null)$$, pg_temp.id('a0')), 'P0001', 'invalid_input', 'método nulo');
select throws_ok(format($$select public.confirm_payment(%L, 'cash')$$, pg_temp.id('c4')), 'P0001', 'invalid_transition', 'viaje en curso: no');
select throws_ok(format($$select public.confirm_payment(%L, 'cash')$$, pg_temp.id('d4')), 'P0001', 'invalid_transition', 'pasadas las 24 h: no');
select lives_ok(format($$select public.confirm_payment(%L, 'cash')$$, pg_temp.id('e4')), 'a las 23 h 59 min sí');
select throws_ok($$select public.confirm_payment('99999999-9999-9999-9999-999999999999', 'cash')$$, 'P0001', 'ride_not_found', 'viaje inexistente');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.confirm_payment(%L, 'cash')$$, pg_temp.id('a0')), '42501', 'not_allowed', 'el pasajero no registra el cobro');
select pg_temp.login(pg_temp.id('d2'));
select throws_ok(format($$select public.confirm_payment(%L, 'cash')$$, pg_temp.id('a0')), '42501', 'not_allowed', 'otro conductor tampoco');
select pg_temp.login(pg_temp.id('c1'), true);
select throws_ok(format($$select public.confirm_payment(%L, 'cash')$$, pg_temp.id('a0')), '42501', 'not_allowed', 'sesión anónima tampoco');
select pg_temp.login(pg_temp.id('a1'));
select is((select payment_method from public.rides where id = pg_temp.id('a0')), 'qr', 'el pasajero del viaje puede leer payment_method (columna con grant)');

-- delete_my_account (4): m1 con QR vigente y dos objetos.
reset role;
insert into storage.objects (bucket_id, name) values ('driver-qr', pg_temp.p('a3', 1)), ('driver-qr', pg_temp.p('a3', 2));
select pg_temp.login(pg_temp.id('a3'));
select lives_ok(format($$select public.set_my_qr(%L)$$, pg_temp.p('a3', 1)), 'm1 fija su QR');
select pg_temp.put('paths', public.delete_my_account()::text);
reset role;
select is(pg_temp.g('paths')::text[], array['qr:' || pg_temp.p('a3', 1), 'qr:' || pg_temp.p('a3', 2)], 'delete_my_account devuelve sus objetos del bucket con prefijo qr:');
select is((select count(*)::int from private.driver_qr where driver_id = pg_temp.id('a3')), 0, 'y borra la fila del QR');
select is((select count(*)::int from private.driver_qr where driver_id = pg_temp.id('c1')), 1, 'sin tocar la de otros');

select * from finish();
rollback;
