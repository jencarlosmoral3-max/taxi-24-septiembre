begin;
select plan(16);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591700' || lpad(n::text, 5, '0'), p = 'f1'
from unnest(array['a1','b1','e1','f1']) with ordinality as t(p, n);
insert into public.profiles (id, full_name) select pg_temp.id(p), 'U ' || p from unnest(array['a1','b1','e1']) p
on conflict (id) do update set full_name = excluded.full_name;
insert into private.contact_phones (profile_id, phone)
select p.id, '591700' || lpad(row_number() over (order by p.id)::text, 5, '0') from public.profiles p;
insert into public.drivers (profile_id, status, union_member_number, license_number, ci_number) values (pg_temp.id('e1'), 'approved', 'S-1', 'LIC-999', 'CI-999');
create function pg_temp.login(u uuid, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.put(k text, v uuid) returns uuid language sql as $$ select set_config('t.' || k, v::text, true)::uuid $$;
create function pg_temp.g(k text) returns uuid language sql as $$ select current_setting('t.' || k)::uuid $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, boolean), pg_temp.put(text, uuid), pg_temp.g(text) to public;

select ok(has_function_privilege('authenticated', 'public.raise_ride_fare(uuid,integer)', 'execute')
  and not has_function_privilege('anon', 'public.raise_ride_fare(uuid,integer)', 'execute'), 'privilegios de raise_ride_fare');

select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select pg_temp.put('r', public.create_ride(-63.2038, -17.78, -63.18, -17.79, 'Casa', 'Centro', 1000))$$, 'pedido abierto a Bs 10');
reset role;
insert into public.ride_offers (ride_id, driver_id, price_cents, expires_at) values (pg_temp.g('r'), pg_temp.id('e1'), 1000, now() + interval '1 minute');
update public.rides set expires_at = now() + interval '10 seconds' where id = pg_temp.g('r');

select pg_temp.login(pg_temp.id('a1'));
select lives_ok(format($$select public.raise_ride_fare(%L, 1100)$$, pg_temp.g('r')), 'subir a Bs 11');
reset role;
select results_eq(format($$select offered_fare_cents, fare_raises::int, status::text, expires_at > now() + interval '1 minute' from public.rides where id = %L$$, pg_temp.g('r')),
  $$values (1100, 1, 'requested', true)$$, 'tarifa nueva, contador y vencimiento renovado');
select is((select status::text from public.ride_offers where ride_id = pg_temp.g('r')), 'expired', 'ofertas vivas vencidas');
select is((select count(*)::int from realtime.messages where event = 'fare_raised' and payload->>'ride_id' = pg_temp.g('r')::text), 1, 'aviso al pasajero');

select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.raise_ride_fare(%L, 1100)$$, pg_temp.g('r')), 'P0001', 'invalid_fare', 'misma tarifa rechazada');
select throws_ok(format($$select public.raise_ride_fare(%L, 1000)$$, pg_temp.g('r')), 'P0001', 'invalid_fare', 'tarifa menor rechazada');
select throws_ok(format($$select public.raise_ride_fare(%L, 2201)$$, pg_temp.g('r')), 'P0001', 'invalid_fare', 'más del doble rechazado');
select lives_ok(format($$select public.raise_ride_fare(%L, 2200)$$, pg_temp.g('r')), 'exactamente el doble se acepta');

select pg_temp.login(pg_temp.id('b1'));
select throws_ok(format($$select public.raise_ride_fare(%L, 2300)$$, pg_temp.g('r')), '42501', 'not_allowed', 'otro usuario no puede subirla');

reset role;
update public.rides set fare_raises = 10 where id = pg_temp.g('r');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.raise_ride_fare(%L, 2300)$$, pg_temp.g('r')), 'P0001', 'rate_limited', 'tope de 10 subidas');

reset role;
update public.rides set status = 'cancelled_passenger', cancelled_at = now() where id = pg_temp.g('r');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok(format($$select public.raise_ride_fare(%L, 2300)$$, pg_temp.g('r')), 'P0001', 'ride_not_open', 'viaje no abierto rechazado');
select throws_ok($$select public.raise_ride_fare('00000000-0000-0000-0000-00000000dead', 2300)$$, 'P0001', 'ride_not_found', 'viaje inexistente');

select pg_temp.login(pg_temp.id('f1'), true);
select throws_ok(format($$select public.raise_ride_fare(%L, 2300)$$, pg_temp.g('r')), '42501', 'not_allowed', 'anónimo rechazado');
reset role;
set local role anon;
select throws_ok($$select public.raise_ride_fare('00000000-0000-0000-0000-00000000dead', 2300)$$, '42501', null, 'anon sin permiso de ejecución');

select * from finish();
rollback;
