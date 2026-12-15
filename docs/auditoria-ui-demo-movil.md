# Auditoría de UI: modo demo de la app móvil (2026-12-10)

> **Obsoleto (2026-12-15):** el modo demo se quitó de la app móvil; ver `docs/decisiones.md`. Se conserva como historia.


Gate de UI (skill `ui-workflow`) que no se corrió en el PR #66. Se corrió después, sobre el APK release y no sobre el dev client:
- `web-design-guidelines`: reglas bajadas el 2026-12-10, aplicadas solo donde valen para React Native.
- `impeccable audit`, en su variante nativa (`audit.native.md`).

Alcance: `login.tsx`, la franja de demo de `_layout.tsx`, `conductor/recoger.tsx`, `LocationBanner.tsx`, más todo lo que se vio en el recorrido.

## Cómo se verificó
- **APK release:** compilado de `main` 85156f2 con el fix de este PR, con armeabi-v7a, arm64-v8a y x86_64. El x86_64 hace falta para el emulador: sin él, el APK release se cierra al abrir con `couldn't find DSO to load: libreactnative.so`. Pasa igual con `vyro-2026-12-09` y `vyro-demo-2026-12-01`.
- **Emulador:** `quivo_trufi3`, con pantalla del Samsung J7 simulada (`wm size 720x1280`, `wm density 320`, o sea 360×640 dp).
- **Recorrido hecho:**
  - Login, "Probar la app (demo)" y permiso de ubicación.
  - Pasajero: Ventura Mall, tarifa Bs 14, 3 ofertas, aceptar, PIN 4821, viaje y fin; calificó.
  - Perfil, cambio a Conductor y "en línea".
  - Conductor: solicitud, aceptar Bs 16, recoger, Llegué, PIN malo ("Te quedan 4 intentos") y PIN correcto, en curso, finalizar, cobro y omitir calificación. Ganancias pasó a Bs 34 y 2 viajes.
  - Cerrar sesión, que vuelve al login.
- **Capturas:** `~/Documents/taxi-24-septiembre-apk/capturas-demo-movil/release-360dp-2026-12-10/` (18 archivos `r01`…`r18`).
- **Sin tráfico al remoto en demo.** Se consultaron los logs del proyecto `mrhwceepvcjcdntvnsgs` entre 02:31 y 02:38 UTC (sesión demo): 0 registros en `edge_logs`, `auth_logs`, `function_edge_logs` y `realtime_logs`. La misma consulta en las últimas 24 h sí devuelve datos (el último `edge_logs` es de 01:21 UTC), así que el vacío no es un error de la consulta.

## Puntaje (impeccable, nativo)

| # | Dimensión | Puntaje | Hallazgo clave |
|---|---|---|---|
| 1 | Accesibilidad | 3 | Etiquetas completas, error del PIN dentro de la etiqueta del campo; estado "busy" que probablemente queda pegado en `Button` |
| 2 | Rendimiento | sin puntaje | No medido (sin perfilado; arranque y desplazamiento se vieron fluidos en el emulador) |
| 3 | Apariencia y tema | 3 | Todo con tokens de `theme.ts`; app solo oscura por diseño |
| 4 | Conformidad Android | 3 | Diálogos y permisos nativos, botón atrás nativo; nada que delate una web |
| 5 | Adaptación | 2 | A 360 dp: "Navegar" se partía (arreglado en este PR); el aviso de GPS tapa títulos |
| **Total** | | **11/16** | Aceptable a bueno (Rendimiento sin medir) |

**Conformidad:** pasa. Se lee como app nativa: `Alert` y diálogos de permisos del sistema, interruptor nativo, toques de 48 dp o más.

## Hallazgos

- **[P1] Arreglado en este PR: "Navegar" en dos líneas a 360 dp.**
  - Dónde: `app/conductor/recoger.tsx:96-98`.
  - Causa: son tres botones de unos 99 dp cada uno, con el relleno horizontal de 24 de `Button`. Quedan 51 dp para el texto y "Navegar" mide unos 70.
  - Arreglo: estilo `action` con relleno de 4 dp.
  - Verificado en `r13-recoger.png`.
  - Riesgo que queda: con la letra del sistema al máximo (`maxFontSizeMultiplier` 1.4), "Navegar" mide unos 97 dp y vuelve a partirse.
- **[P2] El aviso "Sin señal de GPS" tapa el título en pantallas sin mapa.**
  - Dónde: `components/driver/LocationBanner.tsx:36`. Es flotante (`position: absolute`) en todo el modo conductor salvo el home.
  - Efecto: en "Califica a …", "Viaje terminado" y Perfil tapa el título (`r17-calificar-gps.png`).
  - Origen: es anterior al demo; el demo solo lo bajó bajo la franja.
  - Recomendación: en pantallas sin mapa, ponerlo dentro del contenido, como `LocationBannerInline`. Comando: `/impeccable layout`.
- **[P2] El estado "busy" probablemente queda pegado.**
  - Dónde: `components/Button.tsx:42`, que pasa `accessibilityState={{ busy: !!loading }}`.
  - Visto: después de "Llegué" (`loading` pasa de true a false), los botones "Iniciar viaje" y "Confirmar PIN" quedan con `busy` en el árbol de accesibilidad.
  - No verificado con TalkBack (podría anunciar "ocupado" en un botón libre).
  - Comando: `/impeccable harden`.
- **[P3] Etiqueta "1 viajes" en ganancias.**
  - Dónde: `app/conductor/index.tsx:120`. El texto visible dice "1 viaje", pero la etiqueta de lector de pantalla dice "1 viajes".
  - Comando: `/impeccable clarify`.
- **[P3] Contenido debajo del pliegue a 360 dp.** "Tu tarifa" (`viaje/tarifa`) y el botón "Aceptar" de la primera oferta (`viaje/esperando`) quedan debajo del pliegue. Ambos se alcanzan desplazando (`r05`, `r07`). Se registra; no hay que arreglarlo.

### web-design-guidelines (formato `file:line`)
```
apps/mobile/src/components/driver/LocationBanner.tsx:36 - overlay absolute covers headings on non-map screens
apps/mobile/src/components/Button.tsx:42 - accessibilityState busy may stay set after loading ends
apps/mobile/src/app/conductor/index.tsx:120 - aria label plural mismatch ("1 viajes")
apps/mobile/src/app/conductor/recoger.tsx:96 - text overflow at 360 dp (fixed in this PR)
apps/mobile/src/app/login.tsx - pass
apps/mobile/src/app/_layout.tsx (franja demo) - pass: non-interactive, pointerEvents none, maxFontSizeMultiplier 1.1
```

## Lo que funciona
- La franja "Modo demo · datos ficticios" está en todas las pantallas, sin tapar la barra de estado ni el botón Perfil.
- Los nombres, placas y teléfonos son obviamente ficticios (`DEMO-101`, `+591 00000003`).
- Hay pista "PIN de prueba: 4821" en el conductor.
- Las etiquetas de lector de pantalla son completas: calificación, distancia, tiempo restante, botón SOS.

## No verificado
- TalkBack real.
- Teléfono físico (J7).
- Rendimiento.
- Horizontal.
- Letra del sistema al máximo.
- iOS.
- El emulador no dio ubicación con `geo fix`; hubo que usar un proveedor de prueba. Con eso aparecieron "Sin señal de GPS" (ubicación de prueba quieta) y "Sin conexión" en el home del conductor, que son del emulador y no de la app.
