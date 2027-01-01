# Plan: rediseño visual "El mapa manda" (etapa 2)

Elegida por el CTO el 2026-12-12: **propuesta A completa**, sin mezclar con la B. Parte de [`plan-produccion-final.md`](plan-produccion-final.md). Diseño de referencia, con medidas exactas a 360×640: [`diseno/mapa-manda/`](diseno/mapa-manda/) (`A1` a `A7`, HTML y PNG).

## Objetivo
Que en un teléfono de 360 dp se vea y se pueda hacer lo importante sin desplazar: comparar dos ofertas y aceptar, ajustar la tarifa, leer placa y PIN con el mapa visible, y decidir un pedido en segundos.

## Lenguaje
- El mapa ocupa el fondo. Una sola hoja inferior, pegada al borde, con lo que se decide ahora. Nada de tarjetas dentro de tarjetas: se separa con espacio y líneas finas.
- **Una acción principal por pantalla.** Amarillo en el pasajero; verde para aceptar y "En línea" en el conductor. Lo secundario va en gris o como texto.
- Los números mandan: tarifa, minutos, placa y PIN son lo más grande de su pantalla.
- Controles sobre el mapa: botones redondos de 48 dp. Sin filas de botones enormes del mismo peso.
- Colores, tipografía, radios y medidas siguen saliendo de `src/theme/theme.ts`.

## Movimiento
`Animated` con driver nativo, solo `transform` y `opacity`. Sin librerías de animación nuevas; solo se suma `expo-haptics`.
| Qué | Cómo |
|---|---|
| Hoja al entrar o cambiar de estado | sube 28 dp y aparece, 320 ms, bezier(.16,1,.3,1) |
| Ofertas y filas nuevas | suben 16 dp y aparecen, 280 ms, escalonadas cada 70 ms (máximo 200 ms) |
| Presionar un botón | escala .97 en 90 ms |
| Cuenta regresiva | barra `scaleX` lineal de una sola animación; el texto cambia una vez por segundo |
| Punto de recogida | onda cada 2 s |
| Taxi | se desliza entre posiciones, en lugar de saltar |
| Háptica | suave al aceptar, confirmar y recibir oferta; de aviso al llegar el conductor o entrar un pedido |

Con "reducir movimiento" todo aparece en su estado final, sin bucles. Los bucles se detienen fuera de foco: el J7 es el teléfono objetivo.

## Pasos (un PR cada uno)
1. **Base:** tokens de movimiento, `Button` (presión y `busy` pegado), hoja del mapa, botón redondo, barra de cuenta regresiva, recorrido origen-destino, ajuste con − y +, nombres de calles en el mapa. Se estrena en el inicio del pasajero (A1) y el del conductor (A6).
2. **Pasajero:** tarifa (A2), ofertas (A3), en camino (A4), en curso, cancelar y fin.
3. **Conductor:** pedido (A5), esperando, recoger, en curso, cobro y ganancias.
4. **Comunes:** onboarding, acceso, registro, perfil, historial, soporte, solicitud de conductor y SOS.

El tour (A7) es la etapa 6. Los mensajes rápidos de A4 son la etapa 4: hasta entonces esa fila no se muestra.

**Estado (2026-12-31):** los cuatro pasos y el tour están hechos (#91, #95, #96 y #100; la base se mergeó antes).

## Trampas
- Las guardas y la lógica de datos no se tocan: cambian presentación y composición.
- La app debe servir con letra del sistema grande: si no entra, la hoja se desplaza y la acción principal queda fija abajo.
- `expo-haptics` es nativo: exige un APK nuevo.
- Las capturas ya no salen del modo demo (se quitó de la app, #93). Se hacen contra el Supabase local: `supabase start`, un pasajero y un conductor aprobado sembrados con `supabase-js` (la config local necesita `auth.email.enabled = true`, solo en la copia de trabajo), el APK release x86_64 apuntando a `http://10.0.2.2:54321` con `usesCleartextTraffic`, la sesión inyectada en `RKStorage` del emulador (sin tocar el código del producto) y el viaje movido con RPC (`create_ride`, `accept_offer`) mientras el conductor opera desde la pantalla.

## Verificación
`pnpm typecheck`, `pnpm lint`, self-checks, y capturas en emulador a 360×640 contra el Supabase local, con letra normal y grande, y sin animaciones. Gate de UI: `web-design-guidelines` e `impeccable audit`.
