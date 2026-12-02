begin;
select plan(18);

-- d1 alta con fechas; d2 sin fechas; d3 fechas inválidas; d4 rechazado que reenvía (y cambia de placa).
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591700' || lpad((n + 50)::text, 5, '0'), false
from unnest(array['d1','d2','d3','d4']) with ordinality as t(p, n);
update public.profiles set full_name = 'U ' || id::text where true;
insert into public.drivers (profile_id, status, union_member_number, rejected_reason) values (pg_temp.id('d4'), 'rejected', '41', 'Documentos ilegibles');
insert into storage.objects (bucket_id, name)
select 'driver-docs', pg_temp.id(u)::text || '/' || t::text || '.jpg'
from unnest(array['d1','d2','d3','d4']) u, unnest(enum_range(null::public.document_type)) t;

-- o = overrides del payload raíz (fechas), v = overrides del vehículo.
create function pg_temp.payload(u text, o jsonb default '{}', v jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('full_name', 'Juan Pérez', 'ci_number', '1234567', 'union_member_number', '24',
    'vehicle', jsonb_build_object('kind', 'taxi', 'plate', u || '777', 'brand', 'Toyota', 'model', 'Corolla', 'color', 'Blanco',
      'year', 2016, 'ruat', 'R-77', 'ownership', 'owner') || v,
    'documents', (select jsonb_object_agg(t::text, pg_temp.id(u)::text || '/' || t::text || '.jpg') from unnest(enum_range(null::public.document_type)) t)) || o
$$;
create function pg_temp.login(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', false)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.dates(d uuid) returns text language sql security definer as $$
  select coalesce(v.proposed_soat_expires_at::text, 'null') || '/' || coalesce(v.proposed_inspection_expires_at::text, 'null') from private.active_vehicle(d) v $$;
-- Fechas reales (las que valen para emparejar y aprobar): solo las fija el admin.
create function pg_temp.real_dates(d uuid) returns text language sql security definer as $$
  select coalesce(v.soat_expires_at::text, 'null') || '/' || coalesce(v.inspection_expires_at::text, 'null') from private.active_vehicle(d) v $$;
create function pg_temp.try_approve(d uuid) returns void language plpgsql security definer as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('d1'), 'role', 'authenticated', 'is_anonymous', false,
    'app_metadata', json_build_object('role', 'admin'))::text, true);
  perform public.admin_review_driver(d, true, null,
    (select array_agg(id) from public.driver_documents where driver_id = d and status = 'pending'), (select updated_at from public.drivers where profile_id = d));
end $$;
create function pg_temp.soon(n int) returns text language sql stable security definer as $$ select (private.today_bo() + n)::text $$;

grant execute on function pg_temp.id(text), pg_temp.payload(text, jsonb, jsonb), pg_temp.login(uuid), pg_temp.dates(uuid), pg_temp.real_dates(uuid), pg_temp.try_approve(uuid), pg_temp.soon(int) to public;
select pg_temp.login(pg_temp.id('d1'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('d1', jsonb_build_object('soat_expires_at', pg_temp.soon(100), 'inspection_expires_at', pg_temp.soon(200))))$$, 'd1: envía con fechas');
reset role;
select is(pg_temp.dates(pg_temp.id('d1')), pg_temp.soon(100) || '/' || pg_temp.soon(200), 'd1: fechas guardadas en el vehículo');
select pg_temp.login(pg_temp.id('d1'));
select is((select (vehicle ->> 'proposed_soat_expires_at') || '/' || (vehicle ->> 'proposed_inspection_expires_at') from public.get_my_driver_application()),
  pg_temp.soon(100) || '/' || pg_temp.soon(200), 'd1: get_my_driver_application devuelve la propuesta');
select lives_ok($$select public.submit_driver_application(pg_temp.payload('d1', jsonb_build_object('soat_expires_at', pg_temp.soon(0), 'inspection_expires_at', pg_temp.soon(3650))))$$, 'd1: hoy y hoy+3650 son válidos (límites)');

reset role;
select is(pg_temp.dates(pg_temp.id('d1')), pg_temp.soon(0) || '/' || pg_temp.soon(3650), 'd1: la propuesta quedó en las columnas proposed_*');
select is(pg_temp.real_dates(pg_temp.id('d1')), 'null/null', 'd1: las fechas reales siguen NULL (solo las fija el admin)');
select throws_ok($$select pg_temp.try_approve(pg_temp.id('d1'))$$, 'P0001', 'documents_expired', 'd1: con solo propuestas, aprobar sigue bloqueado (documents_expired)');
select pg_temp.login(pg_temp.id('d1'));
select throws_ok($$update public.vehicles set proposed_soat_expires_at = current_date + 5$$, '42501', null, 'd1: no escribe las columnas propuestas por API');

select pg_temp.login(pg_temp.id('d2'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('d2'))$$, 'd2: sin fechas');
reset role;
select is(pg_temp.dates(pg_temp.id('d2')), 'null/null', 'd2: ausentes = NULL');

select pg_temp.login(pg_temp.id('d3'));
select throws_ok($$select public.submit_driver_application(pg_temp.payload('d3', jsonb_build_object('soat_expires_at', pg_temp.soon(-1))))$$, 'P0001', 'invalid_input', 'SOAT vencido: invalid_input');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('d3', jsonb_build_object('inspection_expires_at', pg_temp.soon(3651))))$$, 'P0001', 'invalid_input', 'inspección a más de 10 años: invalid_input');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('d3', jsonb_build_object('soat_expires_at', 'mañana')))$$, 'P0001', 'invalid_input', 'texto basura: invalid_input');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('d3', jsonb_build_object('soat_expires_at', '2999-02-30')))$$, 'P0001', 'invalid_input', 'fecha imposible: invalid_input');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('d3', jsonb_build_object('soat_expires_at', 20991231)))$$, 'P0001', 'invalid_input', 'número en vez de texto: invalid_input');

-- Reenvío tras rechazo con cambio de placa: el trigger anula las fechas, pero las nuevas se guardan igual.
select pg_temp.login(pg_temp.id('d4'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('d4', jsonb_build_object('soat_expires_at', pg_temp.soon(50), 'inspection_expires_at', pg_temp.soon(60))))$$, 'd4: rechazado reenvía con fechas');
select lives_ok($$select public.submit_driver_application(pg_temp.payload('d4', jsonb_build_object('soat_expires_at', pg_temp.soon(70), 'inspection_expires_at', pg_temp.soon(80)), jsonb_build_object('plate', 'NUEVA55')))$$, 'd4: reenvía de nuevo con otra placa');
reset role;
select is(pg_temp.dates(pg_temp.id('d4')), pg_temp.soon(70) || '/' || pg_temp.soon(80), 'd4: con placa nueva, las fechas propuestas sobreviven al trigger');

select * from finish();
rollback;
