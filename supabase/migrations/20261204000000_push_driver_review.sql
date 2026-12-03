-- Push al conductor cuando el sindicato resuelve su solicitud (pending -> approved | rejected).
-- Trigger sobre drivers (cubre admin_review_driver sin reescribirla). Solo desde 'pending': aprobar/suspender del padrón
-- (admin_set_driver_status) no avisa, y un UPDATE sin cambio de estado tampoco. El motivo del rechazo NO viaja en el push.
create or replace function private.notify(p_topic text, p_event text, p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_kind text;
begin
  if p_topic ~ '^(driver|rider):[0-9a-f-]{36}$' then
    v_kind := case
      when p_topic like 'driver:%' and p_event in ('ride_requested', 'offer_accepted', 'ride_cancelled', 'driver_approved', 'driver_rejected') then p_event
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

create function private.push_driver_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify('driver:' || new.profile_id, 'driver_' || new.status::text, '{}'::jsonb);
  return null;
end $$;
revoke all on function private.push_driver_review() from public, anon, authenticated;

create trigger drivers_push_review after update of status on public.drivers
  for each row when (old.status = 'pending' and new.status in ('approved', 'rejected'))
  execute function private.push_driver_review();
