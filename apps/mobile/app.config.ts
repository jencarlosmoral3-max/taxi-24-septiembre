import type { ExpoConfig } from 'expo/config';

// app.json es la base. Aquí solo lo que no puede vivir en el repo: google-services.json (config de Firebase del proyecto)
// se toma de la ruta en GOOGLE_SERVICES_JSON (p. ej. ~/Documents/taxi-24-septiembre-secrets/google-services.json o un archivo
// secreto de EAS). Sin la variable la app compila sin push y el registro de token falla con un aviso.
export default ({ config }: { config: ExpoConfig }): ExpoConfig => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  if (!googleServicesFile) console.warn('[app.config] GOOGLE_SERVICES_JSON sin definir: build sin notificaciones push.');
  return {
    ...config,
    android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) },
    plugins: [...(config.plugins ?? []), 'expo-notifications'],
  };
};
