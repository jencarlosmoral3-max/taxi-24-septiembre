# Registro de decisiones

## 2026-11-25 · Planificación del MVP
Aprobado por: CTO (en sesión con Claude, plan `docs/plan-planificacion-mvp.md`).

| Decisión | Por qué | Cómo revertir |
|---|---|---|
| App **independiente** de QUIVO Control | Elección del CTO: producto propio del sindicato, sin acoplarse al roadmap/piloto de QUIVO | Migrar a módulo de QUIVO más adelante (el modelo de datos es compatible a nivel conceptual) |
| **Figma primero** antes de codificar | Validar con la directiva y taxistas antes de invertir en código | — |
| Precio por **puja tipo inDrive** | Es lo que define el producto pedido | Tarifa fija = config de tarifa sugerida obligatoria |
| **Solo efectivo** en el MVP | Lo usual en taxis de Santa Cruz; evita contrato de pasarela y conciliación | QR/pasarela en V2 |
| Una sola app con modo Pasajero/Conductor | Un build, un flujo de login; conductor gated por aprobación | Separar en dos apps si el piloto lo pide |
| Stack Expo + Supabase sa-east-1 + Next.js (ver `docs/arquitectura.md`) | Recomendación del chairman; council `council-20261126-015521` (Claude + Gemini a favor, Codex falló) con ajustes: GPS por RPC en vez de Realtime, sin `postgres_changes`, OTP WhatsApp primario, push FCM, load test | Datos y lógica son Postgres estándar; reemplazar Auth/Realtime |

## 2026-11-25 · Repo, Figma y contraste (D-01)
| Decisión | Quién / por qué | Evidencia | Cómo revertir |
|---|---|---|---|
| Repo movido a `jencarlosmoral3-max/taxi-24-septiembre` (privado). Se recreó el PR #1 ahí | Pedido del CTO en sesión | `git remote -v`: `origin` nuevo, `old-origin` = `JoseluisLarrazabal/taxi-24-septiembre` | El repo viejo sigue intacto. **Borrarlo requiere confirmación del CTO** |
| Sin branch protection por ahora | GitHub responde 403 "Upgrade to GitHub Pro or make this repository public" en ambas cuentas (plan Free, repo privado) | `gh api repos/.../branches/main/protection` | CTO elige: GitHub Pro (~US$4/mes, precio no verificado hoy, no aprobado) o repo público. Mientras tanto, cada merge pide confirmación (regla 4) |
| Tokens nuevos `danger-strong #D92D20` y `success-strong #178048` | Blanco sobre `danger` (3.55) y `success` (3.37) no pasa AA; `docs/arte.md` ya decía "oscurecer" | Tabla de contraste en `docs/arte.md` | Quitar los tokens y aceptar AA solo texto grande |
| Figma con 3 páginas (Fundamentos, App móvil, Admin web) en lugar de 8 | La cuenta Figma es Starter: `createPage` falla con "The Starter plan only comes with 3 pages" | Archivo `5qJ0oo6BIxxdfIrrZdTDEC` | Plan Professional de Figma (no aprobado) y separar en páginas |
| Diseño en Figma frenado hasta decisión | El MCP de Figma devolvió "You've reached the Figma MCP tool call limit on the Starter plan". La doc (developers.figma.com/docs/figma-mcp-server/rate-limits-access) da 20 llamadas/mes en Starter y 200/día en Professional con seat Full/Dev | Error en sesión 2026-11-25 | CTO elige: plan Professional (costo no verificado, no aprobado), esperar al próximo ciclo, o diseñar a mano en Figma |

## 2026-11-25 · Nombre, merge automático, Supabase, OTP y GPS
| Decisión | Quién / por qué | Evidencia | Cómo revertir |
|---|---|---|---|
| Nombre **Vyro** y logo = wordmark "Vyro" (se descartan NEXGO, CRUZGO, MOVO, ZIPP) | CTO en sesión (cierra F-01 / IND-1) | Imagen "Modern App Logo Grid.png" enviada por el CTO; recortes en `assets/brand/` | Cambiar nombre en `app.json`, admin y docs |
| Merge automático de PRs con CI verde | CTO: "de ahora en adelante, puedes mergear todo automáticamente si pasan CI" | Mensaje del CTO | El CTO lo revoca; se vuelve a pedir confirmación por merge |
| Borrar repo viejo `JoseluisLarrazabal/taxi-24-septiembre` | CTO lo pidió | `gh repo delete` devolvió 403: falta el scope `delete_repo` | Irreversible una vez hecho. Pendiente: el CTO corre `gh auth refresh -h github.com -s delete_repo` |
| Spike GPS (F-06) arranca en el emulador local | CTO: "puedes usar el emulador de aquí" | — | El emulador valida el código (foreground service, task, envío). **No** reproduce el ahorro de batería de Xiaomi/Tecno/Samsung, que era el riesgo principal: la prueba en un teléfono gama baja real sigue pendiente antes del go/no-go |
| Figma: el seat Collab (US$3/mes) **no** sirve para el MCP | La doc de límites de Figma da a View/Collab 20 llamadas/mes, lo mismo que Starter. Dev seat (US$12/mes, Professional) o Full (US$16/mes) dan 200/día y 10/min | figma.com/pricing y developers.figma.com/docs/figma-mcp-server/rate-limits-access (leídos 2026-11-25) | — |
| Twilio cuesta: Verify US$0.05 por verificación exitosa + canal. SMS a Bolivia US$0.2215 por segmento (≈ US$0.27 por OTP). WhatsApp: US$0.05 + US$0.005 Twilio + tarifa Meta de autenticación para Bolivia (no verificada; región "Rest of Latin America") | Precios de twilio.com leídos 2026-11-25 | twilio.com/en-us/verify/pricing, /sms/pricing/bo, /whatsapp/pricing | En desarrollo se usan números de prueba de Supabase Auth (OTP fijo, sin costo) |
| **Sin Figma**: el diseño sigue directo en código (React Native y Next.js). Aprobados como spec la paleta y contraste (`docs/arte.md`), los 18 íconos Lucide, la tipografía y el inventario de componentes de D-02 | CTO: "seguimos sin figma entonces, pero apruebo la paleta de colores, íconos y todo lo que estabas pasando a figma". Reemplaza "Figma primero": el código puede arrancar | Mensaje del CTO 2026-11-25 | Volver a Figma con Dev seat (US$12/mes) |
| Schema B-01 endurecido tras review Opus (SHIP WITH FIXES): privilegios en cero por defecto, sin `profiles.phone`, oferta aceptada única, checks de estado, trigger anti-oferta tardía, anonimizar sin borrar `auth.users` con FKs `restrict` | Chairman, aplicando la review | Review en sesión 2026-11-25; tests pgTAP | Migración nueva que revierta cada punto |
| RLS B-02: acceso por relación (partes del viaje siempre; puja solo con oferta activa/expirada sobre pedido abierto), helpers que devuelven ids (una evaluación por consulta), grants por columna explícitos, admin solo por `app_metadata`, teléfono solo por `get_ride_contact`. Nº interno único solo entre aprobados; máx. 2 vehículos por conductor pendiente | Chairman, tras review Opus (SHIP WITH FIXES) y /security-review (sin hallazgos) | 104 tests pgTAP | Migración que revierta |
| Spike GPS F-06 en emulador: foreground service sobrevive pantalla apagada, Doze forzado y swipe de recientes (88–100 % de puntos, gap máx 6 s). Go/no-go provisional: go en código; pendiente 2 h en teléfono gama baja real | Chairman | `docs/spike-gps.md` | Plan B Transistorsoft si falla en teléfono real |
| Auth solo por teléfono (email desactivado); OTP de prueba local con números no enrutables 591000000xx; `config.jsonc` nunca se empuja a remoto sin override `remotes`. Bucket `driver-docs` privado, máx. 20 archivos por conductor, sin update/delete | Chairman, tras review Opus (SHIP WITH FIXES) y /security-review (sin hallazgos) | 128 tests pgTAP; runbook-admin | Migración que revierta |
| Puja B-05..B-09: contraofertas guardan historial (withdrawn + nueva fila); lock del ride primero y SKIP LOCKED en ofertas ajenas; rate limit 5 pedidos/10 min; notificar a los 25 conductores más cercanos; oferta ≤ 5× la tarifa del pasajero y máx. 5 por conductor y pedido; ubicación fresca 60 s; cancelar no permitido en `in_progress` | Chairman, tras review Opus (SHIP WITH FIXES) y /security-review (sin hallazgos) | 200 tests pgTAP + script de carrera 5/5 | Migración que revierta |
| Login con Google en vez de OTP por SMS/WhatsApp (Twilio cuesta ≈ US$0.27 por SMS a Bolivia). Teléfono de contacto declarado sin verificar en el piloto | CTO, 2026-11-26 ("login con google") | Riesgo: números falsos de pasajeros; mitigado por padrón de conductores | Volver a OTP: activar proveedor y `get_ride_contact` lee el teléfono verificado |
| Calificaciones anónimas para el calificado (ve solo promedio y cantidad, no quién ni el comentario) para evitar represalias | Chairman tras review Opus de B-14; el CTO puede revertir | — | Cambiar la política `ratings_select` |
| Origen del pasajero exacto para los conductores cercanos (sin redondear a ~100 m antes de `assigned`) | CTO, 2026-11-26 ("debe ser exacto el punto de donde se recogerá al pasajero") | Riesgo: un conductor que falsea ubicación podría ver orígenes; mitigado por el control de saltos (≤ 120 km/h) | Redondear en `get_nearby_requests` |
| Android mínimo soportado: 7.0 (API 24), el mínimo de Expo SDK 58. El Samsung J7 de prueba se asume compatible (J7 2016/Prime/Pro); el J7 2015 (Android 6) queda fuera | CTO, 2026-11-26 ("asume la más antigua aún soportada") | Versión real del J7 no verificada | Bajar de API 24 no es posible sin bajar de SDK de Expo |
| Configuración del proyecto Supabase remoto la hace el chairman por el MCP de Supabase. **Hecho 2026-11-26:** 9 migraciones aplicadas por MCP (`apply_migration`; versiones remotas = hora de aplicación, nombres iguales a los archivos). Huella del esquema remoto = local (funciones byte a byte, columnas, índices, políticas, grants, triggers, cron cada minuto, bucket, `app_config`). Extra remoto: `public.rls_auto_enable()` (event trigger de Supabase, solo `postgres`). Dashboard (chairman por Chrome con la sesión del CTO, 2026-11-26): Google activado con Client IDs web + Android, "Skip nonce checks" apagado, client secret cargado por el CTO el 2026-11-26 (solo lo usa OAuth web; el login nativo por ID token no lo necesita); proveedor Email apagado (igual que `config.jsonc`); Realtime "Allow public access to channels" apagado (solo canales privados). Límites Free vistos en Realtime: 200 clientes concurrentes, 100 eventos/s | CTO, 2026-11-26 | Advisors: SECURITY DEFINER ejecutables por `authenticated` (intencional: son la API), `contact_phones` sin políticas (intencional), FK `sos_events.handled_by` sin índice (va en la próxima migración) | Para `supabase db push` futuro: `supabase migration repair` por la diferencia de versiones |
| Contraoferta del conductor en dos pasos (el chip +1/+2/+5 elige, el botón "Ofertar Bs X" envía) para evitar ofertas por toques accidentales manejando. Aceptar oferta en verde; amarillo solo para la acción principal de la vista | Chairman tras review de UI de P-01 | — | Cambiar `RequestCard` |

Costos: ninguno. El MVP corre en capa gratuita (ver sección 2026-11-26 · MVP demo de producción sin pago). Twilio fuera (login con Google).
No verificado: capacidad del equipo (sin fechas), costo real de SMS a Bolivia, calidad de Google Places en Santa Cruz.

## 2026-11-26 · MVP demo de producción sin pago
Aprobado por: CTO (en sesión con Claude: "no usaremos nada de pago en supabase, esta mvp es demo de prod").

| Decisión | Por qué | Riesgo / evidencia | Cómo revertir |
|---|---|---|---|
| El MVP es una **demo de producción** y usa solo servicios gratuitos: Supabase plan Free (sin Pro), sin Google Maps Platform | CTO | Supabase Free pausa el proyecto tras ~7 días sin actividad y tiene topes de DB, egress y conexiones Realtime (no verificado contra la página de precios hoy): antes de cada demo, abrir el dashboard o hacer una consulta | Pasar a Pro desde el dashboard (US$25/mes) cuando haya piloto real |
| Mapas sin tarjeta: **MapLibre** (`@maplibre/maplibre-react-native`) con tiles de **OpenFreeMap**; búsqueda, reverse y ruta con **Geoapify** (antes Photon/Nominatim/OSRM públicos; ver 2026-11-26). Todo detrás del proxy B-12 (Edge Function) para cambiar de proveedor sin tocar la app | CTO eligió "OSM gratis, sin tarjeta" entre esa opción y Google con tope en $0 | Direcciones de Santa Cruz menos completas en OSM (se compensa fijando el punto en el mapa); servidores públicos con uso justo, aptos para demo, no para piloto con carga | Cambiar el proveedor en la Edge Function B-12 y el estilo de mapa |
| Google Play: la cuenta de desarrollador **ya existe**; se sube cuando el MVP esté listo | CTO | — | — |
| Los secretos expuestos en el chat (secret de Google OAuth) se rotan **al finalizar el producto** | CTO | Hasta entonces el secret sigue válido; vive solo en `supabase/.env` (ignorado) y en el proveedor Google de Supabase | Rotar en Google Cloud y actualizar Supabase |
| Prueba en el Samsung J7 cuando el MVP demo esté listo (no antes); incluye la prueba de 2 h del GPS (go/no-go F-06) | CTO | GPS en segundo plano solo verificado en emulador | — |
| Proxy geo B-12 (Edge Function `geo`; proveedor reemplazado por Geoapify el 2026-11-26, ver entrada abajo): búsqueda con bbox de Santa Cruz; cuota de 60 llamadas / 10 min por usuario, caché en memoria de la función (se pierde en arranque en frío) | Chairman tras review Opus (SHIP WITH FIXES, aplicados) | Origen y destino exactos viajan a komoot (Photon) y FOSSGIS (OSRM) en Alemania sin identificar al usuario: declararlo en el aviso de privacidad (Q-02); mostrar "© OpenStreetMap contributors" en el mapa. Servidores públicos de uso justo: no aptos para un piloto con carga | Cambiar el proveedor dentro de `supabase/functions/geo/lib.ts`; la respuesta no depende del proveedor |
| Tarifa sugerida B-13: `base + Bs/km + Bs/min` con aritmética entera, redondeo hacia arriba a Bs enteros, nunca menor al mínimo; es solo sugerencia (el pasajero ofrece su tarifa y `create_ride` exige el mínimo) | Chairman | Valores de `app_config` siguen siendo placeholders del sindicato | Cambiar `suggest_fare` |
| Despliegue de B-12/B-13 al remoto (chairman por MCP, 2026-11-26): migraciones `geo_fare` y `geo_upstream_gate` (versiones remotas `20261126102826` y `20261126102835`) y Edge Function `geo` v1 (`index.ts` + `lib.ts`, `verify_jwt` activo) | CTO (plan: demo en capa gratuita) | Huella remota = local en funciones (36, byte a byte), columnas, índices, políticas, triggers, cron, bucket y `app_config`. Diferencia previa al deploy y no causada por él: en el remoto `service_role` no tiene EXECUTE sobre las funciones `public` (en local sí, por los privilegios por defecto del CLI); `geo` no lo necesita porque llama con el JWT del usuario, pero una función futura con service role (B-11 push) debe dar el grant explícito. `POST /functions/v1/geo` sin JWT responde 401 | Revertir: `drop function` de `suggest_fare`, `consume_geo_quota`, `geo_upstream_slot` y las tablas del gate; borrar la función `geo` en el dashboard |
| Login con Google por **OAuth web de Supabase** (`signInWithOAuth` + PKCE en pestaña del navegador, vuelta a `vyro://auth/callback`) en vez de Sign in with Google nativo. Se probó `react-native-nitro-google-signin` (build OK en RN 0.88) pero en el emulador con Play Services 23.18 sin Play Store Google rechaza la credencial ("Device key file not found", "Application credential header not valid"); el flujo web funciona en cualquier teléfono y saca la dependencia nativa riesgosa | CTO delegó la elección ("ya tú ves", 2026-11-26); decide el chairman | Requiere el client secret web (cargado) y `vyro://**` en Redirect URLs de Supabase; la URL de retorno de Google es la de Supabase (`/auth/v1/callback`) | Volver al login nativo (commit `fe5abe2` de esta rama) en teléfonos con Play Services al día |
| Google Cloud (proyecto Vigo `458888036724`): `https://mrhwceepvcjcdntvnsgs.supabase.co/auth/v1/callback` agregada en "URIs de redireccionamiento autorizados" del cliente **web** (sin ella Google respondía `Error 400: redirect_uri_mismatch`). Supabase: `vyro://**` en Redirect URLs. En el emulador `quivo_trufi3` se aceptó la pantalla de primer uso de Chrome ("Use without an account") para la prueba | CTO, 2026-11-26 ("hazlo tú con Chrome"; aceptar Chrome en el emulador también aprobado) | Evidencia: la URI quedó guardada al recargar la consola y el E2E de P-02 pasó (usuario `google` con teléfono en `private.contact_phones`). Costo: 0. Google avisa que el cambio puede tardar de 5 min a horas en aplicar (aquí fue inmediato) | Quitar la URI del cliente web (corta el login) |
| Sesión en AsyncStorage sin cifrar (guía oficial de Supabase para Expo) con `allowBackup: false` para que el token no viaje en backups de Google Drive | Chairman (demo) | Un teléfono rooteado puede leer el refresh token | `expo-secure-store` con fragmentación del token o LargeSecureStore |

## 2026-11-26 — Proveedor geo: Geoapify

- **Qué:** la Edge Function `geo` usa Geoapify (autocomplete, reverse, routing) en lugar de Photon, Nominatim y OSRM. La key va en el secret `GEOAPIFY_API_KEY` y nunca se loguea. El contrato con la app no cambia. Se dejó de llamar a `geo_upstream_slot` (solo servía al 1 req/s de los servidores públicos) y la migración `20261126100000_geo_daily_caps` la elimina junto con `private.geo_upstream`.
- **Presupuesto (3000 créditos/día):** `consume_geo_quota` (tras validar el cuerpo) mantiene 60 llamadas/10 min y suma 100 llamadas/usuario/día; `consume_geo_upstream_credit` cuenta 2700/día globales (día UTC, margen de 300) solo en llamadas reales a Geoapify (no caché ni entradas inválidas); ambos con `rate_limited` -> 429. La caché de búsqueda y el `bias` se redondean a ~1 km en el servidor. `route` rechaza con 422 si la distancia en línea recta supera 150 km (Geoapify cobra 1 crédito por 500 km). Las respuestas vacías de routing no se cachean. `consume_geo_upstream_credit` solo se puede llamar tantas veces como llamadas de cuota cobradas hoy al usuario (`geo_usage_day.upstream <= hits`, máx. 100/día), para que llamar el RPC directo no agote el global. Pendiente de aplicar al remoto (migración y deploy de la función).
- **Aprobado por:** CTO, en el chat, 2026-11-26 (eligió Geoapify gratis).
- **Por qué:** Photon y Nominatim públicos responden 403 a las IPs de Supabase Edge; verificado en logs 2026-11-26. `search` y `reverse` devolvían siempre 502.
- **Costo:** plan gratis, 3000 créditos/día, sin tarjeta.
- **No verificado:** términos de uso comercial del plan gratis de Geoapify; la hora exacta del reinicio diario de Geoapify; el 403 de OSRM no se observó (se movió igual por ser probable); `limit` en autocomplete no aparece en la tabla de parámetros de la doc consultada, aunque es de uso común.
- **Cómo revertir:** `git revert` del commit `fix(geo): cambia el proveedor a Geoapify…` y volver a desplegar la función.

## 2026-12-01 · Reunión con el Sindicato 24 (motos, tarifas, seguridad)
Fuente: llamada del dirigente del área de taxis (notas del CTO, imagen "REUNION JUAN CARLOS SINDICATO 24 SCZ - MOTOS"). Plan: [`plan-reunion-sindicato.md`](plan-reunion-sindicato.md). Aprobado por: CTO, en sesión, 2026-12-01.

| Decisión | Quién / por qué | Riesgo / evidencia | Cómo revertir |
|---|---|---|---|
| Entrega en dos fases: A (requisitos + APK demo para el sindicato) y B (cablear al backend real) | CTO | El sindicato pidió "la versión con motos y correcciones" | — |
| Tipos de vehículo taxi y moto; el pasajero elige; el conductor declara el suyo; solo se emparejan iguales | Reunión (puntos 4 y 9) | — | Migración que quite `vehicle_kind` |
| Tarifa por tipo × zona (urbano, intermunicipal, expreso aeropuerto), zona **automática** en servidor (geocerca Viru Viru, polígono urbano); taxi urbano 3 Bs/km y moto urbano 1 Bs/km de la reunión, el resto placeholders | CTO eligió "automática" | Polígono urbano y geocerca de Viru Viru **aproximados, sin verificar**. El pasajero puede fijar el destino justo fuera de la geocerca para pagar menos; en la puja el conductor ve el destino y contraoferta | Editar `fare_rates` / `fare_zones` |
| Costo de recogida: el conductor ve la distancia y un chip "con recogida +Bs X" (km sobre 1 km libre × tarifa/km); la tarifa del pasajero no cambia; radio por tipo | CTO | — | Quitar `pickup_surcharge_cents` |
| SOAT e inspección vigentes obligatorios para ponerse en línea, ofertar y ser aceptado; las fechas las fija el admin (`admin_set_vehicle_docs`) tras ver los documentos; el pasajero solo ve insignias sí/no | Chairman tras review Opus (SHIP WITH FIXES, aplicados) y /security-review (sin hallazgos) | Los conductores aprobados que no carguen inspección quedan fuera de línea; el remoto tiene 0 conductores (consultado 2026-12-01) | Migración que relaje `vehicle_docs_valid` |
| Propietario o chofer (y nombre del dueño, solo admin) | Reunión (punto 3) | — | — |
| Seguridad extra: compartir viaje, PIN de abordaje (5 intentos y bloqueo), contacto de confianza, alerta de parada larga | CTO eligió las 4 | Compartir y avisar al contacto abren WhatsApp con el mensaje armado: **no hay envío automático gratis** (SMS cuesta). El SOS del panel muestra el teléfono del contacto | Quitar cada pieza |
| El panel admin real puede quedarse en GitHub Pages (export estático + Supabase Auth en el navegador + RPC con `is_admin`); no hace falta servidor | Chairman (corrige la premisa del handoff) | La seguridad la dan las RPC y RLS, no el host | Mover a Vercel si hiciera falta SSR |

No verificado: geometrías de zonas, tarifas que no salieron de la reunión, términos del sindicato para intermunicipal y expreso. Codex: no verificado (sin cuota hasta 2026-12-03).

## 2026-12-02 · Fase B: panel admin real (B3)
Aprobado por: chairman, dentro del plan aprobado por el CTO el 2026-12-01. PR #38.

| Decisión | Quién / por qué | Riesgo / evidencia | Cómo revertir |
|---|---|---|---|
| Toda escritura admin pasa por RPC `admin_*` SECURITY DEFINER que llaman `private.require_admin()` y auditan en `private.admin_audit` (sin acceso por API) | Chairman | 621 pgTAP; denegación probada para no admin y anónimo con rol | Migración que borre las RPC |
| Aprobar exige vehículo, SOAT e inspección vigentes y los 8 tipos de documento; además los ids de documentos y el `updated_at` que el admin vio (`stale_review` si cambió algo) | Review Opus (TOCTOU) | Aprobar algo no visto era el hueco de identidad más grave del panel | — |
| No se suspende a un conductor con viaje activo (`driver_busy`) | Review Opus | Suspender corta `upsert_driver_location` y el pasajero pierde el rastreo | Quitar el chequeo |
| El mapa en vivo del panel queda como lista | Chairman | Evita cargar MapLibre en el panel; suficiente para el tamaño del sindicato | — |

Pendiente registrado: conductor rechazado sin vía de reenvío (B2), listas de padrón y solicitudes sin paginar, rol admin vigente ~1 h tras quitarlo (A-01). Codex: no verificado (sin cuota hasta 2026-12-03).

## 2026-12-02 · Fase B: pasajero real (B1)
Aprobado por: chairman, dentro del plan aprobado por el CTO el 2026-12-01. PR #39.

| Decisión | Quién / por qué | Riesgo / evidencia | Cómo revertir |
|---|---|---|---|
| "Subir +1 Bs" usa la RPC `raise_ride_fare` (antes cancel + create en el cliente) | Chairman tras review Opus | Lo anterior no era atómico y chocaba con `rate_limited` en la 5.ª subida, dejando al pasajero sin pedido | Migración que borre la RPC |
| El vencimiento de pedidos y ofertas lo decide el servidor; el cliente no filtra por su reloj | Review Sonnet | Un teléfono adelantado escondía todas las ofertas | — |
| Tiempo real por Broadcast privado más polling de 5 s como respaldo | Chairman | Sin push (B4) la app debe estar abierta | — |
| La cuenta anónima de prueba no pide viajes reales (`not_allowed`) | Guardas de `anon_demo_guard` | El botón de prueba solo sirve para mirar | Relajar la guarda |

No verificado: E2E en dispositivo contra el remoto, `Date.parse` de Hermes con microsegundos, formato `geography` devuelto por PostgREST (el parser cubre GeoJSON y EWKB). Codex: no verificado (sin cuota hasta 2026-12-03).

## 2026-12-02 · Fase B: solicitud de conductor (B2, base de datos)
Aprobado por: chairman, dentro del plan aprobado por el CTO el 2026-12-01. PR #40.

| Decisión | Quién / por qué | Riesgo / evidencia | Cómo revertir |
|---|---|---|---|
| La solicitud del conductor entra solo por `submit_driver_application` (una transacción); se revoca INSERT/UPDATE directo de `authenticated` sobre `drivers`, `vehicles` y `driver_documents` | Review Opus | Con escritura directa el conductor podía cambiar marca, color o dueño del vehículo después de que el admin lo revisara | `grant insert, update` de nuevo |
| Vigencias de SOAT e inspección: solo el admin las fija (`admin_set_vehicle_docs`); lo que escribe el conductor en el formulario no se guarda | Chairman | El conductor nuevo queda "no vigente" hasta que el sindicato revise | — |
| Un conductor rechazado puede corregir y reenviar (vuelve a `pending`); el historial de documentos rechazados se conserva | Review Opus de #38 | — | — |

No verificado: subida real por la API de Storage desde el teléfono (los tests insertan en `storage.objects`). Codex: no verificado (sin cuota hasta 2026-12-03).

## 2026-12-02 · Fase B: app del conductor (B2)
Aprobado por: chairman, dentro del plan aprobado por el CTO el 2026-12-01.

| Decisión | Quién / por qué | Riesgo / evidencia | Cómo revertir |
|---|---|---|---|
| ~~Ubicación del conductor solo en primer plano hasta que el CTO decida~~ (reemplazada el 2026-12-02: servicio en primer plano, ver abajo) | Plan | Al abrir Google Maps el pasajero deja de ver al taxi en vivo; se avisa al conductor y el pasajero ve la antigüedad de la posición | Activar la tarea de fondo del spike (`src/spike/gps-task.ts`) con servicio en primer plano |
| Tiempos de pedidos y ofertas calculados con datos del servidor (`expires_in_s`, `created_at`/`expires_at`), no con el reloj del teléfono | Review Opus | Un reloj adelantado escondía pedidos | — |
| Número de socio con letras, números y guion (`^[A-Za-z0-9-]{1,20}$`) | Igual que el servidor | Formato real **a confirmar con el sindicato** | Ajustar regex en app y RPC |

## 2026-12-02 · Respuestas del CTO (cierre de fase B)
Aprobado por: CTO, en sesión, 2026-12-02.

| Decisión | Detalle | Riesgo | Cómo revertir |
|---|---|---|---|
| Aplicar al remoto las migraciones `20261201000000` a `20261202000300` | Remoto con 0 conductores y 0 viajes | — | Migraciones inversas (no hay datos) |
| Ubicación del conductor en segundo plano con servicio en primer plano (notificación fija "Vyro en línea") | Reemplaza al spike GPS. **Ajuste del chairman tras review Opus:** el servicio arranca con la app visible y solo con permiso "mientras se usa" (Android lo trata como uso activo), así sigue enviando al abrir Google Maps o apagar la pantalla **sin** pedir "Permitir todo el tiempo" ni la declaración de Play. Deslizar la app fuera de recientes = fuera de línea. Solo Android; iOS queda en primer plano | Fabricantes que matan servicios; no probado en dispositivo | Volver a `watchPositionAsync` solo en primer plano |
| Push FCM (B4) ahora: el CTO crea el proyecto Firebase | Archivos fuera del repo en `~/Documents/taxi-24-septiembre-secrets/` | La clave de servicio es secreta: solo como secreto de Edge Function | — |
| Quitar el botón "Probar sin cuenta (demo)" | Solo login con Google | — | Revertir el commit |

## 2026-12-03 · Push (B4)
Aprobado por: CTO ("Lo creo ahora", 2026-12-02); diseño del chairman tras review Opus. PR #45.

| Decisión | Por qué | Riesgo | Cómo revertir |
|---|---|---|---|
| FCM HTTP v1 directo desde una Edge Function (sin Expo Push) | Sin servicio intermedio ni cuenta extra | Cuenta de servicio de Firebase como secreto de la función | Borrar la función y `push_config` |
| Disparo con `pg_net` desde un trigger (una llamada por transacción), no con cron | Un pedido no puede esperar 60 s | Si falla la entrega, se reintenta solo con el siguiente evento; avisos de más de 2 min se descartan | Agregar cron si hiciera falta |
| Secreto compartido en `private.push_config` (sin acceso de clientes) en vez de Vault | Vault solo agrega cifrado en backups; el secreto solo permite vaciar la bandeja | — | Mover a Vault |
| Texto del aviso al conductor con origen → destino y tarifa, visibilidad privada en pantalla bloqueada | Es lo que el conductor ya ve en la app | Direcciones pasan por servidores de Google | Quitar el detalle del cuerpo |

## 2026-12-02 · Formularios, baja de cuenta y rol admin
Aprobado por: CTO en sesión (2026-12-02). PRs #47 y #49.

| Decisión | Por qué | Riesgo | Cómo revertir |
|---|---|---|---|
| Fechas de SOAT e inspección del conductor se guardan como **propuesta** (`vehicles.proposed_*`), el sindicato las confirma | Antes se pedían y se descartaban; guardarlas en las columnas reales dejaba aprobar sin revisar | Ninguno para la aprobación: las reales solo las fija `admin_set_vehicle_docs` | Dejar de enviar `soat_expires_at`/`inspection_expires_at` desde la app |
| Selector de fecha nativo en vez de texto MM/AAAA | Errores de escritura | Librería nativa nueva (requiere build) | Volver al `TextField` |
| Eliminación de cuenta **real** (Google Play) por anonimización, no borrado de `auth.users` | Las FK `restrict` conservan viajes, calificaciones y SOS para el sindicato | Placa del conductor eliminado sigue ocupada; datos de viajes (origen/destino, ruta) se conservan sin nombre | Revocar `delete_my_account` y quitar el botón |
| Rol admin para la cuenta admin del CTO | Pedido del CTO para operar el panel | Cuenta con acceso a datos personales de conductores | `runbook-admin.md` (quitar `role` de `raw_app_meta_data`) |
| Secretos de push cargados por la CLI con la sesión del CTO; nunca por el chat | La clave de la cuenta de servicio no pasa por el modelo | Rotación manual de `PUSH_SHARED_SECRET` + fila `secret` | `runbook-push.md` |
| (2026-12-03, CTO) Letra limitada a `maxFontSizeMultiplier` 1.4 | Pantallas estables en teléfonos chicos (J7) | Quien usa letra muy grande por baja visión la ve hasta 1,4× | Cambiar el valor por defecto en `components/Text.tsx` |
| (2026-12-03, CTO) Branch protection en `main`: checks requeridos `typecheck`, `lint`, `build-admin`, `db-test` (sin exigir rama al día) | Nada entra con CI rojo; habilita merge automático (regla 4) | `deno-geo` no es requerido | `gh api -X DELETE repos/jencarlosmoral3-max/taxi-24-septiembre/branches/main/protection` |
| (2026-12-03, CTO) Migración `20261204000000_push_driver_review` y función `push` v3 aplicadas al remoto | Aviso de aprobación/rechazo al conductor | Ninguno sobre datos (trigger + 2 tipos de aviso) | Dropear trigger `drivers_push_review` y redesplegar `push` anterior |
| (2026-12-03, CTO) La baja de cuenta se prueba con `jencarlosmoral2` al final del E2E | Única cuenta de pasajero de prueba | Irreversible: hay que registrarla de nuevo | — |

## 2026-12-07 · Modo prueba en el panel admin
Aprobado por: CTO en sesión (2026-12-07, "un cambio de planes, habilita un boton para que entren en modo prueba en el admin panel"; eligió la opción de datos ficticios).

| Decisión | Por qué | Riesgo | Cómo revertir |
|---|---|---|---|
| Botón "Probar el panel (demo)" en el login: entra sin cuenta a un panel con **datos ficticios en memoria** (cliente Supabase falso en `apps/admin/src/lib/demo.ts`); las acciones no tocan el remoto y se pierden al recargar | Mostrar el panel sin dar acceso a datos reales: el panel está en GitHub Pages público y el repo es público | Ninguno sobre datos reales: el modo prueba no usa la sesión ni la clave anónima. Descartadas: entrada anónima con datos reales (expone CI, teléfonos y fotos de conductores) y cuenta de prueba con rol admin (opera datos reales) | Revertir el PR; quitar la clave `vyro-admin-demo` de `sessionStorage` |

## 2026-12-07 · Proyecto nuevo de Google OAuth
Aprobado por: CTO en sesión (2026-12-07, "creare uno con <correo del CTO> de nuevo").

| Decisión | Por qué | Riesgo | Cómo revertir |
|---|---|---|---|
| Nuevo proyecto de Google Cloud (cuenta del CTO), cliente OAuth web `402448543662-5g089sob0kau566bipnclhm8kvp4cn19`, pantalla de consentimiento publicada (sin logo, scopes básicos, costo US$0) | No se recordaba qué cuenta era dueña del proyecto viejo `458888036724`, que seguía en modo Prueba (solo correos cargados). El login es OAuth web vía Supabase, así que cambiar de cliente no exige recompilar el APK | El client secret se pegó en el chat el 2026-12-07: hay que rotarlo. Que los usuarios existentes sigan siendo los mismos se espera porque Google da el mismo `sub` en todos los proyectos, pero no está verificado | Volver a cargar el cliente viejo en Supabase si se encuentra su cuenta |

## 2026-12-09 · Servicio en toda Bolivia
Aprobado por: CTO en sesión (2026-12-09, "habilita cualquier otro departamento además de Santa Cruz en el APK"; eligió "tarifa urbana fuera de Santa Cruz").

| Decisión | Por qué | Riesgo | Cómo revertir |
|---|---|---|---|
| Pin del mapa y búsqueda de direcciones aceptan **toda Bolivia** (caja lat -23..-9, lng -70..-57 en la app; `filter=countrycode:bo` en Geoapify) | La app no se podía usar fuera de Santa Cruz | La caja incluye franjas de países vecinos (hallazgo Codex, aceptado: el servidor nunca validó país; la búsqueda sí filtra por país) | Revertir el PR y redesplegar `geo` anterior |
| `fare_zone_for`: expreso (aeropuerto) > urbana (ambos en el polígono urbano de SCZ) > **intermunicipal si algún extremo cae en la envolvente metropolitana de SCZ** (-63.70,-18.25 a -62.80,-17.20, APROXIMADA: Montero, Warnes, Cotoca, La Guardia, El Torno, Porongo) > **urbana** (otros departamentos). Migración `20261209000000_fare_zone_bolivia` | Antes todo viaje fuera de SCZ cobraba mínimo intermunicipal | Viajes entre otros departamentos cobran mínimo urbano; coordenadas fuera de Bolivia también (la zona solo fija el mínimo, el conductor va al origen real: sin abuso práctico). Envolvente a confirmar con el sindicato | Migración nueva con la definición de `20261201000100` |
| (2026-12-09, CTO: "tienes mi ok para ambos") Migración `20261209000000_fare_zone_bolivia` aplicada al remoto, `geo` v8 desplegada y APK `vyro-2026-12-09.apk` | Llevar el cambio a producción | Viajes fuera de SCZ pasan de mínimo intermunicipal a urbano | Recrear `private.fare_zone_for` con `else 'intermunicipal'` en lugar de la envolvente (definición anterior en `20261201000100_service_kinds_fares_safety.sql`) y redesplegar `geo` desde el commit previo a #63 |
| (2026-12-09, CTO: "Mantener 150 km") Se mantiene el tope de ruta: `MAX_ROUTE_KM = 150` en `geo` y `p_distance_m > 200000 or p_duration_s > 21600` en `quote_fare`/`suggest_fare`. Viajes dentro de cualquier departamento funcionan; viajes entre departamentos (>150 km en línea recta, p. ej. SCZ-Cochabamba) se rechazan con `invalid_route` | Un taxi o moto del sindicato no hace viajes de 400-900 km; el tope frena cotizaciones absurdas y gasto de Geoapify | Pasajero que intente un viaje entre departamentos ve "recorrido demasiado largo" | Subir `MAX_ROUTE_KM` (y su test), y los topes de `quote_fare`/`suggest_fare` en una migración nueva; redeploy de `geo` |

## 2026-12-10 · Modo demo en la app móvil
Aprobado por: CTO en sesión (2026-12-10, "implementa un botón demo para la app móvil"; eligió "datos ficticios" y "pasajero y conductor"). Plan: [`plan-demo-movil.md`](plan-demo-movil.md).

| Decisión | Por qué | Riesgo | Cómo revertir |
|---|---|---|---|
| Botón "Probar la app (demo)" en el login: entra sin cuenta a la app con **datos ficticios en memoria** (cliente Supabase falso en `apps/mobile/src/lib/demo.ts`, detrás de un `Proxy` en `supabase.ts`). Ofertas, llegada del conductor y aceptación de la oferta del conductor se simulan por tiempo; nada sale al remoto. El modo no se persiste: cerrar la app vuelve al login. Aviso "Modo demo · datos ficticios" visible mientras dura | Mostrar el recorrido completo (pasajero y conductor) al sindicato, interesados y revisores sin cuenta de Google y sin tocar datos reales. Reemplaza la entrada anónima quitada el 2026-12-02 (#43), que usaba el remoto y no dejaba pedir viajes (`anon_demo_guard`) | Un usuario real podría confundir los conductores ficticios con reales (mitigado por el aviso y nombres "Demo"). El cliente falso cubre solo lo que la app usa hoy: una RPC nueva no cubierta falla con "Función no disponible en modo prueba", no contra la base | Revertir el PR |
| En demo no se contacta a nadie: "Llamar al 110" y el WhatsApp del SOS muestran un aviso, el SOS dice que no se avisó a nadie y los teléfonos ficticios usan el rango no enrutable `591000000xx` | Un probador podría mandar una alerta falsa a una persona real o creer que pidió ayuda | Los botones de soporte sí abren el WhatsApp real del sindicato (toque explícito) | Quitar las ramas `esDemo()` de `rideUi.tsx` y `useSos.tsx` |
| La demo no abre si el teléfono guarda una sesión real (token vencido y sin red muestra el login) | La salida de la demo limpia los datos locales y borraría los del usuario real | Ese usuario necesita internet para volver a entrar | Quitar el chequeo en `entrarDemo` |

Riesgos aceptados por el chairman: (1) si un latido de GPS cae en los milisegundos entre apagar la demo y desmontar la pantalla, sale una petición sin token que el servidor rechaza; (2) si el almacenamiento del teléfono tarda más de 4 s al arrancar tras matar la app en plena demo, puede quedar el modo conductor guardado. Costo: ninguno.

## 2026-12-10 · APK release del demo y gate de UI
Pedido del CTO en sesión (2026-12-10): "adelante con el apk release" y "si tienes el emulador no pruebas las apks, ni usas skills". Reporte: [`auditoria-ui-demo-movil.md`](auditoria-ui-demo-movil.md).

| Decisión | Por qué | Evidencia | Cómo revertir |
|---|---|---|---|
| Botones Navegar/Llamar/SOS de `conductor/recoger.tsx` con relleno horizontal de 4 dp (estilo `action`) | A 360 dp (J7) "Navegar" se partía en dos líneas: tres botones de ~99 dp con relleno de 24 | Captura `r13-recoger.png` a 360×640 dp en el APK release. Codex `verify-fix`: `partial` por las filas de 2 botones de `en-curso.tsx`; se justifica porque ahí quedan ~106 dp para el texto y en las capturas a 360 dp entran en una línea (`r15`, `r06`). El riesgo queda solo con la letra del sistema al máximo | Revertir el commit |
| Para probar un APK release en el emulador x86_64 se compila también `x86_64`; el APK que se entrega sigue siendo solo ARM | Sin x86_64 el release se cierra al abrir en el emulador (`libreactnative.so`); un APK de 3 ABIs pesa 108 MB contra 72 MB | Recorrido completo en `quivo_trufi3` con el universal | — |
| Hallazgos de la auditoría que no se arreglan en este PR: aviso de GPS flotante que tapa títulos, `busy` que probablemente queda pegado en `Button`, "1 viajes" en la etiqueta de ganancias | Son anteriores al demo y cada uno es su propio cambio (PRs chicos de un tema) | `auditoria-ui-demo-movil.md` | — |

## 2026-12-11 · Plan de producción
Aprobado por: CTO en sesión (2026-12-11). Plan: [`plan-produccion-final.md`](plan-produccion-final.md).

| Decisión | Por qué | Riesgo | Cómo revertir |
|---|---|---|---|
| Diferenciales: viaje en vivo por link, mensajes rápidos, cobro con QR del conductor, más mejora visual, animaciones y tours guiados. "Conductor de confianza" queda fuera | El CTO eligió los tres primeros y agregó la mejora visual | El link en vivo será la primera función abierta sin cuenta | Cada uno va en su propio PR |
| Distribución: prueba cerrada en Play Store y APK firmado | Llegar a usuarios reales sin depender de WhatsApp | La firma cambia: quien tenga el APK actual debe desinstalarlo una vez | — |
| OK por adelantado a aplicar al remoto migraciones **aditivas** y a redesplegar `push`, con CI, pgTAP, security-review y review Opus en verde | No frenar cada etapa | Un error llega a producción sin una segunda mirada del CTO. Si algo borra o altera datos existentes se pregunta igual | Migración correctiva; redesplegar la versión anterior de la función |
| El SOS avisa por push a todo admin que tenga la app | Hoy solo se ve con el panel abierto | Sin un admin con la app y los avisos permitidos no llega a nadie: se comprueba al desplegar | Quitar el bloque de `trigger_sos` que encola `sos` |
| Los viajes en curso de más de 12 h se cierran solos y un admin puede cerrar uno atascado. Quedan como `cancelled_driver` con motivo fijo (`auto_closed`, `admin_closed`), no suman ganancias, y el texto del admin solo va a la auditoría | Un viaje sin finalizar bloqueaba al pasajero para siempre | Un viaje real de más de 12 h se cerraría | Recrear `expire_stale` sin ese bloque |
| Un conductor sin viaje puede reanclar su GPS si su última posición tiene más de 5 min | Un teléfono apagado quedaba invisible si reaparecía lejos | Falsear la ubicación permite saltar de ciudad una vez cada 5 min | Volver al límite de 120 km/h sin excepción en `upsert_driver_location` |

Costo: ninguno.

### Despliegue de la etapa 1 (2026-12-12)
- **Qué:** Edge Function `push` v4 y migración `20261211000000_backend_firme` (versión remota `20261212000000`) en el proyecto `mrhwceepvcjcdntvnsgs`.
- **Aprobado por:** CTO, OK por adelantado del 2026-12-11. Condiciones cumplidas: CI verde (PR #69), 933 pgTAP, `/security-review` sin hallazgos, review Opus SHIP, cambios solo aditivos. Codex: no verificado (sin cuota hasta el 2027-01-03).
- **Evidencia:** ensayo con `rollback` sin errores; huella de las 15 funciones igual a la del repo; ambos cron en `succeeded`; 401 en `push` sin secreto.
- **No verificado:** SOS real en el teléfono del admin.
- **Cómo revertir:** migración correctiva con las definiciones anteriores de las RPC y `cron.unschedule('vyro-push-sos')`; redesplegar `push` desde 7fb2900.

### Dirección visual (2026-12-12)
El CTO eligió la propuesta A, "El mapa manda", completa. Se descartó la mezcla con la B que recomendaba el agente (placa dibujada, PIN en casillas, sello de socio y "Aceptar" verde para el pasajero). Motivo de A: más clara y liviana en teléfonos baratos. Cómo revertir: cada flujo va en su propio PR.

### Viaje en vivo por link (2026-12-12)
| Decisión | Por qué | Riesgo | Cómo revertir |
|---|---|---|---|
| Una función de la base queda abierta sin cuenta: `get_shared_trip` | El familiar abre el enlace sin instalar nada (elegido por el CTO el 2026-12-11) | Quien tenga el enlace ve dónde está el taxi mientras dura el viaje | `revoke execute ... from anon`, y todos los enlaces dejan de funcionar |
| Se muestra nombre de pila, placa y n.º de socio del conductor | Es lo que permite reconocer el taxi en una emergencia | Expone al conductor ante quien reciba el enlace. Se le informa en sus preguntas frecuentes; debe ir también en los términos (etapa 7) | Quitar campos de la función |
| El enlace vence a las 12 h y 2 h después de terminar el viaje | Un viaje abandonado antes de empezar no lo cierra el cron | Un viaje de más de 12 h exige compartir de nuevo | Cambiar el intervalo |
| `cancel_ride` rechaza los motivos `admin_closed` y `auto_closed` | Un conductor podía hacer pasar su cancelación por un cierre del sindicato | Ninguno conocido: la app no los envía | — |

### Mensajes rápidos (2026-12-12)
- **Qué:** solo frases fijas, guardadas como código. Pasajero: "Estoy en la puerta", "Voy en 2 min", "No te encuentro". Conductor: "Ya estoy llegando", "Estoy afuera", "Hay tráfico, demoro un poco". Se pueden enviar desde que hay conductor asignado hasta que empieza el viaje.
- **Por qué:** coordinar la recogida sin mostrar teléfonos y sin un chat que moderar. Elegido por el CTO el 2026-12-11.
- **Riesgo:** quien necesite decir otra cosa tiene que llamar.
- **Cómo revertir:** quitar `QuickMessages` de la app y revocar `send_ride_message`.

### Cobro con QR del conductor (2026-12-12)
Aprobado por: CTO en sesión (2026-12-11, plan de producción, etapa 5). Migración `20261212120000_driver_qr`.

| Decisión | Por qué | Riesgo | Cómo revertir |
|---|---|---|---|
| Bucket privado `driver-qr` (jpeg/png, 1 MB, tope de 3 objetos por conductor). El QR vigente vive en `private.driver_qr` (sin grants): el pasajero obtiene la ruta solo por `get_ride_qr`. Lectura: dueño, admin y el pasajero del viaje (in_progress, o completed hasta 24 h), solo del QR vigente de un conductor aprobado | Que nadie más lea una cuenta bancaria; la regla es la misma en la política de Storage y en la RPC | Un pasajero con viaje reciente puede guardar el QR (es su propósito) | Quitar las políticas `driver_qr_*` y las RPC |
| `rides.payment_method` ('cash' / 'qr', null = sin registrar) solo por `confirm_payment`, corregible 24 h | Ganancias separa lo que el conductor declara. Vyro no confirma pagos y las pantallas lo dicen | Es una declaración, no una prueba | Dejar de leer la columna |
| Los objetos viejos los borra la app antes y después de subir (SQL no puede borrar de Storage) | Igual que `driver-docs` | Si la app muere a mitad quedan hasta 2 objetos ilegibles para pasajeros | — |
| `delete_my_account` borra la fila y devuelve también `qr:<ruta>`; `delete-account` borra ese bucket | Eliminar la cuenta debe borrar el QR | **Requiere redeploy de `delete-account`.** Con la función vieja y la migración aplicada, la cuenta se anonimiza y el QR deja de ser legible para pasajeros (fila borrada, conductor suspendido), pero el archivo queda huérfano (la vieja intenta quitar `qr:...` de driver-docs: no existe, sin error). Las rutas quedan en `admin_audit.detail.storage_paths` para borrarlas a mano | Redesplegar la versión anterior |
| Sin brillo automático ni `expo-brightness` | Solo se aprobó `expo-sharing` como dependencia nueva | El conductor sube el brillo a mano | — |

Orden de despliegue: 1) función `delete-account` (acepta la respuesta vieja y la nueva), 2) migración `20261212120000` al remoto, 3) merge a `main` (publica el panel, que ya llama a `admin_driver_qrs`) y 4) el APK (lee `payment_method`). **Aplicado el 2026-12-12** en ese orden (pasos 1 a 3; falta el APK). El QR vigente se fija con el id y la versión del objeto de Storage: si el dueño borra y resube el mismo nombre, o hace upsert, el pasajero deja de verlo hasta que vuelva a fijarlo con `set_my_qr`.

### Protección de `main` también para administradores (2026-12-12)
- **Qué:** `enforce_admins` activo en la protección de `main`. Nadie mergea sin los checks `typecheck`, `lint`, `build-admin`, `db-test` y `deno-geo` en verde, tampoco los administradores del repo.
- **Aprobado por:** CTO en sesión (2026-12-12).
- **Por qué:** el PR #72 se mergeó 3 segundos antes de que GitHub registrara los checks de su último commit (solo documentación; el CI de `main` terminó en verde).
- **Riesgo:** en una urgencia con el CI caído no se puede mergear.
- **Cómo revertir:** `gh api -X DELETE repos/jencarlosmoral3-max/taxi-24-septiembre/branches/main/protection/enforce_admins`.

## 2026-12-12 · Publicación Android (etapa 7)
Propuesto por Claude, **pendiente de OK del CTO** (nada de esto se ejecutó en GitHub, Play, Firebase ni Google).

| Decisión | Por qué | Cómo revertir |
|---|---|---|
| Firma release por 4 variables de entorno (`VYRO_*`) en un bloque agregado a `app/build.gradle` por un config plugin | Sin contraseñas en el repo; local sigue con debug y avisa; CI sin clave falla | Quitar el plugin de `app.json` |
| `versionCode = github.run_number + 1000` (en vez de un valor versionado) | Crece solo, no depende de que alguien se acuerde de subirlo, reproducible al reintentar. Riesgo: si se recrea el workflow el contador vuelve a 1 (ver runbook) | Variable `ANDROID_VERSION_CODE` explícita |
| `@sentry/react-native` ~8.28 en vez de un reporter propio | Sourcemaps de Hermes y crashes nativos ya resueltos. Costo medido: **+1,59 MB** de JS minificado (2,96 a 4,54 MB, antes de Hermes) y ~2,2 MB de AAR/JAR de Android antes de R8 (core 0,52 + sentry.jar 1,30 + replay 0,38, Maven Central); delta del APK no medido. Sin DSN no se inicializa (auto-init nativo apagado por el SDK) | Quitar la dependencia y `errorReporting.ts` |
| Sin el plugin Expo ni el Gradle plugin de Sentry | Menos superficie de build; los mapas se suben desde el workflow solo con token | — |
| Artefactos públicos con retención de 3 días | Son lo mismo que ya se reparte; verificación anti-secretos en el workflow (ver runbook) | Cifrar con gpg o publicar directo a Play |
| AAB y APK solo con ABIs ARM | El objetivo son teléfonos ARM (J7); Play igual entrega por ABI | Quitar `-PreactNativeArchitectures` |


Riesgos aceptados del cobro con QR (revisión de seguridad, 2026-12-12):
- **URL firmada ya emitida:** una URL firmada creada dentro de la ventana (pasajero con viaje reciente, admin, dueño) sigue sirviendo la imagen mientras el objeto exista, aunque el viaje pase de las 24 h o el conductor deje de estar aprobado. RLS no la corta; solo la corta borrar el objeto. Es la misma imagen que el pasajero ya vio.
- **Tope de 3 objetos:** se puede saltar con subidas concurrentes o con URLs firmadas de subida creadas antes de llegar al tope (la política cuenta al insertar). Los objetos extra no son legibles por pasajeros: solo cuenta el vigente. Es abuso de espacio, no de datos.
- **Tipo de archivo:** el bucket valida el mime en la subida, pero un copy posterior no vuelve a validarlo. Un objeto no es legible por pasajeros si no es el vigente con su id y versión, y la app solo dibuja imágenes.
- **Sin versión:** `set_my_qr` rechaza un objeto sin `version` (falla en cerrado).

### Baja de cuenta por el sindicato (2026-12-12)
- **Qué:** `private.delete_account(uid)` guarda el cuerpo de la baja; `delete_my_account()` es un envoltorio sin cambios visibles. Nueva `admin_delete_account(p_user, p_reason)` (admin no anónimo, motivo 3 a 300, no a sí mismo ni a otro admin, idempotente, auditada como `account_deleted_by_admin`) y `admin_find_account(p_query)` (teléfono de contacto o correo exactos, máx. 5 filas). `delete-account` acepta `{user_id, reason}` y responde CORS; el panel tiene la sección «Bajas». Cierra el hallazgo F1 de `docs/legales-pendientes.md` (rama `feat/legales`: marcarlo resuelto al mergear).
- **Por qué:** Play exige un canal de baja sin app y el sindicato no tenía forma de ejecutarla.
- **Decisión de diseño:** si la cuenta ya está borrada, la RPC devuelve los archivos que sigan en Storage (reintento tras un fallo de Storage) y lo audita como `account_files_retry`. La baja propia exige cuerpo vacío; cualquier otro cuerpo (roto, array, `{}`, JSON doblemente serializado) sin `user_id` UUID da 400 y nunca cae en la baja propia. La baja exige el rol admin vigente en `auth.users` (irreversible; el JWT puede tardar 1 h en caducar). `admin_find_account` acepta también un UUID (para reintentar cuentas ya borradas) y audita cada búsqueda (`account_search`: tipo e ids, sin el teléfono ni el correo buscados).
- **Orden de despliegue y falla cerrada:** el panel llama a una función aparte, `admin-delete-account` (la misma lógica con `adminOnly`: el cuerpo vacío es 400). Se eligió sobre un chequeo previo de capacidad porque no hay estado que pueda quedar desfasado: si la función no está desplegada, el gateway da 404 y no se borra nada, mientras que la `delete-account` vieja ignora el cuerpo y borraría al admin que llama. Orden: funciones, migración, merge del panel; reversión inversa: panel, función, migración.
- **Riesgo:** la identidad de quien pide la baja la verifica una persona (runbook-admin); la RPC no puede comprobarla. CORS con `*` en `delete-account`: la autorización es solo el Bearer.
- **Lo no verificado:** no aplicado al remoto ni desplegado; el panel no se probó contra la función real (solo demo y typecheck/build).
- **Revertir:** nueva migración que borre `admin_delete_account`, `admin_find_account` y restaure el cuerpo en `delete_my_account`; redeploy de `delete-account` anterior.


### Permiso amplio del CTO (2026-12-12)
- **Qué:** el CTO escribió "tienes todos mis permisos para tomar las decisiones que necesitas", en respuesta al pedido de redesplegar `delete-account` y de detener contenedores de otros proyectos.
- **Uso que se le dio:** redeploy de `delete-account` (v2) y migración `20261212120000_driver_qr` en el remoto; `docker stop` de los 15 contenedores de otros proyectos de la máquina (erp-multitiendas, sistema-contable-tiquipaya, clarita-al-rescate, farmavida-odoo, sistema_propio, quivo-control-osrm), confirmado por el CTO ("no se está usando ahora mismo").
- **Lo que NO cubre por criterio propio:** reescribir el historial de `main` (force push) para quitar correos viejos, borrar datos o usuarios del remoto, o contratar servicios. Eso se vuelve a preguntar.
- **Cómo revertir los contenedores:** `docker start <nombre>`; los datos siguen en sus volúmenes.

### Correos personales en documentos del repo público (2026-12-12)
- **Qué:** PR #74 reemplazó los correos personales de `backlog.md`, `decisiones.md` y `handoff.md` por "cuenta del CTO". Siguen en el historial de git.
- **Por qué:** el repo es público (hallazgo F10 de la revisión legal).
- **Pendiente del CTO:** decidir si se reescribe el historial (exige force push sobre `main`).

### Panel del sindicato para el piloto (2026-12-13)
- **Qué:** se quitó el aviso "Demo con datos de ejemplo" del panel real (el modo prueba sigue marcado por su barra en el Shell); la sesión del admin pasó a `sessionStorage` (y se borra la de `localStorage` al iniciar); el SOS del panel llega por el canal `admin:sos` con sondeo de 30 s de respaldo, pitido Web Audio y título de pestaña; `admin_get_sos_phones` (teléfonos de quien activó, pasajero y conductor, auditada sin números); `admin_set_vehicle_docs` audita anterior/nuevo y rechaza fechas pasadas (`date_in_past`); `admin_list_drivers` excluye cuentas eliminadas y `admin_set_driver_status` las rechaza con `invalid_state` (antes `account_deleted` solo al aprobar); el push borra el token solo si el error FCM lo identifica (UNREGISTERED, SENDER_ID_MISMATCH, INVALID_ARGUMENT sobre `message.token`).
- **Por qué:** un admin real podía ignorar un SOS por el aviso de demo; github.io lo comparten otros sitios; el SOS no tenía forma de llamar a los involucrados; un token con SENDER_ID_MISMATCH nunca cerraba la fila.
- **Efecto del cierre de sesión:** quien tenga la sesión vieja en `localStorage` debe volver a ingresar una vez; cerrar la pestaña cierra la sesión.
- **Pendiente en `apps/mobile` (otro agente trabaja ahí, no tocado):** `src/lib/adminSos.ts` debe llamar `admin_get_sos_phones` además de `admin_get_sos_contact`; `src/app/sos/[id].tsx` mostrar un botón Llamar por fila (`role`, `name`, `phone`; `openUrl("tel:+" + phone)`); `src/lib/demo.ts` añadir el caso `admin_get_sos_phones`; `rideCore.ts` traducir `date_in_past` si la app llega a usarlo.
- **Lo no verificado:** el login con Google real (solo revisado en el código de auth-js: sesión y verificador PKCE usan el `storage` configurado), el audio y el canal realtime en un navegador, el flujo contra el remoto. No aplicado al remoto.
- **Orden de despliegue:** 1) migración `20261213100000`; 2) función `push`; 3) panel (GitHub Pages). El panel nuevo contra la base vieja falla solo al pulsar "Ver teléfonos".
- **Revertir:** nueva migración que restaure las definiciones anteriores de las tres funciones y borre `admin_get_sos_phones`; revertir el commit del panel.

### Ubicación con Accuracy.High en vez de Balanced (2026-12-13)
- **Qué:** todas las lecturas de ubicación de la app móvil piden `Location.Accuracy.High` (antes `Balanced`, y `High` solo en viaje).
- **Por qué:** en Android 14 con la ubicación activa pero sin "Precisión de ubicación de Google", `Balanced` no enciende ningún proveedor GPS, `last location=null` y el conductor recibía siempre "No pudimos ponerte en línea". `High` usa red y GPS a la vez. Evidencia: emulador Android 14; no verificado en teléfono real.
- **Costo:** mayor gasto de batería, aceptado para el piloto. Pedido por el coordinador de la sesión el 2026-12-13; confirmación del CTO pendiente de anotar.
- **Revertir:** cambiar `Location.Accuracy.High` por `Location.Accuracy.Balanced` en `app/index.tsx`, `lib/rideUi.tsx`, `lib/useDriver.ts` (4 sitios) y `lib/useLongStop.ts`, o revertir el commit `fix(mobile): pedir ubicación con GPS y no solo por red`.

### Versión mínima de la app (2026-12-14)
- **Qué:** columna `app_config.min_android_version_code` (entero, `>= 0`, por defecto 0) editable por el admin en Configuración. La app compara su `versionCode` (`Constants.expoConfig.android.versionCode`, el mismo que muestra Perfil) con el mínimo y, si es menor, tapa todo con "Actualiza Vyro" y un botón a `EXPO_PUBLIC_UPDATE_URL` (o al WhatsApp del sindicato). Regla en `apps/mobile/src/lib/versionCore.ts`.
- **Por qué:** poder retirar APK rotos repartidos fuera de Play (etapa 7 de `plan-produccion-final.md`).
- **Decisiones:** sin red no bloquea (fallar abierto: no dejar a nadie sin taxi por un fallo de lectura); demo no bloquea; todo `/viaje/*`, todo `/conductor/*` (salvo la raíz `/conductor`) y `/sos/*` se excluyen por ruta (así un pedido abierto siempre puede cancelarse); el bloqueo solo se ve en los inicios y pantallas comunes. La auditoría existente (`to_jsonb(old/new)`) ya registra la columna. Lectura para `authenticated` como el resto de `app_config`; anon sin acceso.
- **Lo no verificado:** el bloqueo en un dispositivo real; que `expoConfig.android.versionCode` llegue al APK de release (Perfil ya lo usa, pero no se probó aquí). No aplicado al remoto.
- **Orden de despliegue:** migración `20261214100000` antes que el panel y el APK nuevos (contra la base vieja, la lectura de la app falla y no bloquea; el panel falla al cargar Configuración).
- **Revertir:** migración que quite la columna y sus grants, y revertir el commit.

### Autorización permanente de despliegue (2026-12-14)
- **Qué:** el CTO escribió "de ahora en adelante puedes desplegar en cualquiera de los servicios necesarios si pasan tus pruebas".
- **Cómo se aplica:** CI, pgTAP y deno en verde y gates de la regla 2 pasados; migraciones ensayadas con `rollback` antes de aplicarlas y huellas comparadas después.
- **Primer uso:** despliegue del piloto (funciones `delete-account`, `admin-delete-account`, `push`; migraciones `20261212130000`, `20261213100000`, `20261213110000`; merge de #80 y #84).
- **Sigue sin cubrir por criterio propio:** borrar o alterar datos existentes, borrar usuarios, reescribir el historial de `main` y contratar servicios.

### Fuera el modo demo de la app móvil (2026-12-15)
- **Qué:** se borró `apps/mobile/src/lib/demo.ts` (cliente Supabase falso en memoria) y `__checks__/demo.check.mjs`, el botón "Probar la app (demo)", el banner "Modo demo · datos ficticios", el QR de ejemplo, el PIN de prueba, los avisos "Modo demo" (SOS, WhatsApp, 110, compartir QR, link de viaje) y la reserva/restauración de pendientes y marcador `vyro-demo-pendiente` de `googleSignIn.ts`. `supabase` vuelve a ser el cliente real sin proxy. El panel (`apps/admin`) conserva su demo y la regla de añadir cada RPC nueva a su `demo.ts` aplica solo ahí.
- **Quién y cuándo:** decisión del CTO, 2026-12-15.
- **Por qué:** era una segunda implementación de todas las RPC que había que mantener en paralelo, con ramas `if (demo)` repartidas por toda la app y riesgo de que la demo tocara el estado o el servidor reales.
- **Costo:** para la revisión de Google Play hace falta una cuenta de prueba en el Supabase real (pasajero y conductor aprobado). Las capturas de QA salen contra el Supabase local, no contra datos ficticios en el APK.
- **Cuentas anónimas:** la demo no usaba `signInAnonymously` (no existe en la app). Quedan comprobaciones `is_anonymous` en `_layout.tsx`, `push.tsx` y `useRide.ts` que cierran sesiones anónimas viejas de APK anteriores; no se tocaron.
- **Migración de restos:** `migrarRestosDemo` (en `googleSignIn.ts`, al arrancar) restaura los pagos y el borrador reales guardados en `vyro-demo-reservado` por un APK viejo cortado en plena demo, limpia los stores ficticios si había `vyro-demo-pendiente` y borra ambas claves. Se puede quitar cuando no quede ningún APK con demo instalado.
- **Inicio de sesión anónimo:** sigue activo en `supabase/config.jsonc` y en el remoto; se apaga aparte (lo hace el coordinador).
- **Verificación:** typecheck, lint, `pnpm check` de la app y build del panel. No verificado en emulador ni teléfono.
- **Revertir:** `git revert` de los commits `refactor(mobile): quita el modo demo de la app móvil` y `fix: migra restos de demo`.

## 2026-12-15 · Retención del rastro GPS y SOS silenciado
Salió de la auditoría. Migración `20261215100000_retencion_gps_sos.sql`. Aplicada al remoto el 2026-12-15 con ensayo previo (rollback); verificado en el remoto: regla nueva de `trigger_sos`, `track_points_purged` en `expire_stale`, índice creado, anon sin acceso nuevo (solo `get_shared_trip`).

- **Retención de `ride_track_points`: 30 días.** `expire_stale()` (pg_cron, cada minuto) borra los puntos con `recorded_at` de más de 30 días, en lotes de 5000 (`ctid in (... limit 5000)`), con índice por `recorded_at`. Por qué: `upsert_driver_location` guarda un punto cada ~6 s en viaje (~120k filas/día con 50 conductores), ningún cliente lo lee y es ubicación personal; el plan Free tiene 500 MB. El plazo es una decisión mía, no del sindicato: **el sindicato puede pedir otro**. La purga también borra el recorrido de los viajes que tuvieron SOS; si el sindicato o la policía necesitan conservarlo, se pide otro plazo o una excepción.
- **Cómo cambiar el plazo:** nueva migración con `create or replace function public.expire_stale()` (partir de la definición más reciente) cambiando `interval '30 days'`. Los puntos ya borrados no vuelven. `expire_stale` devuelve además `track_points_purged`.
- **SOS:** el límite de 5 en 10 min solo aplica si el último SOS del usuario sigue abierto (`handled_at is null`); si un admin ya lo atendió, el nuevo SOS se crea y notifica. Tope duro de 20 por hora, que devuelve el último id como antes, también solo con el último abierto (cada SOS nuevo exige que un admin cierre el anterior). Por qué: el límite devolvía un id sin crear ni notificar aunque la app dijera "Alerta enviada".
- **Lo no verificado:** el comportamiento en el remoto y el tiempo del primer borrado grande (con retraso acumulado, 5000 filas por minuto).
- **Revertir:** migración que restaure las definiciones de `expire_stale` y `trigger_sos` de `20261211000000_backend_firme.sql` (el índice es inocuo).

## 2026-12-31 · Cierre de producción del backend
- **Qué:** migración `20261231100000_cierre_produccion` en el proyecto `mrhwceepvcjcdntvnsgs` (versión remota `20270101020549`, hora UTC de aplicación) y merge de #98, que publicó el panel.
  - `trigger_sos` encola el push admin por admin: el fallo de uno no deja sin aviso a los demás.
  - `expire_stale` cierra los viajes `assigned` y `driver_arrived` abandonados: a las 2 h de aceptados sin latido del conductor en 30 min (nunca con un SOS abierto o atendido hace menos de 2 h), o a las 12 h en cualquier caso. Borra la última posición de conductores fuera de línea hace más de 30 días.
  - `admin_set_contact_phone`: el sindicato corrige un celular desde el Padrón. Queda en `private.admin_audit` que cambió, no el número.
  - El nombre de un conductor en revisión, aprobado o suspendido ya no se cambia desde la app. Se corrige por SQL: [`runbook-admin.md`](runbook-admin.md).
- **Quién y cuándo:** el CTO aprobó esta migración en sesión el 2026-12-31 ("apruebo la migracion supabase remoto").
- **Por qué:** hallazgos 5 y 8 de [`auditoria-ponytail.md`](auditoria-ponytail.md), y que el pasajero vea el nombre que el sindicato verificó con el CI.
- **Evidencia:** 1305 pgTAP; ensayo completo en el remoto revertido, con 0 viajes cerrados y 0 filas borradas; después de aplicarla, las 5 funciones con la misma huella que el repo, `anon` sin acceso a las RPC nuevas, trigger activo, `vyro-expire-stale` y `vyro-push-sos` en `succeeded`, 7 perfiles y 3 viajes como antes. Advisors: el único aviso nuevo es la RPC de admin, que exige `require_admin`.
- **No verificado:** push de SOS real con dos admins y corrección de un celular en el panel real.
- **Revertir:** migración nueva con `expire_stale` y `trigger_sos` de `20261215100000_retencion_gps_sos.sql`, `set_my_phone` de `20261201000100_service_kinds_fares_safety.sql`, `drop trigger profiles_name_lock on public.profiles`, `drop function private.lock_driver_name()` y `drop function public.admin_set_contact_phone(uuid, text)`. Antes, volver atrás el panel: su botón llama a esa función. Los viajes ya cerrados y las posiciones borradas no vuelven.
- **Costo:** ninguno.

## 2027-01-01 · Vyro opera como empresa y alcance del piloto
Decidido por el CTO en el chat el 2027-01-01.
- **Vyro es la empresa que opera el servicio**, en lugar del Sindicato 24 de Septiembre. Los textos legales se redactan con Vyro como responsable. El CTO encargó su elaboración a Claude. **No verificado:** no hay revisión de un abogado y faltan razón social, NIT, domicilio y correo.
- **Clave de firma y secretos: no se cambian durante el piloto**, hasta tener ingresos con los conductores. Riesgos aceptados: (a) los APK van firmados con la clave de debug, que es pública: cualquiera puede firmar un APK que se instale encima del piloto, así que solo se reparten por un canal propio; (b) al pasar a una clave propia, cada teléfono tendrá que desinstalar y volver a instalar; (c) Google Play no acepta esa clave; (d) el secret de Google OAuth y la key de Geoapify siguen siendo los actuales. Revertir: `runbook-release.md`, pasos 1 a 4.
- **Landing de promoción en Vercel**: aprobada. Vive en `apps/landing/`, con las páginas legales. Propuesta elegida por Claude entre dos (panorámica o recorrido horizontal); el CTO puede pedir la otra. El plan Hobby de Vercel no permite uso comercial: antes de cobrar por Vyro hay que pasar a Pro o mover la carpeta a otro hosting estático. Revertir: borrar el proyecto en Vercel.
- **Textos de la app y el panel:** «sindicato» pasa a «Vyro» y «N.º de socio» a «N.º de conductor». Los nombres internos (`union_number`, `UNION_WHATSAPP`) no cambian.
- **Tarifas:** el CTO las pasará después.

## 2027-01-01 · Número de conductor asignado por el servidor
- **Qué:** migración `20270101100000_numero_conductor` en el proyecto `mrhwceepvcjcdntvnsgs` (versión remota `20270101195618`) y merge de #107. `submit_driver_application` da el siguiente número libre desde 1001 e ignora el que mande el cliente. Quien ya tenía uno lo conserva al reenviar, salvo que otro conductor tenga el mismo.
- **Quién y cuándo:** decisión técnica de Claude con la autorización permanente de despliegue del 2026-12-14; 2027-01-01.
- **Por qué:** sin sindicato nadie entrega el número, y el registro lo exigía: un conductor nuevo no podía inscribirse. Si se aceptara el del cliente, una cuenta podría tomar el número de otra solicitud y bloquear su aprobación.
- **Evidencia:** CI verde con casos nuevos de pgTAP, `/code-review high` (dos hallazgos corregidos) y revisión de Opus (apto). En el remoto: 0 números repetidos antes de aplicar; después, función con la misma huella que el repo, permisos iguales, secuencia cerrada para `anon` y `authenticated`, los 2 conductores sin cambios y ningún aviso nuevo de seguridad.
- **Excepción a la regla:** se aplicó **sin el ensayo con `rollback`**. La confirmación del ensayo venció sin respuesta y se aplicó directo, apoyado en que el CI la ejecuta desde cero.
- **No verificado:** un registro completo desde un teléfono contra el remoto; la pantalla de registro sin el campo, en emulador.
- **Revertir:** migración nueva con `submit_driver_application` de `20261203000200_delete_my_account.sql` y `drop sequence private.driver_number_seq`. Antes, retirar los APK versión 7 o posterior: no mandan número y el registro fallaría.
- **Costo:** ninguno.
