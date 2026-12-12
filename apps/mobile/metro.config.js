const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// La pantalla de componentes es solo de desarrollo: en el bundle de producción (NODE_ENV=production en
// `expo export` y en el bundleRelease de Gradle) el archivo no entra. expo-router lo descubre con require.context,
// así que se bloquea a nivel de resolver y no con un guard en tiempo de ejecución.
if (process.env.NODE_ENV === 'production') {
  config.resolver.blockList = [].concat(config.resolver.blockList ?? [], /[\\/]src[\\/]app[\\/]dev-components\.tsx$/);
}

module.exports = config;
