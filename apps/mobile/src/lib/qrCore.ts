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

// Espejo de la regla del servidor (private.can_read_driver_qr): el objeto actual debe ser el que el dueño fijó con set_my_qr (id y versión).
export type QrObject = { id: string | null; version: string | null };
export const sameQrObject = (pinned: QrObject | null, current: QrObject | null) =>
  !!pinned && !!current && !!pinned.id && pinned.id === current.id && pinned.version === current.version;

// Estado del QR del conductor en pantalla: 'none' solo cuando el servidor confirmó que no hay; error y carga NO son "sin QR".
export type QrState = 'loading' | 'error' | 'none' | 'ready';
export const qrState = (q: { isPending: boolean; isError: boolean; data: unknown }): QrState => (q.data ? 'ready' : q.isError ? 'error' : q.isPending ? 'loading' : 'none');
// "Recibí por QR" se ofrece salvo que esté confirmado que no hay QR.
export const canDeclareQr = (st: QrState) => st !== 'none';

// Lado de la imagen del QR en el cobro (dp) para que quepan, sin desplazar, el monto y los dos botones fijos.
// Reservado: margen superior (insets.top + 40) e inferior (insets.bottom + 16), 2 botones de 56 + 16, textos (20 + 32 + 20) * fontScale,
// 3 separaciones de 12 y 32 de margen blanco. A 360x640 con barra de 3 botones (insets 24 y 48) y letra 1,3: 640 - 418 = 222 dp.
export function qrSide(width: number, height: number, fontScale: number, insetsTop: number, insetsBottom: number): number {
  const reserved = insetsTop + 40 + insetsBottom + 16 + 128 + 72 * Math.max(1, fontScale) + 36 + 32;
  return Math.floor(Math.max(120, Math.min(width - 40 - 32, 300, height - reserved)));
}

// Modo demo: el QR ficticio no es una imagen ni una ruta del servidor.
export const DEMO_QR_PREFIX = 'demo:';
export const isDemoQr = (path: string) => path.startsWith(DEMO_QR_PREFIX);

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
