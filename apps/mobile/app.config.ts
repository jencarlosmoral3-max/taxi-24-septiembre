import type { ExpoConfig } from 'expo/config';

// app.json es la base (versionName = expo.version, única fuente). Aquí solo lo que no puede vivir en el repo:
// - google-services.json (config de Firebase del proyecto) se toma de la ruta en GOOGLE_SERVICES_JSON (p. ej.
//   ~/Documents/taxi-24-septiembre-secrets/google-services.json o un archivo secreto de CI). Sin la variable la app
//   compila sin push y el registro de token falla con un aviso.
// - versionCode: ANDROID_VERSION_CODE (lo fija el workflow android-release con github.run_number + desfase, ver
//   docs/runbook-release.md). Sin la variable, un build local usa 1 (no sirve para actualizar ni para Play).
const MAX_VERSION_CODE = 2_100_000_000; // tope de Google Play

export const parseVersionCode = (raw: string | undefined): number | undefined => {
  if (!raw) return undefined;
  const n = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || n > MAX_VERSION_CODE) throw new Error(`ANDROID_VERSION_CODE inválido: "${raw}" (entero entre 1 y ${MAX_VERSION_CODE})`);
  return n;
};

export default ({ config }: { config: ExpoConfig }): ExpoConfig => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  if (!googleServicesFile) console.warn('[app.config] GOOGLE_SERVICES_JSON sin definir: build sin notificaciones push.');
  const versionCode = parseVersionCode(process.env.ANDROID_VERSION_CODE);
  return {
    ...config,
    android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}), ...(versionCode ? { versionCode } : {}) },
    plugins: [...(config.plugins ?? []), 'expo-notifications'],
  };
};
