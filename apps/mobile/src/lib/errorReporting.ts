import * as Sentry from '@sentry/react-native';

import { esDemo } from './demo';
import { scrubBreadcrumb, scrubEvent } from './sentryScrub';

// Reporte de errores. INACTIVO si falta EXPO_PUBLIC_SENTRY_DSN (el DSN es público por diseño: solo permite enviar eventos).
// Sin trazas, sin replay, sin capturas de pantalla, sin PII por defecto; los eventos de JS pasan por sentryScrub y no salen en modo demo.
// Solo se reportan errores de JS: el SDK nativo (cierres nativos, ANR, sesiones) NO pasa por beforeSend, así que se apaga.
export function initErrorReporting() {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    environment: __DEV__ ? 'development' : 'production',
    maxBreadcrumbs: 30,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableNativeCrashHandling: false, // en Android quita los handlers de excepción no capturada, ANR y NDK
    enableNdk: false,
    enableAutoSessionTracking: false,
    beforeSend: (event) => (esDemo() ? null : scrubEvent(event)),
    beforeBreadcrumb: (crumb) => (esDemo() ? null : scrubBreadcrumb(crumb)),
  });
}

// Errores de render que atrapa el ErrorBoundary de expo-router: no llegan al handler global, se reportan aquí.
export function captureRenderError(error: unknown) {
  if (process.env.EXPO_PUBLIC_SENTRY_DSN) Sentry.captureException(error);
}
