// Versión mínima: regla pura. Sin versionCode instalado (dev, build local) o sin mínimo leído, nunca se bloquea.
export const needsUpdate = (installed: number | null | undefined, min: number | null | undefined): boolean =>
  typeof installed === 'number' && typeof min === 'number' && min > 0 && installed < min;

// Pantallas con un viaje abierto (pasajero y conductor) y la de SOS: nunca se tapan, el aviso espera a que termine.
// shortcut: se decide por ruta, no por el estado del viaje; si se añade otra pantalla de viaje, sumarla aquí.
export const isProtectedRoute = (pathname: string): boolean =>
  /^\/(viaje\/(en-camino|en-curso|fin)|conductor\/(recoger|en-curso|cobro)|sos(\/|$))/.test(pathname);
