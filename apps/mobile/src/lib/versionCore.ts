// Versión mínima: regla pura. Sin versionCode instalado (dev, build local) o sin mínimo leído, nunca se bloquea.
export const needsUpdate = (installed: number | null | undefined, min: number | null | undefined): boolean =>
  typeof installed === 'number' && typeof min === 'number' && min > 0 && installed < min;

// Nunca se tapan: todo /viaje/*, todo /conductor/* (salvo la raíz /conductor, el inicio del conductor) y /sos/*.
// El inicio del pasajero redirige al viaje abierto, así que el bloqueo solo se ve en inicios y pantallas comunes.
export const isProtectedRoute = (pathname: string): boolean => /^\/(viaje|sos)\/|^\/conductor\/./.test(pathname);
