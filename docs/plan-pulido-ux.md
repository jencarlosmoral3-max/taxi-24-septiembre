# Plan · Pulido UX pasajero y conductor (antes de la siguiente fase)

Estado: en curso (2026-12-02). Pedido por el CTO: "haz QA a los flujos de UI y UX… empieza por el pasajero, luego conductor; quiero limpiar y pulir antes de pasar a la siguiente fase".

## Fuentes
- Recorrido en emulador (`quivo_trufi3`, APK `vyro-2026-12-02.apk` contra Supabase remoto), 2026-12-02.
- Auditoría de código del pasajero y del conductor (subagentes Sonnet, solo lectura).

## Hallazgos confirmados en el emulador (pasajero)
- El origen se guarda como "Mi ubicación" (sin dirección). El conductor y el historial ven "Mi ubicación → Ventura Mall".
- Sin fix GPS: 8 s de mapa sin aviso, luego "No encontramos tu ubicación" y el origen queda en la plaza central sin que el usuario lo elija. (En el emulador nunca llega fix: `Balanced` usa el proveedor de red. En el J7 no verificado.)
- No hay botón "centrar en mí" ni punto del usuario en el mapa.
- Tras elegir destino hay que tocar "Continuar" otra vez para llegar a la tarifa. El mapa no muestra el destino.
- Tarifa sin distancia ni tiempo estimado.
- Esperando: sin línea de ruta. El pin de destino queda pegado al borde superior.
- Cancelar durante la búsqueda ofrece "El conductor tarda mucho" y "El conductor pidió cancelar" sin que exista conductor.
- Soporte: "WhatsApp (demo)". No abre nada. `EXPO_PUBLIC_UNION_WHATSAPP` no está definido en ningún `.env`.
- "Omitir" (registro del pasajero) y la barra inferior del home quedan sobre la barra de gestos.

## Lotes
### P1 · Ubicación y recogida (pasajero)
`app/index.tsx`, `app/destino.tsx`, `app/fijar-destino.tsx`, `app/viaje/tarifa.tsx`, `app/viaje/esperando.tsx`, `components/OfferCard.tsx`.
- Origen con dirección real (reverse geocode, timeout 4 s, fallback "Punto en el mapa"). Chip "Recogida: <calle>" en el home.
- Pin siempre al centro y movible también con GPS. Primer fix centra; "Buscando tu ubicación…" mientras tanto (usar `getLastKnownPositionAsync` para centrar rápido).
- Sin fix o sin permiso: el usuario confirma el punto ("Confirmar punto de recogida"), nunca se usa la plaza por defecto en silencio.
- Botón "Centrar en mi ubicación" (48 dp, con label).
- Elegir destino lleva directo a la tarifa si ya hay origen.
- Tarifa: distancia y tiempo estimado. Error con "Reintentar" si la cotización falla o tarda.
- Esperando: línea de ruta, encuadre con padding seguro, "Tu pedido vence en mm:ss", OfferCard deshabilitada mientras se acepta (evita doble toque).
- OfferCard: "Chofer" → "Conductor contratado"; RUAT explicado para el pasajero.

### P2 · Estados, seguridad y textos (pasajero + compartidos)
`app/viaje/cancelar.tsx`, `app/viaje/en-camino.tsx`, `app/viaje/en-curso.tsx`, `lib/useLongStop.ts`, `lib/rideUi.tsx`, `app/soporte.tsx`, `lib/commonExtras.ts`, `components/CommonScreen.tsx`, `app/perfil.tsx`, `components/TrustedContactSection.tsx`, `app/_layout.tsx`, `lib/push.tsx`, `lib/supabase.ts`, `lib/rideCore.ts`, `app/registro.tsx`, `app/phone.tsx`.
- Motivos de cancelación según el estado del viaje; hint "Elige un motivo".
- Soporte real: WhatsApp y llamada con `EXPO_PUBLIC_UNION_WHATSAPP`; si falta, se ocultan los botones. FAQ sin "demo".
- SOS: texto honesto si no hay ubicación; SOS también en `en-camino` con conductor llegado.
- Parada larga: vibración al abrir el aviso, mantener pantalla activa durante el viaje, se rearma tras "Estoy bien".
- Timeout de red (~15 s) en el cliente Supabase.
- Gate "No pudimos cargar tu cuenta": botón "Cerrar sesión" e insets.
- Eliminar cuenta: "Eliminando…" visible, texto según modo.
- Permiso de notificaciones después del de ubicación, con una línea de motivo.
- Contacto de confianza: error de carga visible, confirmar al quitar. `keyboardShouldPersistTaps`.
- Términos: "viaje" (no "pedido"), "tarifa" (no "precio"); borrar textos y ramas "demo"/"cuenta de prueba".
- Insets inferiores en registro y home.

### C1-C4 · Conductor
Informe de auditoría del conductor: 40 ítems (numeración del informe). Lotes en paralelo con archivos disjuntos:
- **C1 inicio y GPS** (`conductor/index.tsx`, `lib/useDriver.ts`, `lib/driverFlow.ts`, `LocationBanner`): 1 documentos vencidos con mensaje propio y WhatsApp, 4 error de carga del viaje, 8 explicación del permiso y "Abrir ajustes", 9 GPS apagado y posición vieja (>2 min), 13 consejo de ahorro de batería, 14 vibración al llegar un pedido, 15 "Sin conexión" en el hint, 26 aviso de cancelación del pasajero en el home.
- **C2 registro** (`conductor/registro.tsx`, `pendiente.tsx`, subida en `lib/driver.ts`, `PhotoSlot`, `DateField`, store `driverDraft`): 2 borrador persistido y foto pendiente de la cámara, 3 confirmar al salir, 10 texto sin promesa de push, 11 subida de 2 en 2 con progreso y reintento por foto, 12 cámara denegada con ajustes/galería, 29 motivos por documento, 31 tipo de vehículo primero y glosas, 32 scroll al error y validación al salir del campo, 33 ayuda de fechas, 34 DateField iOS, 37/40 parciales.
- **C3 viaje y cobro** (`solicitud`, `esperando`, `recoger`, `en-curso`, `cobro`, `RequestCard`): 5 fallback sin coordenadas, 20 PIN bloqueado con llamada, 21 recargo explicado, 22 pedido vencido, 23 doble toque, 24 tope de oferta, 25 "Volver al inicio", 27 cobro con monto y confirmación, 28 omitir calificación, 30 textos del back, 35 separación de "Cancelar viaje".
- **C4 transversal** (después de mergear P2, que toca los mismos archivos): 6 redirección global al viaje aceptado, 7 soporte (hecho en P2), 10 push `driver_approved`/`driver_rejected` (migración: requiere OK del CTO para el remoto), 14 keep-awake en línea, 16 confirmar al cambiar a pasajero, 17 entrada "Quiero ser conductor", 18 historial del conductor, 19 FAQ del conductor, 36 `maxFontSizeMultiplier`, 37 términos, 38 ganancias más allá de 7 días, 39 ayuda en login, 40 spinners con aviso.

## Gates
Regla 2: `/code-review` + `/ponytail-review` por lote; gate de UI (`ui-workflow`: pantalla puntual). Verificación: `pnpm typecheck`, `pnpm lint`, recorrido en emulador con capturas. Codex: no verificado (sin cuota hasta 2026-12-03).

## Decisiones del CTO
- 2026-12-02: número de Soporte provisional = celular personal del CTO hasta tener el del sindicato. No se commitea (repo público): vive en `~/Documents/taxi-24-septiembre-secrets/union-whatsapp` y se exporta como `EXPO_PUBLIC_UNION_WHATSAPP` al compilar el APK. Sin la variable, Soporte oculta los botones.
- 2026-12-02: "arregla todos los hallazgos" (pasajero y conductor) antes de la siguiente fase.

## Estado (2026-12-02, corte por límite de uso)
- Mergeados con revisión Opus aplicada: #51 (P1), #52 (P2), #53 (C3), #54 (C1), #55 (C2). main combinado: typecheck, lint y checks .mjs limpios.
- #56 (borrador): push de aprobación/rechazo del conductor (C4b). Falta review Opus + security-review y aplicar la migración `20261204000000_push_driver_review.sql` al remoto con OK del CTO.
- Rama `fix/conductor-transversal` (C4a): WIP sin terminar ni verificar (commit 8831b93). Retomar: revisar el diff, completar los ítems de C4 (6, 14, 16-19, 36-40, extras a-d), typecheck/lint, review y PR.
- Siguiente: APK nuevo (expo-keep-awake es nativo) con `EXPO_PUBLIC_UNION_WHATSAPP` desde `~/Documents/taxi-24-septiembre-secrets/union-whatsapp`, y recorrido en emulador + J7. Nada de este pulido está probado en dispositivo. Codex: no verificado.
- main sin branch protection: proponer checks requeridos (typecheck, lint, build, db-test).

## Estado (2026-12-03, cierre del código)
- Mergeados: #56 (push de aprobación/rechazo, C4b; review de seguridad Opus sin hallazgos de seguridad, fix de ruteo en modo pasajero) y #58 (C4a: redirección al viaje, pantalla activa, historial y FAQ de conductor, ganancias 7/30 días, textos; review Opus con 3 bugs corregidos).
- Remoto: migración `20261204000000_push_driver_review` aplicada con OK del CTO (2026-12-03) y verificada por SQL (trigger, SECURITY DEFINER, sin EXECUTE para `authenticated`). Función `push` redesplegada (v3, `verify_jwt` false) con OK del CTO; sin secreto 401, con secreto 200.
- APK: `~/Documents/taxi-24-septiembre-apk/vyro-2026-12-03.apk` (main e3b0256, sha256 da7ab8988a14eaa1…, apunta a Supabase remoto, WhatsApp del sindicato incluido). Build: exportar `ANDROID_HOME=$HOME/Android/Sdk` antes de gradle (sin eso falla "SDK location not found").
- Verificado en emulador (capturas en `~/Documents/taxi-24-septiembre-apk/capturas-2026-12-03/`): sin GPS avisa y deja confirmar el punto de recogida con dirección real; destino lleva directo a la tarifa (5,7 km · 9 min); búsqueda con ruta y cuenta regresiva; "Subir +1 Bs" (27 a 28, sin perder el viaje); motivos de cancelación de búsqueda; Soporte con WhatsApp. SQL confirmó el viaje con `origin_text` real, 2800 centavos y el motivo.
- No verificado: GPS real (el emulador no entrega fix), flujo del conductor en dispositivo, push real con la app en segundo plano, redirección y pantalla activa del conductor, baja de cuenta. Codex: no verificado.
- Fuera de alcance, decisión del CTO: `maxFontSizeMultiplier` 1.4 limita el texto grande de accesibilidad; branch protection de main.
