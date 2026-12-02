begin;
select plan(9);

-- ad admin; b1 no admin; d1/d2 conductores pendientes (con token); d4 aprobado.
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591700' || lpad(n::text, 5, '0'), false
from unnest(array['ad','b1','d1','d2','d4']) with ordinality as t(p, n);
insert into public.drivers (profile_id, status, union_member_number) values
  (pg_temp.id('d1'), 'pending', 'S-1'), (pg_temp.id('d2'), 'pending', 'S-2'), (pg_temp.id('d4'), 'approved', 'S-4');
insert into public.vehicles (driver_id, plate, brand, model, color, kind, ownership, owner_name, ruat, soat_expires_at, inspection_expires_at)
select pg_temp.id(d), (case d when 'd1' then '1111AAA' when 'd2' then '2222BBB' else '4444DDD' end), 'Toyota', 'Yaris', 'Blanco', 'taxi', 'owner', null, 'R-' || d, current_date + 200, current_date + 200 from unnest(array['d1','d2','d4']) d;
insert into public.driver_documents (driver_id, type, storage_path)
select pg_temp.id('d1'), t, pg_temp.id('d1')::text || '/' || t::text || '.jpg' from unnest(enum_range(null::public.document_type)) t;
insert into private.push_tokens (token, user_id, platform) values
  (repeat('1', 40), pg_temp.id('d1'), 'android'), (repeat('2', 40), pg_temp.id('d2'), 'android'), (repeat('4', 40), pg_temp.id('d4'), 'android');

create function pg_temp.login(u uuid, app_role text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', false,
    'app_metadata', json_build_object('role', app_role))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.outbox(u uuid) returns text language sql security definer as $$
  select coalesce(string_agg(kind || ':' || payload::text, ',' order by id), '') from private.push_outbox where user_id = u $$;
create function pg_temp.dids(d uuid) returns uuid[] language sql security definer as $$
  select coalesce(array_agg(id order by id), '{}') from public.driver_documents where driver_id = d and status in ('pending', 'approved') $$;
create function pg_temp.upd(d uuid) returns timestamptz language sql security definer as $$ select updated_at from public.drivers where profile_id = d $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, text), pg_temp.outbox(uuid), pg_temp.dids(uuid), pg_temp.upd(uuid) to public;

-- No admin no dispara nada
select pg_temp.login(pg_temp.id('b1'));
select throws_ok($$select public.admin_review_driver(pg_temp.id('d2'), false, 'Falta la foto del RUAT y la inspección')$$, '42501', 'not_allowed', 'no admin no rechaza');
reset role;
select is(pg_temp.outbox(pg_temp.id('d2')), '', 'sin push tras el intento de un no admin');

-- Aprobar
select pg_temp.login(pg_temp.id('ad'), 'admin');
select lives_ok($$select public.admin_review_driver(pg_temp.id('d1'), true, null, pg_temp.dids(pg_temp.id('d1')), pg_temp.upd(pg_temp.id('d1')))$$, 'admin aprueba a d1');
reset role;
select is(pg_temp.outbox(pg_temp.id('d1')), 'driver_approved:{}', 'd1 recibe driver_approved sin datos');
select is((select count(*)::int from private.push_outbox), 1, 'solo se encoló un aviso (al conductor correcto)');

-- Rechazar
select pg_temp.login(pg_temp.id('ad'), 'admin');
select lives_ok($$select public.admin_review_driver(pg_temp.id('d2'), false, 'Falta la foto del RUAT y la inspección')$$, 'admin rechaza a d2');
reset role;
select is(pg_temp.outbox(pg_temp.id('d2')), 'driver_rejected:{}', 'd2 recibe driver_rejected sin el motivo');

-- Sin cambio de estado: no encola
update public.drivers set status = 'approved' where profile_id = pg_temp.id('d1');
update public.drivers set union_member_number = 'S-9' where profile_id = pg_temp.id('d1');
select is(pg_temp.outbox(pg_temp.id('d1')), 'driver_approved:{}', 'reaprobar o editar sin cambio de estado no vuelve a avisar');

-- Suspender y reactivar desde el padrón no es una resolución de solicitud
update public.drivers set status = 'suspended' where profile_id = pg_temp.id('d4');
update public.drivers set status = 'approved' where profile_id = pg_temp.id('d4');
select is(pg_temp.outbox(pg_temp.id('d4')), '', 'suspender/reactivar no avisa');

select * from finish();
rollback;
