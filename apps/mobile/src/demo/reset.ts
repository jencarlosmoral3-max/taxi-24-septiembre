// Fase 1 (demo): deja el store demo del conductor en blanco (cierre de sesion, cambio de modo).
import { useDemoDriver } from './useDemoDriver';

export const resetDemo = () => {
  useDemoDriver.getState().wipe();
};
