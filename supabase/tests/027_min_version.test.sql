begin;
select plan(7);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591720' || lpad(n::text, 5, '0')
from unnest(array['ad','a1']) with ordinality as t(p, n);
insert into public.profiles (id, full_name) select pg_temp.id(p), 'U ' || p from unnest(array['ad','a1']) p
on conflict (id) do update set full_name = excluded.full_name;
create function pg_temp.login(u uuid, app_role text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', false,
    'app_metadata', json_build_object('role', app_role))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.reset() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, text), pg_temp.reset() to public;

select is((select min_android_version_code from public.app_config), 0, 'por defecto 0 (sin mínimo)');

select pg_temp.login(pg_temp.id('a1'));
select is((select min_android_version_code from public.app_config), 0, 'un autenticado lee el mínimo');
select is_empty($$update public.app_config set min_android_version_code = 5 returning 1$$, 'un no-admin no puede cambiarlo (RLS: 0 filas)');

select pg_temp.login(pg_temp.id('ad'), 'admin');
select results_eq($$with u as (update public.app_config set min_android_version_code = 1042 returning 1) select count(*)::int from u$$, $$values (1)$$, 'el admin lo cambia');
select throws_ok($$update public.app_config set min_android_version_code = -1$$, '23514', null, 'el check rechaza negativos');

select pg_temp.reset();
select is((select (new->>'min_android_version_code')::int from public.config_audit order by id desc limit 1), 1042, 'config_audit registra el cambio');
select ok(not has_column_privilege('anon', 'public.app_config', 'min_android_version_code', 'select'), 'anon no lee la columna');

select * from finish();
rollback;
