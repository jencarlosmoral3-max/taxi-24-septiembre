// QR de cobro del conductor y cobro declarado. Vyro no procesa ni confirma pagos.
// La imagen se descarga con la sesión del usuario (nunca una URL pública) y vive solo en memoria (react-query, sin persistir);
// solo se escribe a disco un instante, al pasarla a la app del banco (compartirQr), y se borra enseguida.
import { useQuery } from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { useSession } from './auth';
import { esDemo } from './demo';
import { isDemoQr, DEMO_QR_PREFIX, MAX_QR_BYTES, paymentFailure, prunePayments, qrMeta, qrPath, qrUploadErrorCode, staleQrObjects, type PaymentMethod } from './qrCore';
import { RideError, rideErrorCode, uuidv4 } from './rideCore';
import { unwrap } from './rides';
import { supabase } from './supabase';
import { usePendingPayments } from '@/store/pendingPayments';

const BUCKET = 'driver-qr';
export type MyQr = { path: string; updatedAt: number } | null;

export async function getMyQr(): Promise<MyQr> {
  const rows = (await unwrap(supabase.rpc('get_my_qr'))) as { path: string | null; updated_at: string }[];
  const r = rows[0];
  return r?.path ? { path: r.path, updatedAt: Date.parse(r.updated_at) } : null;
}

// Ruta del QR vigente del conductor del viaje (solo pasajero del viaje, en curso o hasta 24 h después); null si no hay o no corresponde.
export async function getRideQr(rideId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('get_ride_qr', { p_ride_id: rideId });
  if (error) throw new RideError(error);
  return typeof data === 'string' ? data : null;
}

const blobToDataUri = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onloadend = () => (typeof r.result === 'string' ? res(r.result) : rej(new Error('read_failed')));
    r.onerror = () => rej(new Error('read_failed'));
    r.readAsDataURL(b);
  });

// Descarga autenticada -> data URI en memoria. En demo no hay imagen: la ruta 'demo:' la dibuja QrView.
export async function downloadQr(path: string): Promise<string> {
  if (isDemoQr(path)) return path;
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw new RideError({ message: 'qr_load_failed' });
  return blobToDataUri(data);
}

export const myQrKey = (uid: string | undefined) => ['my-qr', uid] as const;
export const qrImageKey = (path: string | null | undefined) => ['qr-img', path] as const;

export function useMyQr(enabled = true) {
  const uid = useSession()?.user.id;
  return useQuery({ queryKey: myQrKey(uid), enabled: enabled && !!uid, queryFn: getMyQr });
}
// La imagen de una ruta nunca cambia (cada subida usa un uuid nuevo): sin recarga ni persistencia.
export function useQrImage(path: string | null | undefined, enabled = true) {
  return useQuery({ queryKey: qrImageKey(path), enabled: enabled && !!path, queryFn: () => downloadQr(path!), staleTime: Infinity, gcTime: 30 * 60_000, retry: 2 });
}
export function useRideQr(rideId: string | undefined, enabled = true) {
  return useQuery({ queryKey: ['ride-qr', rideId], enabled: enabled && !!rideId, queryFn: () => getRideQr(rideId!), staleTime: 60_000 });
}
// Precarga del conductor al empezar el viaje: el QR queda en memoria y el cobro no depende de la red.
export function usePrefetchMyQr(enabled: boolean) {
  const q = useMyQr(enabled);
  useQrImage(q.data?.path, enabled);
}

const UPLOAD_TIMEOUT_MS = 120_000;
const withTimeout = <T,>(p: Promise<T>) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), UPLOAD_TIMEOUT_MS); })]).finally(() => clearTimeout(timer));
};

// Borra mis objetos de driver-qr salvo `keep` (el tope por conductor es 3: SQL no puede borrar objetos de Storage). Mejor esfuerzo.
async function pruneQr(uid: string, keep: (string | null)[]): Promise<void> {
  try {
    const { data } = await supabase.storage.from(BUCKET).list(uid, { limit: 100 });
    const drop = staleQrObjects(uid, (data ?? []).map((o) => o.name), keep);
    if (drop.length) await supabase.storage.from(BUCKET).remove(drop);
  } catch {
    /* si no se pudo limpiar, el próximo cambio lo intenta de nuevo */
  }
}

// Sube un QR nuevo, lo fija como vigente y limpia los anteriores. Lanza RideError con un texto de MESSAGES.
export async function uploadMyQr(uid: string, a: { uri: string; mimeType?: string | null; fileSize?: number | null }): Promise<void> {
  const meta = qrMeta(a.mimeType);
  if (!meta) throw new RideError({ message: 'qr_format' });
  if (a.fileSize != null && a.fileSize > MAX_QR_BYTES) throw new RideError({ message: 'qr_too_large' });
  if (esDemo()) {
    await unwrap(supabase.rpc('set_my_qr', { p_path: `${DEMO_QR_PREFIX}${uuidv4()}` }));
    return;
  }
  const current = await getMyQr().catch(() => null);
  await pruneQr(uid, [current?.path ?? null]);
  const path = qrPath(uid, uuidv4(), meta.ext);
  try {
    const body = await (await fetch(a.uri)).arrayBuffer();
    if (body.byteLength > MAX_QR_BYTES) throw new RideError({ message: 'qr_too_large' });
    const { error } = await withTimeout(supabase.storage.from(BUCKET).upload(path, body, { contentType: meta.contentType, upsert: false }));
    if (error && !/already exists|duplicate/i.test(error.message)) throw error;
  } catch (e) {
    throw e instanceof RideError ? e : new RideError({ message: qrUploadErrorCode(e) });
  }
  await unwrap(supabase.rpc('set_my_qr', { p_path: path }));
  void pruneQr(uid, [path]);
}

export async function removeMyQr(uid: string): Promise<void> {
  await unwrap(supabase.rpc('clear_my_qr'));
  if (!esDemo()) void pruneQr(uid, []);
}

// Pasa el QR a la app del banco: archivo temporal en caché, menú de compartir y borrado. Devuelve false si el teléfono no puede compartir.
export async function shareQr(dataUri: string): Promise<boolean> {
  if (isDemoQr(dataUri) || !(await Sharing.isAvailableAsync())) return false;
  const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(dataUri);
  if (!m) throw new RideError({ message: 'qr_load_failed' });
  const file = new File(Paths.cache, `qr-cobro-${Date.now()}.${m[1] === 'image/png' ? 'png' : 'jpg'}`);
  try {
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    file.create();
    file.write(bytes);
    await Sharing.shareAsync(file.uri, { mimeType: m[1], dialogTitle: 'Abrir el QR en mi banco' });
    return true;
  } finally {
    try { file.delete(); } catch { /* ya no existe */ }
  }
}

// --- Cobro declarado ---
let flushing = false;
// Reenvía los cobros pendientes. Un rechazo definitivo los descarta; la red o el servidor los dejan para el próximo intento.
// Devuelve true si el servidor aceptó alguno (para releer ganancias).
export async function flushPayments(): Promise<boolean> {
  if (flushing) return false;
  flushing = true;
  let sent = false;
  try {
    const store = usePendingPayments.getState();
    const live = prunePayments(store.items, Date.now());
    if (Object.keys(live).length !== Object.keys(store.items).length) store.set(live);
    for (const [rideId, p] of Object.entries(live)) {
      try {
        await unwrap(supabase.rpc('confirm_payment', { p_ride_id: rideId, p_method: p.method }));
        sent = true;
      } catch (e) {
        if (paymentFailure(rideErrorCode(e)) === 'retry') continue;
      }
      const { items, set } = usePendingPayments.getState();
      if (items[rideId]?.method === p.method) {
        const { [rideId]: _done, ...rest } = items; // si el conductor cambió de respuesta mientras tanto, queda la nueva
        set(rest);
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}

// Guarda la respuesta y la envía en segundo plano: no bloquea al conductor ni afirma que el cobro quedó registrado.
export function declarePayment(rideId: string, method: PaymentMethod): void {
  usePendingPayments.getState().add(rideId, method);
  void flushPayments();
}
