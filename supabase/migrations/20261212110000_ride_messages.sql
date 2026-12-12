-- Mensajes rápidos antes de que empiece el viaje: códigos cerrados, sin texto libre y sin teléfonos.
-- Pasajero: at_door, coming_2min, cant_find_you. Conductor: arriving, outside, traffic. Los textos viven en la app y en la Edge Function push.
-- DESPLIEGUE: primero la función push (kind 'ride_message') y después esta migración (una función vieja marcaría el aviso como enviado sin enviarlo).

-- 1. Tabla. id = p_client_id (idempotencia). Solo lectura para las partes; escribe únicamente send_ride_message.
create table public.ride_messages (
  id uuid primary key,
  ride_id uuid not null references public.rides (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete restrict,
  code text not null check (code in ('at_door', 'coming_2min', 'cant_find_you', 'arriving', 'outside', 'traffic')),
  created_at timestamptz not null default clock_timestamp()
);
create index ride_messages_ride_idx on public.ride_messages (ride_id, created_at desc);
alter table public.ride_messages enable row level security;
grant select (id, ride_id, sender_id, code, created_at) on public.ride_messages to authenticated;
create policy ride_messages_select on public.ride_messages for select to authenticated
  using (ride_id in (select private.my_party_ride_ids()));

-- 2. notify: 'ride_message' también genera push, a pasajero y a conductor (ver backend_firme para el resto de kinds).
create or replace function private.notify(p_topic text, p_event text, p_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_kind text; -- vyro.skip_push (set_config local) = solo broadcast, sin FCM
begin
  if p_topic ~ '^(driver|rider):[0-9a-f-]{36}$' then
    v_kind := case
      when p_topic like 'driver:%' and p_event in ('ride_requested', 'offer_accepted', 'ride_cancelled', 'driver_approved', 'driver_rejected', 'ride_message') then p_event
      when p_topic like 'rider:%' and p_event = 'offer_made' then 'offer_received'
      when p_topic like 'rider:%' and p_event in ('ride_assigned', 'driver_arrived', 'ride_cancelled', 'ride_message') then p_event
    end;
    if v_kind is not null and current_setting('vyro.skip_push', true) is distinct from '1' then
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
end $function$;
revoke all on function private.notify(text, text, jsonb) from public, anon, authenticated;

-- 3. Enviar. Errores: not_allowed (42501: anónimo, ajeno), invalid_input, invalid_code (código que no es de tu rol),
-- invalid_transition (solo assigned y driver_arrived), message_rate_limited (1 cada 5 s), too_many_messages (20 por viaje y remitente).
create function public.send_ride_message(p_ride_id uuid, p_code text, p_client_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_ride public.rides;
  v_is_passenger boolean;
  v_old public.ride_messages;
begin
  if private.is_anon() or v_uid is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_ride_id is null or p_code is null or p_client_id is null then raise exception 'invalid_input' using errcode = 'P0001'; end if;
  select * into v_ride from public.rides where id = p_ride_id for no key update; -- serializa los envíos por viaje sin bloquear las FK ni los cambios de estado ajenos
  if not found then raise exception 'ride_not_found' using errcode = 'P0001'; end if;
  v_is_passenger := v_ride.passenger_id = v_uid;
  if not v_is_passenger and v_ride.driver_id is distinct from v_uid then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_code not in ('at_door', 'coming_2min', 'cant_find_you', 'arriving', 'outside', 'traffic') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if v_is_passenger <> (p_code in ('at_door', 'coming_2min', 'cant_find_you')) then
    raise exception 'invalid_code' using errcode = 'P0001';
  end if;

  -- Reintento del mismo mensaje: éxito silencioso, sin segundo aviso ni límites. Mismo id con otros datos: rechazo.
  select * into v_old from public.ride_messages where id = p_client_id;
  if found then
    if v_old.ride_id = p_ride_id and v_old.sender_id = v_uid and v_old.code = p_code then return; end if;
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  if v_ride.status not in ('assigned', 'driver_arrived') then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  if exists (select 1 from public.ride_messages where ride_id = p_ride_id and sender_id = v_uid and created_at > clock_timestamp() - interval '5 seconds') then
    raise exception 'message_rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ride_messages where ride_id = p_ride_id and sender_id = v_uid) >= 20 then
    raise exception 'too_many_messages' using errcode = 'P0001';
  end if;

  insert into public.ride_messages (id, ride_id, sender_id, code) values (p_client_id, p_ride_id, v_uid, p_code);
  -- Sin nombres ni direcciones en el payload (va también al push). El aviso va al canal propio del destinatario.
  perform private.notify(case when v_is_passenger then 'driver:' || v_ride.driver_id else 'rider:' || v_ride.passenger_id end, 'ride_message',
    jsonb_build_object('ride_id', p_ride_id, 'message_id', p_client_id, 'code', p_code, 'from', case when v_is_passenger then 'passenger' else 'driver' end));
end $$;
revoke all on function public.send_ride_message(uuid, text, uuid) from public, anon;
grant execute on function public.send_ride_message(uuid, text, uuid) to authenticated;
