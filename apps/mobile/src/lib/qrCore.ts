// Parte pura del cobro con QR (sin react-native): formato de la imagen, cola de cobros declarados y desglose de ganancias.
// La corre el check de Node: node --experimental-strip-types src/lib/__checks__/qrCore.check.mjs
// Vyro no procesa ni confirma pagos: `PaymentMethod` es lo que el conductor DECLARA.

export type PaymentMethod = 'cash' | 'qr';
export const isPaymentMethod = (v: unknown): v is PaymentMethod => v === 'cash' || v === 'qr';

// El bucket driver-qr acepta jpeg/png hasta 1 MB y la ruta debe ser <uid>/<uuid>.(jpg|png) (política de storage y set_my_qr).
export const MAX_QR_BYTES = 1024 * 1024;
export function qrMeta(mime: string | null | undefined): { contentType: string; ext: 'jpg' | 'png' } | null {
  const m = (mime ?? 'image/jpeg').toLowerCase();
  if (m === 'image/png') return { contentType: 'image/png', ext: 'png' };
  return m === 'image/jpeg' || m === 'image/jpg' ? { contentType: 'image/jpeg', ext: 'jpg' } : null;
}
export const qrPath = (uid: string, id: string, ext: 'jpg' | 'png') => `${uid}/${id.toLowerCase()}.${ext}`;
export const QR_PATH_RE = /^[0-9a-f-]{36}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

// Error de subida -> código de MESSAGES (el tope de 3 objetos y "sin permiso" salen ambos como 403).
export function qrUploadErrorCode(e: unknown): string {
  const o = (e ?? {}) as { statusCode?: unknown; status?: unknown; message?: unknown; error?: unknown };
  const status = Number(o.statusCode ?? o.status);
  const text = `${String(o.message ?? '')} ${String(o.error ?? '')}`;
  if (status === 413 || /payload too large|exceeded the maximum|too large/i.test(text)) return 'qr_too_large';
  if (status === 403 || /row-level security|unauthorized/i.test(text)) return 'qr_forbidden';
  return 'qr_upload_failed';
}

// Objetos del conductor que sobran: todo lo que no sea el QR vigente ni el recién subido.
// `keep` = null significa "no sé cuál es el vigente" (la lectura falló): no se borra nada, nunca se toma el error por "no hay vigente".
export const staleQrObjects = (uid: string, names: string[], keep: (string | null)[] | null) => (keep ? names.map((n) => `${uid}/${n}`).filter((p) => !keep.includes(p)) : []);

// Estado del QR del conductor en pantalla: 'none' solo cuando el servidor confirmó que no hay; error y carga NO son "sin QR".
export type QrState = 'loading' | 'error' | 'none' | 'ready';
export const qrState = (q: { isPending: boolean; isError: boolean; data: unknown }): QrState => (q.data ? 'ready' : q.isError ? 'error' : q.isPending ? 'loading' : 'none');
// "Recibí por QR" se ofrece salvo que esté confirmado que no hay QR.
export const canDeclareQr = (st: QrState) => st !== 'none';

// Lado de la imagen del QR en el cobro (dp). Lo mide la pantalla (onLayout): `free` = altura libre del contenedor menos lo que ocupa todo el contenido
// con el lado actual (puede ser negativo). Nuevo lado = actual + libre, entre el mínimo legible y el tope (ancho disponible, 300).
export const QR_MIN = 120;
export const qrCap = (width: number, screenPadding: number) => Math.min(width - 2 * screenPadding - 32, 300); // 32 = margen blanco del papel
export const fitQr = (current: number, free: number, cap: number) => Math.floor(Math.max(QR_MIN, Math.min(cap, current + free)));

// Modo demo: el QR ficticio no es una imagen ni una ruta del servidor.
export const DEMO_QR_PREFIX = 'demo:';
export const isDemoQr = (path: string) => path.startsWith(DEMO_QR_PREFIX);

// Una sola ronda en vuelo: quien llama mientras tanto recibe la misma promesa y pide otra ronda al terminar la actual (true si alguna envió algo).
export function singleFlight(round: () => Promise<boolean>): () => Promise<boolean> {
  let cur: Promise<boolean> | null = null;
  let again = false;
  return () => {
    if (cur) {
      again = true;
      return cur;
    }
    cur = (async () => {
      let sent = false;
      try {
        do {
          again = false;
          if (await round()) sent = true;
        } while (again);
      } finally {
        cur = null;
      }
      return sent;
    })();
    return cur;
  };
}

// --- Cola de cobros declarados (se reenvían sin bloquear al conductor) ---
export type PendingPayment = { method: PaymentMethod; at: number };
export type PendingPayments = Record<string, PendingPayment>;
// El servidor corrige un cobro hasta 24 h después de terminar; pasadas 23 h ya no vale la pena reintentar.
export const PAYMENT_KEEP_MS = 23 * 3_600_000;
export const prunePayments = (p: PendingPayments, now: number): PendingPayments =>
  Object.fromEntries(Object.entries(p).filter(([, v]) => isPaymentMethod(v?.method) && now - v.at < PAYMENT_KEEP_MS));

// Qué hacer con el rechazo de confirm_payment: 'drop' = definitivo (no sirve reintentar), 'retry' = red o servidor.
const TERMINAL = ['not_allowed', 'ride_not_found', 'invalid_transition', 'invalid_input'];
export const paymentFailure = (code: string | null | undefined): 'drop' | 'retry' => (code && TERMINAL.includes(code) ? 'drop' : 'retry');

// --- Ganancias por forma de cobro ---
export type Split = { cash: { cents: number; trips: number }; qr: { cents: number; trips: number }; none: { cents: number; trips: number } };
export function splitByMethod(rides: { cents: number; method: PaymentMethod | null }[]): Split {
  const s: Split = { cash: { cents: 0, trips: 0 }, qr: { cents: 0, trips: 0 }, none: { cents: 0, trips: 0 } };
  for (const r of rides) {
    const b = r.method === 'cash' ? s.cash : r.method === 'qr' ? s.qr : s.none;
    b.cents += r.cents;
    b.trips += 1;
  }
  return s;
}
