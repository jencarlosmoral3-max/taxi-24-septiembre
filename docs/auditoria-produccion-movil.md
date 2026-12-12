# Auditoría móvil (solo lectura) — causas raíz de "cargando para siempre al cancelar" y "error de conexión"
Rutas relativas a apps/mobile/src. Todo verificado leyendo código salvo lo marcado "hipótesis".

## Veredicto sobre los síntomas

### Síntoma 1 (cancelar se queda cargando)
Causa raíz (verificada en código y en query-core 5.108.4):
- app/viaje/cancelar.tsx:25-29: `onSettled: () => refreshRide()` devuelve la promesa de `qc.refetchQueries`. En TanStack v5 `mutation.execute` hace `await options.onSettled?.()` ANTES de pasar a success/error (query-core/mutation.js:197-198, 216-221). Por eso `cancel.isPending` (el spinner del botón, línea 50) dura hasta que termina el refetch de `rides`.
- `refetchQueries` no lanza, pero usa los defaults de query: retry 3 con backoff 1s,2s,4s (queryClient.ts:4 es `new QueryClient()` sin opciones) y cada intento tiene tope de 15 s (supabase.ts:12). Con red saturada/colgada: 4x15 s + 7 s ≈ 67 s de spinner.
- Peor: si el refetch falla, el caché conserva el viaje viejo (`requested`), `useRideGuard` (rideUi.tsx:197-210) no ve cambio y NO navega. El usuario queda en la pantalla de cancelar con el viaje ya cancelado en el servidor (el 204 de cancel_ride lo confirma). Solo se recupera cuando el polling de 5 s (useRide.ts:152) logra una lectura. Reintentar "Cancelar viaje" da `invalid_transition` ("El viaje ya cambió de estado").
- Con red sana el flujo funciona: lectura -> `isCurrent` falso para `cancelled_*` (useRide.ts:132) -> status `idle` -> guard hace `router.dismissTo('/')`; el home no vuelve a empujar a ningún viaje. cancel_ride (migración 20261126060000:342-376) devuelve void, deja `cancelled_passenger` y no notifica al pasajero (solo conductor/trip), así que la UI depende 100% de esa relectura.
- El mismo patrón "await refetch en onSettled/finally" aparece en: tarifa.tsx:62 (Buscar conductor), esperando.tsx:34,47-50 (aceptar/subir tarifa), phone.tsx:37 (invalidateQueries awaited), useDriver.ts:326 (`useDriverAction`, finally awaited: Llegué, Finalizar, Cancelar del conductor), conductor/solicitud.tsx:69.

Factor que satura la red (por qué la relectura se cuelga):
- Cada `useActiveRide()` es un observer propio con su propio `setInterval` de 5 s (query-core/queryObserver.js:292; solo se deduplica si la lectura anterior sigue en vuelo). En esperando/cancelar hay >= 7 observers (RideSync, PassengerHome debajo, Esperando, useTripPoints, useRideGuard, y en cancelar otros 2) => ~1,5 GET /rides por segundo + get_ride_offers + el bucle de push.
- Los 15 s de `fetchWithTimeout` (supabase.ts:13-25) empiezan al llamar a fetch, o sea incluyen la espera en la cola de OkHttp. Si hay >5 llamadas al mismo host (límite por host de OkHttp, hipótesis sobre la versión exacta en RN 0.88), las nuevas esperan; al cumplirse 15 s se abortan y el error "aborted/timeout" se traduce a "Sin conexión" (rideCore.ts:69,90) aunque haya señal.
- Dato de logs: get_ride_offers x5 hasta 01:05:35 y luego silencio hasta 01:05:56 (21 s sin una sola llamada que debía repetirse cada 5 s) es coherente con peticiones encoladas/abortadas en el cliente.

¿Explica el bucle de push (push.tsx) por sí solo el síntoma 1?
- No lo explica solo, pero es el mayor contribuyente probable. JS thread: ~11/s de una RPC + un `console.warn` no bloquea el hilo (hipótesis; no medido). Pool de OkHttp: el bucle NO está serializado por la respuesta (el evento de token se emite en getDevicePushTokenAsync, antes de que termine el RPC), así que la tasa de llegada es fija (~11/s, y en logs recientes se ven ráfagas de ~25-40/s). Concurrencia = tasa x latencia: con latencia móvil > ~0,45 s se superan las 5 conexiones por host y la cola crece sin límite; ahí cualquier otra petición (rides GET, cancel, offers) espera y aborta a los 15 s. Con latencia baja (el cancel_ride sí llegó) no satura, por eso es intermitente. Además el bucle arranca justo al pedir el primer viaje (RideSync -> askPushPermission -> register), coherente con la sesión del reporte.
- Aun sin bucle, el diseño (await del refetch con retry x3 + N pollers) deja el síntoma en cualquier red mala.

### Síntoma 2 (error de conexión intermitente)
Dónde se muestra: esperando.tsx:58-59 (`offersQ.isError` reemplaza el título por "Sin conexión…"), alertas de mutaciones (cancelar.tsx:27, etc. vía `rideErrorMessage`), _layout.tsx:106-111 (pantalla "No pudimos cargar tu cuenta"), tarifa.tsx:118-121, historial, conductor/index.tsx:139 y LocationBanner.
Disparadores:
- Un timeout propio de 15 s (supabase.ts) cuenta como "Sin conexión" porque el regex de rideCore.ts:69 incluye `aborted|timeout`. No hay NetInfo ni `onlineManager` (grep vacío): el estado de red nunca se consulta; todo error es "conexión".
- useOffers (useRide.ts:191-198) usa retry default (3): la UI muestra error solo tras agotar reintentos, pero el polling sigue, y con la cola saturada de arriba eso ocurre en minutos.
- Gate (_layout.tsx:99-114): `get_my_phone` con retry 1 y 15 s por intento => hasta ~31 s de spinner en frío y luego pantalla de error a pantalla completa.
Misma causa raíz: saturación de peticiones (bucle push + N pollers por observer) + timeout que cuenta la cola.

---
## A. Flujo de cancelar (pasajero)
- Botones de cancelar: esperando.tsx:113 ("Cancelar", deshabilitado si accept/raise pendiente), en-camino (línea ~147 "Cancelar"), hardware back en ambas (useHardwareBack(goToCancel)). No hay cancelar en en-curso (correcto: servidor rechaza in_progress) ni en fin. Todos navegan a /viaje/cancelar (rideUi.tsx:181).
- cancelar.tsx: motivo obligatorio, `useMutation(cancelRide)`; onError -> Alert; onSettled -> refetch (ver arriba). No resetea tripDraft (origen y destino quedan; el home muestra el destino anterior y "Continuar": comportamiento aceptable, no bug).
- Tras cancelar: `RideSync` solo avisa por Alert si pasa a `cancelled_driver` o `expired`; para la propia cancelación no hay evento Realtime al pasajero. Polling se detiene al quedar sin viaje abierto (refetchInterval false). get_ride_offers ya no corre (enabled=ok).
- Home: `useFocusEffect` (index.tsx:33-38) solo empuja si `routeFor(status)` existe; cancelado = `idle` => no hay redirección en bucle. Ninguna query devuelve el viaje cancelado como activo (isCurrent lo filtra).
- Conductor: cancelar solo existe en conductor/recoger.tsx:62 (`run(cancelRide)` con confirmación). Cuando el pasajero cancela con conductor asignado: cancel_ride notifica `driver:{uid}`; useDriverRide trae el último viaje (cancelled_passenger) -> no es actual -> fase idle -> guard redirige a /conductor y DriverSync muestra CancelNotice (useDriver.ts:126-131). Con oferta pendiente (viaje `requested`): las ofertas pasan a `expired` y se notifica. Correcto. Falla igual si el refetch falla (misma causa).

## Hallazgos (ordenados)

### P0
1. cancelar.tsx:25-29 — spinner/estado colgado por `await refetch` en onSettled + relectura fallida no navega. Escenario: cancel_ride OK (204), la lectura de `rides` se encola/aborta -> botón en loading hasta ~67 s y luego pantalla sin cambio con viaje ya cancelado. Fix mínimo: en onSuccess hacer `qc.setQueryData(rideKey(uid), r => r && {...r, status:'cancelled_passenger'})` (o `router.dismissTo('/')`) sin esperar, y lanzar el refetch sin await (`void refreshRide()`); en `useRefreshRide` usar `{ retry: false }`/`throwOnError:false` con `qc.refetchQueries({queryKey}, {cancelRefetch:false})`.
2. Mismo patrón con menos visibilidad (P0/P1 según flujo): tarifa.tsx:62, esperando.tsx:34/47-50 (aceptar oferta queda en loading con la oferta ya aceptada), useDriver.ts:324-331 (`finally { await refetchQueries }`: botones Llegué/Finalizar/Cancelar del conductor colgados y sin `inflight=false` hasta terminar), solicitud.tsx:69, phone.tsx:37. Fix: no esperar la relectura dentro del ciclo de vida de la mutación/acción; liberar el flag/`busy` primero y refrescar después, o limitar el retry de esa relectura a 0-1.
3. useRide.ts:144-180 + useDriver.ts (useDriverRide/useDriverPhase/useMyOffer/useNearbyRequests) — un `setInterval` de 5 s por cada componente que llama al hook. Escenario: esperando monta ~5 observers de `['ride']` y cancelar 2 más => ~1,5 req/s sostenidas, saturan el límite de 5 conexiones por host con latencia alta. Fix mínimo: leer el viaje en un solo lugar (RideSync) y que las pantallas usen `useQuery` con `refetchInterval:false` (p. ej. `useActiveRide({poll:false})`) o `select` sin intervalo; el intervalo solo en RideSync/DriverSync.
4. lib/supabase.ts:13-25 + rideCore.ts:69 — el timeout de 15 s incluye el tiempo en cola y cualquier abort se muestra como "Sin conexión". Fix mínimo: separar mensaje ("La conexión está lenta, reintentando") y/o subir a 20-25 s para RPC del viaje; sobre todo reducir la cola (hallazgo 3 y bucle push).

### P1
5. queryClient.ts:4 — sin defaults: retry 3 x 15 s en todas las queries (useOffers, useActiveRide, historial, etc.). Un fallo de red tarda ~67 s en verse como error y apila peticiones. Fix: `new QueryClient({defaultOptions:{queries:{retry:1, networkMode:'always'}}})` y retry:false en pollers (ya hay respaldo por intervalo).
6. realtime.ts:314-335 — `join()` sin catch: si `getSession`/`setAuth`/`removeChannel` rechaza (red caída al unirse), queda un rechazo no manejado y NO se reintenta (el timer solo se arma en CHANNEL_ERROR/TIMED_OUT). Consecuencia: sin Realtime y solo polling de 5 s. Fix: `join().catch(() => { timer = setTimeout(join, RETRY_MS); })` (guardando `dead`).
7. _layout.tsx:99-105 — spinner de cuenta sin salida durante ~31 s (retry 1 x 15 s) en frío con mala red, sin botón. Fix: `useSlow(phone.isPending)` con "Reintentar" (patrón ya existente en historial) o retry:0 + tope.
8. esperando.tsx:58-59 — un error transitorio de `get_ride_offers` reemplaza el título "Buscando…" por "Sin conexión" y oculta el contador de estado, aunque el viaje siga vivo. Fix: mostrar el error como aviso secundario y mantener el estado; solo con isError tras >= 2 fallos seguidos.
9. useDriver.ts:216-218 — `connectionLost` del conductor solo cuenta `nearby` y GPS; con `retry:1`+15 s el aviso "Sin conexión: no recibirás pedidos" aparece con mucho retraso, y se calcula solo con nearby (otras queries pueden fallar sin aviso). P1/P2.
10. push.tsx:112-114 y 41-44 (ya en corrección aparte) — se menciona solo por su efecto en la red, ver veredicto.

### P2
11. fijar-destino.tsx:46-64 — `router.dismissTo('/')` + `router.push('/viaje/tarifa')` sin guard: doble toque en "Confirmar" apila dos tarifas (hipótesis; no probado en dispositivo). Fix: ref `confirmed` o `disabled` tras el primer toque.
12. useRide.ts:260 — `askPushPermission` se dispara en cada cambio de `session` (el objeto cambia en cada TOKEN_REFRESHED); está protegido por `asked`, pero llama `register()` (setNotificationChannelAsync + getPermissions + getDevicePushToken) cada vez que ya hay permiso: cada llamada a getDevicePushTokenAsync re-emite el evento de token (parte de la causa del bucle). Fix: dependencia `session?.user.id` en vez de `session`.
13. conductor reportNow (useDriver.ts:337-355) y tarea de segundo plano: no hay guard de latido en vuelo; con red lenta se acumulan `upsert_driver_location` (cada uno hasta 15 s) y ocupan el pool. Fix: si `inflight` sigue pendiente, descartar el latido nuevo.
14. perfil.tsx:84 — `functions.invoke('delete-account')` con tope de 90 s: si aborta, no se sabe si se borró; el mensaje es correcto, pero el botón queda `busy` 90 s. Aceptable.
15. phone.tsx:37 — `onSuccess` devuelve `invalidateQueries` (awaited): "Guardar" queda en loading hasta que `get_my_phone` relea; si falla, no hay mensaje (la mutación ya tuvo éxito) y el usuario no avanza. Fix: `onSuccess: () => { void qc.invalidateQueries(...) }` y mostrar reintento si la relectura falla.

## C. Barrido por pantalla (resumen)
- index.tsx (home): efectos con deps correctas, timers limpiados; sin bugs de bucle. `moved/centered` dependen de refs (esperado).
- destino.tsx / fijar-destino.tsx: debounce limpiado; error con Reintentar presente; solo el punto 11.
- viaje/tarifa.tsx: cotización con timeout visible y Reintentar; `request.isError` mostrado; doble submit cubierto por `loading` (isPending), pero ver hallazgo 2 (el loading dura de más).
- viaje/esperando.tsx: aceptar/subir tarifa deshabilitan mutuamente; ver 2 y 8.
- viaje/en-camino.tsx, en-curso.tsx, fin.tsx: guard por estado, errores con UI; `fin.done()` cierra por store (sin red). Sin hallazgos nuevos.
- perfil/soporte/historial/phone/registro/onboarding/login: sin spinners sin salida salvo 7 y 15; login y deleteAccount resetean `loading` en todos los caminos.
- conductor/*: cobro/solicitud usan `finally` correcto (flag reseteado); `useDriverAction` es el único con `await` de red dentro de `finally` (hallazgo 2). Cancelar del conductor protegido por confirmación.
- Timers/listeners: AppState y setInterval limpiados en todos los efectos revisados (RideSync, useLongStop, DriverSync, useNow). `supabase.ts:44-48` hace start/stopAutoRefresh correctamente; getSession refresca tokens vencidos de forma lazy, así que las tareas en segundo plano no fallan por JWT.

## No verificado
- Límite de 5 conexiones por host de OkHttp en RN 0.88 y su efecto real (hipótesis razonada, no medida). No se ejecutó la app ni se midió el JS thread.
- No hay logs de PostgREST GET /rides tras el cancel en la ventana del reporte (los logs consultados eran de otra fecha); no se puede confirmar qué pasó con la relectura en esa sesión.
