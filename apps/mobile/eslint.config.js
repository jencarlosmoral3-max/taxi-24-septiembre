const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist/*'] },
  {
    rules: {
      'no-restricted-imports': ['error', { paths: [{ name: 'expo-router', importNames: ['router'], message: "Usa useRouter(): tras recrearse la actividad (letra del sistema, idioma) el `router` global queda sin enlazar y la app se cierra con 'imperative router is unavailable'." }] }],
    },
  },
]);
