# Plan: Vyro lista para producción

## Contexto
Pediste un producto acabado: terminar la app, sumar lo que la diferencia, limpiar el código y dejarla publicable. La app ya tiene todas las pantallas y un backend real, pero **no está lista para producción**:

- **Nunca se probó de punta a punta.** El remoto tiene 7 perfiles, 0 conductores aprobados y 3 viajes, los tres cancelados (SQL, 2026-12-11).
- **Hay un arreglo crítico sin mergear.** El bucle de push (~11 llamadas/s) y las cargas colgadas al cancelar están en `fix/mobile-produccion`, sin revisión ni PR.
- **El SOS puede no llegar a nadie.** Solo avisa si alguien tiene abierto el panel.
- **El conductor no ve el nombre del pasajero.** `registro.tsx` lo guarda solo en el teléfono y el trigger de alta crea el perfil sin nombre.
- **Un viaje en curso puede quedar trabado para siempre** si el conductor desaparece.
- **El APK no es publicable.** Va firmado con la clave de debug y siempre con `versionCode 1`.
- **Falta lo obligatorio para Play:** términos, privacidad y página web para eliminar la cuenta. Tampoco hay monitoreo de errores.

### Tus decisiones (2026-12-11)
| Tema | Decisión |
|---|---|
| Diferenciales | Viaje en vivo por link, mensajes rápidos, cobro con QR del conductor |
| UI | Mejora visual, animaciones, limpieza y tours guiados |
| Distribución | Play Store (prueba cerrada) + APK firmado |
| Remoto | OK por adelantado a migraciones aditivas y al redeploy de `push`, con todos los gates en verde. Si algo borra o altera datos, pregunto |
| SOS | Push a los admins con la app |

"Conductor de confianza" queda fuera: no lo elegiste.

## Etapas (un PR por fila, salvo indicación)

### 0. Cerrar lo pendiente
- Guardar este plan en `docs/plan-produccion-final.md`, con puntero en el handoff.
- Pasar los gates de `fix/mobile-produccion` (code-review, ponytail-review, Codex `verify-fix`, UI), abrir el PR y mergear.
- Sumar al CI los 5 self-checks de `apps/mobile/src/lib/__checks__` (hoy no corren) y hacer requerido `deno-geo`.
- Ignorar `.playwright-mcp/`. Quitar worktrees ya mergeados, tras comprobar que no tengan cambios sin commit. El disco está al 95 % (15 GB libres) y los builds lo necesitan.

### 1. Backend firme + SOS (sensible)
Migración nueva, partiendo de la última definición de cada RPC según `docs/auditoria-produccion-backend.md`:
- `cancel_ride` idempotente y `withdraw_offer`, conectado a "Dejar de esperar".
- `admin_close_ride` auditada, con botón en Viajes. El cron cierra a las 12 h los `in_progress` abandonados, sin sumarlos a ganancias.
- `accept_offer` exige conductor en línea. Queda una sola oferta activa por conductor.
- `create_ride` aplica el tope de 150 km y no cuenta las cancelaciones del conductor en el límite de pedidos.
- Reinicio del ancla GPS tras 2 min, `register_push_token` sin escrituras repetidas y sin push masivo al subir la tarifa.
- **SOS:** `private.notify` encola push a los admins.
  - Vence a los 30 min, no a los 2 de los demás avisos.
  - Un cron lo reintenta: hoy un push fallido espera al siguiente evento.
  - Pantalla nueva `/sos/[id]` con mapa, datos del viaje y Llamar; usa `admin_list_sos` y `admin_get_sos_contact`.
- **Nombre:** `registro.tsx` guarda `profiles.full_name` (el permiso ya existe). Al entrar se completa el de las cuentas que ya lo tienen vacío.

### 2. Dirección visual (te necesito para elegir)
Flujo `ui-workflow`: dos propuestas en marco de teléfono, publicadas como páginas privadas. **Eliges A, B o una mezcla.** Se mantienen marca, paleta y modo oscuro. Corre en paralelo con la etapa 1.

Problemas vistos en las capturas a 360 dp:
- **Ofertas:** "Aceptar" queda bajo el pliegue y el amarillo destaca "Subir +1 Bs". Las insignias ocupan tres filas.
- **Tarifa:** el campo principal, "Tu tarifa", no se ve sin desplazar.
- **En camino:** placa y PIN tapan el mapa; compartir queda cortado.
- **Pedido del conductor:** la ficha se corta antes de mostrar todo.
- **General:** mapa sin nombres de calles, "Perfil" enorme, onboarding con íconos genéricos, aviso de GPS que tapa títulos.

Después, un PR de base (componentes y movimiento) y uno por flujo: pasajero, conductor y comunes.
- **Animaciones:** transiciones entre estados del viaje, entrada de ofertas, cuenta regresiva, taxi que se desliza entre posiciones y cierre del viaje.
- Se usa `Animated` con driver nativo, sin librería nueva, por el J7. Solo se suma `expo-haptics`. Se respeta "reducir movimiento" con `useReduceMotion`.
- De paso: `busy` pegado en `Button`, "1 viajes", y la FAQ que dice que cancelar baja tu calificación (es falso).

### 3. Viaje en vivo por link (sensible)
- Tabla `private.trip_shares` (solo hash del token de 128 bits) y RPC para crear y revocar, solo del pasajero.
- `get_shared_trip(token)` es la **primera función abierta sin cuenta**. Devuelve solo estado, nombre de pila del conductor, vehículo, placa, n.º de socio, destino y última posición. Nunca teléfonos ni datos del pasajero. Al terminar el viaje deja de dar posición.
- Página pública `/viaje/` en `apps/admin` (mismo GitHub Pages), con el token en el fragmento de la URL y relectura cada 10 s. `maplibre-gl` se carga solo ahí.
- `shareTrip` (`lib/rideUi.tsx`) manda el link. Si falla, manda el texto de hoy.

### 4. Mensajes rápidos (sensible)
- Tabla `ride_messages` con códigos cerrados, sin texto libre. RPC `send_ride_message`, solo entre las partes, desde `assigned` hasta antes de iniciar, con límite de frecuencia.
- Llegan por el canal `trip:` y por push. Chips en `viaje/en-camino.tsx` y `conductor/recoger.tsx`.

### 5. Cobro con QR (sensible)
- El conductor sube su QR desde Perfil a un bucket privado nuevo; el sindicato lo ve en el padrón.
- **En el cobro, el conductor muestra el QR en grande** y el pasajero lo escanea. El pasajero también lo ve en `viaje/fin.tsx` y puede pasarlo a su app del banco (`expo-sharing`), porque nadie puede escanear su propia pantalla.
- El pasajero solo puede leer el QR de su conductor, durante el viaje y hasta 24 h después.
- El conductor marca "Recibí en efectivo" o "Recibí por QR", y Ganancias lo separa. Vyro no confirma el pago con el banco y la pantalla lo dice.

### 6. Tours guiados
- Componente propio `Tour` (foco sobre el elemento, 3 o 4 pasos, saltable, con soporte de TalkBack) y estado persistido como `store/onboarding.ts`.
- Tres recorridos: inicio del pasajero, primeras ofertas e inicio del conductor aprobado.
- El del conductor explica los pedidos con un ejemplo, nunca sobre un pedido real con el reloj corriendo.
- "Ver tutorial" en Perfil para repetirlo.

### 7. Publicación
- **Legal:** páginas `/privacidad`, `/terminos` y `/eliminar-cuenta`, y aceptación con versión y fecha en el registro. Yo redacto; el sindicato debe revisarlas.
- **Firma y versión:** plugin de Expo que firma con clave propia por variables de entorno, `versionCode` creciente y `dev-components` fuera del release.
- **Build en GitHub Actions** (manual, AAB + APK ARM). El repo es público, así que no cuesta y evita la falta de RAM local.
- **Monitoreo:** Sentry en app y panel, sin datos personales e inactivo si falta el DSN.
- **Versión mínima:** valor en `app_config` y pantalla "Actualiza Vyro", para poder retirar versiones rotas.
- **Ficha de Play:** textos, capturas, seguridad de datos y declaración del servicio de ubicación, en `docs/runbook-play.md`.

### 8. Limpieza y cierre
- `/ponytail-audit` de todo el repo: se corrige lo grave y lo demás se registra. También comentarios viejos de "fase 1" y código sin uso.
- QA completa, APK y AAB finales, handoff y `decisiones.md` al día.

## Reglas de ejecución
- Código: subagentes Sonnet. Yo planifico, reviso los diffs y verifico.
- Etapas sensibles: code-review + ponytail-review + security-review + review Opus. Si Codex no tiene cuota, se anota.
- Cada RPC nueva lleva guarda de cuentas anónimas, pgTAP, tipos regenerados (`pnpm db:types`) y, si el panel la usa, su versión en `apps/admin/src/lib/demo.ts` (la app móvil ya no tiene modo demo, ver `decisiones.md` 2026-12-15).
- Las migraciones aplicadas no se editan. El APK ya instalado debe seguir funcionando.

## Verificación
- **Por PR:** `pnpm typecheck`, `pnpm lint`, self-checks, `supabase test db`, `deno test` y build del panel.
- **Viaje completo automatizado:** script con dos usuarios contra Supabase local (API y Realtime): pedido, oferta, PIN, mensajes, link, QR, cobro y calificación. Corre en CI.
- **Emulador a 360×640:** APK release x86_64, todas las pantallas, con letra grande y sin animaciones. El dev client toma la URL local, por eso se usa el release.
- **Link público:** Playwright en el panel exportado, con token válido, vencido e inventado.
- **Remoto:** huella por SQL tras cada migración, advisors de seguridad y logs.
- **Teléfono real:** pedido con la app en segundo plano, SOS a un admin y `register_push_token` una vez por apertura.

## Lo que depende de ti
| Cuándo | Qué |
|---|---|
| Etapa 2 | Elegir la propuesta visual |
| Etapa 7 | Crear la cuenta gratuita de Sentry y pasarme el DSN |
| Etapa 7 | Guardar una copia de la clave de firma (la genero en `~/Documents/taxi-24-septiembre-secrets/`) y cargarla en los secretos de GitHub |
| Etapa 7 | Que el sindicato valide textos legales, tarifas y zonas: varias tarifas siguen siendo provisorias |
| Etapa 8 | Prueba con el J7 y dos cuentas de Google, y subir el AAB a Play |
| Antes de abrir al público | Rotar el secret de Google OAuth y la key de Geoapify |

**Costo que debes decidir:** con todo gratis, "producción" aguanta un piloto chico. Supabase Free se pausa tras ~7 días sin uso, y Geoapify está topado en 2.700 consultas al día para todos los usuarios. Para abrir al público recomiendo Supabase Pro (US$25/mes según nuestros docs; precio sin verificar hoy). No contrato nada sin tu OK.

## Riesgos
- **Cambio de firma:** quien tenga el APK actual debe desinstalarlo una vez.
- **Play:** la revisión y los requisitos de prueba cerrada los fija Google. Puedo dejar todo listo, no garantizar la fecha.
- **Tamaño:** son unos 14 PR y varias sesiones. El orden deja la app usable después de cada etapa.

## Estado
- 2026-12-11: aprobado por el CTO en sesión. Etapa 0 en curso. Worktrees viejos quitados (PR #19, #20, #21, #25 y APK demo, todos mergeados).
- 2026-12-31: etapas 0 a 6 hechas y en producción (la app llega con el próximo APK). Etapa 7: código, flujo de build y guías listos; faltan la clave de firma, los datos legales (#75), la cuenta de Play y el DSN de Sentry, que dependen del CTO. Etapa 8: auditoría cerrada salvo lo que depende del CTO; falta la prueba en teléfono real. Detalle y lista de pendientes en el [`handoff.md`](handoff.md).
- 2026-12-31 (noche): viaje completo en dos emuladores con el APK release. Apareció y se corrigió un cierre por falta de memoria del mapa (#102). APK de prueba nuevo con el arreglo; detalle en el [`handoff.md`](handoff.md).
