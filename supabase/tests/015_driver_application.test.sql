begin;
select plan(39);

-- Usuarios: u1 alta nueva + flujo admin; u2 reenvío en pending; u3 rechazado; u4 aprobado; u5 anónimo; u6 sin solicitud (ve vacío); ad admin.
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591700' || lpad(n::text, 5, '0'), p = 'a5'
from unnest(array['ad','a1','a2','a3','a4','a5','a6','a7']) with ordinality as t(p, n);
update public.profiles set full_name = 'U ' || id::text where true;
insert into public.drivers (profile_id, status, union_member_number, rejected_reason) values
  (pg_temp.id('a3'), 'rejected', '33', 'La licencia no se lee bien'), (pg_temp.id('a4'), 'approved', '44', null);
insert into public.vehicles (driver_id, plate, kind) values (pg_temp.id('a4'), '4444DDD', 'moto');
-- Objetos ya subidos: <uid>/<tipo>.jpg y <uid>/<tipo>_2.jpg para todos los tipos.
insert into storage.objects (bucket_id, name)
select 'driver-docs', pg_temp.id(u)::text || '/' || t::text || s || '.jpg'
from unnest(array['a1','a2','a3','a4','a5','a6','a7']) u, unnest(enum_range(null::public.document_type)) t, unnest(array['', '_2']) s;

-- Payload válido; s = sufijo de archivo, o = overrides del vehículo (jsonb), d = overrides de documentos.
create function pg_temp.payload(u text, s text default '', o jsonb default '{}', d jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('full_name', 'Juan Pérez', 'ci_number', '1234567-1B', 'union_member_number', '24', 'license_number', 'L-99',
    'vehicle', jsonb_build_object('kind', 'taxi', 'plate', u || '-777', 'brand', 'Toyota', 'model', 'Corolla', 'color', 'Blanco',
      'year', 2016, 'ruat', 'R-77', 'ownership', 'owner') || o,
    'documents', (select jsonb_object_agg(t::text, pg_temp.id(u)::text || '/' || t::text || s || '.jpg') from unnest(enum_range(null::public.document_type)) t) || d)
$$;
create function pg_temp.login(u uuid, app_role text default null, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon,
    'app_metadata', json_build_object('role', app_role))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.drv(d uuid) returns public.drivers language sql security definer as $$ select * from public.drivers where profile_id = d $$;
create function pg_temp.dids(d uuid) returns uuid[] language sql security definer as $$
  select coalesce(array_agg(id order by id), '{}') from public.driver_documents where driver_id = d and status in ('pending', 'approved') $$;
create function pg_temp.cnt(d uuid, st public.document_status) returns bigint language sql security definer as $$
  select count(*) from public.driver_documents where driver_id = d and status = st $$;
create function pg_temp.veh(d uuid) returns public.vehicles language sql security definer as $$ select * from private.active_vehicle(d) $$;
create function pg_temp.admin_flow(d uuid) returns void language plpgsql security definer as $$
begin
  -- el admin fija las fechas del vehículo y aprueba con lo que listó
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('ad'), 'role', 'authenticated', 'is_anonymous', false,
    'app_metadata', json_build_object('role', 'admin'))::text, true);
  perform public.admin_set_vehicle_docs((pg_temp.veh(d)).id, current_date + 300, current_date + 300);
  perform public.admin_review_driver(d, true, null, pg_temp.dids(d), (pg_temp.drv(d)).updated_at);
end $$;
create function pg_temp.reject(d uuid, why text) returns void language plpgsql security definer as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('ad'), 'role', 'authenticated', 'is_anonymous', false,
    'app_metadata', json_build_object('role', 'admin'))::text, true);
  perform public.admin_review_driver(d, false, why);
end $$;
grant execute on function pg_temp.id(text), pg_temp.payload(text, text, jsonb, jsonb), pg_temp.login(uuid, text, boolean), pg_temp.drv(uuid),
  pg_temp.dids(uuid), pg_temp.cnt(uuid, public.document_status), pg_temp.veh(uuid), pg_temp.admin_flow(uuid), pg_temp.reject(uuid, text) to public;

-- Privilegios (1)
select ok(not has_function_privilege('anon', 'public.submit_driver_application(jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.submit_driver_application(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.get_my_driver_application()', 'execute'), 'privilegios: solo authenticated');

-- Anónimo (demo) denegado (1)
select pg_temp.login(pg_temp.id('a5'), null, true);
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a5'))$$, '42501', 'not_allowed', 'anónimo: denegado');
reset role;

-- Validaciones (cada una no deja rastro) (14)
select pg_temp.login(pg_temp.id('a1'));
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{}', '{"selfie": null}'))$$, 'P0001', 'missing_documents', 'falta un tipo de documento (selfie nulo)');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1') #- '{documents,ruat}')$$, 'P0001', 'missing_documents', 'falta un tipo de documento (sin ruat)');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{}', ('{"selfie": "' || pg_temp.id('a2')::text || '/selfie.jpg"}')::jsonb))$$, 'P0001', 'invalid_document_path', 'ruta de otro usuario');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{}', ('{"selfie": "' || pg_temp.id('a1')::text || '/../x.jpg"}')::jsonb))$$, 'P0001', 'invalid_document_path', 'ruta con ..');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{}', ('{"selfie": "' || pg_temp.id('a1')::text || '/nunca_subido.jpg"}')::jsonb))$$, 'P0001', 'document_not_found', 'objeto inexistente en storage');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{}', '{"otro": "x"}'))$$, 'P0001', 'invalid_document_type', 'tipo de documento desconocido');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{"ownership": "hired"}'))$$, 'P0001', 'owner_name_required', 'chofer sin nombre del dueño');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{"ownership": "hired", "owner_name": " "}'))$$, 'P0001', 'owner_name_required', 'chofer con nombre en blanco');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{"owner_name": "Pedro"}'))$$, 'P0001', 'owner_name_not_allowed', 'propietario con nombre de dueño');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{"ownership": "x"}'))$$, 'P0001', 'invalid_ownership', 'propiedad inválida');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{"plate": "ñ!"}'))$$, 'P0001', 'invalid_plate', 'placa inválida');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{"year": 1950}'))$$, 'P0001', 'invalid_year', 'año fuera de rango');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{"kind": "bus"}'))$$, 'P0001', 'invalid_kind', 'tipo de vehículo inválido');
select throws_ok($$select public.submit_driver_application('{"ci_number": "1"}'::jsonb)$$, 'P0001', 'invalid_input', 'payload sin vehículo ni documentos');
reset role;
select is((select count(*) from public.drivers where profile_id = pg_temp.id('a1')), 0::bigint, 'las validaciones fallidas no crean la fila de conductor');

-- Alta (u1) (6)
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('a1', '', '{"ownership": "hired", "owner_name": "Dueño Uno"}'))$$, 'primer envío OK (chofer)');
select is((select to_jsonb(a) - 'updated_at' - 'documents' - 'vehicle' from public.get_my_driver_application() a),
  '{"status": "pending", "rejected_reason": null, "approved_at": null, "union_member_number": "24", "ci_number": "1234567-1B", "license_number": "L-99"}'::jsonb,
  'get_my_driver_application: datos del conductor');
select is((select vehicle ->> 'plate' || '/' || (vehicle ->> 'ownership') || '/' || (vehicle ->> 'owner_name') || '/' || (vehicle ->> 'kind') from public.get_my_driver_application()),
  'A1777/hired/Dueño Uno/taxi', 'vehículo normalizado (placa a1-777 => A1777)');
select is((select jsonb_array_length(documents) from public.get_my_driver_application()), 8, 'ocho documentos pendientes (uno por tipo)');
reset role;
select is((select full_name from public.profiles where id = pg_temp.id('a1')), 'Juan Pérez', 'el nombre completo se guarda en el perfil');
select is(pg_temp.cnt(pg_temp.id('a1'), 'pending'), 8::bigint, 'documentos en pending');

-- Reenvío en pending (u2): reemplaza documentos y vehículo en sitio (6)
select pg_temp.login(pg_temp.id('a2'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('a2'))$$, 'u2: primer envío');
select lives_ok($$select public.submit_driver_application(pg_temp.payload('a2', '_2', '{"plate": "9999ZZZ", "brand": "Kia"}', ('{"license": "' || pg_temp.id('a2')::text || '/license.jpg"}')::jsonb))$$,
  'u2: reenvío en pending con 7 documentos nuevos y la licencia igual');
select is((select count(*) from public.vehicles where driver_id = pg_temp.id('a2')), 1::bigint, 'u2: sigue un solo vehículo (se actualizó en sitio)');
select is((select vehicle ->> 'plate' from public.get_my_driver_application()), '9999ZZZ', 'u2: vehículo actualizado');
select is((select jsonb_array_length(documents) from public.get_my_driver_application()), 8, 'u2: get_my solo muestra los 8 vigentes (oculta los reemplazados)');
reset role;
select is(pg_temp.cnt(pg_temp.id('a2'), 'pending') || '/' || pg_temp.cnt(pg_temp.id('a2'), 'rejected'), '8/7', 'u2: 8 pendientes y 7 reemplazados (rejected)');

-- Rechazado => volver a postular (u3) (4)
select pg_temp.login(pg_temp.id('a3'));
select is((select rejected_reason from public.get_my_driver_application()), 'La licencia no se lee bien', 'u3: ve el motivo del rechazo');
select lives_ok($$select public.submit_driver_application(pg_temp.payload('a3'))$$, 'u3: rechazado => reenvía');
select is((select status::text || '/' || coalesce(rejected_reason, 'null') from public.get_my_driver_application()), 'pending/null', 'u3: vuelve a pending y sin motivo');
reset role;
select is(pg_temp.cnt(pg_temp.id('a3'), 'pending'), 8::bigint, 'u3: 8 documentos pendientes');

-- Aprobado => invalid_state (u4) (1)
select pg_temp.login(pg_temp.id('a4'));
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a4'))$$, 'P0001', 'invalid_state', 'u4: aprobado no puede reenviar');
reset role;

-- Placa de otro conductor (u7) (1) y datos propios (u6) (1)
select pg_temp.login(pg_temp.id('a7'));
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a7', '', '{"plate": "4444DDD"}'))$$, 'P0001', 'plate_taken', 'u7: placa ya registrada por otro');
reset role;
select pg_temp.login(pg_temp.id('a6'));
select is((select count(*) from public.get_my_driver_application()), 0::bigint, 'u6 sin solicitud: get_my_driver_application vacío (nunca datos ajenos)');
reset role;

-- Flujo completo: lo enviado por submit se aprueba con admin_review_driver (2) y get_my refleja el estado (1)
select pg_temp.admin_flow(pg_temp.id('a1'));
reset role;
select is((pg_temp.drv(pg_temp.id('a1'))).status::text, 'approved', 'u1: aprobado por admin_review_driver con los ids y updated_at listados');
select is(pg_temp.cnt(pg_temp.id('a1'), 'approved'), 8::bigint, 'u1: 8 documentos aprobados');
select pg_temp.login(pg_temp.id('a1'));
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a1', '_2'))$$, 'P0001', 'invalid_state', 'u1: ya aprobado, no reenvía');
reset role;

select * from finish();
rollback;
