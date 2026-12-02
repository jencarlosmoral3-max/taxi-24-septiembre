# Runbook: activar notificaciones push (FCM)

El código está listo (PR #45). Sin estos pasos no se envía nada: los avisos quedan en la bandeja y se descartan a las 2 min (no hay avisos viejos).

Archivos (fuera del repo, que es público): `~/Documents/taxi-24-septiembre-secrets/google-services.json` y `fcm-service-account.json`. **Nunca** copiarlos al repo ni pegarlos en el chat.

1. **Migración** `20261203000000_push_tokens.sql` aplicada al remoto (crea `pg_net` si falta).
2. **Secretos de la Edge Function** (Supabase > Edge Functions > Secrets, o CLI):
   - `FCM_SERVICE_ACCOUNT` = contenido completo de `fcm-service-account.json`.
   - `PUSH_SHARED_SECRET` = valor aleatorio largo (`openssl rand -hex 32`).
   - CLI: `npx supabase secrets set --project-ref <ref> FCM_SERVICE_ACCOUNT="$(cat ~/Documents/taxi-24-septiembre-secrets/fcm-service-account.json)" PUSH_SHARED_SECRET="<valor>"`
3. **Desplegar** `npx supabase functions deploy push --project-ref <ref> --no-verify-jwt` (la autenticación es el secreto compartido; `verify_jwt` apagado está en `supabase/config.jsonc`).
4. **Configurar el disparador** en el SQL Editor del proyecto (nunca en git):
   ```sql
   insert into private.push_config values
     ('url', 'https://<ref>.supabase.co/functions/v1/push'),
     ('secret', '<mismo valor que PUSH_SHARED_SECRET>')
   on conflict do nothing;
   ```
   Si el secreto no coincide, la función responde 401 y no se envía nada (fallo silencioso): revisar los logs de la función.
5. **Build Android** con la configuración de Firebase: `GOOGLE_SERVICES_JSON=$HOME/Documents/taxi-24-septiembre-secrets/google-services.json` al hacer `npx expo prebuild` / build. Paquete en Firebase: `bo.vyro.app`. Es build nativo nuevo: reinstalar.
6. **Prueba:** teléfono con Google Play, permiso de notificaciones; con la app en segundo plano, crear un pedido desde otra cuenta cerca del conductor.

Rotar el secreto: cambiar `PUSH_SHARED_SECRET` y la fila `secret` de `private.push_config` a la vez.
Qué se envía: al conductor `ride_requested`, `offer_accepted`, `ride_cancelled`; al pasajero oferta recibida, viaje asignado, conductor llegó, cancelado. El texto del pedido muestra origen → destino y tarifa (visibilidad privada en pantalla bloqueada).
