# Legales: estado, lo que falta y borrador de "Seguridad de los datos" de Play

**Responsable:** Vyro, como empresa (decisión del CTO, 2027-01-01). Páginas: `/privacidad/`, `/terminos/` y `/eliminar-cuenta/` en `apps/landing/`. Son HTML sin compilación: se editan ahí mismo. Mientras falte un dato, las tres muestran el aviso de borrador.

**No reemplaza la revisión de un abogado.** Nadie con título de abogado ha leído estos textos.

## 1. Datos que faltan (los da el CTO)
Buscar `[Pendiente:` en `apps/landing/` y reemplazar: **razón social, NIT, domicilio, correo de contacto, teléfono y WhatsApp**. El correo debe ser de la empresa, no personal: queda público. Al completarlos, borrar el `<aside>` de borrador y el texto «(borrador)» de la versión.

**Antes de quitar el aviso de borrador:** el ingreso de la app tiene que mostrar y enlazar los dos textos. Las páginas dicen «al registrarte das tu consentimiento» y los APK entregados hasta la versión 6 no muestran nada.

### Decisiones que tomé al redactar y el CTO puede cambiar
| Tema | Texto | Por qué |
|---|---|---|
| Edad mínima | 18 años | Capacidad para contratar; evita tratar datos de menores |
| Respuesta a reclamos | 10 días hábiles | Plazo que una empresa chica puede cumplir |
| Conservación de viajes, SOS y calificaciones | Hasta 5 años | Reclamos y seguridad. **El borrado a los 5 años no está programado**: hacerlo antes de enero de 2032 |
| Cobro al conductor | Nada durante el piloto; aviso de 30 días antes de cobrar | El CTO dijo que el piloto corre hasta tener ingresos con los conductores |
| Juzgados | Santa Cruz de la Sierra, salvo que la ley dé otra opción | Sede de operación |

### Base legal consultada el 2027-01-01
- **Ley 453, artículo 22** (texto leído en lexivox.org): son nulas las cláusulas que exoneran al proveedor o le dejan cambiar el contrato por su cuenta. Por eso se quitó «se ofrece como está» y «si sigues usando Vyro, aceptas la versión nueva».
- **Constitución, artículo 130:** acción de protección de privacidad. Citada en la política.
- **Ley de protección de datos:** según prensa de noviembre de 2026, Bolivia no tiene una ley general; hay un proyecto en la Asamblea. Revisar la política si se promulga.
- **No verificado:** el texto del artículo 56 del reglamento de la Ley 164 (DS 1793), que según fuentes secundarias exige consentimiento expreso.

### Permisos para operar (por confirmar con la ATT y la Secretaría Municipal de Movilidad Urbana)
Reglamento de la Ley municipal 1216 de Santa Cruz (documento GL-2019-002, leído completo en los artículos de taxi y moto). **No verificado si sigue vigente con ese texto**; hubo modificaciones en 2020.
- **Artículo 140:** el registro de vehículos de taxi pide, entre otros, una autorización de la ATT para usar plataformas tecnológicas (aplicaciones).
- **Artículos 139 y 148:** el conductor se registra con certificado de afiliación a un sindicato, asociación, cooperativa **o empresa**, y la autorización de operación se da a una persona jurídica.
- **Artículo 147:** un conductor o vehículo no puede estar registrado en dos instituciones.
- **Modalidades y artículo 262:** la mototaxi figura como servicio **fuera del quinto anillo**, con parada autorizada, casco para los dos y chaleco reflectivo.

## 2. Hallazgos de privacidad del código

(Auditoría de diciembre de 2026. Donde dice «sindicato», hoy es Vyro; las rutas de las páginas eran las del panel.)

Cada uno es algo que convendría prometer y el código no cumple, o un riesgo. Los textos **no** prometen lo que no existe.

| # | Severidad | Hallazgo | Dónde | Qué dice la página |
|---|---|---|---|---|
| F1 | Alta (bloquea Play) | No hay forma de que el sindicato elimine una cuenta a pedido: `delete_my_account()` usa `auth.uid()` y el panel no tiene RPC de baja. Hoy solo se podría con SQL a mano y service role. Play exige un canal de baja sin app que funcione | `supabase/migrations/20261203000200_delete_my_account.sql`; RPC `admin_*` | Promete que el sindicato verifica y elimina. Hay que construir `admin_delete_account` (o un procedimiento documentado en `runbook-admin.md`) antes de publicar |
| F2 | Alta | No existe ningún plazo de borrado: viajes, `ride_track_points`, `ride_offers`, `ride_messages`, `ratings`, `sos_events` y `admin_audit` se guardan sin límite. Solo se purgan `push_outbox` (1 día) y contadores de geo | `cron.schedule` solo en `vyro-expire-stale` y `vyro-push-sos` | No promete plazo: lo deja como `plazoConservacion` pendiente y dice "hoy no existe un borrado automático" |
| F3 | Media-alta | Tras eliminar la cuenta se conservan origen y destino exactos y en texto, y el recorrido. Sin nombre, pero una dirección de casa identifica. Además `vehicles` (placa, marca, modelo, color, año, RUAT) queda ligada al id anonimizado y la placa sigue ocupada | `delete_my_account` solo anula `owner_name` | Lo dice sin eufemismos en "Qué se conserva" (`/eliminar-cuenta/`). Opción: redondear o borrar `origin/destination` y `ride_track_points` de cuentas eliminadas pasado un plazo |
| F4 | Media | Nombre y teléfono no se pueden corregir desde la app: `profileName.ts` solo escribe si el nombre está vacío y Perfil no edita el teléfono (`phone.tsx` es del alta) | `apps/mobile/src/lib/profileName.ts:24`, `app/perfil.tsx` | Dice que hoy se pide al sindicato, que tampoco tiene herramienta. Falta rectificación |
| F5 | Media | Última posición del conductor (`driver_locations`) queda guardada indefinidamente al desconectarse; solo se borra con la cuenta | `driver_locations` | Dice "una última posición, que se reemplaza" y que se guarda "mientras tengas cuenta" |
| F6 | Media | Contacto de confianza: datos de un tercero sin su consentimiento ni aviso. Un administrador ve su nombre y teléfono en un SOS | `private.trusted_contacts`, `admin_get_sos_contact` | Pide al usuario tener el acuerdo de esa persona y ofrece quitarla por correo |
| F7 | Media | Sesión de Supabase en AsyncStorage sin cifrar (decisión documentada, `allowBackup: false`) | `docs/decisiones.md` 2026-11-26 | Lo declara en "Seguridad" |
| F8 | Media | Los avisos de pedido a conductores llevan origen, destino y tarifa a Google (FCM) | `supabase/functions/push/lib.ts:78` | Declarado en "Servicios de terceros" |
| F9 | Media | El teléfono de contacto no se verifica; el enlace de viaje en vivo funciona para cualquiera que lo tenga | decisiones 2026-11-26 y 2026-12-12 | Declarado |
| F10 | Baja | `docs/decisiones.md` (repo público) contiene correos personales del CTO y otra cuenta de Google. Datos personales en un repo público | `docs/decisiones.md`, `docs/handoff.md` | No se copiaron a ninguna página. Conviene sacarlos del repo |
| F11 | Baja | FAQ de la app dice que cancelar baja la calificación (el código no lo hace); el diálogo de eliminación menciona "foto" y no hay foto de perfil en la app | `commonExtras.ts`, `perfil.tsx` | Los términos solo dicen que el sindicato "puede revisar" a quien cancela mucho |
| F12 | Baja | La eliminación no revoca el acceso de la app en la cuenta de Google del usuario | — | La página explica cómo hacerlo |
| F13 | Info | Sentry (etapa 7 del plan) aún no está integrado. Al sumarlo, actualizar "Lo que no hacemos" (hoy dice que no hay herramientas de análisis) y la sección de datos | `docs/plan-produccion-final.md` | — |

### Estado de los hallazgos (2026-12-31)
- **F1 resuelto** (#80): baja pedida al sindicato desde el panel, `admin_delete_account`.
- **F2 en parte** (#92): el recorrido GPS se borra a los 30 días. Viajes, SOS y calificaciones siguen sin plazo: la política promete hasta 5 años y falta programar el borrado.
- **F4 y F5:** los textos ya dicen que nombre y teléfono se corrigen en Perfil, y que la última posición se borra a los 30 días. El borrado a los 30 días ya está en producción (#98). La edición en Perfil está mergeada (#100) y llega con el próximo APK: **publicar las páginas junto con ese APK o después.**
- **F10 resuelto** en los documentos (#74); los correos siguen en el historial de git.
- **F13:** Sentry está integrado en la app pero apagado sin DSN. Antes de activarlo, actualizar "Lo que no hacemos" y el formulario de Play.
- **Corregido:** la página decía que cerrar sesión en otro dispositivo protegía un teléfono perdido. No es así: el cierre solo afecta al teléfono donde se hace.
- El QR de cobro y el borrado de `driver-qr` ya están en producción (#76).

## 3. Qué contrasté y con qué código (resumen)

- Datos de la cuenta, teléfono sin verificar, perfil: `init_schema`, `contact_phone`, `googleSignIn.ts`.
- Visibilidad entre partes y teléfono solo en asignado, llegó y en curso: `get_ride_contact`.
- Enlace en vivo (12 h, 2 h tras el fin, sin teléfono, tarifa ni PIN): `trip_shares.sql` (`get_shared_trip`), `tripShare.ts`, `viaje-view.tsx`.
- SOS (ubicación, aviso sin datos, contacto visible a admin): `sos.sql`, `push/lib.ts:94`, `runbook-push.md`.
- Ubicación del conductor (15 s y 6 s, servicio en primer plano, sin permiso en segundo plano, una fila + recorrido): `driverCore.ts:203`, `useDriver.ts:394`, `app.json`, `upsert_driver_location`.
- Documentos, 5 MB, bucket privado, 8 tipos: `storage_driver_docs.sql`, `document_type_inspection.sql`. QR: migración de `feat/cobro-qr`.
- Calificaciones: el calificado no ve filas, solo promedio: `ratings.sql`.
- Baja: `delete_my_account` y `delete-account/lib.ts`.
- Terceros: `geo/lib.ts` (Geoapify), `vyro-dark.json` (OpenFreeMap), `push` (FCM), `supabase` `sa-east-1` en `docs/arquitectura.md`. Países de Geoapify y OpenFreeMap: política de cada uno leída el 2026-12-12 (UE con Hetzner; Alemania y Finlandia). La política de Geoapify no nombra el país de la empresa.
- **No verificado:** qué campos del perfil de Google guarda Supabase exactamente (el texto dice nombre y correo); que el pasajero no envía ubicación continua (se vio solo el código de `index.tsx` y `sosPosition`); lo que muestra el panel admin en cada pantalla (se leyeron las RPC, no la UI); cifrado en reposo de Supabase; nada se probó en teléfono.

## 4. Registro de aceptación con versión y fecha (diseño propuesto, no implementado)

- Tabla `public.legal_acceptances (user_id uuid references profiles on delete restrict, doc text check (doc in ('terms','privacy')), version text, accepted_at timestamptz default now(), primary key (user_id, doc, version))`. RLS: el usuario lee las suyas; sin insert directo.
- RPC `accept_legal(p_version text)` SECURITY DEFINER: rechaza anónimos y cuentas eliminadas, valida la versión contra una lista permitida e inserta idempotente.
- La app lee la versión vigente de una constante junto a `LEGAL_BASE_URL`.
- Flujo: tras el login, si no hay fila de la versión vigente, pantalla de aceptación con los dos enlaces; sin aceptar no se pide viaje ni se pone en línea (guardas en `create_ride` y `upsert_driver_location`). Al cambiar la versión se vuelve a pedir.
- `delete_my_account` conserva las filas (prueba de aceptación), ya sin nombre.
- La versión actual es "1.0 (borrador)": no debe registrarse aceptación hasta tener versión final.

## 5. Borrador de "Seguridad de los datos" (Google Play)

Borrador a revisar al llenar el formulario. "Compartido" en el sentido de Play: transferencia a un tercero que no actúa solo como encargado. Los proveedores que procesan por cuenta del sindicato (Supabase, Geoapify, FCM) no cuentan como compartir según la guía de Play; confirmarlo en el formulario.

| Tipo de dato Play | ¿Se recoge? | ¿Se comparte? | ¿Opcional? | Para qué |
|---|---|---|---|---|
| Nombre | Sí | No (lo ve la otra parte del viaje) | No | Funcionalidad: identificar a la persona en el viaje |
| Correo | Sí (de Google) | No | No | Cuenta y autenticación |
| ID de usuario | Sí | No | No | Cuenta |
| Teléfono | Sí | No (lo ve la otra parte del viaje) | Pasajero: necesario para pedir un viaje; conductor: necesario | Contacto durante el viaje |
| Dirección (origen y destino en texto) | Sí | Geoapify (encargado) | No para viajar | Pedir y cotizar viajes |
| Otra información personal: CI, licencia, n.º de socio, dueño del vehículo | Sí, solo conductores | No | No para conductores | Verificar al conductor |
| Ubicación precisa | Sí | No (la ven la otra parte, el enlace de viaje y el sindicato) | Pasajero: al pedir; conductor: obligatoria | Funcionalidad principal y seguridad (SOS) |
| Ubicación aproximada | Sí (misma recogida) | No | — | Idem |
| Fotos | Sí, solo conductores (documentos, vehículo, selfie) | No | No para conductores | Verificación del conductor |
| Información financiera | Solo el QR de cobro y la forma de cobro declarada. No hay pagos en la app | No | Sí | Que el pasajero pague al conductor |
| Mensajes | Frases fijas entre pasajero y conductor | No | Sí | Coordinar la recogida |
| Contenido del usuario | Comentarios de calificación (280 caracteres) | No | Sí | Seguridad y calidad |
| Contactos | No se leen los de la agenda. El usuario escribe un contacto de confianza | No | Sí | SOS y aviso por WhatsApp |
| ID de dispositivo u otros | Sí, código de notificaciones de FCM | Google (encargado) | No para recibir avisos | Avisos de pedidos |
| Actividad en la app, rendimiento, diagnósticos | No (hasta integrar Sentry, F13) | — | — | — |

Prácticas de seguridad: datos cifrados en tránsito (sí); el usuario puede pedir la eliminación (sí, desde la app y por la URL de `/eliminar-cuenta/`); cifrado en reposo: no verificado; revisión de seguridad independiente: no.

Declaraciones aparte de Play: ubicación en segundo plano (el conductor envía con un servicio en primer plano; el permiso «Permitir todo el tiempo» no se pide, ver `decisiones.md` 2026-12-02), y política de privacidad en `/privacidad/`.
