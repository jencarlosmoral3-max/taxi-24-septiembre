begin;
select plan(67);

-- Usuarios (ids de 2 hex): ad admin; x1 no admin; f1 anónimo con rol admin (demo, debe fallar);
-- pa/pb/pc pasajeros; d1 pendiente completo; d2 pendiente sin documentos; d3 pendiente con SOAT vencido; d4 aprobado (moto).
create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591700' || lpad(n::text, 5, '0'), p = 'f1'
from unnest(array['ad','b1','f1','a1','a2','a3','d1','d2','d3','d4']) with ordinality as t(p, n);
update public.profiles set full_name = 'U ' || id::text where true;
insert into private.contact_phones (profile_id, phone) values (pg_temp.id('d1'), '59170000001');
insert into public.drivers (profile_id, status, union_member_number) values
  (pg_temp.id('d1'), 'pending', 'S-1'), (pg_temp.id('d2'), 'pending', 'S-2'), (pg_temp.id('d3'), 'pending', 'S-3'),
  (pg_temp.id('d4'), 'approved', 'S-4');
insert into public.vehicles (driver_id, plate, brand, model, color, kind, ownership, owner_name, ruat, soat_expires_at, inspection_expires_at) values
  (pg_temp.id('d1'), '1111AAA', 'Toyota', 'Yaris', 'Blanco', 'taxi', 'hired', 'Dueño Uno', 'R-1', null, null),
  (pg_temp.id('d2'), '2222BBB', 'Kia', 'Rio', 'Negro', 'taxi', 'owner', null, 'R-2', current_date + 300, current_date + 300),
  (pg_temp.id('d3'), '3333CCC', 'Suzuki', 'Alto', 'Gris', 'taxi', 'owner', null, 'R-3', current_date - 3, current_date + 300),
  (pg_temp.id('d4'), '4444DDD', 'Honda', 'XR150', 'Rojo', 'moto', 'owner', null, 'R-4', current_date + 300, current_date + 300);
insert into public.driver_documents (driver_id, type, storage_path)
select pg_temp.id(d), t, pg_temp.id(d)::text || '/' || t::text || '.jpg'
from unnest(array['d1','d3']) d, unnest(enum_range(null::public.document_type)) t;
-- d2: faltan documentos (solo la licencia)
insert into public.driver_documents (driver_id, type, storage_path) values (pg_temp.id('d2'), 'license', pg_temp.id('d2')::text || '/license.jpg');
insert into public.driver_locations (driver_id, location, is_online) values (pg_temp.id('d4'), 'SRID=4326;POINT(-63.18 -17.78)', true);
insert into storage.objects (bucket_id, name) values ('driver-docs', pg_temp.id('d1')::text || '/license.jpg');

insert into public.rides (id, passenger_id, origin, destination, origin_text, destination_text, offered_fare_cents, status, created_at, expires_at, cancelled_at, service_kind) values
  ('11111111-0000-0000-0000-000000000001', pg_temp.id('a1'), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 'Casa', 'Centro', 1500, 'requested', now() - interval '1 minute', now() + interval '5 minutes', null, 'taxi'),
  ('11111111-0000-0000-0000-000000000002', pg_temp.id('a2'), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 'A', 'B', 900, 'cancelled_passenger', now() - interval '2 hours', now() - interval '1 hour', now() - interval '90 minutes', 'moto'),
  ('11111111-0000-0000-0000-000000000003', pg_temp.id('a3'), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 'C', 'D', 900, 'expired', now() - interval '3 hours', now() - interval '2 hours', null, 'taxi');
insert into public.sos_events (id, ride_id, user_id, location) values
  ('22222222-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', pg_temp.id('a1'), 'SRID=4326;POINT(-63.18 -17.78)'),
  ('22222222-0000-0000-0000-000000000002', null, pg_temp.id('a2'), null);

create function pg_temp.login(u uuid, app_role text default null, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon,
    'app_metadata', json_build_object('role', app_role))::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.audit_count(a text) returns bigint language sql security definer as $$ select count(*) from private.admin_audit where action = a $$;
create function pg_temp.drv(d uuid) returns public.drivers language sql security definer as $$ select * from public.drivers where profile_id = d $$;
create function pg_temp.docs_in(d uuid, s public.document_status) returns bigint language sql security definer as $$
  select count(*) from public.driver_documents where driver_id = d and status = s $$;
create function pg_temp.dids(d uuid) returns uuid[] language sql security definer as $$
  select coalesce(array_agg(id order by id), '{}') from public.driver_documents where driver_id = d and status in ('pending', 'approved') $$;
-- Reemplaza la licencia vigente por un documento nuevo (simula una subida posterior al listado) / lo revierte.
create function pg_temp.swap_license(d uuid, fwd boolean) returns void language plpgsql security definer as $$
begin
  if fwd then
    update public.driver_documents set status = 'rejected' where driver_id = d and type = 'license' and status = 'pending';
    insert into public.driver_documents (driver_id, type, storage_path) values (d, 'license', d::text || '/license2.jpg');
  else
    delete from public.driver_documents where driver_id = d and storage_path = d::text || '/license2.jpg';
    update public.driver_documents set status = 'pending' where driver_id = d and type = 'license';
  end if;
end $$;
create function pg_temp.set_union(d uuid, n text) returns void language sql security definer as $$
  update public.drivers set union_member_number = n where profile_id = d $$;
create function pg_temp.busy_ride(d uuid, on_ boolean) returns void language plpgsql security definer as $$
begin
  if on_ then
    set local session_replication_role = replica; -- sin FK a la oferta aceptada
    insert into public.rides (id, passenger_id, driver_id, accepted_offer_id, origin, destination, origin_text, destination_text,
      offered_fare_cents, status, created_at, expires_at, service_kind)
    values ('11111111-0000-0000-0000-0000000000b1', pg_temp.id('b1'), d, gen_random_uuid(), 'SRID=4326;POINT(-63.18 -17.78)',
      'SRID=4326;POINT(-63.19 -17.79)', 'X', 'Y', 900, 'in_progress', now() - interval '5 hours', now() - interval '4 hours', 'moto');
    set local session_replication_role = origin;
  else
    delete from public.rides where id = '11111111-0000-0000-0000-0000000000b1';
  end if;
end $$;
create function pg_temp.tie_rides() returns void language sql security definer as $$
  insert into public.rides (id, passenger_id, origin, destination, origin_text, destination_text, offered_fare_cents, status, created_at, expires_at, service_kind)
  select i, pg_temp.id('a3'), 'SRID=4326;POINT(-63.18 -17.78)', 'SRID=4326;POINT(-63.19 -17.79)', 'T', 'T', 900, 'expired',
    now() - interval '10 hours', now() - interval '9 hours', 'taxi'
  from unnest(array['11111111-0000-0000-0000-0000000000c1', '11111111-0000-0000-0000-0000000000c2']::uuid[]) i $$;
create function pg_temp.old_open_sos() returns void language sql security definer as $$
  insert into public.sos_events (id, user_id, created_at) values ('22222222-0000-0000-0000-0000000000f1', pg_temp.id('a3'), now() - interval '1 day') $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, text, boolean), pg_temp.audit_count(text), pg_temp.drv(uuid),
  pg_temp.docs_in(uuid, public.document_status), pg_temp.dids(uuid), pg_temp.swap_license(uuid, boolean),
  pg_temp.set_union(uuid, text), pg_temp.busy_ride(uuid, boolean), pg_temp.tie_rides(), pg_temp.old_open_sos() to public;

-- Catálogo y privilegios (3)
select ok((select bool_and(not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute'))
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_list_driver_applications', 'admin_review_driver',
  'admin_set_driver_status', 'admin_list_drivers', 'admin_list_rides', 'admin_list_sos', 'admin_resolve_sos')), 'privilegios de las RPC admin');
select ok(not has_table_privilege('authenticated', 'private.admin_audit', 'select') and not has_function_privilege('authenticated', 'private.require_admin()', 'execute'),
  'admin_audit y require_admin sin acceso para authenticated');
select ok(exists (select 1 from pg_indexes where tablename = 'sos_events' and indexname = 'sos_events_handled_by_idx'), 'índice de sos_events.handled_by');

-- Solo admin: un pasajero y un anónimo con rol admin reciben 42501 (8)
select pg_temp.login(pg_temp.id('b1'));
select throws_ok($$select public.admin_list_driver_applications()$$, '42501', 'not_allowed', 'no admin: solicitudes');
select throws_ok($$select public.admin_review_driver(pg_temp.id('d1'), true, null, pg_temp.dids(pg_temp.id('d1')), (pg_temp.drv(pg_temp.id('d1'))).updated_at)$$, '42501', 'not_allowed', 'no admin: revisar');
select throws_ok($$select public.admin_set_driver_status(pg_temp.id('d4'), 'suspended')$$, '42501', 'not_allowed', 'no admin: suspender');
select throws_ok($$select * from public.admin_list_drivers()$$, '42501', 'not_allowed', 'no admin: padrón');
select throws_ok($$select * from public.admin_list_rides()$$, '42501', 'not_allowed', 'no admin: viajes');
select throws_ok($$select * from public.admin_list_sos()$$, '42501', 'not_allowed', 'no admin: SOS');
select throws_ok($$select public.admin_resolve_sos('22222222-0000-0000-0000-000000000001')$$, '42501', 'not_allowed', 'no admin: resolver SOS');
reset role;
select pg_temp.login(pg_temp.id('f1'), 'admin', true);
select throws_ok($$select public.admin_list_driver_applications()$$, '42501', 'not_allowed', 'anónimo con rol admin rechazado');
reset role;

-- Storage: el admin ve los documentos de un conductor; un tercero no (2)
select pg_temp.login(pg_temp.id('ad'), 'admin');
select is((select count(*) from storage.objects where bucket_id = 'driver-docs'), 1::bigint, 'admin lee objetos de driver-docs');
reset role;
select pg_temp.login(pg_temp.id('b1'));
select is((select count(*) from storage.objects where bucket_id = 'driver-docs'), 0::bigint, 'un no admin no ve documentos ajenos');
reset role;

-- Solicitudes (6)
select pg_temp.login(pg_temp.id('ad'), 'admin');
select is(jsonb_array_length(public.admin_list_driver_applications()), 3, 'tres solicitudes pendientes');
select is((select jsonb_array_length(a -> 'documents') from jsonb_array_elements(public.admin_list_driver_applications()) a
           where a ->> 'driver_id' = pg_temp.id('d1')::text), 8, 'd1 trae sus 8 documentos');
select is((select a -> 'vehicle' ->> 'plate' from jsonb_array_elements(public.admin_list_driver_applications()) a
           where a ->> 'driver_id' = pg_temp.id('d1')::text), '1111AAA', 'incluye el vehículo');
select is((select a ->> 'phone' from jsonb_array_elements(public.admin_list_driver_applications()) a
           where a ->> 'driver_id' = pg_temp.id('d1')::text), '59170000001', 'incluye el teléfono de contacto');
select is((select a -> 'vehicle' ->> 'owner_name' from jsonb_array_elements(public.admin_list_driver_applications()) a
           where a ->> 'driver_id' = pg_temp.id('d1')::text), 'Dueño Uno', 'incluye propietario/chofer');
select is((select a ->> 'union_member_number' from jsonb_array_elements(public.admin_list_driver_applications()) a
           where a ->> 'driver_id' = pg_temp.id('d3')::text), 'S-3', 'incluye el n.º de socio');

-- Revisar: aprobar (13)
select throws_ok($$select public.admin_review_driver(pg_temp.id('d1'), true, null, pg_temp.dids(pg_temp.id('d1')), (pg_temp.drv(pg_temp.id('d1'))).updated_at)$$, 'P0001', 'documents_expired', 'aprobar sin fechas de SOAT/inspección: documents_expired');
select throws_ok($$select public.admin_review_driver(pg_temp.id('d3'), true, null, pg_temp.dids(pg_temp.id('d3')), (pg_temp.drv(pg_temp.id('d3'))).updated_at)$$, 'P0001', 'documents_expired', 'aprobar con SOAT vencido: documents_expired');
select throws_ok($$select public.admin_review_driver(pg_temp.id('d2'), true, null, pg_temp.dids(pg_temp.id('d2')), (pg_temp.drv(pg_temp.id('d2'))).updated_at)$$, 'P0001', 'missing_documents', 'aprobar sin todos los documentos: missing_documents');
select throws_ok($$select public.admin_review_driver(pg_temp.id('f1'), true, null, pg_temp.dids(pg_temp.id('f1')), (pg_temp.drv(pg_temp.id('f1'))).updated_at)$$, 'P0001', 'driver_not_found', 'conductor inexistente');
select throws_ok($$select public.admin_review_driver(pg_temp.id('d4'), true, null, pg_temp.dids(pg_temp.id('d4')), (pg_temp.drv(pg_temp.id('d4'))).updated_at)$$, 'P0001', 'invalid_state', 'conductor ya aprobado: invalid_state');
select lives_ok($$select public.admin_set_vehicle_docs((select id from public.vehicles where driver_id = pg_temp.id('d1')), current_date + 200, current_date + 200)$$, 'admin fija las vigencias');
create temp table seen as select pg_temp.dids(pg_temp.id('d1')) as ids, (pg_temp.drv(pg_temp.id('d1'))).updated_at as upd;
grant select on seen to public;
select pg_temp.swap_license(pg_temp.id('d1'), true);
select throws_ok($$select public.admin_review_driver(pg_temp.id('d1'), true, null, (select ids from seen), (select upd from seen))$$, 'P0001', 'stale_review', 'documento reemplazado tras el listado: stale_review');
select pg_temp.swap_license(pg_temp.id('d1'), false);
select throws_ok($$select public.admin_review_driver(pg_temp.id('d1'), true, null, (select ids from seen), (select upd from seen) - interval '1 second')$$, 'P0001', 'stale_review', 'drivers.updated_at distinto del visto: stale_review');
select lives_ok($$select public.admin_review_driver(pg_temp.id('d1'), true, null, pg_temp.dids(pg_temp.id('d1')), (pg_temp.drv(pg_temp.id('d1'))).updated_at)$$, 'aprobar con todo en regla');
reset role;
select is((pg_temp.drv(pg_temp.id('d1'))).status, 'approved'::public.driver_status, 'd1 queda aprobado');
select ok((pg_temp.drv(pg_temp.id('d1'))).approved_at is not null, 'approved_at fijado');
select is(pg_temp.docs_in(pg_temp.id('d1'), 'approved'), 8::bigint, 'sus 8 documentos quedan aprobados');
select is(pg_temp.audit_count('driver_approved'), 1::bigint, 'auditoría de la aprobación');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select throws_ok($$select public.admin_review_driver(pg_temp.id('d1'), true, null, pg_temp.dids(pg_temp.id('d1')), (pg_temp.drv(pg_temp.id('d1'))).updated_at)$$, 'P0001', 'invalid_state', 'no se aprueba dos veces');
select is(jsonb_array_length(public.admin_list_driver_applications()), 2, 'd1 sale de las pendientes');
select pg_temp.set_union(pg_temp.id('d3'), 'S-4'); -- mismo n.º que d4, ya aprobado
select throws_ok($$select public.admin_review_driver(pg_temp.id('d3'), true, null, pg_temp.dids(pg_temp.id('d3')), (pg_temp.drv(pg_temp.id('d3'))).updated_at)$$, 'P0001', 'union_number_taken', 'aprobar con n.º de socio de otro aprobado: union_number_taken');
select pg_temp.set_union(pg_temp.id('d3'), 'S-3');

-- Revisar: rechazar (8)
select throws_ok($$select public.admin_review_driver(pg_temp.id('d2'), false, null)$$, 'P0001', 'reason_required', 'rechazar sin motivo');
select throws_ok($$select public.admin_review_driver(pg_temp.id('d2'), false, '  corto ')$$, 'P0001', 'reason_required', 'rechazar con motivo corto');
select lives_ok($$select public.admin_review_driver(pg_temp.id('d2'), false, 'Falta la foto del RUAT y la inspección')$$, 'rechazar con motivo');
reset role;
select is((pg_temp.drv(pg_temp.id('d2'))).status, 'rejected'::public.driver_status, 'd2 queda rechazado');
select is((pg_temp.drv(pg_temp.id('d2'))).rejected_reason, 'Falta la foto del RUAT y la inspección', 'motivo guardado');
select is(pg_temp.docs_in(pg_temp.id('d2'), 'rejected'), 1::bigint, 'su documento pendiente queda rechazado');
select is(pg_temp.audit_count('driver_rejected'), 1::bigint, 'auditoría del rechazo');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select throws_ok($$select public.admin_set_driver_status(pg_temp.id('d2'), 'approved')$$, 'P0001', 'invalid_state', 'un rechazado no se reactiva con set_status');

-- Padrón (9)
select is((select count(*) from public.admin_list_drivers()), 2::bigint, 'padrón: aprobados y suspendidos (d1, d4)');
select is((select driver_id from public.admin_list_drivers('moto')), pg_temp.id('d4'), 'padrón filtrado por moto');
select pg_temp.busy_ride(pg_temp.id('d4'), true);
select throws_ok($$select public.admin_set_driver_status(pg_temp.id('d4'), 'suspended')$$, 'P0001', 'driver_busy', 'suspender con viaje en curso: driver_busy');
select pg_temp.busy_ride(pg_temp.id('d4'), false);
select lives_ok($$select public.admin_set_driver_status(pg_temp.id('d4'), 'suspended')$$, 'suspender');
reset role;
select is((select is_online from public.driver_locations where driver_id = pg_temp.id('d4')), false, 'suspender lo saca de línea');
select pg_temp.login(pg_temp.id('ad'), 'admin');
select throws_ok($$select public.admin_set_driver_status(pg_temp.id('d4'), 'suspended')$$, 'P0001', 'invalid_state', 'ya suspendido');
select throws_ok($$select public.admin_set_driver_status(pg_temp.id('d3'), 'suspended')$$, 'P0001', 'invalid_state', 'un pendiente no se suspende');
select throws_ok($$select public.admin_set_driver_status(pg_temp.id('d4'), 'pending')$$, 'P0001', 'invalid_input', 'estado destino inválido');
select pg_temp.set_union(pg_temp.id('d4'), 'S-1'); -- lo usa d1, aprobado
select throws_ok($$select public.admin_set_driver_status(pg_temp.id('d4'), 'approved')$$, 'P0001', 'union_number_taken', 'reactivar con n.º de socio ya usado: union_number_taken');
select pg_temp.set_union(pg_temp.id('d4'), 'S-4');
select lives_ok($$select public.admin_set_driver_status(pg_temp.id('d4'), 'approved')$$, 'reactivar');
select is((select status from public.admin_list_drivers('moto')), 'approved'::public.driver_status, 'reactivado en el padrón');

-- Viajes (4)
select is((select count(*) from public.admin_list_rides()), 3::bigint, 'viajes: todos');
select is((select count(*) from public.admin_list_rides(array['requested']::public.ride_status[])), 1::bigint, 'viajes: filtro por estado');
select is((select count(*) from public.admin_list_rides(null, 2)), 2::bigint, 'viajes: límite');
select is((select count(*) from public.admin_list_rides(null, 50, now() - interval '100 minutes')), 2::bigint, 'viajes: p_before pagina hacia atrás');

select pg_temp.tie_rides();
select is((select array_agg(id) from public.admin_list_rides(null, 50, now() - interval '10 hours', '11111111-0000-0000-0000-0000000000c2')
           where id in ('11111111-0000-0000-0000-0000000000c1', '11111111-0000-0000-0000-0000000000c2')),
  array['11111111-0000-0000-0000-0000000000c1']::uuid[], 'viajes: cursor compuesto no salta ni repite filas con created_at igual');

-- SOS (6)
select is((select count(*) from public.admin_list_sos()), 2::bigint, 'SOS abiertos');
select is((select lat from public.admin_list_sos() where id = '22222222-0000-0000-0000-000000000001'), -17.78::double precision, 'SOS con ubicación');
select lives_ok($$select public.admin_resolve_sos('22222222-0000-0000-0000-000000000001')$$, 'resolver SOS');
select is((select count(*) from public.admin_list_sos()), 1::bigint, 'queda uno abierto');
select is((select count(*) from public.admin_list_sos(false)), 2::bigint, 'con p_only_open=false salen todos');
select throws_ok($$select public.admin_resolve_sos(gen_random_uuid())$$, 'P0001', 'sos_not_found', 'SOS inexistente');
select public.admin_resolve_sos('22222222-0000-0000-0000-000000000001'); -- idempotente
reset role;
select is(pg_temp.audit_count('sos_resolved'), 1::bigint, 'resolver dos veces audita una sola');
select pg_temp.old_open_sos();
select pg_temp.login(pg_temp.id('ad'), 'admin');
select is(array(select handled_at is null from public.admin_list_sos(false)), array[true, true, false], 'SOS: los abiertos van antes que los atendidos aunque sean más viejos');
reset role;

select * from finish();
rollback;
