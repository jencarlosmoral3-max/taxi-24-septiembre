# Runbook: publicar la app Android (AAB para Play y APK firmados con clave propia)

Qué produce el workflow `Android release` (`.github/workflows/android-release.yml`, solo a mano): un **AAB** para Google Play y un **APK ARM** (armeabi-v7a y arm64-v8a, para WhatsApp y teléfonos como el J7), ambos firmados con la **clave de subida** del sindicato. Nunca corre solo ni por un PR.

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

`keytool` te pide dos contraseñas (la del archivo y la de la clave; pueden ser la misma). Elige contraseñas largas y guárdalas en tu gestor de contraseñas **ahora**. Después anota las huellas (son públicas, no son secreto):

```bash
keytool -list -v -keystore ~/Documents/taxi-24-septiembre-secrets/vyro-upload.jks -alias vyro-upload | grep -E "SHA1|SHA256"
```

## 2. Respaldar la clave (dos lugares, distintos)
1. Copia `vyro-upload.jks` a un disco/USB que no sea el de esta máquina.
2. Copia `vyro-upload.jks` + contraseñas + alias a tu gestor de contraseñas (archivo adjunto) o a un almacenamiento cifrado.

**Si se pierde:** con **Play App Signing** (se activa al crear la app en Play; es el valor por defecto) Google guarda la clave de firma real y la nuestra es solo de *subida*: si se pierde, se pide en Play Console > Configuración > Integridad de la app > "Restablecer clave de subida" (lo resuelve Google en días). Los **APK que se reparten por WhatsApp** no tienen esa red: sin la clave no se pueden actualizar y todos deben desinstalar y reinstalar. Por eso dos respaldos.

## 3. Entorno y secretos en GitHub
Repo: `jencarlosmoral3-max/taxi-24-septiembre`. Con `gh` autenticado con tu cuenta.

**a) Crear el entorno protegido** (web): Settings > Environments > New environment > `android-release`. Activar **Required reviewers** (tú) y en **Deployment branches and tags** elegir "Selected branches" > `main`. Así ni una rama ni un PR pueden leer los secretos, y cada ejecución pide tu aprobación.

**b) Cargar los secretos** (ningún comando imprime el valor):

```bash
R=jencarlosmoral3-max/taxi-24-septiembre
K=~/Documents/taxi-24-septiembre-secrets
base64 -w0 $K/vyro-upload.jks | gh secret set ANDROID_KEYSTORE_BASE64 --env android-release --repo $R
gh secret set ANDROID_KEY_ALIAS --env android-release --repo $R --body "vyro-upload"
gh secret set ANDROID_KEYSTORE_PASSWORD --env android-release --repo $R   # pide el valor escondido
gh secret set ANDROID_KEY_PASSWORD --env android-release --repo $R        # pide el valor escondido
gh secret set GOOGLE_SERVICES_JSON --env android-release --repo $R < $K/google-services.json
# Opcional, solo si activas Sentry y quieres mapas de fuentes:
gh secret set SENTRY_AUTH_TOKEN --env android-release --repo $R           # pide el valor escondido
```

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
3. Sin esto el inicio de sesión con Google falla en el APK firmado con la clave nueva.

## 5. Lanzar
GitHub > Actions > "Android release" > Run workflow (rama `main`) > aprobar el entorno. Tarda ~25 min. Al terminar, el resumen de la ejecución muestra versión, huella y sha256; en "Artifacts" están `*.aab`, `*-arm.apk` y `SHA256SUMS` (3 días).
Antes de repartir el APK: `sha256sum -c SHA256SUMS`. El AAB se sube a Play Console (prueba interna o cerrada).

## Versiones (por qué no retroceden)
- `versionName` sale de una sola fuente: `expo.version` en `apps/mobile/app.json`. Se sube a mano al cambiar de versión visible.
- `versionCode` = `github.run_number + 1000` (desfase fijo en el workflow). `run_number` solo crece; el desfase deja fuera el `1` del APK instalado hoy. Es reproducible: reintentar la misma ejecución da el mismo código. Se muestra en Perfil como `Vyro 1.0.0 (1042)`.
- **Riesgo:** si se borra y recrea el archivo del workflow, el contador vuelve a 1. Antes de eso, subir `VERSION_CODE_OFFSET` en el workflow por encima del último código publicado. Play rechaza (con error claro) un código repetido o menor: no hay publicación silenciosa de una versión vieja.
- Un build local sin `ANDROID_VERSION_CODE` sale con 1 y clave de debug (lo avisa en consola): sirve para probar, no para publicar.

## Artefactos en un repo público (decisión)
Los artefactos de un repo público los puede bajar cualquiera con cuenta de GitHub. **Aceptable para el APK y el AAB:** son lo mismo que ya se reparte por WhatsApp o se publica en Play, no contienen secretos (la verificación del workflow falla si el bundle trae `service_role`, claves `sb_secret_`, JWT que no sean `anon`, o apunta a Supabase local), y la firma no se puede falsificar sin la clave. Se acorta la exposición con retención de 3 días. **Lo que sí queda visible:** el hash, el nombre del paquete y las claves públicas `EXPO_PUBLIC_*`, que ya van dentro de cualquier APK. **Alternativa si no te gusta:** cifrar con `gpg --symmetric` y una frase en un secreto antes de subir, o publicar directo a Play con la API (cuenta de servicio) sin dejar archivos. No implementadas; pídelo si quieres.

## Sentry (reporte de errores)
Inactivo hasta que `EXPO_PUBLIC_SENTRY_DSN` exista como variable (crear cuenta gratuita > proyecto "React Native" > copiar el DSN). Sin DSN la app no inicializa nada ni envía nada. Con DSN, antes de salir, todo evento y breadcrumb pasa por `apps/mobile/src/lib/sentryScrub.ts` (quita teléfonos, nombres, correos, direcciones, coordenadas, tokens, `#t=`, PIN y cuerpos de peticiones) y nada se envía en modo demo. Mapas de fuentes: solo con el secreto `SENTRY_AUTH_TOKEN`. **Pendiente:** el panel (`apps/admin`) sin Sentry; se deja para cuando exista la cuenta, no es parte de esta entrega.

## R8 / ProGuard
`android.enableMinifyInReleaseBuilds=true` ya viene por defecto en el prebuild de SDK 58 (`shrinkResources` sigue apagado). El APK release de 2026-12-10 se probó con ese mismo ajuste. Reglas propias de módulos (p. ej. `expo-haptics`) van por `expo-build-properties` en `app.json`, no en este flujo. Si un release se cierra al abrir pero el debug no, sospechar de R8 primero.
