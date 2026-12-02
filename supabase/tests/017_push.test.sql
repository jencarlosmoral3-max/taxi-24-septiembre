begin;
select plan(31);

create function pg_temp.id(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
insert into auth.users (id, instance_id, aud, role, phone, is_anonymous)
select pg_temp.id(p), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '591700' || lpad(n::text, 5, '0'), p = 'f1'
from unnest(array['a1','b1','e1','f1']) with ordinality as t(p, n);
insert into public.profiles (id, full_name) select pg_temp.id(p), 'U ' || p from unnest(array['a1','b1','e1']) p
on conflict (id) do update set full_name = excluded.full_name;
create function pg_temp.login(u uuid, anon boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'is_anonymous', anon)::text, true);
  execute 'set local role authenticated';
end $$;
grant execute on function pg_temp.id(text), pg_temp.login(uuid, boolean) to public;

select ok(has_function_privilege('authenticated', 'public.register_push_token(text,text)', 'execute')
  and has_function_privilege('authenticated', 'public.unregister_push_token(text)', 'execute')
  and not has_function_privilege('anon', 'public.register_push_token(text,text)', 'execute')
  and not has_function_privilege('anon', 'public.unregister_push_token(text)', 'execute'), 'privilegios de registro de token');
select ok(not has_function_privilege('authenticated', 'public.push_claim(integer)', 'execute')
  and not has_function_privilege('anon', 'public.push_done(bigint[])', 'execute')
  and has_function_privilege('service_role', 'public.push_claim(integer)', 'execute')
  and has_function_privilege('service_role', 'public.push_drop_token(text)', 'execute'), 'claim/done/drop solo service_role');
select ok(not has_table_privilege('authenticated', 'private.push_tokens', 'select') and not has_table_privilege('authenticated', 'private.push_outbox', 'select')
  and not has_table_privilege('authenticated', 'private.push_config', 'select'), 'tablas inaccesibles al cliente');

-- Registro ---------------------------------------------------------------------------------------------------------
select pg_temp.login(pg_temp.id('a1'));
select lives_ok($$select public.register_push_token(repeat('a', 40), 'android')$$, 'a1 registra su token');
select throws_ok($$select public.register_push_token('corto', 'android')$$, 'P0001', 'invalid_input', 'token demasiado corto');
select throws_ok($$select public.register_push_token(repeat('a', 20) || ' ' || repeat('b', 20), 'android')$$, 'P0001', 'invalid_input', 'token con espacios');
select throws_ok($$select public.register_push_token(repeat('c', 40), 'web')$$, 'P0001', 'invalid_input', 'plataforma invalida');
select throws_ok($$select public.register_push_token(repeat('c', 40), 'ios')$$, 'P0001', 'invalid_input', 'ios aun no');
select lives_ok($$select public.register_push_token(repeat('a', 40), 'android')$$, 'registrar de nuevo es idempotente');
reset role;
select is((select count(*)::int from private.push_tokens where user_id = pg_temp.id('a1')), 1, 'un solo token');

select pg_temp.login(pg_temp.id('f1'), true);
select throws_ok($$select public.register_push_token(repeat('z', 40), 'android')$$, '42501', 'not_allowed', 'anonimo no registra');
reset role;
select throws_ok($$select public.register_push_token(repeat('z', 40), 'android')$$, '42501', 'not_allowed', 'sin sesion no registra');

-- Propiedad: b1 no puede borrar el token de a1; si b1 registra el mismo token (mismo telefono) pasa a b1 -----------------
select pg_temp.login(pg_temp.id('b1'));
select lives_ok($$select public.unregister_push_token(repeat('a', 40))$$, 'borrar token ajeno no falla');
reset role;
select is((select count(*)::int from private.push_tokens where token = repeat('a', 40) and user_id = pg_temp.id('a1')), 1, 'el token ajeno sigue');
select pg_temp.login(pg_temp.id('b1'));
select lives_ok($$select public.register_push_token(repeat('a', 40), 'android')$$, 'el token cambia de cuenta');
reset role;
select is((select user_id from private.push_tokens where token = repeat('a', 40)), pg_temp.id('b1'), 'ahora es de b1');
select pg_temp.login(pg_temp.id('b1'));
select public.unregister_push_token(repeat('a', 40));
reset role;
select is((select count(*)::int from private.push_tokens), 0, 'unregister borra el propio');

-- Tope: solo los 5 tokens más recientes por usuario
select pg_temp.login(pg_temp.id('a1'));
select public.register_push_token(repeat(i::text, 40), 'android') from generate_series(1, 7) i;
reset role;
select is((select count(*)::int from private.push_tokens where user_id = pg_temp.id('a1')), 5, 'tope de 5 tokens');
select is((select array_agg(left(token, 1) order by token) from private.push_tokens where user_id = pg_temp.id('a1')), array['3','4','5','6','7'], 'quedan los 5 mas nuevos');
delete from private.push_tokens;

-- Bandeja: solo eventos de la lista, solo con token --------------------------------------------------------------------
insert into private.push_tokens (token, user_id, platform) values (repeat('d', 40), pg_temp.id('e1'), 'android'), (repeat('e', 40), pg_temp.id('e1'), 'ios');
select private.notify('driver:' || pg_temp.id('e1'), 'ride_requested', '{"ride_id":"r1"}');
select private.notify('driver:' || pg_temp.id('e1'), 'offer_rejected', '{}');
select private.notify('trip:' || pg_temp.id('e1'), 'ride_cancelled', '{}');
select private.notify('rider:' || pg_temp.id('e1'), 'offer_made', '{"price_cents":1500}');
select private.notify('rider:' || pg_temp.id('a1'), 'driver_arrived', '{}'); -- sin token
select private.notify('driver:no-es-uuid', 'ride_requested', '{}'); -- no rompe
select is((select array_agg(kind order by id) from private.push_outbox), array['ride_requested', 'offer_received'], 'solo eventos de la lista y con token (una fila por evento)');

-- Reclamo ----------------------------------------------------------------------------------------------------------
select is((select count(*)::int from public.push_claim(10) where cardinality(tokens) = 2), 2, 'push_claim devuelve ambas con los 2 tokens');
select is((select count(*)::int from public.push_claim(10)), 0, 'reclamo vigente: no se reentrega');
select public.push_done((select array_agg(id) from private.push_outbox));
select is((select count(*)::int from private.push_outbox where sent_at is not null), 2, 'push_done marca enviadas');
select public.push_drop_token(repeat('d', 40));
select is((select count(*)::int from private.push_tokens), 1, 'push_drop_token borra el token muerto');

-- Reclamo: avisos de mas de 2 min no se entregan; mas de 1 dia se borran; sent_tokens se acumula
insert into private.push_outbox (user_id, kind, payload, created_at) values
  (pg_temp.id('e1'), 'ride_requested', '{}', now() - interval '3 minutes'),
  (pg_temp.id('e1'), 'ride_requested', '{}', now() - interval '2 days');
select is((select count(*)::int from public.push_claim(10)), 0, 'aviso de mas de 2 min no se reclama');
select is((select count(*)::int from private.push_outbox where created_at < now() - interval '1 day'), 0, 'la limpieza borra lo de mas de 1 dia');
insert into private.push_outbox (user_id, kind, payload) values (pg_temp.id('e1'), 'ride_requested', '{}');
select public.push_mark_sent((select max(id) from private.push_outbox), array['x']);
select public.push_mark_sent((select max(id) from private.push_outbox), array['x', 'y']);
select is((select sent_tokens from private.push_outbox order by id desc limit 1), array['x', 'y'], 'push_mark_sent acumula sin duplicar');
select ok(not has_function_privilege('authenticated', 'public.push_mark_sent(bigint,text[])', 'execute')
  and has_function_privilege('service_role', 'public.push_mark_sent(bigint,text[])', 'execute'), 'push_mark_sent solo service_role');

-- Con config, el trigger encola la llamada sin fallar ------------------------------------------------------------------
insert into private.push_config values ('url', 'http://127.0.0.1:9/push'), ('secret', 'x');
select lives_ok($$select private.notify('rider:' || pg_temp.id('e1'), 'ride_assigned', '{}')$$, 'trigger con config no rompe');

-- Una llamada por transaccion y ninguna si el insert no agrega filas (la bandera push.dispatched vive en la transaccion)
select set_config('push.dispatched', '', true);
create temp table q0 as select count(*)::int n from net.http_request_queue;
insert into private.push_outbox (user_id, kind) select user_id, kind from private.push_outbox where false;
select is((select count(*)::int from net.http_request_queue), (select n from q0), 'insert de 0 filas no llama a net.http_post');
select private.notify('rider:' || pg_temp.id('e1'), 'driver_arrived', '{}');
select private.notify('rider:' || pg_temp.id('e1'), 'ride_cancelled', '{}');
select private.notify('rider:' || pg_temp.id('e1'), 'ride_assigned', '{}');
select is((select count(*)::int from net.http_request_queue), (select n from q0) + 1, 'varios inserts en la transaccion: una sola llamada');

select * from finish();
rollback;
