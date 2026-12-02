-- B4: notificaciones push (FCM). Tokens por usuario + bandeja de salida alimentada desde private.notify.
-- Entrega: trigger AFTER INSERT en la bandeja -> pg_net -> Edge Function `push` (casi inmediata, sin cron).
-- La función drena la bandeja con push_claim, así que un envío perdido se recupera en el siguiente evento.
-- Nada secreto aquí: la URL de la función y el secreto compartido se cargan a mano en private.push_config.

create extension if not exists pg_net;

create table private.push_tokens (
  token text primary key check (char_length(token) between 20 and 4096 and token !~ '\s'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('android', 'ios')),
  updated_at timestamptz not null default clock_timestamp()
);
create index push_tokens_user_idx on private.push_tokens (user_id);

create table private.push_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  attempts int not null default 0,
  sent_tokens text[] not null default '{}' -- tokens ya atendidos: un reintento no les reenvía
);
create index push_outbox_pending_idx on private.push_outbox (id) where sent_at is null;

-- 'url' y 'secret'. Sin ellas el trigger no envía y las filas quedan pendientes.
create table private.push_config (key text primary key, value text not null);

alter table private.push_tokens enable row level security;
alter table private.push_outbox enable row level security;
alter table private.push_config enable row level security;
revoke all on private.push_tokens, private.push_outbox, private.push_config from public, anon, authenticated;

-- Registro de token (el usuario solo gestiona los suyos, máximo 5 recientes; un token que cambia de cuenta pasa a la nueva) ---------------------
create function public.register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_token is null or char_length(p_token) not between 20 and 4096 or p_token ~ '\s' or p_platform is distinct from 'android' then -- iOS aún sin APNs
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  insert into private.push_tokens (token, user_id, platform) values (p_token, v_uid, p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = clock_timestamp();
  delete from private.push_tokens where user_id = v_uid
    and token not in (select t.token from private.push_tokens t where t.user_id = v_uid order by t.updated_at desc limit 5);
end $$;
revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

create function public.unregister_push_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from private.push_tokens where token = p_token and user_id = v_uid;
end $$;
revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text) to authenticated;

-- Gancho único: private.notify encola un push para los eventos de la lista, solo si el destinatario tiene token.
-- Nunca rompe la RPC que notifica. offer_made llega al pasajero como push 'offer_received'.
create or replace function private.notify(p_topic text, p_event text, p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_kind text;
begin
  if p_topic ~ '^(driver|rider):[0-9a-f-]{36}$' then
    v_kind := case
      when p_topic like 'driver:%' and p_event in ('ride_requested', 'offer_accepted', 'ride_cancelled') then p_event
      when p_topic like 'rider:%' and p_event = 'offer_made' then 'offer_received'
      when p_topic like 'rider:%' and p_event in ('ride_assigned', 'driver_arrived', 'ride_cancelled') then p_event
    end;
    if v_kind is not null then
      begin
        insert into private.push_outbox (user_id, kind, payload)
        select t.user_id, v_kind, p_payload
        from (select distinct user_id from private.push_tokens where user_id = split_part(p_topic, ':', 2)::uuid) t;
      exception when others then
        raise warning 'push enqueue % % failed: %', p_topic, p_event, sqlerrm;
      end;
    end if;
  end if;

  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    return;
  end if;
  begin
    perform realtime.send(p_payload, p_event, p_topic, true);
  exception when others then
    raise warning 'notify % % failed: %', p_topic, p_event, sqlerrm;
  end;
end $$;
revoke all on function private.notify(text, text, jsonb) from public, anon, authenticated;

-- Despacho: avisa a la Edge Function (pg_net sale al hacer commit). Sin config no hace nada.
-- Una sola llamada por transacción (la función drena toda la bandeja) y ninguna si el insert no agregó filas.
create function private.push_dispatch() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from n) or current_setting('push.dispatched', true) = '1' then return null; end if;
  perform set_config('push.dispatched', '1', true);
  select value into v_url from private.push_config where key = 'url';
  select value into v_secret from private.push_config where key = 'secret';
  if v_url is not null and v_secret is not null then
    begin
      perform net.http_post(url := v_url, body := '{}'::jsonb, timeout_milliseconds := 30000,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret));
    exception when others then
      raise warning 'push dispatch failed: %', sqlerrm;
    end;
  end if;
  return null;
end $$;
revoke all on function private.push_dispatch() from public, anon, authenticated;
create trigger push_outbox_dispatch after insert on private.push_outbox
  referencing new table as n for each statement execute function private.push_dispatch();

-- Solo service_role (Edge Function): reclamar pendientes, marcarlos y borrar tokens muertos ---------------------------------
-- Reclama hasta p_limit filas (una sola función a la vez por fila: reclamo vigente 1 min), máximo 5 intentos.
-- Solo avisos de menos de 2 min: uno viejo ya no sirve (pedido vencido). La bandeja se limpia a 1 día, enviada o no.
-- Las filas sin tokens vivos se descartan como enviadas.
create function public.push_claim(p_limit integer default 50)
returns table (id bigint, kind text, payload jsonb, tokens text[], sent_tokens text[])
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.push_outbox where created_at < now() - interval '1 day';
  return query
  with c as (
    update private.push_outbox o set claimed_at = now(), attempts = o.attempts + 1
    where o.id in (select x.id from private.push_outbox x
                   where x.sent_at is null and x.attempts < 5 and x.created_at > now() - interval '2 minutes' and (x.claimed_at is null or x.claimed_at < now() - interval '1 minute')
                   order by x.id limit least(greatest(p_limit, 1), 200) for update skip locked)
    returning o.id, o.user_id, o.kind, o.payload, o.sent_tokens
  ), t as (
    select c.id, c.kind, c.payload, c.sent_tokens, array(select pt.token from private.push_tokens pt where pt.user_id = c.user_id) as tokens from c
  ), skipped as (
    update private.push_outbox o set sent_at = now() from t where o.id = t.id and cardinality(t.tokens) = 0 returning o.id
  )
  select t.id, t.kind, t.payload, t.tokens, t.sent_tokens from t where cardinality(t.tokens) > 0;
end $$;

create function public.push_done(p_ids bigint[]) returns void
language sql security definer set search_path = '' as $$
  update private.push_outbox set sent_at = now() where id = any (p_ids) and sent_at is null
$$;

-- Reintento parcial: recuerda a qué tokens ya se atendió esta fila.
create function public.push_mark_sent(p_id bigint, p_tokens text[]) returns void
language sql security definer set search_path = '' as $$
  update private.push_outbox set sent_tokens = array(select distinct u from unnest(sent_tokens || p_tokens) u) where id = p_id and sent_at is null
$$;

create function public.push_drop_token(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from private.push_tokens where token = p_token
$$;
revoke all on function public.push_claim(integer), public.push_done(bigint[]), public.push_mark_sent(bigint, text[]), public.push_drop_token(text) from public, anon, authenticated;
grant execute on function public.push_claim(integer), public.push_done(bigint[]), public.push_mark_sent(bigint, text[]), public.push_drop_token(text) to service_role;
