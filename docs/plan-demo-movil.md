# Plan: botón demo en la app móvil (datos ficticios, pasajero + conductor)

> **Obsoleto (2026-12-15):** el modo demo se quitó de la app móvil; ver `docs/decisiones.md`. Se conserva como historia.


## Contexto
El CTO pidió (2026-12-10) un botón demo en la app móvil. Eligió **datos ficticios en memoria** (como el modo prueba del panel admin, `apps/admin/src/lib/demo.ts`, PR #61) y **recorrido de pasajero y conductor**. Reemplaza la decisión del 2026-12-02 (#43) que quitó el botón anónimo: aquel usaba el remoto y `anon_demo_guard` impedía pedir viajes. Objetivo: cualquiera (sindicato, revisor de Play, interesados) recorre la app completa sin cuenta y sin tocar el remoto.

## Enfoque
Cliente Supabase falso en memoria, activado por un flag en memoria (no persistido: cerrar la app = vuelve al login). `apps/mobile/src/lib/supabase.ts` exporta un `Proxy` que delega en el cliente falso si el flag está activo y en el real si no; así ningún llamador cambia (`supabase.rpc/from/functions/storage/channel/auth/realtime` siguen igual) y en demo **nunca** sale una petición al remoto.

Estado del viaje **derivado del tiempo** (sin timers): las ofertas "llegan" según los segundos desde `create_ride`, el conductor "llega" X s después de `accept_offer`, etc. El polling de respaldo existente (5 s) lo recoge. El canal Realtime falso solo responde `SUBSCRIBED` y nunca emite.

## Pasos
1. Guardar este plan en `docs/plan-demo-movil.md` + puntero en `docs/handoff.md` (regla 8). Rama `feat/mobile-demo`.
2. Inventario (Haiku): cada llamada a `supabase.*` en `apps/mobile/src` con argumentos y forma de respuesta que espera el llamador (tipos de `@vyro/db-types`), métodos del query builder usados (`select/eq/order/limit/single/maybeSingle/update/insert/in…`), y el store `useProfileSetup` / `useAppMode`.
3. Cargar skill `ui-workflow` (regla 7) antes del markup del botón y el aviso.
4. Implementación (Sonnet):
   - `apps/mobile/src/lib/demo.ts` (nuevo): `esDemo / activarDemo / desactivarDemo` + listeners; estado inicial ficticio (perfil "Usuario Demo" con teléfono, conductor demo **aprobado** con vehículo y SOAT/inspección vigentes, historial de 2–3 viajes, contacto de confianza, 3 solicitudes cercanas alrededor de la ubicación actual o Plaza 24 de Septiembre); `rpc()` para las ~28 RPC; `Consulta` encadenable para `profiles/rides/ride_offers/ratings/vehicles/drivers/app_config`; `functions.invoke('geo')` (search sobre una lista fija de lugares de Santa Cruz, reverse "Ubicación demo", route en línea recta) y `delete-account` (= salir); `storage` (upload ok, URL = uri local); `channel/getChannels/removeChannel/realtime.setAuth` no-op; `auth.getSession/onAuthStateChange/signOut` con `user.is_anonymous: false`. Nombres, placas y teléfonos claramente ficticios (patrón `DEMO-`, `5917000…`). RPC no cubierta → `{ error: { message: 'Función no disponible en modo prueba' } }`.
   - Simulación pasajero: `create_ride` → ofertas a los ~5/10/15 s; `accept_offer` → `assigned`, `driver_arrived` a ~15 s, `in_progress` a ~10 s más, `completed` a ~20 s más; `get_my_ride_pin` fijo; `cancel_ride`, `raise_ride_fare`, `trigger_sos`, `rate_ride` ok.
   - Simulación conductor: `get_nearby_requests` devuelve las solicitudes ficticias; `make_offer` → el pasajero acepta a ~5 s (viaje `assigned` al conductor); `driver_arrived`, `start_ride` (PIN correcto fijo, mostrado como pista en demo; PIN malo → mismo error que la RPC real), `complete_ride`; `upsert_driver_location` ok.
   - `supabase.ts`: `Proxy` real/falso; tipo exportado sin cambios.
   - `auth.tsx` `SessionProvider`: además de `onAuthStateChange` real, escuchar el cambio de demo para fijar/limpiar la sesión falsa.
   - `login.tsx`: botón secundario "Probar la app (demo)" bajo "Continuar con Google" (mismo `Button variant="secondary"` que tenía #43).
   - Aviso visible "Modo demo · datos ficticios" en toda la app mientras esté activo (banda chica en `_layout`), para que nadie confunda conductores ficticios con reales.
   - Salir (`signOut` de `googleSignIn.ts`) en demo: desactiva el flag, reinicia el estado y limpia `queryClient`, sin llamar al remoto.
   - Trampas: `useProfileSetup.done` es persistente → en demo la Gate debe tratar el perfil como completo **sin** escribir el store (no alterar al usuario real); push (`register_push_token`) y pedido de permiso de push se saltan en demo; servicio de ubicación en segundo plano: la tarea headless arranca sin el flag (módulo nuevo) → que no envíe nada si no hay sesión real (verificar); `legacyAnon` del Gate no debe disparar.
   - Self-check `apps/mobile/src/lib/__checks__/demo.check.mjs` (patrón de los existentes): progresión por tiempo del viaje pasajero y conductor, PIN, RPC desconocida → error.
5. Revisión (regla 2, riesgo normal + UI): `/code-review` + `/ponytail-review` + gate de `ui-workflow`; revisión explícita de que en demo no sale ningún fetch al remoto (riesgo de datos). Fixes con Sonnet nuevo.
6. Docs: `docs/decisiones.md` (entrada 2026-12-10: qué, aprobado por CTO, por qué, revertir), `docs/handoff.md`. Commit `feat(mobile): modo demo con datos ficticios`, PR, merge según regla 4.

## Archivos críticos
- Nuevo: `apps/mobile/src/lib/demo.ts`, `apps/mobile/src/lib/__checks__/demo.check.mjs`
- Cambian: `apps/mobile/src/lib/supabase.ts`, `apps/mobile/src/lib/auth.tsx`, `apps/mobile/src/app/login.tsx`, `apps/mobile/src/app/_layout.tsx`, `apps/mobile/src/lib/googleSignIn.ts` (signOut), quizá `apps/mobile/src/lib/push.tsx`
- Referencia: `apps/admin/src/lib/demo.ts` (patrón `Consulta` thenable, `rpc` con switch, `fallo`)

## Verificación
- `npm run typecheck` y `npm run lint` en `apps/mobile`; `node apps/mobile/src/lib/__checks__/*.check.mjs`.
- Emulador (dev client, MCP `mobile`): login → "Probar la app (demo)" → pasajero: buscar destino, tarifa, pedir, ver ofertas llegar, aceptar, PIN, en curso, fin, calificar; cambiar a conductor: conectarse, ver solicitudes, ofertar, aceptado, llegar, PIN (error y correcto), cobrar; perfil e historial; Salir → login; luego "Continuar con Google" sigue funcionando.
- Sin tráfico al remoto en demo: logs de Supabase (`get_logs` API/auth) sin peticiones durante la sesión demo, o `adb logcat` / interceptar `fetch` en dev.
- Capturas en `~/Documents/taxi-24-septiembre-apk/capturas-demo-movil/`.
- No verificado de entrada: APK release y Samsung J7 (se anota).

## Resultado (2026-12-10)
Hecho. Recorrido en emulador Android 14 con build debug:
- **Pasajero:** buscar destino, tarifa, 3 ofertas, aceptar, PIN, en curso, fin, calificar, historial, SOS simulado.
- **Conductor:** en línea, pedido, oferta aceptada, llegada, PIN malo y bueno, viaje, cobro.
- **Sin tráfico:** un registrador en lugar del backend anotó 0 peticiones en la demo y al cerrar sesión en línea. La primera pasada encontró una (la ubicación real al salir) y se corrigió en `useDriver.ts`.
- **App cerrada a media demo:** al reabrir vuelve al login, con el modo anterior y sin restos.
- **Sesión real guardada y sin red:** la demo no abre y la sesión queda intacta.
- **Después de la demo:** "Continuar con Google" abre el login real.

Revisiones: `/code-review`, `/ponytail-review`, `/security-review` (sin hallazgos) y Opus (SHIP WITH FIXES, aplicados). Codex: hallazgos aplicados o registrados en `decisiones.md`. Gate de UI: revisión a mano sobre el emulador (capturas y árbol de accesibilidad); no se corrieron `web-design-guidelines` ni `impeccable audit`.

No verificado: APK release, teléfono real, TalkBack, iOS, login de Google completo después de la demo. Los `__checks__` de la app no corren en el CI.

Aparte (ya existía): en `conductor/recoger` el botón "Navegar" se parte en dos líneas.

Capturas: `~/Documents/taxi-24-septiembre-apk/capturas-demo-movil/`.
