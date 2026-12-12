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
