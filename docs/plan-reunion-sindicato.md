# Plan · Requisitos de la reunión con el Sindicato 24 (motos, tarifas, seguridad) + fase 2

Estado: aprobado por el CTO en sesión (2026-12-01). A2, A3 mergeados (#32–#35); A1 en PR #36; A4 en curso.


## Contexto
Llamada del dirigente del área de taxis (Juan Carlos), registrada 2026-12-01. Pide:
1. Tarifa por km (taxi ~3 Bs/km; moto ~1 Bs/km).
2. Radio de cercanía y costo de ir a recoger al pasajero (competir por demanda).
3. Seguridad: SOAT, RUAT, inspección vehicular, saber si es propietario o chofer. SOAT clave en motos.
4. Tarifa urbana, intermunicipal y expreso (ej. Viru Viru).
5. Recibir "la versión con motos y correcciones" y más propuestas de seguridad.

Hoy: backend real (13 migraciones, 416 pgTAP) sin tipo de vehículo, sin zonas, sin propietario/chofer, sin inspección; la app y el panel corren con datos simulados (`apps/mobile/src/demo/`, `apps/admin/src/mock/`).

## Decisiones del CTO (2026-12-01, en sesión)
| Tema | Decisión |
|---|---|
| Entrega | Fase A: requisitos en backend + UI, APK demo para el sindicato. Fase B: cablear todo al backend real |
| Zona de tarifa | Automática: geocerca Viru Viru = expreso; origen o destino fuera del área urbana = intermunicipal; resto urbano. Tarifas por tipo × zona editables en admin |
| Recogida | El conductor ve la distancia al pasajero y un chip "con recogida Bs X" (km sobre 1 km libre × tarifa/km). La tarifa del pasajero no cambia. Radio por tipo |
| Seguridad extra | Las 4: compartir viaje, PIN de abordaje, contacto de confianza, alerta de parada larga |

Premisas corregidas:
- Contacto de confianza y compartir viaje **no** pueden enviarse solos gratis (SMS cuesta, Twilio descartado): la app abre WhatsApp con el mensaje prearmado y el pasajero toca enviar. El teléfono del contacto aparece en el SOS del panel para que el sindicato llame.
- El handoff dice que el panel real necesita servidor. No: export estático + Supabase Auth en el navegador + RPC con `is_admin` funciona en GitHub Pages. No hace falta host nuevo.

## Fase A — requisitos + APK demo

### A1 · Migración `service_kinds_fares_safety` (Sonnet; gate sensible: dinero, RLS, input)
`supabase/migrations/2026120100…_service_kinds_fares_safety.sql` + tests pgTAP `012_…`:
- Enum `vehicle_kind` (`taxi`, `moto`); `vehicles.kind` (default `taxi`), `vehicles.ownership` (`owner` | `hired`), `vehicles.owner_name` (solo admin), `vehicles.inspection_expires_at date`. `document_type` + `inspection` (`ALTER TYPE … ADD VALUE` en migración aparte: no se puede usar en la misma transacción).
- Tabla `service_kinds` (kind, search_radius_m, pickup_free_m = 1000, max_passengers: taxi 4, moto 1) y `fare_rates` (kind × zone: base, per_km, per_min, min_fare). Semilla: taxi urbano 3 Bs/km, moto urbano 1 Bs/km; resto **placeholders a confirmar con el sindicato**. Escritura solo admin con `config_audit`, igual que `app_config`.
- Tabla `fare_zones` (polígono urbano de Santa Cruz y geocerca de Viru Viru). `private.fare_zone_for(origin, dest)`.
- RPC `quote_fare(kind, origin, dest, distance_m, duration_s) → (fare_cents, zone, min_fare_cents)`; la app la llama con la distancia de `geo route`. Así **no hay que redesplegar `geo`**. `suggest_fare` queda como está.
- `create_ride` + `p_service_kind`: zona calculada en servidor, mínimo por tipo × zona, `passenger_count ≤ max_passengers`.
- `nearby_driver_ids` / `get_nearby_requests`: filtran por `vehicles.kind = rides.service_kind` y radio por tipo; devuelven `distance_m` y `pickup_surcharge_cents`.
- `upsert_driver_location(online)`, `make_offer`, `accept_offer`: rechazan vehículo con SOAT o inspección vencidos (`documents_expired`).
- RPC `get_ride_offers(ride)` para el pasajero: oferta + conductor + vehículo + insignias **booleanas** (`soat_valid`, `ruat_registered`, `inspection_valid`, `ownership`, `kind`). Nunca nº de RUAT ni fechas.
- PIN de abordaje: `accept_offer` genera 4 dígitos en `private.ride_pins`; `get_my_ride_pin(ride)` solo pasajero; `start_ride(ride, pin)` lo valida con máx. 5 intentos.
- Contacto de confianza: `private.trusted_contacts` (1 por usuario, regex de celular +591), `set/get_my_trusted_contact`; el SOS del admin lo puede ver.
- `app_config.long_stop_s` (300).
- Guardas de cuentas anónimas (`anon_demo_guard`) en cada RPC nueva.
- Regenerar `packages/db-types` (`pnpm db:types`).
- Aplicar al remoto por MCP **con OK del CTO**; verificar por SQL.

### A2 · Base demo (Sonnet, 1 PR, único que toca `src/demo/data.ts` y componentes compartidos)
- `src/demo/`: tipos con `kind`, insignias, propietario/chofer; un conductor moto; tarifas por tipo × zona espejo de la semilla; zona por geocerca local.
- `OfferCard`: ícono auto/moto, fila de insignias (SOAT vigente · RUAT · Inspección · Propietario/Chofer).
- `RequestCard`: distancia al pasajero y chip "con recogida Bs X".
- Arreglar `BottomSheet` (`KeyboardAvoidingView` sin `behavior` en Android, handoff).

### A3 · En paralelo (3 Sonnet, worktrees, 1 PR cada uno; skill `ui-workflow`, ruta "pantalla puntual")
- **Pasajero** (`app/viaje/*`, `app/perfil.tsx`): selector Taxi/Moto en `tarifa.tsx` con tarifa y zona (Urbano / Intermunicipal / Expreso aeropuerto); moto fija 1 pasajero; **bug**: `passengers` y comentario no llegan a `requestRide`. PIN en `en-camino`. Compartir viaje (WhatsApp) en `en-camino` y `en-curso`. Contacto de confianza en perfil. SOS ofrece "Avisar a <contacto>". Alerta de parada larga en `en-curso` ("¿Todo bien?" con 60 s; sin respuesta = SOS); en demo, simulada.
- **Conductor** (`app/conductor/*`): registro con tipo Taxi/Moto, Propietario/Chofer (+ nombre del dueño si es chofer), vencimiento de inspección, fotos de RUAT, SOAT e inspección. `recoger.tsx`: pedir PIN para iniciar. `solicitud.tsx`: chip de recogida.
- **Admin** (`apps/admin`, mock): solicitudes con tipo, propietario/chofer e inspección (`DOC_KINDS` + Inspección); padrón filtrable por tipo; configuración con tarifas tipo × zona, radio por tipo y km libres de recogida; SOS muestra contacto de confianza.

### A4 · APK demo
Build release (comandos del handoff), recorrido en emulador con capturas de moto y taxi, APK a `~/Documents/taxi-24-septiembre-apk/vyro-demo-2026-12-xx.apk`. Handoff + `decisiones.md` con esta reunión y las decisiones del CTO.

## Fase B — cablear al backend real (fase 2 de `plan-pantallas.md`; cada PR con su detalle en el plan)
1. **Pasajero real:** hooks TanStack Query + RPC (`quote_fare`, `create_ride`, `get_ride_offers`, `accept_offer`, `cancel_ride`, `rate_ride`, `trigger_sos`, `get_ride_contact`, `get_my_ride_pin`) y canales privados Realtime de B-10. Historial desde `rides`.
2. **Conductor real:** `expo-image-picker` (rebuild nativo) y subida a `driver-docs`; RPC nueva `submit_driver_application` atómica (hoy son 3 inserts sueltos); `get_my_driver_application`; en línea con `upsert_driver_location` (primer plano; segundo plano con el código del spike); `get_nearby_requests`, `make_offer`, ciclo de viaje, ganancias.
3. **Admin real:** Supabase Auth (Google) en el export estático; RPC `admin_review_driver`, `admin_set_driver_status`, `admin_update_fares`, `admin_resolve_sos` con `is_admin` y auditoría (hoy no hay escritura admin); índice de `sos_events.handled_by`.
4. **Push B-11:** `expo-notifications` + FCM. Requiere que el CTO cree el proyecto Firebase (gratis) y despliegue la Edge Function. La demo funciona sin push con Realtime en primer plano.
5. **Limpieza:** borrar `src/demo/` y `apps/admin/src/mock/`; botón de prueba sin cuenta restringido; retirar spike GPS antes del release.

## Trampas
- `ALTER TYPE ADD VALUE` no se usa en la misma transacción: migración separada.
- Polígono urbano y coordenadas de Viru Viru: **no verificados**; se marcan para confirmar con el sindicato. Intermunicipal, expreso y base/minuto de motos: placeholders.
- PIN de 4 dígitos sin tope de intentos se adivina: tope obligatorio.
- Paralelo: solo A2 toca `src/demo/data.ts`, `OfferCard`, `RequestCard`, `BottomSheet`.
- Codex sin cuota hasta 2026-12-03: anotar "Codex: no verificado" en PRs previos a esa fecha.
- Repo público: nada sensible en commits.

## Gates (regla 2)
A1 y B1–B3: `/code-review` + `/ponytail-review` + `/security-review` + review Opus. UI: gate de `ui-workflow`. CI 5/5 y merge automático.

## Verificación
- A1: `supabase test db` (pgTAP nuevos: zona por punto, mínimo por tipo × zona, filtro por tipo y radio, recargo, insignias sin datos crudos, PIN con 5 intentos, documentos vencidos, anónimos rechazados); SQL de huella tras aplicar al remoto.
- A3/A4: `pnpm typecheck`, `pnpm lint`, recorrido en emulador con capturas: pasajero moto y taxi a Viru Viru (expreso), conductor registro moto con propietario/chofer, PIN, compartir, SOS con contacto, parada larga simulada.
- B: E2E pasajero + conductor en dos dispositivos (emulador + J7) contra Supabase remoto.
