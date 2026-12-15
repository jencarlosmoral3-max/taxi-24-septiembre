begin;
select plan(49);

-- ad admin, a2 otro admin, ab anónimo con claim admin, c0 no admin, a1 pasajero con historial y comentario, d1 conductor con documento y QR,
-- a3 pasajero con viaje activo, p4 pasajero sin datos, a5 ex admin (rol quitado en auth.users pero JWT todavía con el claim).
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p || '@x.test',
  case when p in ('ad','a2') then '{"role":"admin"}'::jsonb else '{}'::jsonb end
from unnest(array['ad','a2','c0','a1','d1','a3','a4','e1','a5']) p;
insert into public.profiles (id, full_name) select pg_temp.id(p), 'U ' || p from unnest(array['ad','a2','c0','a1','d1','a3','a4','e1','a5']) p
on conflict (id) do update set full_name = excluded.full_name;
insert into private.contact_phones (profile_id, phone) values (pg_temp.id('a1'), '59170000101'), (pg_temp.id('d1'), '59170000102'), (pg_temp.id('a4'), '59170000104');
insert into public.drivers (profile_id, status, ci_number, license_number, union_member_number, approved_at)
select pg_temp.id(p), 'approved', 'CI' || p, 'L' || p, 'S' || p, now() from unnest(array['d1','e1']) p;
insert into public.vehicles (driver_id, plate) select pg_temp.id(p), 'PL' || upper(p) from unnest(array['d1','e1']) p;
insert into public.driver_documents (driver_id, type, storage_path) values (pg_temp.id('d1'), 'selfie', pg_temp.id('d1') || '/selfie.jpg');
insert into storage.objects (bucket_id, name) values ('driver-docs', pg_temp.id('d1') || '/selfie.jpg'), ('driver-qr', pg_temp.id('d1') || '/qr.png'),
  ('driver-docs', pg_temp.id('a4') || '/otro.jpg');
insert into public.rides (id, passenger_id, origin, destination, offered_fare_cents, expires_at, comment, status)
values (pg_temp.id('f0'), pg_temp.id('a1'), 'SRID=4326;POINT(-66.15 -17.39)', 'SRID=4326;POINT(-66.16 -17.40)', 1000, now() + interval '1 hour', 'nota a1', 'cancelled_passenger'),
       (pg_temp.id('f1'), pg_temp.id('a3'), 'SRID=4326;POINT(-66.15 -17.39)', 'SRID=4326;POINT(-66.16 -17.40)', 1000, now() + interval '1 hour', null, 'requested');
insert into auth.sessions (id, user_id) values (gen_random_uuid(), pg_temp.id('a1'));
insert into auth.identities (provider_id, user_id, identity_data, provider) values ('a1-g', pg_temp.id('a1'), '{}', 'google');

create function pg_temp.login(u uuid, anon boolean default false, admin boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon,
    'app_metadata', case when admin then json_build_object('role', 'admin') else '{}'::json end)::text, true);
  execute 'set local role authenticated';
end $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, boolean, boolean) to public;

-- 1. privilegios
select ok(has_function_privilege('authenticated', 'public.admin_delete_account(uuid,text)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_find_account(text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_delete_account(uuid,text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_find_account(text)', 'execute'), 'privilegios: authenticated si, anon no');
select ok(not has_function_privilege('authenticated', 'private.delete_account(uuid)', 'execute')
  and not has_function_privilege('anon', 'private.delete_account(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.account_files(uuid)', 'execute'), 'el cuerpo de la baja no es llamable por API');
select ok(has_function_privilege('authenticated', 'public.delete_my_account()', 'execute') and not has_function_privilege('anon', 'public.delete_my_account()', 'execute'), 'delete_my_account conserva sus grants');

-- 2. permisos
set local role anon;
select throws_ok(format($$select public.admin_delete_account(%L, 'motivo')$$, pg_temp.id('a4')), '42501', null, 'rol anon rechazado (borrar)');
select throws_ok($$select * from public.admin_find_account('x@y.z')$$, '42501', null, 'rol anon rechazado (buscar)');
reset role;
select pg_temp.login(pg_temp.id('c0'));
select throws_ok(format($$select public.admin_delete_account(%L, 'motivo')$$, pg_temp.id('a4')), '42501', 'not_allowed', 'no admin rechazado (borrar)');
select throws_ok($$select * from public.admin_find_account('a4@x.test')$$, '42501', 'not_allowed', 'no admin rechazado (buscar)');
select pg_temp.login(pg_temp.id('a5'), false, true);
select throws_ok(format($$select public.admin_delete_account(%L, 'motivo')$$, pg_temp.id('a4')), '42501', 'not_allowed', 'JWT admin sin el rol vigente en auth.users: no puede borrar');
reset role;
select ok(not exists (select 1 from private.admin_audit where target = pg_temp.id('a4')) and (select deleted_at is null from public.profiles where id = pg_temp.id('a4')), 'el ex admin no dejo rastro ni borro nada');
select pg_temp.login(pg_temp.id('ab'), true, true);
select throws_ok(format($$select public.admin_delete_account(%L, 'motivo')$$, pg_temp.id('a4')), '42501', 'not_allowed', 'anonimo con claim admin rechazado (borrar)');
select throws_ok($$select * from public.admin_find_account('a4@x.test')$$, '42501', 'not_allowed', 'anonimo con claim admin rechazado (buscar)');

-- 3. guardas del admin
select pg_temp.login(pg_temp.id('ad'), false, true);
discard plans;
select throws_ok(format($$select public.admin_delete_account(%L, '')$$, pg_temp.id('a4')), 'P0001', 'reason_invalid', 'motivo vacio');
select throws_ok(format($$select public.admin_delete_account(%L, '  ab  ')$$, pg_temp.id('a4')), 'P0001', 'reason_invalid', 'motivo de 2 caracteres (con espacios)');
select throws_ok(format($$select public.admin_delete_account(%L, null)$$, pg_temp.id('a4')), 'P0001', 'reason_invalid', 'motivo nulo');
select throws_ok(format($$select public.admin_delete_account(%L, %L)$$, pg_temp.id('a4'), repeat('x', 301)), 'P0001', 'reason_invalid', 'motivo de 301 caracteres');
select throws_ok(format($$select public.admin_delete_account(%L, 'pedido')$$, pg_temp.id('ad')), 'P0001', 'self_delete', 'un admin no se borra a si mismo');
select throws_ok(format($$select public.admin_delete_account(%L, 'pedido')$$, pg_temp.id('a2')), 'P0001', 'target_is_admin', 'un admin no borra a otro admin');
select throws_ok($$select public.admin_delete_account(gen_random_uuid(), 'pedido')$$, 'P0001', 'target_not_found', 'cuenta inexistente');
reset role;
select pg_temp.login(pg_temp.id('ad'), false, true);
select throws_ok(format($$select public.admin_delete_account(%L, 'pedido')$$, pg_temp.id('a3')), 'P0001', 'active_ride', 'cuenta con viaje activo: se rechaza');
reset role;
select ok((select deleted_at is null from public.profiles where id = pg_temp.id('a3')) and not exists (select 1 from private.admin_audit where target = pg_temp.id('a3')),
  'las guardas no dejan rastro (ni borrado ni auditoria)');

-- 4. busqueda acotada
select pg_temp.login(pg_temp.id('ad'), false, true);
select is((select id from public.admin_find_account('59170000101')), pg_temp.id('a1'), 'busca por telefono exacto');
select is((select id from public.admin_find_account('70000101')), pg_temp.id('a1'), 'busca por telefono sin 591');
select is((select id from public.admin_find_account('+591 70000101')), pg_temp.id('a1'), 'ignora signos del telefono');
select is((select id from public.admin_find_account('  A1@X.test ')), pg_temp.id('a1'), 'busca por correo exacto sin distinguir mayusculas');
select is((select count(*) from public.admin_find_account('a1@x')) + (select count(*) from public.admin_find_account('7000')) + (select count(*) from public.admin_find_account('')) + (select count(*) from public.admin_find_account(null))
  + (select count(*) from public.admin_find_account('%')), 0::bigint, 'prefijos, vacio, nulo y comodines no devuelven nada');
select is((select is_driver and not is_admin and not deleted from public.admin_find_account('59170000102')), true, 'devuelve si es conductor, admin o eliminada');
select is((select id from public.admin_find_account(upper(pg_temp.id('a1')::text))), pg_temp.id('a1'), 'busca por uuid exacto');
select is((select count(*) from public.admin_find_account(left(pg_temp.id('a1')::text, 20))), 0::bigint, 'un uuid parcial no devuelve nada');
reset role;
select ok((select count(*) = 5 from private.admin_audit where action = 'account_search' and admin_id = pg_temp.id('ad') and target = pg_temp.id('a1')) -- 4 busquedas de a1 + el uuid
  and not exists (select 1 from private.admin_audit where action = 'account_search' and (detail::text ~ '5917000|70000101|@x' or detail::text ilike '%a1@%')),
  'cada busqueda queda auditada con tipo e ids, sin el telefono ni el correo buscados');
select is((select detail ->> 'kind' from private.admin_audit where action = 'account_search' order by id limit 1), 'phone', 'la auditoria guarda el tipo de busqueda');
select pg_temp.login(pg_temp.id('ad'), false, true);

-- 5. baja de un pasajero
select is((select public.admin_delete_account(pg_temp.id('a1'), '  Pedido por correo del titular  ')), '{}'::text[], 'baja de a1 devuelve sin archivos');
reset role;
select ok((select full_name is null and deleted_at is not null from public.profiles where id = pg_temp.id('a1'))
  and (select email is null and banned_until > now() + interval '99 years' from auth.users where id = pg_temp.id('a1'))
  and not exists (select 1 from auth.sessions where user_id = pg_temp.id('a1')) and not exists (select 1 from auth.identities where user_id = pg_temp.id('a1'))
  and not exists (select 1 from private.contact_phones where profile_id = pg_temp.id('a1'))
  and (select comment is null from public.rides where id = pg_temp.id('f0')), 'a1: anonimizado igual que con delete_my_account');
select ok((select detail ->> 'reason' = 'Pedido por correo del titular' and admin_id = pg_temp.id('ad') and target = pg_temp.id('a1') from private.admin_audit where action = 'account_deleted_by_admin' and target = pg_temp.id('a1')),
  'auditoria: admin, objetivo y motivo (sin espacios sobrantes)');
select is((select count(*) from private.admin_audit where target = pg_temp.id('a1') and action <> 'account_search'), 2::bigint, 'a1: fila del cuerpo de la baja mas fila del admin');

-- 6. baja de un conductor con archivos (incluye qr:)
select pg_temp.login(pg_temp.id('ad'), false, true);
select is((select public.admin_delete_account(pg_temp.id('d1'), 'baja')), array[pg_temp.id('d1') || '/selfie.jpg', 'qr:' || pg_temp.id('d1') || '/qr.png'], 'd1: rutas de driver-docs y qr: del driver-qr');
reset role;
select ok((select status = 'suspended' and ci_number is null from public.drivers where profile_id = pg_temp.id('d1')) and not exists (select 1 from public.driver_documents where driver_id = pg_temp.id('d1')), 'd1: conductor suspendido y sin datos');
select ok((select detail -> 'storage_paths' ? ('qr:' || pg_temp.id('d1') || '/qr.png') from private.admin_audit where action = 'account_deleted_by_admin' and target = pg_temp.id('d1')), 'd1: rutas en la auditoria del admin');

-- 7. idempotencia
select pg_temp.login(pg_temp.id('ad'), false, true);
select is((select public.admin_delete_account(pg_temp.id('d1'), 'otra vez')), array[pg_temp.id('d1') || '/selfie.jpg', 'qr:' || pg_temp.id('d1') || '/qr.png'], 'repetir devuelve los archivos que sigan en Storage');
reset role;
select is((select count(*) from private.admin_audit where target = pg_temp.id('d1') and action in ('account_deleted', 'account_deleted_by_admin')), 2::bigint, 'repetir no borra ni audita la baja de nuevo');
select ok((select count(*) = 1 and bool_and(admin_id = pg_temp.id('ad') and detail ->> 'reason' = 'otra vez' and detail -> 'storage_paths' ? ('qr:' || pg_temp.id('d1') || '/qr.png')) from private.admin_audit where action = 'account_files_retry' and target = pg_temp.id('d1')),
  'el reintento sobre una cuenta ya borrada deja auditoria con admin, motivo y rutas');
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id in ('driver-docs', 'driver-qr') and (storage.foldername(name))[1] = pg_temp.id('d1')::text;
select pg_temp.login(pg_temp.id('ad'), false, true);
select is((select public.admin_delete_account(pg_temp.id('d1'), 'otra vez')), '{}'::text[], 'sin archivos en Storage devuelve vacio');
select is((select count(*) from public.admin_find_account('59170000102')), 0::bigint, 'una cuenta borrada ya no se encuentra por su telefono');
select is((select deleted and phone is null and email is null from public.admin_find_account(pg_temp.id('d1')::text)), true, 'una cuenta borrada se encuentra por uuid para reintentar');
reset role;

-- 8. otros usuarios intactos y delete_my_account sigue igual
select ok((select full_name = 'U a4' and deleted_at is null from public.profiles where id = pg_temp.id('a4')) and (select banned_until is null from auth.users where id = pg_temp.id('a4'))
  and (select count(*) from storage.objects where name = pg_temp.id('a4') || '/otro.jpg') = 1 and (select status = 'approved' from public.drivers where profile_id = pg_temp.id('e1')), 'otros usuarios intactos');
select pg_temp.login(pg_temp.id('a4'), true);
select throws_ok($$select public.delete_my_account()$$, '42501', 'not_allowed', 'delete_my_account: anonimo rechazado');
select pg_temp.login(pg_temp.id('a3'));
select throws_ok($$select public.delete_my_account()$$, 'P0001', 'active_ride', 'delete_my_account: viaje activo rechazado');
select pg_temp.login(pg_temp.id('a4'));
select is((select public.delete_my_account()), array[pg_temp.id('a4') || '/otro.jpg'], 'delete_my_account: borra y devuelve las rutas');
reset role;
select ok((select count(*) = 1 and bool_and(admin_id is null) from private.admin_audit where action = 'account_deleted' and target = pg_temp.id('a4')), 'delete_my_account: auditoria con admin_id nulo, sin fila de admin');
select ok(not exists (select 1 from private.admin_audit where action = 'account_deleted_by_admin' and target = pg_temp.id('a4')), 'delete_my_account no genera auditoria de admin');

select * from finish();
rollback;
