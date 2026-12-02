-- Eliminación de cuenta (requisito de Google Play): public.delete_my_account().
--
-- Decisión: ANONIMIZAR, no borrar auth.users. rides, ratings, sos_events, ride_offers, vehicles y driver_documents referencian
-- public.profiles / public.drivers con ON DELETE RESTRICT, y profiles referencia auth.users con RESTRICT (init_schema): borrar la
-- fila de auth.users perdería el historial de viajes que el sindicato conserva por seguridad y auditoría. Entonces:
--   * profiles: se nulifican full_name, avatar_path, push_token y se marca deleted_at (la fila y su id se conservan).
--   * auth.users: se vacían email/teléfono/metadata, se borran identidades (Google) y sesiones, y se bloquea el acceso con
--     banned_until = 'infinity'. Como la identidad se borra, volver a entrar con la misma cuenta de Google crea un usuario NUEVO.
--   * Se borran tokens push, contacto de confianza, teléfono de contacto y la ubicación del conductor.
--   * Conductor: pasa a 'suspended' (nunca recibe viajes), offline, sin ofertas activas; se borran CI/licencia/n.º de socio, el
--     nombre del propietario del vehículo y las filas de driver_documents.
-- Pendiente (no se puede desde SQL): los ARCHIVOS del bucket driver-docs. Borrar filas de storage.objects deja el archivo huérfano en
-- el almacenamiento, así que las rutas quedan en private.admin_audit (action 'account_deleted', detail.storage_paths) para que un
-- admin las borre con la API de Storage.

create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_paths text[];
begin
  if v_uid is null or private.is_anon() then raise exception 'not_allowed' using errcode = '42501'; end if;

  -- Bloquea al usuario y evita carreras con un viaje nuevo o con la aceptación de uno.
  perform 1 from public.profiles where id = v_uid for update;
  if exists (
    select 1 from public.rides r
    where (r.passenger_id = v_uid or r.driver_id = v_uid)
      and r.status in ('requested', 'assigned', 'driver_arrived', 'in_progress')
  ) then
    raise exception 'active_ride' using errcode = 'P0001';
  end if;

  -- Conductor: sin aprobación, offline y sin ofertas vivas.
  if exists (select 1 from public.drivers where profile_id = v_uid) then
    select coalesce(array_agg(storage_path), '{}') into v_paths from public.driver_documents where driver_id = v_uid;
    update public.drivers set status = 'suspended', approved_at = null, rejected_reason = 'account_deleted',
      ci_number = null, license_number = null, union_member_number = null where profile_id = v_uid;
    update public.vehicles set owner_name = null where driver_id = v_uid;
    update public.ride_offers set status = 'withdrawn' where driver_id = v_uid and status = 'active';
    delete from public.driver_locations where driver_id = v_uid;
    delete from public.driver_documents where driver_id = v_uid;
  end if;

  delete from private.push_tokens where user_id = v_uid;
  delete from private.push_outbox where user_id = v_uid;
  delete from private.trusted_contacts where user_id = v_uid;
  delete from private.contact_phones where profile_id = v_uid;
  update public.profiles set full_name = null, avatar_path = null, push_token = null, deleted_at = now() where id = v_uid;

  delete from auth.identities where user_id = v_uid;
  delete from auth.sessions where user_id = v_uid; -- los refresh tokens caen en cascada
  update auth.users set email = null, phone = null, raw_user_meta_data = '{}'::jsonb, banned_until = 'infinity' where id = v_uid;

  insert into private.admin_audit (admin_id, action, target, detail)
  values (v_uid, 'account_deleted', v_uid, jsonb_build_object('storage_paths', coalesce(v_paths, '{}')));
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
