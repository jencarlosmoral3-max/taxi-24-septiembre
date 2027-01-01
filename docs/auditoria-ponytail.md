# Auditoría ponytail — Vyro (etapa 8)

Solo lectura. No se cambió código, no hubo commits ni push, no se tocó el Supabase remoto. Excluido a pedido: `apps/mobile/src/app/viaje/*` y el modo demo móvil (`demo.ts`).

**What this repo does:** Vyro es una app de taxi y moto para un sindicato en Bolivia. Monorepo pnpm: app Expo (pasajero y conductor), panel admin Next (export estático en GitHub Pages) y Supabase (Postgres con RLS, RPC `security definer`, Edge Functions `geo`, `push`, `delete-account`, `admin-delete-account`, pg_cron). Carga asumida: piloto público con 50 conductores y 500 pasajeros, un solo proyecto Supabase, un solo mapa/geocoder (Geoapify, 3000 créditos al día).

Resumen honesto: la lógica de negocio del backend es sólida (máquina de estados, índices únicos por viaje abierto, orden de locks, PIN con intentos, RPC admin con `require_admin`, `get_shared_trip` como única función para `anon`, baja de cuenta por anonimización, CI y release endurecidos). No encontré un bug de lógica que pierda un viaje o un pago. Los riesgos reales son de operación y de crecimiento de datos.

## Must fix

(Ninguno que rompa un viaje o un pago. El 1 es lo más cercano: es dato personal que crece sin uso ni límite.)

1. **Puntos GPS que nadie lee y nunca se borran** (`supabase/migrations/20261211000000_backend_firme.sql:399`, tabla en `20261126022928_init_schema.sql:176`)
   - **What this is:** Cada latido de ubicación de un conductor con viaje activo inserta una fila en `public.ride_track_points`.
   - **Problem:** La tabla dice "insert por lotes" (init_schema.sql:182) pero es una fila por latido, cada ~6 s. Con 50 conductores y unas 4 h de viaje al día son unas 120 000 filas al día, millones al mes. Ningún cliente la lee (solo aparece en `packages/db-types/src/database.ts:252` y en la política RLS `rls_policies.sql:139-140`). No hay purga ni retención. Es trayectoria de personas, o sea dato personal, y la baja de cuenta la conserva a propósito (`perfil.tsx`, texto de eliminación).
   - **Fix:** Quitar el `insert` en `upsert_driver_location` (una línea) y, si se quiere conservar, una purga diaria en el cron `vyro-expire-stale` (`delete ... where recorded_at < now() - interval '30 days'`).
   - **If we skip it:** La base crece sin control en un plan chico, los respaldos engordan y se guarda más ubicación personal de la necesaria.

## Should fix

2. **Registro anónimo sigue encendido sin uso** (`supabase/config.jsonc:209`, límite en `:233-236`)
   - **What this is:** Cualquiera puede crear cuentas anónimas (30 por hora por IP).
   - **Problem:** Con el demo móvil fuera, ninguna pantalla real las necesita. Cada cuenta anónima pasa `verify_jwt` y puede llamar a `geo` (30 al día por cuenta, `20261126110000_anon_demo_guard.sql:102`). Verificado: el cupo global anónimo es 500 al día (`:123-128`), así que NO pueden agotar los 2700, pero sí quemar 500 créditos (el 18 %) y llenar `auth.users` y `private.geo_usage_day` con basura.
   - **Fix:** `enable_anonymous_sign_ins = false` en config y en el proyecto remoto, cuando el demo muera. Las guardas `is_anon` quedan inertes y se pueden borrar después.
   - **If we skip it:** Superficie de abuso gratis y filas basura. Riesgo medio-bajo.

3. **Tope de Geoapify ajustado para 500 pasajeros** (`supabase/migrations/20261126110000_anon_demo_guard.sql:136-138`, `apps/mobile/src/app/destino.tsx:25,31`)
   - **What this is:** 2700 créditos al día compartidos por todos; 100 llamadas por usuario al día; la búsqueda dispara con 400 ms de debounce y 3 letras mínimo.
   - **Problem:** Cada búsqueda de lugar nueva cuesta un crédito. Un pasajero que escribe direcciones, cambia el origen y cotiza puede gastar 20 a 40 créditos por viaje. Con 100 viajes al día se llega al tope y, cuando pasa, la búsqueda y la tarifa devuelven 429 a TODOS (la UI lo maneja con el mensaje de límite, `destino.tsx:49`, pero no se puede pedir viaje sin destino). La caché de la función vive por isolate y se pierde en arranque en frío.
   - **Fix:** Medir uso real la primera semana (`private.geo_usage_global`). Decidir si se sube el plan de Geoapify o se cachea en la base (tabla `geo_cache` por consulta normalizada). No cambiar nada antes de medir.
   - **If we skip it:** Un día de mucho uso corta la creación de viajes hasta medianoche UTC.

4. **El límite de SOS devuelve "éxito" sin avisar a nadie** (`supabase/migrations/20261211000000_backend_firme.sql:532-535`)
   - **What this is:** Tras 5 alertas en 10 minutos, `trigger_sos` devuelve el id de la última sin crear evento ni notificar.
   - **Problem:** La app muestra "Alerta enviada". Caso: alguien pulsa 5 veces por error o por miedo y la sexta, la real, no llega al panel ni a push. Poco probable, pero es una alerta de seguridad que dice que se envió y no se envió.
   - **Fix:** Subir el tope (p. ej. 20) y, al pasarlo, no devolver éxito: lanzar `rate_limited` para que la UI reintente o llame al soporte. O mejor, reutilizar el último evento abierto y volver a notificar si pasaron más de 60 s.
   - **If we skip it:** Riesgo bajo, impacto alto si ocurre.

5. **Aviso push de SOS a admins es frágil** (`20261211000000_backend_firme.sql` y `20261212*_panel_sos_piloto.sql`; ya anotado en el handoff como pendiente menor)
   - **What this is:** Un solo `INSERT ... select` sobre `auth.users` con `lock_timeout` de 1 s encola el push a todos los admins.
   - **Problem:** Si el lock falla para una fila, no se encola ninguno. El SOS queda guardado y visible en el panel (sondeo de 30 s, `apps/admin/src/components/sos-context.tsx`), pero sin push.
   - **Fix:** Mover el encolado a un bloque que capture el error por admin, o encolar en el cron `vyro-push-sos` con reintento.
   - **If we skip it:** El SOS tarda hasta 30 s en verse si el admin no tiene el panel abierto.

6. **Enlaces compartidos atados al dominio personal de GitHub** (`apps/mobile/src/lib/tripShare.ts:14`, `.github/workflows/admin-pages.yml`)
   - **What this is:** El enlace de "compartir viaje" y todo el panel viven en `jencarlosmoral3-max.github.io/taxi-24-septiembre`.
   - **Problem:** Si se renombra o transfiere el repo, los enlaces ya mandados a familiares dejan de abrir y el panel cambia de origen (las sesiones se pierden). Además el panel admin comparte origen `github.io` con otras páginas del mismo usuario (el código ya lo reconoce con `sessionStorage`).
   - **Fix:** Dominio propio (CNAME en Pages) antes de repartir la app. Cambiar la constante y listo.
   - **If we skip it:** Enlaces rotos más adelante, difícil de arreglar con APK ya instalados (la URL está en el binario).

## Nice to have

7. **`signOut` con `scope: 'local'`** (`apps/mobile/src/lib/googleSignIn.ts:216`): el refresh token no se revoca en el servidor. En un teléfono robado el token sigue vivo hasta que expire. Usar `scope: 'global'` al cerrar sesión (el borrado de cuenta ya anula al usuario).
8. **Viaje `assigned` o `driver_arrived` sin cierre automático**: ningún cron lo cierra si ambos abandonan; los dos pueden cancelar, pero uno puede quedar bloqueado por `rides_one_active_per_driver` hasta que cancele a mano. Añadir cierre por inactividad (p. ej. 2 h sin latido) en `expire_stale`.
9. **Tablas que solo crecen, pero chicas**: `private.geo_usage_day` (limpia solo la fila del propio usuario al volver) y `private.admin_audit`. Revisar en un mes.
10. **El enlace de viaje compartido sigue vivo 2 h tras terminar** y no se revoca al eliminar la cuenta. Aceptable; documentar.
11. **Sondeo**: conductores en línea sondean `get_nearby_requests` cada 5 s (`useDriver.ts:194`) y los pasajeros el viaje abierto cada 5 s (`useRide.ts:114`). Con 50+500 son unas 20 a 100 req/s en el pico; aceptable en un plan Pro, vigilar CPU de Postgres en la primera semana.

Revisado y sin hallazgo: RLS y grants (columnas explícitas), RPC admin (todas con `private.require_admin()`), `anon` solo ejecuta `get_shared_trip`, idempotencia de `cancel_ride`/`trigger_sos`/`accept_offer`, orden de locks, expiración de ofertas, secreto del webhook `push` con comparación de tiempo constante, Sentry con limpieza de PII, `.env` móvil solo con valores públicos, workflow de release con huella del certificado, URLs firmadas del panel con 300 s de vida.

**Verdict:** backend sano. Antes del piloto: quitar o purgar `ride_track_points` (1), apagar el registro anónimo cuando muera el demo (2), medir el uso de Geoapify (3), y decidir el dominio propio (6).

**Lean:** -3 líneas aprox. (el `insert` de track points), 0 dependencias. Tras apagar anónimos se pueden borrar las guardas `is_anon` (decenas de líneas en `20261126110000_anon_demo_guard.sql`, requiere migración nueva).

**Not checked:** pantallas móviles no leídas (`index.tsx`, `registro`, `conductor/registro`, `recoger`, `esperando`, `historial`, `soporte`), vistas admin `padron`, `viajes`, `sos`, `configuracion` (solo se vio el uso de `createSignedUrl` y `select("*")` de tarifas), pruebas pgTAP, script de carrera y e2e (no se ejecutó nada), estado real de la base remota, cuotas reales de Geoapify, las copias de `.claude/worktrees`.

## Seguimiento (2026-12-15)
- 1 (retención de `ride_track_points`) y 4 (SOS silenciado tras 5 en 10 min): en curso en `fix/retencion-sos`.
- 2 (registro anónimo activo): se apaga al quitar el modo demo de la app móvil (decisión del CTO del 2026-12-15: la demo muere en la app; el panel conserva la suya). Apagarlo en el remoto es un cambio de Auth del proyecto, no por `supabase config push`.
- 3 (tope de Geoapify): medir la primera semana del piloto.
- 5 (push de SOS con varios admins): ya registrado en el handoff.
- 6 (dominio github.io personal): decisión del CTO (dominio propio) antes de repartir el APK de producción.

## Seguimiento (2026-12-31)
- 1 y 4: cerrados en #92. 5 y 8: cerrados en #98, en el remoto.
- 7 (`signOut` con `scope: 'local'`): falso positivo. En Supabase, `local` revoca en el servidor la sesión de ese teléfono; `global` cerraría también los otros dispositivos de la persona.
- 2: el código ya no usa cuentas anónimas; falta que el CTO lo apague en el panel de Supabase. 3 y 6: sin cambios.
