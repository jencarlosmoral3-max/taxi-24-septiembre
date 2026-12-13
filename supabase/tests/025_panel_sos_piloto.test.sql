begin;
select plan(33);

-- ad admin, c0 no admin, a1 pasajero, d1 conductor (viaje con a1), e1 usuario sin viaje, d2 conductor con la cuenta eliminada.
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, raw_app_meta_data)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  case when p = 'ad' then '{"role":"admin"}'::jsonb else '{}'::jsonb end
from unnest(array['ad','c0','a1','d1','e1','d2']) p;
insert into public.profiles (id, full_name) select pg_temp.id(p), 'U ' || p from unnest(array['ad','c0','a1','d1','e1','d2']) p
on conflict (id) do update set full_name = excluded.full_name;
insert into private.contact_phones (profile_id, phone) values (pg_temp.id('a1'), '59170000111'), (pg_temp.id('d1'), '59170000112'), (pg_temp.id('e1'), '59170000113');
insert into public.drivers (profile_id, status) values (pg_temp.id('d1'), 'approved'), (pg_temp.id('d2'), 'approved'), (pg_temp.id('e1'), 'approved');
insert into public.vehicles (driver_id, plate, soat_expires_at, inspection_expires_at)
values (pg_temp.id('d1'), '1111AAA', current_date + 365, current_date + 365), (pg_temp.id('d2'), '2222BBB', current_date + 365, current_date + 365), (pg_temp.id('e1'), '3333CCC', current_date + 365, current_date + 365);
insert into public.rides (id, passenger_id, origin, destination, offered_fare_cents, expires_at)
values (pg_temp.id('c1'), pg_temp.id('a1'), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 1000, now() + interval '5 min');
insert into public.ride_offers (id, ride_id, driver_id, price_cents, expires_at) values (pg_temp.id('f1'), pg_temp.id('c1'), pg_temp.id('d1'), 1000, now() + interval '45 s');
update public.ride_offers set status = 'accepted' where id = pg_temp.id('f1');
update public.rides set status = 'assigned', driver_id = pg_temp.id('d1'), accepted_offer_id = pg_temp.id('f1'),
  vehicle_id = (select id from public.vehicles where driver_id = pg_temp.id('d1')) where id = pg_temp.id('c1');
insert into public.sos_events (id, ride_id, user_id) values
  (pg_temp.id('51'), pg_temp.id('c1'), pg_temp.id('a1')), (pg_temp.id('52'), null, pg_temp.id('e1')), (pg_temp.id('53'), pg_temp.id('c1'), pg_temp.id('d1'));

create function pg_temp.login(u uuid, anon boolean default false, admin boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon,
    'app_metadata', case when admin then json_build_object('role', 'admin') else '{}'::json end)::text, true);
  execute 'set local role authenticated';
end $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, boolean, boolean) to public;

-- 1. privilegios y permisos
select ok(has_function_privilege('authenticated', 'public.admin_get_sos_phones(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.admin_get_sos_phones(uuid)', 'execute'), 'privilegios: authenticated si, anon no');
set local role anon;
select throws_ok(format($$select * from public.admin_get_sos_phones(%L)$$, pg_temp.id('51')), '42501', null, 'rol anon rechazado (telefonos)');
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, current_date + 5, current_date + 5)$$, gen_random_uuid()), '42501', null, 'rol anon rechazado (vigencias)');
reset role;
select pg_temp.login(pg_temp.id('c0'));
select throws_ok(format($$select * from public.admin_get_sos_phones(%L)$$, pg_temp.id('51')), '42501', 'not_allowed', 'no admin rechazado (telefonos)');
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, current_date + 5, current_date + 5)$$, gen_random_uuid()), '42501', 'not_allowed', 'no admin rechazado (vigencias)');
select pg_temp.login(pg_temp.id('ab'), true, true);
select throws_ok(format($$select * from public.admin_get_sos_phones(%L)$$, pg_temp.id('51')), '42501', 'not_allowed', 'anonimo con claim admin rechazado (telefonos)');
reset role;
select ok(not exists (select 1 from private.admin_audit where action = 'sos_phones_viewed'), 'los rechazos no dejan auditoria');

-- 2. telefonos del SOS
select pg_temp.login(pg_temp.id('ad'), false, true);
select throws_ok(format($$select * from public.admin_get_sos_phones(%L)$$, gen_random_uuid()), 'P0001', 'sos_not_found', 'SOS inexistente');
select is((select count(*) from public.admin_get_sos_phones(pg_temp.id('51'))), 2::bigint, 'SOS de a1 en viaje: pasajero y conductor');
select is((select string_agg(role || ':' || phone || ':' || is_reporter::text, ',') from public.admin_get_sos_phones(pg_temp.id('51'))),
  'passenger:59170000111:true,driver:59170000112:false', 'roles, orden y quien reporto');
select is((select name from public.admin_get_sos_phones(pg_temp.id('51')) where role = 'driver'), 'U d1', 'nombre del conductor');
select is((select string_agg(role || ':' || is_reporter::text, ',') from public.admin_get_sos_phones(pg_temp.id('53'))),
  'passenger:false,driver:true', 'reporta el conductor: marcado como quien reporto');
select is((select string_agg(role || ':' || phone, ',') from public.admin_get_sos_phones(pg_temp.id('52'))), 'reporter:59170000113', 'SOS sin viaje: solo quien reporto');
reset role;
select is((select count(*) from private.admin_audit where action = 'sos_phones_viewed' and admin_id = pg_temp.id('ad')), 5::bigint, 'cada consulta queda auditada');
select ok(not exists (select 1 from private.admin_audit where action = 'sos_phones_viewed' and detail::text ~ '5917'), 'la auditoria no guarda numeros');
select is((select detail ->> 'phones' from private.admin_audit where action = 'sos_phones_viewed' and target = pg_temp.id('51') limit 1), '2', 'auditoria: cuantos telefonos');
update public.profiles set deleted_at = now() where id = pg_temp.id('d1');
select pg_temp.login(pg_temp.id('ad'), false, true);
select is((select string_agg(role, ',') from public.admin_get_sos_phones(pg_temp.id('51'))), 'passenger', 'cuenta eliminada: no se devuelve su telefono');
reset role;
update public.profiles set deleted_at = null where id = pg_temp.id('d1');

-- 3. vigencias
select pg_temp.login(pg_temp.id('ad'), false, true);
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, null, current_date + 5)$$, gen_random_uuid()), 'P0001', 'invalid_input', 'fecha nula');
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, current_date - 2, current_date + 5)$$, gen_random_uuid()), 'P0001', 'date_in_past', 'SOAT de ayer');
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, current_date + 5, current_date - 2)$$, gen_random_uuid()), 'P0001', 'date_in_past', 'inspeccion de ayer');
select throws_ok(format($$select public.admin_set_vehicle_docs(%L, current_date, current_date)$$, gen_random_uuid()), 'P0001', 'vehicle_not_found', 'hoy es valido; vehiculo inexistente');
reset role;
select ok(not exists (select 1 from private.admin_audit where action = 'vehicle_docs_set'), 'los rechazos no auditan');
select pg_temp.login(pg_temp.id('ad'), false, true);
select lives_ok(format($$select public.admin_set_vehicle_docs(%L, current_date + 10, current_date + 20)$$, (select id from public.vehicles where plate = '1111AAA')), 'fija vigencias futuras');
reset role;
select is((select detail from private.admin_audit where action = 'vehicle_docs_set'),
  jsonb_build_object('from', jsonb_build_object('soat', current_date + 365, 'inspection', current_date + 365),
    'to', jsonb_build_object('soat', current_date + 10, 'inspection', current_date + 20)), 'auditoria con anterior y nuevo');
select ok((select target = (select id from public.vehicles where plate = '1111AAA') and admin_id = pg_temp.id('ad') from private.admin_audit where action = 'vehicle_docs_set'), 'auditoria: quien y sobre que vehiculo');
select is((select soat_expires_at from public.vehicles where plate = '1111AAA'), current_date + 10, 'las fechas se aplican');

-- 4. cuentas eliminadas fuera del padron
select is((select count(*) from private.admin_audit where action = 'driver_suspended'), 0::bigint, 'sin suspensiones previas');
select pg_temp.login(pg_temp.id('ad'), false, true);
select is((select count(*) from public.admin_list_drivers() where driver_id = pg_temp.id('d2')), 1::bigint, 'd2 activo figura en el padron');
reset role;
update public.profiles set deleted_at = now() where id = pg_temp.id('d2');
select pg_temp.login(pg_temp.id('ad'), false, true);
select is((select count(*) from public.admin_list_drivers() where driver_id = pg_temp.id('d2')), 0::bigint, 'd2 eliminado no figura en el padron');
select is((select count(*) from public.admin_list_drivers() where driver_id = pg_temp.id('d1')), 1::bigint, 'd1 sigue en el padron');
select throws_ok(format($$select public.admin_set_driver_status(%L, 'suspended')$$, pg_temp.id('d2')), 'P0001', 'invalid_state', 'suspender una cuenta eliminada: invalid_state');
select throws_ok(format($$select public.admin_set_driver_status(%L, 'approved')$$, pg_temp.id('d2')), 'P0001', 'invalid_state', 'aprobar una cuenta eliminada: invalid_state');
select lives_ok(format($$select public.admin_set_driver_status(%L, 'suspended')$$, pg_temp.id('e1')), 'una cuenta activa se suspende igual');
reset role;

select * from finish();
rollback;
