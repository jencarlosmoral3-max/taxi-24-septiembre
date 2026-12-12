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

## SOS por push a administradores (migración 20261211000000_backend_firme)

Orden de despliegue OBLIGATORIO: **primero la función `push`** (con el texto y el TTL de SOS) y **después la migración**. Al revés, la función vieja no conoce el kind `sos`, responde "done" y el aviso se marca como enviado sin enviarse.

Antes de aplicar la migración:
1. Viajes atascados: la migración activa el cierre automático de `in_progress` con más de 12 h. Ver qué se cerrará en el primer minuto:
   `select id, passenger_id, driver_id, started_at from public.rides where status = 'in_progress' and started_at < now() - interval '12 hours';`
   Si hay filas legítimas (viajes reales de más de 12 h), revisarlas antes.
2. Cada admin debe tener fila en `private.push_tokens` (abrir la app con la cuenta admin, entrar en modo conductor y aceptar los avisos: en Android 13 o más la app no pide el permiso antes). Un admin sin token no recibe el SOS:
   `select u.email, count(t.token) from auth.users u left join private.push_tokens t on t.user_id = u.id where u.raw_app_meta_data->>'role' = 'admin' group by u.email;`
3. Confirmar que `private.push_config` tiene `url` y `secret` (sin ellas no se envía nada).

Después de aplicar: disparar un SOS de prueba desde una cuenta de prueba y confirmar que llega al teléfono del admin ("Alerta SOS"). El aviso de SOS vale 30 min, se reintenta cada minuto (pg_cron `vyro-push-sos`, solo si hay pendientes) y el payload no lleva coordenadas ni nombres.

## Mensajes rápidos (migración 20261212110000_ride_messages)

Orden de despliegue OBLIGATORIO: **1) la función `push`** (kind `ride_message` con los textos por código), **2) la migración** y **3) la app** (una app nueva contra una base sin la migración fallaría en cada envío y lectura de mensajes). Al revés, la función vieja no conoce el kind, responde "done" y el aviso se marca como enviado sin enviarse.

El push de un mensaje rápido vale 2 min (TTL 120 s), lleva solo el texto del código y lleva `tag` por viaje (`msg:<ride_id>`): un mensaje nuevo reemplaza al anterior en el teléfono. Sin nombres ni direcciones. Los textos viven en `supabase/functions/push/lib.ts` y en la app; la base guarda solo el código. Prueba: pasajero y conductor con viaje en `assigned`, mandar un mensaje con la app del otro en segundo plano.

El script `supabase/tests/race/accept_offer_race.sh` deja datos en la base local: correr `supabase db reset --local` antes de volver a `supabase test db`.
