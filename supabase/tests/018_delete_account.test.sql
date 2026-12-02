begin;
select plan(30);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, email, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p || '@x.test', '591700' || lpad(n::text, 5, '0'), p = 'f1'
from unnest(array['a1','b1','c1','d1','e1','f1']) with ordinality as t(p, n);
insert into public.profiles (id, full_name, avatar_path) select pg_temp.id(p), 'U ' || p, 'av/' || p from unnest(array['a1','b1','c1','d1','e1']) p
on conflict (id) do update set full_name = excluded.full_name, avatar_path = excluded.avatar_path;
-- a1 pasajero con historial, b1 conductor aprobado, c1 pasajero con viaje activo, d1 pasajero sin viajes (otro usuario), e1 conductor de c1
insert into public.drivers (profile_id, status, ci_number, license_number, union_member_number, approved_at)
select pg_temp.id(p), 'approved', 'CI' || p, 'L' || p, 'S' || p, now() from unnest(array['b1','e1']) p;
insert into public.vehicles (driver_id, plate, owner_name) select pg_temp.id(p), 'PL' || upper(p), 'Dueno ' || p from unnest(array['b1','e1']) p;
insert into public.driver_documents (driver_id, type, storage_path) values (pg_temp.id('b1'), 'selfie', pg_temp.id('b1') || '/selfie.jpg');
insert into public.driver_locations (driver_id, location, is_online) select pg_temp.id(p), 'SRID=4326;POINT(-66.15 -17.39)', true from unnest(array['b1','e1']) p;
insert into storage.objects (bucket_id, name) values ('driver-docs', pg_temp.id('b1') || '/selfie.jpg'), ('driver-docs', pg_temp.id('a1') || '/old.jpg'), ('driver-docs', pg_temp.id('d1') || '/keep.jpg');
create function pg_temp.login(u uuid, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon)::text, true);
  execute 'set local role authenticated';
end $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, boolean) to public;

-- historial: f0 a1<-b1 completado; f1 c1<-e1 en curso; f2 d1 pide (requested) y b1 tiene una oferta viva
create function pg_temp.mkride(rid text, pax text, drv text, st public.ride_status) returns void language plpgsql as $$
declare v uuid; o uuid := gen_random_uuid();
begin
  select id into v from public.vehicles where driver_id = pg_temp.id(drv);
  insert into public.rides (id, passenger_id, origin, destination, offered_fare_cents, expires_at, created_at, comment)
  values (pg_temp.id(rid), pg_temp.id(pax), 'SRID=4326;POINT(-66.15 -17.39)', 'SRID=4326;POINT(-66.16 -17.40)', 1000, now() + interval '1 hour', now() - interval '2 hours', 'nota ' || pax);
  insert into public.ride_offers (id, ride_id, driver_id, price_cents, status, expires_at) values (o, pg_temp.id(rid), pg_temp.id(drv), 1000, 'accepted', now() + interval '1 hour');
  update public.rides set driver_id = pg_temp.id(drv), vehicle_id = v, accepted_offer_id = o, status = st, assigned_at = now(),
    final_fare_cents = case when st = 'completed' then 1000 end, completed_at = case when st = 'completed' then now() end where id = pg_temp.id(rid);
end $$;
select pg_temp.mkride('f0', 'a1', 'b1', 'completed');
select pg_temp.mkride('f1', 'c1', 'e1', 'in_progress');
insert into public.rides (id, passenger_id, origin, destination, offered_fare_cents, expires_at, created_at)
values (pg_temp.id('f2'), pg_temp.id('d1'), 'SRID=4326;POINT(-66.15 -17.39)', 'SRID=4326;POINT(-66.16 -17.40)', 1000, now() + interval '1 hour', now() - interval '1 minute');
insert into public.ride_offers (id, ride_id, driver_id, price_cents, status, expires_at)
values (pg_temp.id('c9'), pg_temp.id('f2'), pg_temp.id('b1'), 900, 'active', now() + interval '1 hour');
insert into public.ratings (ride_id, rater_id, ratee_id, stars, comment) values (pg_temp.id('f0'), pg_temp.id('a1'), pg_temp.id('b1'), 5, 'muy bien');
insert into private.push_tokens (token, user_id, platform) select repeat(p, 30), pg_temp.id(p), 'android' from unnest(array['a1','b1','d1']) p;
insert into private.push_outbox (user_id, kind) select pg_temp.id(p), 'x' from unnest(array['a1','d1']) p;
insert into private.trusted_contacts (user_id, name, phone) select pg_temp.id(p), 'Mama', '59170000001' from unnest(array['a1','d1']) p;
insert into private.contact_phones (profile_id, phone) select pg_temp.id(p), '59170000002' from unnest(array['a1','d1']) p;
insert into auth.identities (provider_id, user_id, identity_data, provider) select p || '-g', pg_temp.id(p), '{}', 'google' from unnest(array['a1','d1']) p;
insert into auth.sessions (id, user_id) select gen_random_uuid(), pg_temp.id(p) from unnest(array['a1','d1']) p;
insert into auth.flow_state (id, user_id, auth_code, code_challenge_method, code_challenge, provider_type, authentication_method)
select gen_random_uuid(), pg_temp.id(p), 'c' || p, 's256', 'ch', 'google', 'oauth' from unnest(array['a1','d1']) p;

select ok(has_function_privilege('authenticated', 'public.delete_my_account()', 'execute') and not has_function_privilege('anon', 'public.delete_my_account()', 'execute'), 'privilegios');

select pg_temp.login(pg_temp.id('f1'), true);
select throws_ok($$select public.delete_my_account()$$, '42501', 'not_allowed', 'anonimo rechazado');

select pg_temp.login(pg_temp.id('c1'));
select throws_ok($$select public.delete_my_account()$$, 'P0001', 'active_ride', 'pasajero con viaje in_progress rechazado');
reset role;
update public.rides set status = 'driver_arrived' where id = pg_temp.id('f1');
select pg_temp.login(pg_temp.id('c1'));
select throws_ok($$select public.delete_my_account()$$, 'P0001', 'active_ride', 'pasajero con viaje driver_arrived rechazado');
reset role;
update public.rides set status = 'assigned' where id = pg_temp.id('f1');
select pg_temp.login(pg_temp.id('c1'));
select throws_ok($$select public.delete_my_account()$$, 'P0001', 'active_ride', 'pasajero con viaje assigned rechazado');
select pg_temp.login(pg_temp.id('e1'));
select throws_ok($$select public.delete_my_account()$$, 'P0001', 'active_ride', 'conductor con viaje activo rechazado');
select pg_temp.login(pg_temp.id('d1'));
select throws_ok($$select public.delete_my_account()$$, 'P0001', 'active_ride', 'pasajero con pedido requested rechazado');

-- pasajero con historial
select pg_temp.login(pg_temp.id('a1'));
select is((select public.delete_my_account()), array[pg_temp.id('a1') || '/old.jpg'], 'a1 elimina su cuenta y recibe las rutas de sus archivos');
update public.profiles set full_name = 'hack' where id = pg_temp.id('a1'); -- sin efecto: perfil eliminado
select throws_ok($$select public.create_ride(-66.15, -17.39, -66.20, -17.45, 'a', 'b', 1000::integer)$$, '42501', 'not_allowed', 'a1 ya no puede pedir viajes');
select throws_ok($$select public.register_push_token(repeat('z', 30), 'android')$$, '42501', 'not_allowed', 'a1 ya no registra tokens');
select throws_ok(format($$select public.rate_ride(%L, 4::smallint)$$, pg_temp.id('f0')), '42501', 'not_allowed', 'a1 ya no califica');
select throws_ok($$select public.submit_driver_application('{}'::jsonb)$$, '42501', 'not_allowed', 'a1 ya no postula como conductor');
reset role;
select ok((select full_name is null and avatar_path is null and deleted_at is not null from public.profiles where id = pg_temp.id('a1')), 'a1: nombre y avatar nulos, deleted_at marcado, autoedicion bloqueada');
select is((select count(*) from private.push_tokens where user_id = pg_temp.id('a1'))
  + (select count(*) from private.push_outbox where user_id = pg_temp.id('a1'))
  + (select count(*) from private.trusted_contacts where user_id = pg_temp.id('a1'))
  + (select count(*) from private.contact_phones where profile_id = pg_temp.id('a1')), 0::bigint, 'a1: tokens, bandeja, contacto y telefono borrados');
select ok((select banned_until > now() + interval '99 years' and email is null and phone is null from auth.users where id = pg_temp.id('a1')), 'a1: auth.users bloqueado y sin datos');
select is((select count(*) from auth.identities where user_id = pg_temp.id('a1')) + (select count(*) from auth.sessions where user_id = pg_temp.id('a1'))
  + (select count(*) from auth.flow_state where user_id = pg_temp.id('a1')), 0::bigint, 'a1: identidades, sesiones y flujos borrados');
select ok((select comment is null from public.rides where id = pg_temp.id('f0')) and (select comment is null from public.ratings where rater_id = pg_temp.id('a1')), 'a1: comentarios anulados');
select is((select count(*) from public.rides where passenger_id = pg_temp.id('a1')) + (select count(*) from public.ratings where rater_id = pg_temp.id('a1')), 2::bigint, 'a1: viaje y calificacion se conservan');

-- conductor aprobado
select pg_temp.login(pg_temp.id('b1'));
select is((select public.delete_my_account()), array[pg_temp.id('b1') || '/selfie.jpg'], 'b1 (conductor) elimina su cuenta y recibe sus rutas');
reset role;
select is((select status::text from public.drivers where profile_id = pg_temp.id('b1')), 'suspended', 'b1: conductor suspendido');
select ok((select ci_number is null and license_number is null and union_member_number is null from public.drivers where profile_id = pg_temp.id('b1')), 'b1: datos personales borrados');
select is((select count(*) from public.driver_locations where driver_id = pg_temp.id('b1')), 0::bigint, 'b1: sin ubicacion ni online');
select is((select count(*) from public.driver_documents where driver_id = pg_temp.id('b1')), 0::bigint, 'b1: documentos borrados');
select ok((select detail -> 'storage_paths' ->> 0 like '%/selfie.jpg' and admin_id is null from private.admin_audit where action = 'account_deleted' and target = pg_temp.id('b1')), 'b1: rutas de storage quedan en la auditoria');
select ok((select owner_name is null from public.vehicles where driver_id = pg_temp.id('b1')), 'b1: propietario del vehiculo borrado');
select is((select count(*) from public.rides where driver_id = pg_temp.id('b1')), 1::bigint, 'b1: historial de viajes se conserva');
select is((select status::text from public.ride_offers where id = pg_temp.id('c9')), 'withdrawn', 'b1: oferta viva retirada');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('ad'), 'role', 'authenticated', 'is_anonymous', false, 'app_metadata', json_build_object('role', 'admin'))::text, true);
set local role authenticated;
select throws_ok(format($$select public.admin_set_driver_status(%L, 'approved')$$, pg_temp.id('b1')), 'P0001', 'account_deleted', 'el admin no puede re-aprobar una cuenta eliminada');
reset role;

-- otros usuarios intactos
select ok((select full_name = 'U d1' and deleted_at is null from public.profiles where id = pg_temp.id('d1'))
  and (select banned_until is null and email is not null from auth.users where id = pg_temp.id('d1'))
  and (select count(*) from private.push_tokens where user_id = pg_temp.id('d1')) = 1
  and (select count(*) from private.push_outbox where user_id = pg_temp.id('d1')) = 1
  and (select count(*) from private.trusted_contacts where user_id = pg_temp.id('d1')) = 1
  and (select count(*) from auth.identities where user_id = pg_temp.id('d1')) = 1
  and (select count(*) from auth.sessions where user_id = pg_temp.id('d1')) = 1
  and (select count(*) from storage.objects where name = pg_temp.id('d1') || '/keep.jpg') = 1, 'd1 intacto');
select ok((select status = 'approved' and ci_number = 'CIe1' from public.drivers where profile_id = pg_temp.id('e1'))
  and (select is_online from public.driver_locations where driver_id = pg_temp.id('e1')), 'e1 (otro conductor) intacto');

select * from finish();
rollback;
