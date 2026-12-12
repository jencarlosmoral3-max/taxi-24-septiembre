# Runbook: otorgar y quitar el rol admin

El rol admin se lee de `app_metadata.role` del JWT (`private.is_admin()`). Nunca de `user_metadata`, que el usuario puede editar.
El login es con Google: la cuenta se identifica por **email** (Google lo entrega verificado). `auth.users.phone` queda vacío.

## Otorgar
1. La persona inicia sesión una vez con su cuenta Google para que exista en `auth.users`.
2. Con service role (SQL Editor del proyecto o conexión directa):

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
where email = 'persona@gmail.com';
```

   Debe imprimir `UPDATE 1`. `UPDATE 0` = email mal escrito; no se otorgó nada.
   Alternativa desde un script con service role: `auth.admin.updateUserById(id, { app_metadata: { role: 'admin' } })`.
3. La persona renueva la sesión (`refreshSession()` o volver a entrar): el claim viaja en el JWT.

## Quitar
```sql
update auth.users set raw_app_meta_data = raw_app_meta_data - 'role' where email = 'persona@gmail.com';
delete from auth.sessions where user_id = (select id from auth.users where email = 'persona@gmail.com');
```
El `update` debe imprimir `UPDATE 1`; si imprime `UPDATE 0`, el rol **no** se quitó. Borrar las sesiones corta el refresh, pero el access token vigente sigue siendo admin hasta que vence (`jwt_expiry`, 3600 s en local; revisar el valor del proyecto remoto). Si esa ventana no es aceptable, `is_admin()` debe consultar la DB (pendiente A-01, junto con MFA).

## Atender un pedido de baja de cuenta (sin la app)
Play exige que la persona pueda pedir que se borre su cuenta sin usar la app (la página `/eliminar-cuenta` lo indica).
1. Verifica que quien escribe es la titular: responde desde el correo de la cuenta o confirma el teléfono de contacto registrado. Si no puedes, no borres.
2. Panel > **Bajas**: busca por el teléfono de contacto o el correo **exactos** (no hay búsqueda parcial a propósito).
3. **Eliminar cuenta**: escribe el teléfono (o el correo si no tiene) para confirmar y un motivo de 3 a 300 caracteres con cómo verificaste. No se puede deshacer.
4. Resultados: «Cuenta eliminada» con los archivos borrados. Si dice que algunos no se pudieron borrar, repite la baja con la misma cuenta: es idempotente y reintenta solo los archivos pendientes. Errores: «viaje en curso» (espera o ciérralo desde Viajes), «otro administrador» o «tu propia cuenta» (no se permiten por esta vía: quita primero el rol, sección Quitar).
5. Queda en `private.admin_audit` (`account_deleted_by_admin`: quién, a quién y motivo; más la fila `account_deleted` con las rutas de archivos). Responde a la persona que su cuenta fue eliminada.
Despliegue: la migración `20261212130000` y la función `delete-account` (ahora acepta `{user_id, reason}` y CORS) deben estar en el remoto antes de usar la pantalla.

## No hacer
- No dar admin por la API cliente ni por `user_metadata`.
- No borrar usuarios de `auth.users` (dashboard o `admin.deleteUser`): falla con "Database error deleting user" porque `profiles` y los viajes referencian al usuario con `on delete restrict`. Es a propósito: las cuentas se anonimizan, no se borran. No "arreglarlo" quitando la FK.
- No correr `supabase config push` con `supabase/config.jsonc` tal cual: tiene `skip_nonce_check: true`, válido solo en local. En el proyecto remoto "Skip nonce checks" va apagado y la app manda nonce.

Registrar quién otorgó o quitó el rol y cuándo en `docs/decisiones.md`.

## Panel web (apps/admin en GitHub Pages): pasos únicos del CTO
El panel usa Supabase real con login Google. Mientras falte la variable `NEXT_PUBLIC_SUPABASE_URL`, el workflow compila pero **no despliega**: Pages sigue mostrando el panel demo anterior (datos ficticios).
0. **Antes de las variables:** aplicar al remoto las migraciones `20261201000000`, `20261201000100` y `20261202000000` (y las siguientes de `supabase/migrations/`); sin ellas el panel desplegado falla en cada RPC.
1. **Variables del repo** (GitHub > Settings > Secrets and variables > Actions > pestaña *Variables* > New repository variable): `NEXT_PUBLIC_SUPABASE_URL` (URL del proyecto) y `NEXT_PUBLIC_SUPABASE_ANON_KEY` (clave publishable/anon). Son públicas por diseño; la seguridad la dan RLS y los RPC. **Nunca** poner aquí la service_role.
2. **Supabase > Authentication > URL Configuration > Redirect URLs**: agregar `https://<usuario>.github.io/taxi-24-septiembre/solicitudes/` (el panel pasa esa URL como `redirectTo`; sin ella Supabase vuelve al Site URL).
3. **Google Cloud (cliente OAuth web)**: no hace falta tocar nada si ya está la URI `https://<ref>.supabase.co/auth/v1/callback` (el panel inicia el flujo vía Supabase). Solo si Google reclama el origen, agregar `https://<usuario>.github.io` en "Orígenes autorizados de JavaScript".
4. **Dar admin a una cuenta** (la persona entra una vez con Google para existir en `auth.users`; luego, con service role / SQL Editor):
```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'
where email = 'persona@gmail.com';
```
   Debe imprimir `UPDATE 1`. La persona cierra sesión y vuelve a entrar para que el JWT lleve el rol; sin él el panel muestra "Tu cuenta no tiene permiso de administrador".
5. **Antes de aprobar conductores** (sin fechas vigentes de SOAT e inspección el RPC rechaza con `documents_expired`): en Solicitudes, fijar las vigencias con los documentos a la vista.
6. Re-ejecutar el workflow *Admin Pages* (push a `main` o *Run workflow*) tras crear las variables: el export estático las incrusta en el build.

Acciones del panel (aprobar/rechazar, suspender/reactivar, atender SOS) quedan en `private.admin_audit` (sin acceso por API: consultar con service role). Los cambios de configuración quedan en `config_audit`.
