// Versión mínima: regla pura. Sin versionCode instalado (dev, build local) o sin mínimo leído, nunca se bloquea.
export const needsUpdate = (installed: number | null | undefined, min: number | null | undefined): boolean =>
  typeof installed === 'number' && typeof min === 'number' && min > 0 && installed < min;

// Nunca se tapan: todo /viaje/*, /sos/* y las pantallas de un viaje ya tomado del conductor. Solicitud, registro, pendiente y ganancias sí se bloquean.
// El inicio del pasajero redirige al viaje abierto, así que el bloqueo solo se ve en inicios y pantallas comunes.
export const isProtectedRoute = (pathname: string): boolean => /^\/(viaje|sos)\/|^\/conductor\/(esperando|recoger|en-curso|cobro)(\/|$)/.test(pathname);
