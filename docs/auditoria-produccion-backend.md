# Auditoría backend Vyro (ciclo de vida del viaje)

Alcance: supabase/migrations (última definición de cada función), functions/push|geo|delete-account, mapeo de errores en apps/mobile/src/lib. Solo lectura estática; no se ejecutó nada contra la base. Lo no verificado va marcado "hipótesis".

Abreviaturas: B = 20261126060000_bidding_rpcs.sql; S = 20261201000100_service_kinds_fares_safety.sql; D = 20261203000200_delete_my_account.sql; R = 20261202000100_raise_ride_fare.sql; P = 20261203000000_push_tokens.sql.

## 1. Definiciones vigentes (para no auditar versiones viejas)
- create_ride: D:88 (guarda anon, for share en perfil). cancel_ride/driver_arrived/complete_ride: B:342/299/326 + guarda `is_anon` inyectada por 20261126110000 (regexp tras el primer `begin`; verificado que ninguna migración posterior las redefine).
- make_offer: R:46. accept_offer: S:458. start_ride(uuid,text): S:671. get_ride_offers: S:620. get_my_ride_pin: S:650. get_nearby_requests: 20261202000300:3. upsert_driver_location: D:178. rate_ride: D:249. trigger_sos: 20261126080200:12. quote_fare: S:203. suggest_fare: 20261126090100:4. register_push_token: D:313. private.notify: 20261204000000:4. expire_stale: B:388 (cron `* * * * *`, B:417-425, condicional a pg_available_extensions).

## 2. Hallazgos

### P1-1. cancel_ride no es idempotente ni tolera la carrera con el cron: causa probable del "se queda cargando" tras cancelar
- B:342-376. Solo acepta `requested|assigned|driver_arrived`; cualquier otro estado lanza `invalid_transition`, incluido el que el propio usuario acaba de dejar (`cancelled_passenger`) y `expired`. El test lo consagra: tests/005_bidding.test.sql:168 "cancelar dos veces rechazado".
- Escenarios concretos:
  a) El pasajero toca "Cancelar" cerca del minuto 5 (ride_ttl_s = 300, init_schema:226); el cron `expire_stale` ya lo pasó a `expired` (corre cada 60 s). Resultado: `invalid_transition`.
  b) La petición llega al servidor y se cancela, pero la respuesta se pierde (la app ya reportaba errores de conexión). El reintento (o el doble toque) devuelve `invalid_transition` aunque el viaje SÍ quedó cancelado.
  En ambos casos la app muestra "No se pudo cancelar" (apps/mobile/src/app/viaje/cancelar.tsx:27) cuando en realidad el estado final es el deseado.
- Agravante cliente (hipótesis, es código de la app): cancelar.tsx:28 `onSettled: () => refreshRide()` devuelve la promesa de `refetchQueries`; TanStack mantiene la mutación en `isPending` (botón `loading`) hasta que resuelva ese refetch. Con red mala y sin timeout en el fetch, el botón queda cargando.
- Fix mínimo servidor (3 líneas, antes del chequeo de estado en B:342):
  `if (v_ride.status = 'cancelled_passenger' and v_uid = v_ride.passenger_id) or (v_ride.status = 'cancelled_driver' and v_uid = v_ride.driver_id) or (v_ride.status = 'expired' and v_uid = v_ride.passenger_id) then return; end if;`
  (retorno silencioso = el estado ya es el pedido). Actualizar el test 005:168. Fix cliente: tratar `invalid_transition` en cancelar como éxito y no devolver la promesa en `onSettled`.

### P1-2. Sin salida del estado `in_progress`: viaje y cuenta bloqueados para siempre si el conductor desaparece
- cancel_ride rechaza `in_progress` (B:3 de los comentarios y B:359-361); solo `complete_ride` (solo el conductor, B:326) lo cierra; `expire_stale` (B:388-413) solo trata `requested`; no hay RPC admin para cerrar viajes (20261202000000 solo tiene admin_list_rides).
- Escenario: conductor pierde el teléfono/batería/borra la app con el viaje en curso. El pasajero queda con un viaje `in_progress` eterno: no puede cancelar, `rides_one_open_per_passenger` (init_schema:132) le impide crear otro (`passenger_has_open_ride`) y `delete_my_account` falla con `active_ride` (D:36-42). Lo mismo, simétrico, si el pasajero se va y el conductor no puede cancelar (el conductor sí puede completar, así que ese lado se resuelve).
- Fix mínimo: en `expire_stale` cerrar `in_progress` con `started_at < now() - interval '8 hours'` (p. ej. a `completed` con final_fare del accepted_offer, o a `cancelled_driver`) y notificar `rider:`; o una RPC `admin_close_ride(p_ride_id, p_status)` auditada. Sin esto la única salida es SQL manual.

### P1-3. La app no puede retirar una oferta; "cancelar oferta" es solo visual
- useDriver.ts (comentario en `useDriverPhase`): "no hay RPC para retirarla y sigue vigente hasta vencer (si la aceptan, el viaje se asigna igual)". Backend: no existe `withdraw_offer`; solo make_offer pone `withdrawn` al re-ofertar (R:106).
- Escenario: el conductor descarta su oferta (ya la ignora en pantalla), el pasajero la acepta dentro de los 45 s de TTL: `accept_offer` (S:458) asigna el viaje y el conductor queda ocupado por un viaje que creía cancelado. `useDriverRide` lo detecta por polling, pero llega como asignación "sorpresa".
- Fix mínimo: `public.withdraw_offer(p_offer_id uuid)`: `update ride_offers set status='withdrawn' where id=p_offer_id and driver_id=auth.uid() and status='active'` + guarda anon + notify `rider:` 'offer_withdrawn'; llamarla desde la app al "cancelar oferta".

### P1-4 (hipótesis, verificable en 1 consulta). Si pg_cron no corre en producción, los pedidos vencidos quedan `requested`
- B:417-425 programa el cron solo si `pg_available_extensions` lo ofrece; el comentario de B:4-5 y arquitectura.md asumen que existe. La app deliberadamente NO oculta por reloj un `requested` vencido (useRide.ts, comentario sobre `isCurrent`): "lo cierra el servidor".
- Si el job no existe/falla, el pasajero ve "esperando" indefinidamente tras expirar (solo `create_ride` cierra el propio vencido, D:147). Los conductores no lo ven (get_nearby_requests filtra `expires_at > now()`), así que nadie puede aceptarlo.
- Verificar en producción: `select jobid, schedule, active from cron.job where jobname='vyro-expire-stale'; select status, start_time, return_message from cron.job_run_details order by start_time desc limit 5;`
- Fix si falta: `select cron.schedule('vyro-expire-stale','* * * * *','select public.expire_stale()')`. Fix de respaldo en cliente: tratar `requested` con `expires_at < now()-60s` como vencido.

### P2-1. register_push_token: pregunta explícita (amplificación server-side)
- D:313-326 (idéntico a P:38 salvo la guarda de cuenta eliminada). Por llamada: 1 `INSERT ... ON CONFLICT DO UPDATE` sobre `private.push_tokens` (PK token; `updated_at` y `user_id` no están en el único índice nuevo, así que normalmente es HOT) + 1 `DELETE ... WHERE user_id=... AND token NOT IN (select ... LIMIT 5)` (usa push_tokens_user_idx) + lectura de `profiles` para `deleted_at`.
- NO hay triggers en push_tokens (grep: ninguno), NO llama a `private.notify`, NO inserta en push_outbox, NO usa pg_net. El `push_dispatch` solo se dispara por INSERT en push_outbox (P:119).
- Conclusión: el costo server-side por llamada es pequeño (una versión nueva de fila + WAL, sin cascada). La amplificación real es de volumen de peticiones: ~11 req/s por dispositivo sobre PostgREST/pooler; con varios dispositivos en bucle puede saturar conexiones y explicar errores de conexión intermitentes (hipótesis, no medido). Bloat: ~1M versiones de fila/día/dispositivo.
- Fix mínimo (hace la RPC idempotente aunque el cliente reincida), antes del insert en D:322:
  `if exists (select 1 from private.push_tokens where token=p_token and user_id=v_uid and updated_at > clock_timestamp() - interval '1 hour') then return; end if;`

### P2-2. accept_offer no exige que el conductor siga en línea
- S:458-542 valida aprobado, vehículo, documentos y tipo, pero no `driver_locations.is_online/updated_at`. La oferta vive 45 s (offer_ttl_s). Un conductor que cierra la app tras ofertar puede ser asignado; el viaje queda `assigned` sin conductor activo hasta que el pasajero cancele. Fix: en accept_offer exigir `exists(select 1 from driver_locations where driver_id=v_offer.driver_id and is_online and updated_at > now()-private.location_max_age())` o lanzar `driver_unavailable` (ya mapeado).

### P2-3. Un conductor puede tener ofertas activas en varios pedidos; la app solo muestra la última
- make_offer (R:46-115) no limita ofertas activas entre pedidos; accept_offer las expira (S:533-535) pero solo después de aceptar una. La app consulta `limit(1)` la más reciente (useDriver.ts:158). Si el pasajero acepta una anterior, el conductor es asignado a un viaje que no estaba mirando. Fix: en make_offer expirar/retirar las ofertas activas del conductor en otros pedidos (mismo `for update skip locked` que S:533).

### P2-4. implausible_location puede dejar al conductor "invisible" varios minutos
- D:227-229: si el primer fix tras reabrir la app está lejos del ancla (>120 km/h implícitos) se rechaza sin mover el ancla; el cliente lo ignora (driverCore.ts:195 `ignore`). `updated_at` queda viejo, y tras 60 s `make_offer` da `driver_offline` y `get_nearby_requests` devuelve vacío; se cura solo cuando distancia/tiempo baja de 120 km/h (p. ej. 10 km tardan ~5 min). Fix: tras N rechazos seguidos (o si `now()-updated_at > 2 min`) aceptar la posición y resetear el ancla.

### P2-5. Cancelación por conductor sin límite ni costo
- cancel_ride permite al conductor cancelar `assigned/driver_arrived` sin tope. Un conductor puede aceptar y cancelar en bucle; el pasajero debe recrear su pedido y create_ride cuenta todos sus pedidos (también los `cancelled_driver`) en el límite de 5 por 10 min (D:151), así que puede quedar bloqueado con `rate_limited` por cancelaciones ajenas. Fix: no contar `cancelled_driver` en ese límite y/o registrar cancelaciones del conductor.

### P2-6. Notificaciones de cancelación: cobertura parcial
- B:366-376: en `requested` solo se avisa (broadcast + push) a conductores con oferta ACTIVA; los que solo tienen el pedido en su lista lo pierden por polling de 5 s (get_nearby_requests filtra por estado). Aceptable. El pasajero que cancela no recibe broadcast propio (solo `trip:`, al que ya no está autorizado una vez cancelado: realtime_gps:9-14); depende de `onSettled` + polling 5 s. Para el pasajero, `cancelled_driver` sí llega por `rider:<uid>` (evento `ride_cancelled`, payload con `status`), y la app lo trata como "algo cambió, releer".
- raise_ride_fare (R:33-38) re-envía `ride_requested` (broadcast + push FCM) a 25 conductores por cada subida (hasta 10): hasta 250 pushes por pedido. Fix: no encolar push en raise (solo broadcast) o limitarlo.

### P2-7. Errores sin mapeo / mal etiquetados en la app
- Códigos lanzados por el backend (grep de `raise exception` contra las claves de rideCore.ts MESSAGES) que NO están mapeados: `active_ride` (delete_my_account, D:41; la Edge Function delete-account lo traduce a HTTP 409), `phone_locked`, `phone_locked_active_ride` (20261126070000:32-37), `driver_not_found`, `vehicle_not_found`, `no_vehicle`, `reason_required`, `stale_review`, `sos_not_found`, `invalid_provider`. Caen en "Algo salió mal". Afectan sobre todo a teléfono (set_my_phone) y admin; no al ciclo del viaje.
- `driver_busy` se lanza también desde upsert_driver_location al intentar pasar a offline con viaje activo (D:205-207) y la etiqueta dice "El conductor ya tomó otro viaje. Elige otra oferta."; hoy el cliente lo ignora (useDriver.ts:603 `sendOffline`), pero si se mostrara sería incorrecto.
- start_ride devuelve `{ok:false,error:'invalid_pin'|'pin_locked'}` con HTTP 200 (S:663-702); el cliente ya lo maneja (`parseStartResult`).
- Todos los demás códigos del ciclo (create_ride, make_offer, accept_offer, cancel_ride, raise_ride_fare, driver_arrived, complete_ride, rate_ride, get_my_ride_pin, quote_fare, register/unregister_push_token) están en MESSAGES.

### P2-8. Sin tope de distancia ni de tarifa ofrecida en create_ride
- D:88-175 solo exige distancia ≥ 100 m y `offered_fare_cents ≥ mínimo`; el tope de 150 km vive en la Edge Function geo y en `quote_fare` (S:203, `p_distance_m > 200000`), no en el RPC que crea el pedido. Un cliente que llame al RPC directo puede crear pedidos entre departamentos o con tarifa enorme (make_offer sí limita a 5x la ofrecida, R:99). Fix: validar `st_distance(origin,dest) <= 150000` y tarifa ≤ un máximo en create_ride (decisión de producto: docs/decisiones.md:193).

### P2-9. Menores
- push_claim (P:130): `delete from push_outbox where created_at < now()-1 day` sin índice en `created_at`, ejecutado en cada despacho (scan secuencial; tabla chica, hoy irrelevante).
- get_my_ride_pin (S:650-659) lanza `invalid_transition` si el viaje ya inició/canceló (un poll tardío del pasajero) y devuelve NULL para viajes asignados antes de la migración S (sin fila en ride_pins).
- trigger_sos notifica solo `admin:sos` por Broadcast (20261126080200:50-51); el comentario "B-11 (push al admin) se engancha dentro de private.notify" no está implementado (la lista de kinds de P/20261204 no incluye sos). Hipótesis: nadie recibe el SOS si el panel admin no está abierto.
- expire_stale B:411 pone `is_online=false` también a conductores con viaje activo tras 2 min sin latido; se corrige solo en el siguiente latido (D:232-236). Sin impacto funcional.

## 3. Matriz de estados (resumen)
- requested -> assigned (accept_offer) | cancelled_passenger (cancel) | expired (cron / create_ride propio).
- assigned -> driver_arrived (driver_arrived) | cancelled_passenger / cancelled_driver (cancel).
- driver_arrived -> in_progress (start_ride + PIN) | cancelled_* (cancel).
- in_progress -> completed (complete_ride, solo conductor). SIN otra salida (P1-2).
- Estados terminales: completed, cancelled_*, expired; toda acción posterior = `invalid_transition` (no idempotente, P1-1).
- Liberación del conductor tras cancelar: correcta. `rides_one_active_per_driver` (init_schema:134) solo cubre assigned/driver_arrived/in_progress, así que cancelar libera al conductor al instante; la oferta aceptada queda `accepted` (inocuo); `private.ride_pins` queda (inocuo). Ofertas: cancel en `requested` expira las activas (B:366-371); en `assigned+` no hay ofertas activas del pedido (accept_offer rechazó el resto, S:523-531). No se encontró estado donde cancel tenga éxito y deje al viaje o conductor "activo" para la app.
- Carreras revisadas sin hallazgo: cancel vs accept (lock del ride primero), cancel vs cron (SKIP LOCKED, el cron salta la fila), accept doble del mismo conductor (índice único), expire vs create_ride (expiración inline D:147-149), orden de locks ride->ofertas consistente en make_offer/accept_offer/raise_ride_fare/cancel_ride.

## 4. Seguridad (solo lo concreto)
- Sin hallazgos explotables. Verificado: toda RPC pública con `revoke ... from public, anon` + grant a authenticated; `push_*` solo service_role (P:161-162); `expire_stale` sin grant (test 005:58); todas SECURITY DEFINER con `search_path=''`; guarda `is_anon` presente en las RPC de escritura (inyectada en 20261126110000 o escrita a mano en las redefiniciones); `geo_upstream_slot` ya eliminada (20261126100000:80-83). RLS de rides/ride_offers con grants por columna; canales Realtime privados por política (realtime_gps:18-24).
- Nota de abuso (no explotable para datos): P2-8 y P2-5 permiten pedidos/cancelaciones abusivas por RPC directo.

## 5. Qué NO se verificó
- Estado real de pg_cron y de la última migración en producción (P1-4); carga/pool de conexiones; si el servidor real devuelve lo que describen los tests (no se ejecutó pgTAP ni Docker).
- Comportamiento del realtime al cancelar (entrega de `ride_cancelled` por `trip:`), inferido de las políticas.
- Todo lo marcado "hipótesis" arriba.
