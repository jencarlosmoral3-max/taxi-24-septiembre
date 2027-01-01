begin;
select plan(93);

-- Usuarios: u1 alta nueva + flujo admin; u2 reenvío en pending; u3 rechazado; u4 aprobado; u5 anónimo; u6 sin solicitud (ve vacío); ad admin.
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591700' || lpad(n::text, 5, '0'), p = 'a5'
from unnest(array['ad','a1','a2','a3','a4','a5','a6','a7','a8','a9','b1','b2','c1','c2','c3']) with ordinality as t(p, n);
update public.profiles set full_name = 'U ' || id::text where true;
update public.profiles set full_name = null where id = pg_temp.id('a8');
insert into public.drivers (profile_id, status, union_member_number, rejected_reason) values
  (pg_temp.id('a3'), 'rejected', '33', 'La licencia no se lee bien'), (pg_temp.id('a4'), 'approved', '44', null),
  (pg_temp.id('a9'), 'suspended', '99', null);
insert into public.vehicles (driver_id, plate, kind) values (pg_temp.id('a4'), '4444DDD', 'moto');
-- Objetos ya subidos: <uid>/<tipo>.jpg y <uid>/<tipo>_2.jpg para todos los tipos.
insert into storage.objects (bucket_id, name)
select 'driver-docs', pg_temp.id(u)::text || '/' || t::text || s || '.jpg'
from unnest(array['a1','a2','a3','a4','a5','a6','a7','a8','a9','b2','c1','c2','c3']) u, unnest(enum_range(null::public.document_type)) t, unnest(array['', '_2']) s;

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
create function pg_temp.admin_approve(d uuid, ids uuid[], seen timestamptz) returns void language plpgsql security definer as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('ad'), 'role', 'authenticated', 'is_anonymous', false,
    'app_metadata', json_build_object('role', 'admin'))::text, true);
  perform public.admin_review_driver(d, true, null, ids, seen);
end $$;
create function pg_temp.admin_reject_seen(d uuid, why text, seen timestamptz) returns void language plpgsql security definer as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('ad'), 'role', 'authenticated', 'is_anonymous', false,
    'app_metadata', json_build_object('role', 'admin'))::text, true);
  perform public.admin_review_driver(d, false, why, null, seen);
end $$;
grant execute on function pg_temp.admin_approve(uuid, uuid[], timestamptz), pg_temp.admin_reject_seen(uuid, text, timestamptz) to public;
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
select is(pg_temp.cnt(pg_temp.id('a2'), 'pending') || '/' || pg_temp.cnt(pg_temp.id('a2'), 'rejected'), '8/0', 'u2: 8 pendientes y los 7 reemplazados se borraron (0 rejected)');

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

-- Validaciones extra (a1 sigue sin fila hasta el flujo completo; ya aprobado => usamos a6, sin solicitud) (15)
select pg_temp.login(pg_temp.id('a6'));
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6') || '{"ci_number": "12"}')$$, 'P0001', 'invalid_ci', 'CI demasiado corto');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6') || '{"union_member_number": "una cosa larga con espacios"}')$$, 'P0001', 'invalid_union_number', 'número de sindicato con espacios/largo');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6') || jsonb_build_object('union_member_number', repeat('1', 21)))$$, 'P0001', 'invalid_union_number', 'número de sindicato de 21 caracteres');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6') || jsonb_build_object('license_number', repeat('L', 31)))$$, 'P0001', 'invalid_license', 'licencia de 31 caracteres');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', jsonb_build_object('brand', repeat('x', 41))))$$, 'P0001', 'invalid_vehicle', 'marca de 41 caracteres');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', jsonb_build_object('ruat', repeat('x', 31))))$$, 'P0001', 'invalid_vehicle', 'RUAT de 31 caracteres');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', '{"model": " "}'))$$, 'P0001', 'invalid_vehicle', 'modelo en blanco');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', '{"year": 2016.5}'))$$, 'P0001', 'invalid_year', 'año decimal');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', '{"year": "٢٠١٦"}'))$$, 'P0001', 'invalid_year', 'año con dígitos no ASCII: invalid_year, no 22P02');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', '{"year": "20x6"}'))$$, 'P0001', 'invalid_year', 'año con letras');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6') || '{"ci_number": "١٢٣٤٥٦٧"}')$$, 'P0001', 'invalid_ci', 'CI con dígitos no ASCII');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', '{}', jsonb_build_object('selfie', pg_temp.id('a6')::text || '/selfie.JPG')))$$, 'P0001', 'invalid_document_path', 'extensión .JPG en mayúsculas');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', '{}', jsonb_build_object('selfie', pg_temp.id('a6')::text || 'x/selfie.jpg')))$$, 'P0001', 'invalid_document_path', 'carpeta <uid>x');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', '{}', jsonb_build_object('selfie', pg_temp.id('a6')::text || '/selfie.jpg' || chr(10))))$$, 'P0001', 'invalid_document_path', 'ruta con salto de línea final');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a6', '', '{}', jsonb_build_object('selfie', pg_temp.id('a6')::text || '/license.jpg')))$$, 'P0001', 'duplicate_document', 'misma ruta en dos tipos de documento');
reset role;

-- Nombre obligatorio si el perfil no tiene (a8 sin nombre) (3)
select pg_temp.login(pg_temp.id('a8'));
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a8') - 'full_name')$$, 'P0001', 'invalid_name', 'perfil sin nombre y payload sin full_name');
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a8') || '{"full_name": "  "}')$$, 'P0001', 'invalid_name', 'full_name en blanco');
reset role;
select pg_temp.login(pg_temp.id('b2'));
select lives_ok($$select public.submit_driver_application((pg_temp.payload('b2') - 'full_name') || '{"ci_number": "1234567"}' || jsonb_build_object('vehicle', (pg_temp.payload('b2') -> 'vehicle') || '{"year": "2016"}'))$$,
  'perfil con nombre: full_name opcional; CI sin complemento y año como string "2016" válidos');
reset role;

-- Sin escritura directa para authenticated (b2 ya tiene fila, vehículo y documentos) (6)
select pg_temp.login(pg_temp.id('b2'));
select throws_ok($$insert into public.drivers (profile_id) values (pg_temp.id('b2'))$$, '42501', null, 'insert directo drivers: 42501');
select throws_ok($$update public.drivers set license_number = 'X' where profile_id = pg_temp.id('b2')$$, '42501', null, 'update directo drivers: 42501');
select throws_ok($$insert into public.vehicles (driver_id, plate) values (pg_temp.id('b2'), 'ZZ1234')$$, '42501', null, 'insert directo vehicles: 42501');
select throws_ok($$update public.vehicles set color = 'x' where driver_id = pg_temp.id('b2')$$, '42501', null, 'update directo vehicles: 42501');
select throws_ok($$insert into public.driver_documents (driver_id, type, storage_path) values (pg_temp.id('b2'), 'selfie', pg_temp.id('b2')::text || '/x.jpg')$$, '42501', null, 'insert directo driver_documents: 42501');
select throws_ok($$update public.driver_documents set status = 'approved' where driver_id = pg_temp.id('b2')$$, '42501', null, 'update directo driver_documents: 42501');
reset role;

-- Storage: subir antes de enviar la solicitud (b1 no tiene fila en drivers) (6)
select pg_temp.login(pg_temp.id('b1'));
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('driver-docs', pg_temp.id('b1')::text || '/selfie.jpg', pg_temp.id('b1'))$$, 'solicitante nuevo sin fila sube a su carpeta');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('driver-docs', pg_temp.id('a2')::text || '/otro.jpg')$$, '42501', null, 'no sube a la carpeta de otro');
reset role;
select pg_temp.login(pg_temp.id('a4'));
select throws_ok($$insert into storage.objects (bucket_id, name) values ('driver-docs', pg_temp.id('a4')::text || '/nuevo.jpg')$$, '42501', null, 'conductor aprobado no sube');
reset role;
select pg_temp.login(pg_temp.id('a9'));
select throws_ok($$insert into storage.objects (bucket_id, name) values ('driver-docs', pg_temp.id('a9')::text || '/nuevo.jpg')$$, '42501', null, 'conductor suspendido no sube');
reset role;
select pg_temp.login(pg_temp.id('a5'), null, true);
select throws_ok($$insert into storage.objects (bucket_id, name) values ('driver-docs', pg_temp.id('a5')::text || '/nuevo.jpg')$$, '42501', null, 'anónimo no sube');
reset role;
select pg_temp.login(pg_temp.id('a9'));
select throws_ok($$select public.submit_driver_application(pg_temp.payload('a9'))$$, 'P0001', 'invalid_state', 'suspendido => invalid_state');
reset role;

-- Storage: borrar (storage.protect_delete exige el flag que activa la Storage API) (6)
select set_config('storage.allow_delete_query', 'true', true);
select pg_temp.login(pg_temp.id('a2'));
with d as (delete from storage.objects where bucket_id = 'driver-docs' and name = pg_temp.id('a2')::text || '/license.jpg' returning 1)
  select is((select count(*) from d), 0::bigint, 'no borra el objeto de un documento pendiente');
with d as (delete from storage.objects where bucket_id = 'driver-docs' and name = pg_temp.id('a2')::text || '/selfie.jpg' returning 1)
  select is((select count(*) from d), 1::bigint, 'borra un objeto huérfano (documento reemplazado)');
with d as (delete from storage.objects where bucket_id = 'driver-docs' and name like pg_temp.id('a3')::text || '/%' returning 1)
  select is((select count(*) from d), 0::bigint, 'no borra objetos de otro');
reset role;
select pg_temp.login(pg_temp.id('a4'));
with d as (delete from storage.objects where bucket_id = 'driver-docs' and name like pg_temp.id('a4')::text || '/%' returning 1)
  select is((select count(*) from d), 0::bigint, 'conductor aprobado no borra');
reset role;
select pg_temp.login(pg_temp.id('a5'), null, true);
with d as (delete from storage.objects where bucket_id = 'driver-docs' and name like pg_temp.id('a5')::text || '/%' returning 1)
  select is((select count(*) from d), 0::bigint, 'anónimo no borra');
reset role;
select pg_temp.login(pg_temp.id('b1'));
with d as (delete from storage.objects where bucket_id = 'driver-docs' and name = pg_temp.id('b1')::text || '/selfie.jpg' returning 1)
  select is((select count(*) from d), 1::bigint, 'sin fila de conductor borra su propio objeto');
reset role;

-- Historial rechazado, stale_review y reenvío (a8) (9)
select pg_temp.login(pg_temp.id('a8'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('a8'))$$, 'a8: primer envío');
reset role;
create temp table seen as select pg_temp.dids(pg_temp.id('a8')) as ids, (pg_temp.drv(pg_temp.id('a8'))).updated_at as upd;
grant select on seen to public;
select pg_temp.reject(pg_temp.id('a8'), 'Fotos borrosas, vuelve a subirlas');
select is(pg_temp.cnt(pg_temp.id('a8'), 'rejected'), 8::bigint, 'a8: el admin rechazó los 8 documentos');
select pg_temp.login(pg_temp.id('a8'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('a8', '_2'))$$, 'a8: vuelve a postular con archivos nuevos');
select is((select jsonb_array_length(documents) from public.get_my_driver_application()), 16, 'a8: get_my conserva el historial rechazado (8) + 8 pendientes');
reset role;
select is(pg_temp.cnt(pg_temp.id('a8'), 'pending') || '/' || pg_temp.cnt(pg_temp.id('a8'), 'rejected'), '8/8', 'a8: 8 pendientes y 8 rechazados (historial)');
select throws_ok($$select pg_temp.admin_approve(pg_temp.id('a8'), (select ids from seen), (select upd from seen))$$, 'P0001', 'stale_review', 'aprobar con la lista vista antes del reenvío: stale_review');
select throws_ok($$select pg_temp.admin_reject_seen(pg_temp.id('a8'), 'Motivo largo suficiente', (select upd - interval '1 second' from seen))$$, 'P0001', 'stale_review', 'rechazar con updated_at distinto: stale_review');
select lives_ok($$select pg_temp.admin_reject_seen(pg_temp.id('a8'), 'Motivo largo suficiente', (select updated_at from public.drivers where profile_id = pg_temp.id('a8')))$$, 'rechazar con el updated_at vigente: OK');
select is((pg_temp.drv(pg_temp.id('a8'))).status::text, 'rejected', 'a8: quedó rechazado');

-- Número de socio: dos pendientes pueden declarar el mismo; al aprobar el segundo con el primero ya aprobado: union_number_taken.
select pg_temp.login(pg_temp.id('c1'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('c1') || '{"union_member_number": "777"}')$$, 'c1: envía con el n.º de socio 777');
reset role;
select pg_temp.login(pg_temp.id('c2'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('c2') || '{"union_member_number": "777"}')$$, 'c2: otro pendiente declara el mismo n.º (no hay squatting)');
reset role;
select lives_ok($$select pg_temp.admin_flow(pg_temp.id('c1'))$$, 'c1: aprobado con el n.º 777');
select throws_ok($$select pg_temp.admin_flow(pg_temp.id('c2'))$$, 'P0001', 'union_number_taken', 'c2: aprobar con el n.º de un aprobado: union_number_taken');

-- Sin número en la solicitud: lo asigna el servidor, se salta los ya usados y se conserva al reenviar.
update public.drivers set union_member_number = '1001' where profile_id = pg_temp.id('a9');
select pg_temp.login(pg_temp.id('c3'));
select lives_ok($$select public.submit_driver_application(pg_temp.payload('c3') - 'union_member_number')$$, 'c3: envía sin número');
reset role;
select is((pg_temp.drv(pg_temp.id('c3'))).union_member_number, '1002', 'c3: recibe el siguiente número libre (1001 ya estaba usado)');
select pg_temp.login(pg_temp.id('c3'));
select public.submit_driver_application(pg_temp.payload('c3') - 'union_member_number');
reset role;
select is((pg_temp.drv(pg_temp.id('c3'))).union_member_number, '1002', 'c3: al reenviar conserva su número');
select pg_temp.login(pg_temp.id('c2'));
select public.submit_driver_application(pg_temp.payload('c2') - 'union_member_number');
reset role;
select is((pg_temp.drv(pg_temp.id('c2'))).union_member_number, '1003', 'c2: su 777 es de un aprobado, al reenviar sin número recibe otro');
select lives_ok($$select pg_temp.admin_flow(pg_temp.id('c2'))$$, 'c2: con el número nuevo sí se puede aprobar');

select * from finish();
rollback;
