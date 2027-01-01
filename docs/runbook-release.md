# Runbook: publicar la app Android (AAB para Play y APK firmados con clave propia)

Qué produce el workflow `Android release` (`.github/workflows/android-release.yml`, solo a mano): un **AAB** para Google Play y un **APK ARM** (armeabi-v7a y arm64-v8a, para WhatsApp y teléfonos como el J7), ambos firmados con la **clave de subida** del sindicato. Nunca corre solo ni por un PR. Son dos jobs: `build` compila **sin firmar** y verifica (instala dependencias y corre Gradle; no tiene el entorno ni la clave) y `sign` (único con el entorno `android-release`) solo baja el artefacto sin firmar y lo firma con `zipalign`, `apksigner` y `jarsigner`, sin checkout ni node, y vuelve a verificar. Así el código del repo y de las dependencias nunca comparte runner con la clave.

**Regla de oro:** la clave (`.jks`) y sus contraseñas nunca entran al repo (es público), ni al chat, ni a un correo sin cifrar. Viven en `~/Documents/taxi-24-septiembre-secrets/` y en GitHub como secretos.

**Quien tenga hoy el APK instalado debe desinstalarlo una vez** antes de instalar el nuevo: cambia la firma (hoy es la clave de debug) y Android no deja actualizar encima. Se pierden los datos locales de la app (la cuenta y los viajes están en el servidor).

## 1. Generar la clave (una sola vez, la haces tú)
En una terminal tuya (no en el chat):

```bash
mkdir -p ~/Documents/taxi-24-septiembre-secrets && chmod 700 ~/Documents/taxi-24-septiembre-secrets
keytool -genkeypair -v \
  -keystore ~/Documents/taxi-24-septiembre-secrets/vyro-upload.jks \
  -alias vyro-upload -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Vyro, O=Sindicato, C=BO"
chmod 600 ~/Documents/taxi-24-septiembre-secrets/vyro-upload.jks
```

`keytool` crea un archivo PKCS12 y te pide **una sola contraseña** (la de la clave es la misma que la del archivo; PKCS12 no admite otra distinta). Elige una larga y guárdala en tu gestor de contraseñas **ahora**. Después anota las huellas (son públicas, no son secreto):

```bash
keytool -list -v -keystore ~/Documents/taxi-24-septiembre-secrets/vyro-upload.jks -alias vyro-upload | grep -E "SHA1|SHA256"
```

## 2. Respaldar la clave (dos lugares, distintos)
1. Copia `vyro-upload.jks` a un disco/USB que no sea el de esta máquina.
2. Copia `vyro-upload.jks` + contraseñas + alias a tu gestor de contraseñas (archivo adjunto) o a un almacenamiento cifrado.

**Si se pierde:** con **Play App Signing** (se activa al crear la app en Play; es el valor por defecto) Google guarda la clave de firma real y la nuestra es solo de *subida*: si se pierde, se pide en Play Console > Configuración > Integridad de la app > "Restablecer clave de subida" (lo resuelve Google en días). Los **APK que se reparten por WhatsApp** no tienen esa red: sin la clave no se pueden actualizar y todos deben desinstalar y reinstalar. Por eso dos respaldos.

## 3. Entorno y secretos en GitHub
Repo: `jencarlosmoral3-max/taxi-24-septiembre`. Con `gh` autenticado con tu cuenta.

**a) Crear el entorno protegido** (web): Settings > Environments > New environment > `android-release`. Activar **Required reviewers** (tú) y en **Deployment branches and tags** elegir "Selected branches" > `main`. Así ni una rama ni un PR pueden leer los secretos de la clave, y cada ejecución pide tu aprobación. Solo el job `sign` usa el entorno.

**b) Cargar los secretos** (ningún comando imprime el valor):

```bash
R=jencarlosmoral3-max/taxi-24-septiembre
K=~/Documents/taxi-24-septiembre-secrets
base64 -w0 $K/vyro-upload.jks | gh secret set ANDROID_KEYSTORE_BASE64 --env android-release --repo $R
gh secret set ANDROID_KEY_ALIAS --env android-release --repo $R --body "vyro-upload"
gh secret set ANDROID_KEYSTORE_PASSWORD --env android-release --repo $R   # pide el valor escondido
# Secretos de REPO (sin --env): los usa el job `build`, que no tiene acceso al entorno ni a la clave
gh secret set GOOGLE_SERVICES_JSON --repo $R < $K/google-services.json
# Opcional, solo si activas Sentry y quieres mapas de fuentes:
gh secret set SENTRY_AUTH_TOKEN --repo $R                                 # pide el valor escondido
```
Si ya los cargaste en el entorno `android-release`, vuelve a cargar `GOOGLE_SERVICES_JSON` y `SENTRY_AUTH_TOKEN` a nivel de repo y bórralos del entorno (`gh secret delete NOMBRE --env android-release --repo $R`); `ANDROID_KEY_PASSWORD` ya no se usa: bórralo.

**c) Variables del repo** (públicas por diseño: acaban dentro de la app):

```bash
gh variable set EXPO_PUBLIC_SUPABASE_URL --repo $R --body "https://<ref>.supabase.co"
gh variable set EXPO_PUBLIC_SUPABASE_ANON_KEY --repo $R --body "<anon/publishable key>"
gh variable set EXPO_PUBLIC_UNION_WHATSAPP --repo $R --body "<número del sindicato>"
gh variable set ANDROID_CERT_SHA256 --repo $R --body "<SHA256 del paso 1>"   # el workflow rechaza todo build firmado con otra clave
# Opcionales (Sentry):
gh variable set EXPO_PUBLIC_SENTRY_DSN --repo $R --body "<DSN>"
gh variable set SENTRY_ORG --repo $R --body "<org>"; gh variable set SENTRY_PROJECT --repo $R --body "<proyecto>"
```

## 4. Registrar las huellas (dónde hace falta)
Hay **dos** claves en juego: la de subida (la tuya, firma el APK de WhatsApp) y, cuando exista la app en Play, la de **firma de Play** (Play Console > Integridad de la app > "Certificado de la clave de firma de la app"). Los APK de WhatsApp llevan la primera; lo que instala Play lleva la segunda. Registra **SHA-1 y SHA-256 de ambas**:
1. **Google Cloud > APIs y servicios > Credenciales > ID de cliente OAuth tipo Android** (paquete `bo.vyro.app`): un cliente por cada SHA-1 (el de debug que ya existe se puede quitar cuando nadie use el APK viejo).
2. **Firebase > Configuración del proyecto > tu app Android `bo.vyro.app` > Huellas digitales**: agregar SHA-1 y SHA-256 de ambas. Después **descargar el `google-services.json` nuevo** y volver a cargar el secreto `GOOGLE_SERVICES_JSON` (paso 3b) y copiarlo a `~/Documents/taxi-24-septiembre-secrets/`.
3. El inicio de sesión con Google **no** depende de esto: la app entra por el navegador (`signInWithOAuth`, `apps/mobile/src/lib/googleSignIn.ts`), que no comprueba la firma del APK. Si el ingreso falla, revisar en Supabase el proveedor Google y las URL de retorno (`vyro://auth/callback`). Las huellas hacen falta si se restringe la API key de Android a la app (sin ellas fallarían los avisos push) o si algún día se usa el ingreso nativo de Google.

## 5. Lanzar
GitHub > Actions > "Android release" > Run workflow (rama `main`) > aprobar el entorno. Tarda ~25 min. Al terminar, el resumen de la ejecución muestra versión, huella y sha256; en "Artifacts" están `*.aab`, `*-arm.apk` y `SHA256SUMS` (3 días) y, aparte, `vyro-unsigned` (sin firmar, 1 día; no se reparte).
Antes de repartir el APK: `sha256sum -c SHA256SUMS`. El AAB se sube a Play Console (prueba interna o cerrada).

## Versiones (por qué no retroceden)
- `versionName` sale de una sola fuente: `expo.version` en `apps/mobile/app.json`. Se sube a mano al cambiar de versión visible.
- `versionCode` = `github.run_number + 1000` (desfase fijo en el workflow). `run_number` solo crece; el desfase deja fuera el `1` del APK instalado hoy. Es reproducible: reintentar la misma ejecución da el mismo código. Se muestra en Perfil como `Vyro 1.0.0 (1042)`.
- **Riesgo:** si se borra y recrea el archivo del workflow, el contador vuelve a 1. Antes de eso, subir `VERSION_CODE_OFFSET` en el workflow por encima del último código publicado. Play rechaza (con error claro) un código repetido o menor: no hay publicación silenciosa de una versión vieja.
- Un build local sin `ANDROID_VERSION_CODE` sale con 1 y clave de debug (lo avisa en consola): sirve para probar, no para publicar.

## Retirar una versión rota
1. Panel > Configuración > "Versión mínima de la app (versionCode)": poner el `versionCode` de la primera versión buena (se ve en Perfil como `Vyro 1.0.0 (1042)`) y guardar. Cada cambio queda en `config_audit`. Poner `0` lo desactiva.
2. Las apps con un `versionCode` menor ven "Actualiza Vyro" con un botón de descarga: `EXPO_PUBLIC_UPDATE_URL` (variable del repo, se fija al compilar) o, si falta, el WhatsApp del sindicato.
3. Un viaje en curso y la pantalla de SOS no se bloquean; la app se bloquea cuando termina. Sin red tampoco bloquea.
4. Primero publica y reparte la versión buena; subir el mínimo antes deja a todos bloqueados sin dónde descargar.
5. Una app instalada antes de esta función no tiene el bloqueo: solo protege a las que ya la incluyen.

## Artefactos en un repo público (decisión)
Los artefactos de un repo público los puede bajar cualquiera con cuenta de GitHub. **Aceptable para el APK y el AAB:** son lo mismo que ya se reparte por WhatsApp o se publica en Play, no contienen secretos (la verificación del workflow falla si el bundle trae `service_role`, claves `sb_secret_`, JWT que no sean `anon`, o apunta a Supabase local), y la firma no se puede falsificar sin la clave. Se acorta la exposición con retención de 3 días. **Lo que sí queda visible:** el hash, el nombre del paquete y las claves públicas `EXPO_PUBLIC_*`, que ya van dentro de cualquier APK. **Alternativa si no te gusta:** cifrar con `gpg --symmetric` y una frase en un secreto antes de subir, o publicar directo a Play con la API (cuenta de servicio) sin dejar archivos. No implementadas; pídelo si quieres.

## Sentry (reporte de errores)
Inactivo hasta que `EXPO_PUBLIC_SENTRY_DSN` exista como variable (crear cuenta gratuita > proyecto "React Native" > copiar el DSN). Sin DSN la app no inicializa nada ni envía nada. Con DSN solo se reportan **errores de JavaScript** (y fallos de render): antes de salir, cada evento y breadcrumb pasa por `apps/mobile/src/lib/sentryScrub.ts` y nada de eso se envía en modo demo. `sentryScrub` quita por **clave** (en objetos y en JSON dentro de texto) nombres, direcciones, teléfonos, tokens, PIN y coordenadas, y por **patrón** en texto libre correos, teléfonos, tokens, JWT, `#t=`, PIN, coordenadas y consultas de URL. **No promete limpiar nombres ni direcciones escritos en texto libre** (sin clave ni formato reconocible no hay forma fiable de detectarlos): por eso se descartan los breadcrumbs de consola y de toques, y no se adjuntan capturas. El SDK **nativo** de Sentry no pasa por esa limpieza ni por la regla del modo demo, así que está apagado: no se reportan cierres nativos, ANR ni sesiones (`enableNativeCrashHandling`, `enableNdk` y `enableAutoSessionTracking` en `false`). Un cierre nativo o un ANR no llega a Sentry; para eso quedan Play Console (Android vitals) y `adb logcat`. Mapas de fuentes: solo con el secreto `SENTRY_AUTH_TOKEN`. **Pendiente:** el panel (`apps/admin`) sin Sentry; se deja para cuando exista la cuenta, no es parte de esta entrega.

## Qué verifica el workflow (y qué no)
- APK: firma (`apksigner verify`) y huella igual a `ANDROID_CERT_SHA256`, paquete, `versionCode`, `versionName`, no depurable (`aapt2 dump badging`) y solo ABIs ARM. Se hace en `build` (sin firmar) y otra vez en `sign` sobre el APK firmado.
- AAB: `jarsigner -verify -strict` y huella igual a la esperada. Con una clave autofirmada (la de subida lo es) `-strict` no falla: imprime `jar verified, with signer errors.` por la cadena de confianza; el workflow lo acepta y rechaza entradas sin firmar o alteradas. La identidad la fija la huella.
- AAB, versión y depurable: el manifiesto del AAB va en formato proto y `aapt2` no lo lee sin `bundletool` (no se descarga herramienta nueva). Se comprueba como cadenas que traiga `bo.vyro.app` y el `versionName` y que **no** contenga `debuggable`. **No se verifica el `versionCode` del AAB** (es un entero): sale de la misma ejecución de Gradle que el APK, que sí se verifica.

## R8 / ProGuard
`android.enableMinifyInReleaseBuilds=true` ya viene por defecto en el prebuild de SDK 58 (`shrinkResources` sigue apagado). El APK release de 2026-12-10 se probó con ese mismo ajuste. Reglas propias de módulos (p. ej. `expo-haptics`) van por `expo-build-properties` en `app.json`, no en este flujo. Si un release se cierra al abrir pero el debug no, sospechar de R8 primero.
