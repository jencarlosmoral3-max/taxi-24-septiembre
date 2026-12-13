import { closeLabel } from './rideCore';

// Preguntas frecuentes de Soporte.
export const FAQ = [
  { q: '¿Cómo funciona la puja?', a: 'Tú ofreces cuánto quieres pagar. Los conductores cercanos aceptan tu tarifa o te proponen otra. Tú eliges la oferta que más te convenga.' },
  { q: '¿Cómo pago?', a: 'Directamente al conductor al terminar el viaje, en efectivo o con el QR que él te muestre. Vyro no procesa ni confirma pagos.' },
  { q: '¿Qué pasa si cancelo?', a: 'Puedes cancelar antes de que el conductor llegue, indicando el motivo.' },
  { q: '¿Cómo funciona el botón SOS?', a: 'Cuando tu conductor llegó y durante el viaje, el botón SOS te pide confirmar y avisa al sindicato con tu ubicación (si el teléfono la tiene disponible). Luego te ofrece llamar al 110 y avisar a tu contacto de confianza por WhatsApp; no llama solo. Úsalo solo en una emergencia.' },
  { q: '¿Cómo me registro como conductor?', a: 'Cambia a modo Conductor en tu perfil y completa el registro: datos, licencia, vehículo y fotos. El sindicato revisa tu solicitud y te avisa cuando esté aprobada.' },
  { q: '¿Qué pasa con mis datos y mi teléfono?', a: 'Tu teléfono solo lo ve la otra persona del viaje mientras el viaje está asignado. No lo compartimos con nadie más.' },
] as const;

// Preguntas frecuentes en modo conductor.
export const DRIVER_FAQ = [
  { q: '¿Cómo funciona el PIN de abordaje?', a: 'Cuando llegas al punto de recogida, el pasajero ve en su pantalla un PIN de 4 dígitos. Pídeselo y escríbelo para iniciar el viaje. Con varios intentos fallidos el PIN se bloquea: llama al pasajero o cancela el viaje.' },
  { q: '¿Qué es el recargo por recoger lejos?', a: 'Si el pasajero está lejos de ti, puedes sumar el recargo por recoger lejos a tu contraoferta con un toque. El pasajero ve el total antes de aceptar.' },
  { q: '¿Cómo cobro?', a: 'Directamente al pasajero al terminar el viaje, en efectivo o con tu QR de cobro. En la pantalla de cobro indicas cómo te pagaron; Vyro no procesa ni confirma pagos.' },
  { q: '¿Qué pasa si mis documentos vencen?', a: 'Si tu SOAT o tu inspección vehicular vencen, no podrás recibir pedidos. Escribe al sindicato para actualizar tus documentos.' },
  { q: '¿Cómo funciona el botón SOS?', a: 'Durante el viaje, el botón SOS te pide confirmar y avisa al sindicato con tu ubicación (si el teléfono la tiene disponible). No hace llamadas: úsalo únicamente en emergencias.' },
  { q: '¿Qué ve quien recibe el enlace de un viaje compartido?', a: 'El pasajero puede compartir su viaje con un enlace. Mientras el viaje dura, quien tenga ese enlace ve tu nombre de pila, tu placa, tu número de socio y tu ubicación. El enlace deja de mostrar el viaje cuando termina o se cancela.' },
  { q: '¿Por qué la pantalla se queda encendida?', a: 'Mientras estás en línea o en un viaje la pantalla no se apaga, para que no pierdas pedidos. Al ponerte fuera de línea vuelve a la normalidad.' },
] as const;

// Lo declara el conductor al cobrar; Vyro no procesa ni confirma pagos. Viajes viejos o sin declarar: null.
export const paymentLabel = (m: string | null | undefined) => (m === 'cash' ? 'Efectivo' : m === 'qr' ? 'QR' : 'Directo al conductor');

const TRIP_STATUS: Record<string, { label: string; ok: boolean }> = { completed: { label: 'Completado', ok: true } };
export const tripStatus = (s: string, reason?: string | null) => TRIP_STATUS[s] ?? { label: closeLabel(s, reason) ?? 'Cancelado', ok: false };

// Cancelados no tienen completed_at: cae a cancelled_at.
export const tripDate = (t: { completed_at: string | null; cancelled_at: string | null }) => t.completed_at ?? t.cancelled_at;

export function formatDateTime(iso: string | null, withTime = true): string {
  if (!iso) return 'Sin fecha';
  return new Date(iso).toLocaleString('es-BO', { day: 'numeric', month: 'short', year: 'numeric', ...(withTime && { hour: '2-digit', minute: '2-digit' }) });
}

// Enmascara todo menos los últimos 3 dígitos.
export const maskPhone = (p: string) => `${'•'.repeat(Math.max(p.replace(/\D/g, '').length - 3, 0))}${p.replace(/\D/g, '').slice(-3)}`;
