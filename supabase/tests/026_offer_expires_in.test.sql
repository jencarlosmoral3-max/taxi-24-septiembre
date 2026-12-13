begin;
select plan(5);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591710' || lpad(n::text, 5, '0')
from unnest(array['a1','e1']) with ordinality as t(p, n);
insert into public.profiles (id, full_name) select pg_temp.id(p), 'U ' || p from unnest(array['a1','e1']) p
on conflict (id) do update set full_name = excluded.full_name;
insert into private.contact_phones (profile_id, phone)
select p.id, '591710' || lpad(row_number() over (order by p.id)::text, 5, '0') from public.profiles p;
insert into public.drivers (profile_id, status, union_member_number, license_number, ci_number) values (pg_temp.id('e1'), 'approved', 'S-1', 'LIC-1', 'CI-1');
insert into public.vehicles (driver_id, plate, soat_expires_at, inspection_expires_at) values (pg_temp.id('e1'), '1111EEE', current_date + 365, current_date + 365);
insert into public.driver_locations (driver_id, location, is_online, updated_at) values (pg_temp.id('e1'), 'SRID=4326;POINT(-63.180 -17.780)', true, now());

create function pg_temp.login(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', false)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.put(k text, v uuid) returns uuid language sql as $$ select set_config('t.' || k, v::text, true)::uuid $$;
create function pg_temp.g(k text) returns uuid language sql as $$ select current_setting('t.' || k)::uuid $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid), pg_temp.put(text, uuid), pg_temp.g(text) to public;

select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select pg_temp.put('r1', public.create_ride(-63.18, -17.78, -63.19, -17.79, 'Casa', 'Centro', 1500))$$, 'a1 crea el pedido');
select pg_temp.login(pg_temp.id('e1'));
select lives_ok(format($$select pg_temp.put('o1', public.make_offer(%L, 1500))$$, pg_temp.g('r1')), 'e1 ofrece');
select pg_temp.login(pg_temp.id('a1'));
select ok((select (j->>'expires_in_s')::int between 1 and 600 from public.get_ride_offers(pg_temp.g('r1')) j), 'expires_in_s trae los segundos que quedan');
select ok((select (j->>'expires_in_s')::int <= extract(epoch from (j->>'expires_at')::timestamptz - now()) + 1 from public.get_ride_offers(pg_temp.g('r1')) j), 'expires_in_s coincide con expires_at');
select ok(has_function_privilege('authenticated', 'public.get_ride_offers(uuid)', 'execute') and not has_function_privilege('anon', 'public.get_ride_offers(uuid)', 'execute'), 'grants intactos');

select * from finish();
rollback;
