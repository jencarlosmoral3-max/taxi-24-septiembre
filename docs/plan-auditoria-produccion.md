# Plan: auditoría y prueba completa de la app en producción

Pedido del CTO (2026-12-10): la app real (no el demo) tiene errores. Ejemplos: se queda cargando al cancelar una carrera y a veces muestra un error de conexión. Hay que auditar el código y probar en el emulador absolutamente todas las funcionalidades.

## Hallazgo inicial (logs de Supabase, 2026-12-11 00:54–01:21 UTC)
- `POST /rest/v1/rpc/register_push_token` se llamó **17.585 veces en 27 min** (~11 por segundo), con 46 respuestas 502. En el mismo lapso hubo 21 `GET /rides`, 1 `create_ride` y 1 `cancel_ride`.
- **Causa:** en expo-notifications 58.1.10, `getDevicePushTokenAsync` dispara `onNewToken` (`PushTokenModule.kt:69`). `PushSync` escucha ese evento con `addPushTokenListener` y llama `register()`, que vuelve a pedir el token. El ciclo no termina nunca. Cada nueva ejecución del efecto (cambio de modo o de usuario) suma otra cadena.
- **Por qué no apareció en el emulador:** ahí `Device.isDevice` es falso, así que el push no se registra. Solo pasa en un teléfono real con el permiso de avisos concedido.
- **Hipótesis a verificar:** el bucle satura la red y el hilo de JS, y eso explica el "error de conexión" y quizá también la carga infinita al cancelar.

## Pasos
1. Fix del bucle de push (Sonnet): el listener usa el token del evento y no registra si es el mismo ya registrado o en curso.
2. Auditoría de código en paralelo:
   - App móvil (Sonnet): flujos de pasajero y conductor, estados de carga, manejo de errores, reintentos, polling y Realtime, peticiones duplicadas.
   - Backend (Sonnet): RPC y Edge Functions que usa la app.
   - Codex `diagnose` del síntoma de cancelar.
3. Decidir con el CTO los hallazgos; fixes con Sonnet.
4. Prueba en el emulador contra el remoto, con un dev client x86_64 (o el APK release) a 360 dp: todas las pantallas de pasajero, conductor y comunes. Las funciones que necesitan dos cuentas o un teléfono real quedan anotadas.
5. Gates de la regla 2 (`fix:`: `/code-review`, `/ponytail-review` y `/codex-debug verify-fix`), docs, PR y APK nuevo.

## Archivos críticos
- `apps/mobile/src/lib/push.tsx`
- `apps/mobile/src/app/viaje/*`, `apps/mobile/src/lib/{useRide,rides,rideCore,realtime}.ts`

## Verificación
- typecheck, lint y self-checks.
- Emulador: recorrido completo.
- Logs de Supabase: después del fix, `register_push_token` se llama 1 vez por apertura, no en bucle (requiere un teléfono real).

## Estado
- 2026-12-10: bucle de push diagnosticado; fix y auditoría en curso.
- 2026-12-10 (cierre por límite de uso): rama `fix/mobile-produccion` pusheada, **sin PR ni gates** (`/code-review`, `/ponytail-review`, `/codex-debug verify-fix` y el gate de UI pendientes).
  - Hecho:
    - fix del bucle de push (`push.tsx`, `pushCore.ts` + check);
    - spinners que esperaban la relectura (cancelar actualiza el caché al instante);
    - `retry: 1`;
    - polling solo en `RideSync` y `DriverSync`;
    - `join()` de Realtime con catch;
    - "Reintentar" en el `Gate`;
    - aviso de conexión secundario en `esperando`;
    - errores sin traducir y timeout separado de "Sin conexión";
    - dependencia de `useRide`.
  - typecheck, lint y los 5 checks dieron 0.
  - Auditorías: [`auditoria-produccion-movil.md`](auditoria-produccion-movil.md) y [`auditoria-produccion-backend.md`](auditoria-produccion-backend.md).
  - Backend pendiente: `cancel_ride` idempotente, salida para `in_progress` colgado, `withdraw_offer`, `register_push_token` sin escribir si es reciente. Es una migración nueva y requiere el OK del CTO para aplicarla al remoto. Cron `vyro-expire-stale` verificado: activo y sin fallos.
  - Registrado sin arreglar: dos carreras raras de push al cerrar sesión (token que rota durante el logout, logout de más de 3 s).
  - Prueba en el emulador **no hecha**. El dev client toma la URL local de Supabase a pesar de Metro sin caché y de `.env.local` movido: el bundle servido por curl era remoto, pero la app armó `http://10.0.2.2:54321/auth/v1/authorize`. Siguiente paso: averiguar de dónde sale (`files/BridgelessReactNativeDevBundle.js` en el dispositivo; probar `adb uninstall` + reinstalar), o probar con un APK release x86_64.
