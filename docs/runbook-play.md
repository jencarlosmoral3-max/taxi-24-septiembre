# Runbook: publicar Vyro en Google Play

Complementa [`runbook-release.md`](runbook-release.md) (clave, AAB y APK). Requisitos leídos en las páginas de Google el 2026-12-31; están enlazados al final. Google los cambia: confirmarlos en Play Console al llenar cada formulario.

## Qué bloquea la publicación hoy
| Falta | Quién |
|---|---|
| Datos legales del sindicato y revisión del abogado (PR #75, `docs/legales-pendientes.md`) | Sindicato y CTO |
| Clave de firma, entorno `android-release`, secretos y variables | CTO, [`runbook-release.md`](runbook-release.md) pasos 1 a 4 |
| Cuentas de prueba para el revisor (ver "Acceso para revisores") | CTO |
| Video del servicio de ubicación | CTO, con el teléfono |
| Repetir las capturas de viaje y pedido con la línea de ruta (las demás están listas) | Claude |

## Qué cuenta usar
- Las cuentas **personales creadas después del 13 de noviembre de 2023** deben hacer una prueba cerrada con **12 testers inscritos 14 días seguidos** antes de pedir acceso a producción. Las personales anteriores no.
- La página no menciona a las cuentas de organización. **No verificado** si quedan exentas: mirarlo en Play Console.
- **Pendiente del CTO:** decir de qué tipo es la cuenta existente y cuándo se creó. Si aplica la regla, conviene reclutar unos 20 testers (choferes y familiares), porque deben seguir inscritos los 14 días.
- Recomendación: que la cuenta sea del sindicato como organización. El nombre del desarrollador se muestra en la ficha.

## Repartir el APK por WhatsApp en 2027
Google extiende a todo el mundo durante **2027** la verificación de desarrolladores: en teléfonos Android certificados, una app solo se instala con normalidad si su desarrollador está verificado y el paquete está registrado. Rige desde el 30 de septiembre de 2026 en Brasil, Indonesia, Singapur y Tailandia; no hay fecha publicada para Bolivia.
- Para no perder ese canal: verificar la identidad y registrar `bo.vyro.app` con la **clave de subida** definitiva (la que firma el APK de WhatsApp). Play firma con otra clave.
- Sin registro quedan el flujo avanzado, con más pasos para el usuario, o la distribución limitada, de hasta 50 dispositivos.

## Ficha
| Campo | Límite | Texto propuesto |
|---|---|---|
| Nombre | 30 | Vyro: taxi y moto |
| Descripción corta | 80 | Pide taxi o moto del sindicato y ofrece tu tarifa. Conductores verificados. |
| Categoría | — | Mapas y navegación (alternativa: Viajes y guías) |
| Correo de contacto | — | **Pendiente:** correo del sindicato, no uno personal |
| Política de privacidad | — | `/privacidad/` del sitio público (PR #75) |
| Eliminación de cuenta | — | `/eliminar-cuenta/` del sitio público (PR #75) |

Descripción completa (límite de 4.000 caracteres):

> Vyro es la app de taxis y motos del Sindicato 24 de Septiembre.
>
> Tú propones la tarifa. Dices a dónde vas, ofreces cuánto pagar y los conductores cercanos aceptan o te hacen otra oferta. Eliges la que prefieras.
>
> Sabes con quién viajas. Antes de aceptar ves el nombre del conductor, su calificación, la placa, el número de socio y si tiene vigentes el SOAT y la inspección. El sindicato revisa los documentos de cada conductor antes de aprobarlo.
>
> Viajas acompañado:
> • Un PIN confirma que subes al vehículo correcto.
> • Comparte tu viaje con un enlace: tu familia ve el recorrido sin instalar nada.
> • El botón SOS avisa al sindicato con tu ubicación.
> • Guarda un contacto de confianza.
>
> Pagas directo al conductor, en efectivo o con su QR. Vyro no cobra ni guarda tarjetas.
>
> ¿Eres conductor del sindicato? Regístrate en la misma app, envía tus documentos y, cuando te aprueben, ponte en línea para recibir pedidos.
>
> El botón SOS no reemplaza a la Policía (110). Vyro necesita conexión a internet y usa tu ubicación para fijar el punto de recogida.

No afirmar en la ficha cosas que la app no hace: tiempo estimado de llegada, pago con tarjeta, soporte las 24 horas.

Imágenes:
| Pieza | Requisito | Estado |
|---|---|---|
| Ícono | 512 × 512, PNG de 32 bits, hasta 1 MB | Listo: [`play/icono-512.png`](play/icono-512.png) |
| Gráfico de funciones | 1024 × 500, JPEG o PNG sin transparencia | Listo: [`play/grafico-1024x500.png`](play/grafico-1024x500.png), con el mapa de la app y su atribución |
| Capturas de teléfono | 2 a 8, entre 320 y 3840 px por lado, 9:16 | Seis listas a 1080×1920 con datos ficticios en `~/Documents/taxi-24-septiembre-capturas/play-2026-12-31/`. Las de viaje y pedido se tomaron sin la línea de ruta: conviene repetirlas con el servicio de rutas activo. Google sugiere al menos 4 de 1080 px o más |

Orden de capturas: inicio, tarifa, ofertas, en camino con PIN, viaje compartido, pedido del conductor, ganancias. Solo personas, placas y teléfonos ficticios.

## Contenido de la app (App content)
- **Seguridad de los datos:** borrador en `docs/legales-pendientes.md`, sección 5 (PR #75). Si se activa Sentry, declarar antes "Registros de fallos" y actualizar `/privacidad/`.
- **Anuncios:** no. **Compras en la app:** no. **Público objetivo:** según `edadMinima`, pendiente del sindicato. No marcar edades infantiles.
- **Funciones financieras:** la app no procesa pagos. Solo guarda la imagen del QR de cobro del conductor y la forma de pago que él declara.
- **Servicio en primer plano, tipo `location`:**
  - Caso de uso: navegación y seguimiento de viajes.
  - Texto: "Mientras el conductor está en línea o lleva a un pasajero, Vyro envía su ubicación para mostrarle pedidos cercanos y para que el pasajero siga el viaje. Empieza cuando el conductor toca «En línea», muestra un aviso permanente y termina al desconectarse. Si se interrumpe, el conductor deja de recibir pedidos y el pasajero deja de ver el taxi."
  - Video (30 a 60 s, subido a YouTube como no listado): abrir como conductor aprobado, tocar "En línea", mostrar el aviso de Android, salir al inicio del teléfono, volver, aceptar un pedido, recorrer un tramo y desconectarse.
- **Ubicación en segundo plano:** no se declara. La app no pide `ACCESS_BACKGROUND_LOCATION` (comprobado en el manifiesto).

## Acceso para revisores
La app solo entra con Google, así que el revisor necesita cuentas reales que funcionen:
1. Crear dos cuentas de Google exclusivas: pasajero y conductor. No usar cuentas personales.
2. Entrar una vez con cada una, registrar celular y nombre, y aprobar al conductor desde el panel con un vehículo de prueba.
3. En App content > Sign-in details, cargar correo y contraseña de ambas y estas instrucciones: "Toque «Continuar con Google» e ingrese con la cuenta indicada. Para probar un viaje hacen falta dos teléfonos: uno como pasajero y otro como conductor en línea a menos de 3 km."
4. Riesgo: Google puede pedir una verificación al entrar desde otro país y el revisor quedaría afuera. Si rechazan por acceso, hará falta un ingreso de prueba con correo y contraseña solo para esas cuentas. Hoy no existe y es una decisión del CTO.
5. Las cuentas quedan en la base real. Un pasajero real podría recibir una oferta del conductor de prueba si está en línea: dejarlo desconectado.

## Permisos
Leídos del manifiesto final del build del 2026-12-31 (`aapt2 dump badging`, `targetSdk` 36, que cumple lo exigido desde el 31 de agosto de 2026).
| Permiso | Uso |
|---|---|
| `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` | Punto de recogida, pedidos cercanos y seguimiento |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` | Conductor en línea |
| `CAMERA` | Fotos de documentos del conductor |
| `POST_NOTIFICATIONS`, `c2dm.RECEIVE` | Avisos |
| `VIBRATE`, `WAKE_LOCK`, `RECEIVE_BOOT_COMPLETED`, red | Avisos y conexión, los agregan las bibliotecas |
| `READ/WRITE_EXTERNAL_STORAGE` | Solo hasta Android 12L, para elegir fotos |

Quitados porque la app no los usa: `RECORD_AUDIO` (lo agregaba `expo-image-picker`) y `SYSTEM_ALERT_WINDOW` (lo agrega la plantilla de Expo). Si una dependencia nueva los vuelve a sumar, comparar contra esta tabla antes de publicar.

## Pasos
1. Resolver la tabla "Qué bloquea la publicación hoy".
2. Crear la app en Play Console: nombre, español (Latinoamérica), aplicación, gratuita. Aceptar Play App Signing.
3. Lanzar el workflow `Android release` y subir el AAB a **Prueba interna**.
4. Copiar el SHA-1 y SHA-256 de la clave de firma de Play a Google Cloud y Firebase (paso 4 de `runbook-release.md`). El ingreso con Google no depende de ellas (va por el navegador); sí los avisos push si la API key de Android está restringida a la app.
5. Probar desde Play en el J7: ingreso, viaje completo, aviso con la app cerrada y SOS.
6. Completar ficha y App content. Pasar a **Prueba cerrada** con los testers.
7. Cumplido el plazo, pedir acceso a producción y publicar por etapas (20 %, 50 %, 100 %).
8. Subir la versión mínima en el panel solo cuando la nueva ya se pueda descargar.

## Fuentes
- [Imágenes de la ficha](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en) · [Textos de la ficha](https://support.google.com/googleplay/android-developer/answer/9859152?hl=en)
- [Prueba cerrada para cuentas personales nuevas](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)
- [Servicios en primer plano](https://support.google.com/googleplay/android-developer/answer/13392821?hl=en) · [Datos de ingreso para revisores](https://support.google.com/googleplay/android-developer/answer/9859455?hl=en)
- [Nivel de API exigido](https://developer.android.com/google/play/requirements/target-sdk) · [Verificación de desarrolladores](https://developer.android.com/developer-verification/guides?hl=en)
