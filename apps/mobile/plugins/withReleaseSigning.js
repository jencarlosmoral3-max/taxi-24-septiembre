// Firma release con clave propia, leída de variables de entorno. Nada de contraseñas en el repo ni en build.gradle.
//   VYRO_KEYSTORE_PATH, VYRO_KEY_ALIAS, VYRO_KEYSTORE_PASSWORD, VYRO_KEY_PASSWORD
// VYRO_SIGNING=unsigned: release sin firmar (la clave nunca toca Gradle ni node; se firma después con apksigner/jarsigner).
// Sin variables: build LOCAL con la clave de debug y aviso en consola; en CI (CI=true) el build release FALLA.
// Con algunas variables pero no todas: falla siempre (configuración a medias = error, no se cae a debug en silencio).
// Se agrega UN bloque al final de app/build.gradle (Gradle acepta varios `android {}`), sin tocar el resto de la plantilla.
const { withAppBuildGradle } = require('expo/config-plugins');

const BEGIN = '// >>> vyro-release-signing (apps/mobile/plugins/withReleaseSigning.js)';
const END = '// <<< vyro-release-signing';

const BLOCK = `${BEGIN}
def vyroSigningVars = ['VYRO_KEYSTORE_PATH', 'VYRO_KEY_ALIAS', 'VYRO_KEYSTORE_PASSWORD', 'VYRO_KEY_PASSWORD']
def vyroSigningSet = vyroSigningVars.findAll { System.getenv(it) }
def vyroInCi = ['true', '1'].contains(System.getenv('CI'))
def vyroUnsigned = System.getenv('VYRO_SIGNING') == 'unsigned'
if (vyroUnsigned) {
    // Modo explícito de CI: Gradle no ve la clave. El APK sale sin firmar (app-release-unsigned.apk) y se firma en un paso aparte.
    if (vyroSigningSet.size() > 0) {
        throw new GradleException("VYRO_SIGNING=unsigned no se combina con variables de clave: " + vyroSigningSet.join(', '))
    }
    android {
        buildTypes {
            release {
                signingConfig null
            }
        }
    }
} else if (vyroSigningSet.size() == 0) {
    gradle.taskGraph.whenReady { graph ->
        if (graph.allTasks.any { it.project == project && it.name.endsWith('Release') }) {
            def msg = "Firma release: faltan las variables " + vyroSigningVars.join(', ')
            if (vyroInCi) throw new GradleException(msg + ". En CI un release sin clave propia no se genera.")
            println "\\n*** " + msg + ". Se firma con la clave de DEBUG: este APK NO sirve para publicar. ***\\n"
        }
    }
} else if (vyroSigningSet.size() < vyroSigningVars.size()) {
    throw new GradleException("Firma release incompleta: definidas " + vyroSigningSet.join(', ') + ", faltan " + (vyroSigningVars - vyroSigningSet).join(', '))
} else {
    if (!file(System.getenv('VYRO_KEYSTORE_PATH')).isFile()) {
        throw new GradleException("Firma release: VYRO_KEYSTORE_PATH no apunta a un archivo")
    }
    android {
        signingConfigs {
            release {
                storeFile file(System.getenv('VYRO_KEYSTORE_PATH'))
                storePassword System.getenv('VYRO_KEYSTORE_PASSWORD')
                keyAlias System.getenv('VYRO_KEY_ALIAS')
                keyPassword System.getenv('VYRO_KEY_PASSWORD')
            }
        }
        buildTypes {
            release {
                signingConfig signingConfigs.release
            }
        }
    }
}
${END}
`;

// Idempotente: si el bloque ya está, lo reemplaza (no lo duplica).
function applyReleaseSigning(contents) {
  const base = contents.replace(/\n*\/\/ >>> vyro-release-signing[\s\S]*?\/\/ <<< vyro-release-signing\n?/, '\n');
  return base.replace(/\s*$/, '\n\n') + BLOCK;
}

module.exports = (config) =>
  withAppBuildGradle(config, (c) => {
    if (c.modResults.language !== 'groovy') throw new Error('withReleaseSigning: app/build.gradle no es Groovy');
    c.modResults.contents = applyReleaseSigning(c.modResults.contents);
    return c;
  });
module.exports.applyReleaseSigning = applyReleaseSigning;
