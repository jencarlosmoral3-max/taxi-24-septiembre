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
