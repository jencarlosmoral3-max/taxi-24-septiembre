// Única fuente de la versión y de los datos que faltan en las páginas legales (/privacidad, /terminos, /eliminar-cuenta).
// Un dato que empieza por "[Pendiente" se muestra resaltado y mantiene el aviso de borrador en las tres páginas.
// Al rellenar un dato se escribe el valor real, sin corchetes; no inventar nada que el sindicato no haya confirmado.
export const LEGAL_VERSION = "0.1 (borrador)";
export const LEGAL_FECHA = "12 de diciembre de 2026";
export const LEGAL_FECHA_ISO = "2026-12-12";

export const DATOS = {
  razonSocial: "[Pendiente: nombre legal completo del sindicato]",
  nit: "[Pendiente: NIT]",
  domicilio: "[Pendiente: domicilio legal]",
  correo: "[Pendiente: correo de contacto para datos personales]",
  telefono: "[Pendiente: teléfono del sindicato]",
  whatsapp: "[Pendiente: WhatsApp del sindicato]",
  plazoRespuesta: "[Pendiente: plazo en que el sindicato responde]",
  plazoConservacion: "[Pendiente: cuánto tiempo conserva el sindicato los viajes, alertas SOS y calificaciones]",
  edadMinima: "[Pendiente: edad mínima que fija el sindicato]",
  jurisdiccion: "[Pendiente: ciudad y juzgados competentes, definidos por el abogado]",
  leyAplicable: "[Pendiente: normas aplicables, definidas por el abogado]",
  costoConductor: "[Pendiente: si el conductor paga una cuota o comisión por usar Vyro]",
  paisGoogle: "[Pendiente: confirmar en la documentación de Google dónde se procesan estos datos]",
  paisGithub: "[Pendiente: confirmar en la documentación de GitHub dónde se procesan estos datos]",
} as const;

export type Dato = keyof typeof DATOS;
export const esPendiente = (v: string) => v.startsWith("[Pendiente");
export const hayPendientes = Object.values(DATOS).some(esPendiente);
