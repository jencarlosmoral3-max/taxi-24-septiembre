# Auditoría de UI: base "El mapa manda" (paso 1)

Fecha: 2026-12-12. Rama `feat/ui-base`. Alcance: `MapSheet`, `Pulse`, `RoundButton`, `Button`, `OnlineToggle`, `usePressScale`, `app/index.tsx`, `app/conductor/{index,recoger,en-curso}.tsx`, `assets/map/vyro-dark.json`.
Método: `web-design-guidelines` (reglas de Vercel, aplicadas a React Native: lo que es solo web se marca no aplica) e `impeccable audit` (variante nativa, desde el código; sin PRODUCT.md ni DESIGN.md en el repo, se tomó `theme.ts` y `docs/arte.md` como verdad visual). Es una revisión de código y de capturas en emulador, no una prueba en teléfono ni con TalkBack.

## Puntaje (impeccable audit, nativo)
| Dimensión | Nota | Hallazgo principal |
|---|---|---|
| Accesibilidad | 3/4 | Etiquetas, roles y reducir movimiento correctos; el wordmark no tenía rol de imagen (corregido). TalkBack no probado |
| Rendimiento | 3/4 | Solo transform/opacity con driver nativo; bucles se detienen fuera de foco; sin medir fps en el J7 |
| Tema | 3/4 | Todo sale de `theme.ts`, salvo `icon + 2`, bordes de 3 px y `touchMin * 0.75` heredados |
| Conformidad con la plataforma | 3/4 | Botones de 48 dp, insets seguros, sin gestos del sistema alterados |
| Adaptividad | 2/4 | Solo vertical (app bloqueada así); letra 1.3 verificada; horizontal y tablet no |
| **Total** | **14/20** | Bueno |

## Hallazgos y qué se aplicó
- Aplicado: wordmark con `accessibilityRole="image"`.
- Aplicado: con letra grande la hoja tapaba el pin; se topó su altura (`maxHeight`) y el contenido se desplaza.
- Aplicado: SOS, "Iniciar viaje"/"Llegué", "Finalizar" y Cancelar quedan en el pie fijo de la hoja en `recoger` y `en-curso`.
- Aplicado: calles menores solo desde zoom 15,5 y más separadas; avenidas y anillos en `#E6E6E6` (9,1:1 sobre la calle `#3A3A3A`); calles menores `#A6A6A6` (5,6:1 sobre `#2E2E2E`). Cumple AA.
- Aplicado: se quitó el enlace "Componentes (dev)" del inicio.
- Aplicado: regla R8 `-keepclassmembers enum expo.modules.haptics.arguments.**` vía `expo-build-properties` (R8 está activo por defecto en SDK 58).
- Web-design-guidelines: icon-only con etiqueta (RoundButton, chip de búsqueda oculto por decorativo), loading con "…", regiones `polite`, truncado con `numberOfLines`, safe areas: pasan. No aplica: foco, hover, formularios web, URL, hidratación, theme-color.
- No aplicado: sustituir los valores sueltos (`+2`, bordes de 3) por tokens; mover los avisos del conductor a una cola con prioridad explícita (hoy: cancelación, luego GPS); rediseño completo de recoger/en-curso (otro PR).
- Registrado: horizontal/tablet, TalkBack y `busy` en Android sin probar.

## Verificación en emulador (release x86_64, demo, 360x640 dp, GPS simulado)
Capturas en `/tmp/claude-1000/s/772200974434/scratchpad/ui-base/release/` (todas del APK release; las de `ui-base/*.png` sueltas son del APK de debug). Hechas: pasajero con GPS, con destino y Continuar, con Casa/Trabajo/reciente; arrastre y toque con el mapa moviéndose; conductor En línea fuera de Santa Cruz (Cochabamba) con letra normal y 1.3; recoger, "Iniciar viaje" y PIN, y en curso con letra 1.3; aviso de GPS apagado con letra 1.3. No hechas: aviso de cancelación del pasajero, conductor con letra normal en recoger/en curso con aviso, ni nada en teléfono real.

---

# Auditoría de UI: pasajero (paso 2)

Fecha: 2026-12-15. Rama `feat/ui-pasajero`. Alcance: `app/viaje/{tarifa,esperando,en-camino,en-curso,cancelar,fin}.tsx` y `MapSheet`, `OfferCard`, `Stepper` (FareStepper, StepButton), `CountdownBar`, `Rise`, `QuickMessages`, `RideMap`. Mismo método que el paso 1 (`web-design-guidelines` adaptado a RN e `impeccable audit` nativo, desde el código y capturas; sin PRODUCT.md ni DESIGN.md). No se probó en teléfono ni con TalkBack.

## Puntaje (impeccable audit, nativo)
| Dimensión | Nota | Hallazgo principal |
|---|---|---|
| Accesibilidad | 3/4 | Rol y etiqueta en todos los controles, 48 dp, estado no solo por color. Contraste del rojo de texto sobre la hoja: 4,4:1 (AA pide 4,5) |
| Rendimiento | 3/4 | Solo transform/opacity con driver nativo; una animación por barra; bucles solo en foco. Sin medir fps en el J7 |
| Tema | 3/4 | Salvo `railDot` 10, `railLine` 2 y la barra de 3/2 px, todo sale de `theme.ts` |
| Conformidad con la plataforma | 3/4 | Insets y teclado resueltos (la hoja sube sobre el teclado), atrás de hardware intacto |
| Adaptividad | 2/4 | Letra 1.0 y 1.3 verificadas en 360×640; horizontal y tablet no |
| **Total** | **14/20** | Bueno |

## Aplicado tras la primera ronda de capturas
- Mapa de tarifa: el marco superior dejaba solo ~60 dp al recorrido; se bajó el margen superior de `RideMap` y se ve la ruta.
- Comentario de tarifa: plegado tras "Añadir comentario" (la caja se veía cortada por el pie fijo).
- En camino: título a `title20` (a 1.3 ocupaba dos líneas), línea de socio y vehículo separada, "Placa" como rótulo; "Rechazar" sin dejar hueco de 48 dp.

## Registrado, no aplicado
- Rojo de texto (`danger` `#FF3B30`) sobre `surface` `#242424`: 4,4:1; es el token global. Subirlo afecta a todas las pantallas: decidir en el paso 4.
- Tarifa con teclado abierto: la zona desplazable queda en ~230 dp y el número se ve cortado hasta desplazar. Valorar ocultar el selector de tipo y la ruta mientras se escribe.
- Mensajes rápidos: a 360 dp el segundo chip queda cortado por el botón de llamar (desplazamiento horizontal). Valorar chips más compactos.
- A3/A4 sin implementar por falta de dato o de API: etiqueta de minutos de llegada (el backend no calcula ETA por oferta ni por conductor), chips de precio de cada oferta sobre el mapa (no hay posición del conductor ofertante), ruta conductor a recogida y taxi que se desliza (un `Marker` de MapLibre no se anima con driver nativo). En su lugar: distancia al conductor en el título.
- La barra de cuenta regresiva parte llena con lo que quedaba al ver la oferta por primera vez; no es la vigencia total (el cliente no la recibe).
- `fin` monta un mapa más (el mismo patrón que el resto del viaje); la pila ya conserva inicio y pantallas previas montadas.
- Valores sueltos sin token: `railDot`, `railLine`, `CountdownBar` (3 y 2 px).
- Reducir movimiento: implementado en `Rise`, `CountdownBar`, `MapSheet`, `PulseDot`, no probado en emulador. Moto (selector y un pasajero) no recorrido.
- web-design-guidelines: icon-only con etiqueta, regiones `polite`, `inputMode` numérico, estados deshabilitados anunciados, truncado: pasan. El placeholder "Ej.: estoy en la puerta azul" no termina en "…" (heredado). No aplica: foco, hover, URL, hidratación, theme-color.

## Decisiones de producto a confirmar
- SOS visible desde que se acepta la oferta (A4 lo muestra así); antes solo aparecía al llegar el conductor.

## Verificación en emulador (release x86_64, demo, 360×640 dp, GPS simulado)
Capturas en `/tmp/claude-1000/s/772200974434/scratchpad/ui-pasajero/` (`f10-*` letra 1.0, `f13-*` letra 1.3; `seq*` recorrido de en camino, llegó, en curso y fin).

---

# Auditoría de UI: conductor (paso 3)

Fecha: 2026-12-15. Rama `feat/ui-conductor`. Alcance: `app/conductor/{solicitud,esperando,recoger,en-curso,cobro,ganancias}.tsx`, `components/driver/MapTools.tsx` (nuevo) y `Countdown` (variante tipográfica). Mismo método que los pasos 1 y 2: `web-design-guidelines` (reglas de Vercel traídas de su fuente, aplicadas a RN; lo exclusivo de web se marca no aplica) e `impeccable audit` en variante nativa, desde el código y las capturas; sin PRODUCT.md ni DESIGN.md (se tomó `theme.ts`). No se probó en teléfono ni con TalkBack.

## Puntaje (impeccable audit, nativo)
| Dimensión | Nota | Hallazgo principal |
|---|---|---|
| Accesibilidad | 3/4 | Etiqueta y rol en cada control; el estado del contraoferta va por borde y `accessibilityState`, no solo por color; el "llamar" bloqueado por `busy` no anuncia estado deshabilitado |
| Rendimiento | 3/4 | Solo transform/opacity con driver nativo; la barra del pedido es una sola animación. Sin medir fps en el J7 |
| Tema | 3/4 | Salvo el punto de 10 px, la línea de 2 px y el ancho de 96 de "Contraofertar", todo sale de `theme.ts` |
| Conformidad con la plataforma | 3/4 | Insets, atrás de hardware y confirmaciones intactos; `Switch` nativo para el recargo |
| Adaptividad | 2/4 | Letra 1.0 y 1.3 en 360×640; horizontal y tablet no |
| **Total** | **14/20** | Bueno |

## Aplicado
- Pedido (A5): barra de cuenta regresiva, tarifa a 40 px, cuenta atrás a 32 px (rojo en los últimos 5 s), recorrido con punto y pin, "Aceptar" en verde fijo abajo, contraofertas +1/+2/+5/Otro en una fila y recargo como interruptor. Ignorar pasa a texto.
- Esperando: mapa con el pedido que se ofertó (leído de la caché de pedidos cercanos) y hoja con la oferta, "Vence en" y barra.
- Recoger y en curso: SOS (con texto), llamar y navegar salen del pie y pasan a controles sobre el borde de la hoja; el pie queda con la acción principal y Cancelar en texto rojo.
- Cobro: el monto manda (56 px); se conservan el QR grande, "Recibí en efectivo" y "Recibí por QR".
- Ganancias: total sin tarjeta, filas con línea fina en lugar de tarjetas, entrada escalonada.
- Tras la primera ronda de capturas: el mapa del pedido y de esperando reservan más alto (el punto de recogida quedaba tapado por la hoja); en curso ya no repite el destino (el banner lo dice) salvo cuando el aviso de GPS lo oculta.

## Registrado, no aplicado
- Cuenta atrás en segundos corridos ("291 s"): lee mejor como m:ss, pero `Countdown` y su anuncio al lector de pantalla dependen de ese formato; cambiarlo es un PR aparte.
- El pedido no trae la distancia del viaje (A5 muestra "3,0 km"): el servidor solo da la distancia conductor-pasajero. Se muestra tipo de vehículo y zona.
- Haptica de aviso al entrar un pedido: ya existe `Vibration.vibrate` en `useDriverPhase`; no se sumó `hapticWarn` para no vibrar dos veces.
- Esperando sin mapa si la caché de pedidos cercanos ya no tiene el pedido (se recarga la app con la oferta viva): la hoja queda sobre fondo liso.
- `MapTools`: "Llamar" bloqueado por `busy` es un no-op sin estado deshabilitado anunciado (RoundButton no tiene `disabled`).
- Contraste del rojo de texto sobre `surface` (4,4:1) y valores sueltos sin token: igual que el paso 2.
- web-design-guidelines: icon-only con etiqueta, `Switch` con etiqueta, regiones `polite`/`assertive` del vencimiento, truncado con `numberOfLines`, safe areas, estados deshabilitados: pasan. `autoFocus` del PIN heredado y justificado. No aplica: foco, hover, URL, hidratación, theme-color.

## Verificación en emulador (release x86_64, Supabase local, 360×640 dp)
Capturas en `~/Documents/taxi-24-septiembre-capturas/ui-conductor-2026-12-15/` (`01`-`11` letra 1.0; `12`-`18` letra 1.3). Recorrido real contra el Supabase local: conductor aprobado en línea, pedido creado con `create_ride`, oferta, `accept_offer`, "Llegué", PIN (leído de `private.ride_pins`), en curso, cobro (en efectivo y por QR), calificación y ganancias. Hecho con letra 1.0 y 1.3. No hecho: reducir movimiento, el pedido vencido, el recargo de recogida (el pedido de prueba no lo tenía), moto, pantalla sin mapa, el aviso de GPS en en-curso, ni nada en teléfono o con TalkBack. La ruta por calles no se dibujó (la función `geo` no corre en local): línea recta y "—" en minutos restantes.
