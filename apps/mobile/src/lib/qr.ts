// QR de cobro del conductor y cobro declarado. Vyro no procesa ni confirma pagos.
// La imagen se descarga con la sesión del usuario (nunca una URL pública) y vive solo en memoria (react-query, sin persistir);
// solo se escribe a disco un instante, al pasarla a la app del banco (compartirQr), y se borra enseguida.
import { useQuery } from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { AppState } from 'react-native';

import { useSession } from './auth';
import { esDemo } from './demo';
import { isDemoQr, DEMO_QR_PREFIX, MAX_QR_BYTES, paymentFailure, prunePayments, qrMeta, singleFlight, qrPath, qrUploadErrorCode, staleQrObjects, type PaymentMethod } from './qrCore';
import { queryClient } from './queryClient';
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
// La imagen de una ruta no cambia mientras sea la vigente (cada subida usa un uuid nuevo): sin recarga ni persistencia.
export function useQrImage(path: string | null | undefined, enabled = true) {
  return useQuery({ queryKey: qrImageKey(path), enabled: enabled && !!path, queryFn: () => downloadQr(path!), staleTime: Infinity, gcTime: 30 * 60_000, retry: 2 });
}
export function useRideQr(rideId: string | undefined, enabled = true) {
  // Se relee cada 15 s mientras la pantalla está abierta: si el conductor cambia o quita su QR, el pasajero lo ve.
  return useQuery({ queryKey: ['ride-qr', rideId], enabled: enabled && !!rideId, queryFn: () => getRideQr(rideId!), staleTime: 10_000, refetchInterval: 15_000 });
}
// Precarga del conductor al empezar el viaje: el QR queda en memoria y el cobro no depende de la red.
export function usePrefetchMyQr(enabled: boolean) {
  ensureFlushOnActive();
  const q = useMyQr(enabled);
  useQrImage(q.data?.path, enabled);
}

// Borra mis objetos de driver-qr salvo `keep` (el tope por conductor es 3: SQL no puede borrar objetos de Storage). Mejor esfuerzo.
// Devuelve false si no limpió. keep = null: no se sabe cuál es el vigente, no se borra nada.
async function pruneQr(uid: string, keep: (string | null)[] | null): Promise<boolean> {
  if (!keep) return false; // no se sabe qué borrar: no se limpió, y un 403 posterior puede ser el tope
  try {
    const { data, error } = await supabase.storage.from(BUCKET).list(uid, { limit: 100 });
    if (error) return false;
    const drop = staleQrObjects(uid, (data ?? []).map((o) => o.name), keep);
    return !drop.length || !(await supabase.storage.from(BUCKET).remove(drop)).error;
  } catch {
    return false;
  }
}

// Sube un QR nuevo, lo fija como vigente y limpia los anteriores. Devuelve lo que fijó el servidor. Lanza RideError con un texto de MESSAGES.
// El tamaño se valida con los bytes reales (el fileSize del selector en Android es el del original, no el recortado).
export async function uploadMyQr(uid: string, a: { uri: string; mimeType?: string | null }): Promise<NonNullable<MyQr>> {
  const meta = qrMeta(a.mimeType);
  if (!meta) throw new RideError({ message: 'qr_format' });
  if (esDemo()) {
    const path = `${DEMO_QR_PREFIX}${uuidv4()}`;
    const at = await unwrap(supabase.rpc('set_my_qr', { p_path: path }));
    return { path, updatedAt: Date.parse(at) };
  }
  const current = await getMyQr().then((q) => [q?.path ?? null], () => null); // si la lectura falla no se limpia nada
  const pruned = await pruneQr(uid, current);
  const path = qrPath(uid, uuidv4(), meta.ext);
  try {
    const body = await (await fetch(a.uri)).arrayBuffer();
    if (body.byteLength > MAX_QR_BYTES) throw new RideError({ message: 'qr_too_large' });
    const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: meta.contentType, upsert: false });
    if (error) throw error;
  } catch (e) {
    if (e instanceof RideError) throw e;
    const code = qrUploadErrorCode(e);
    throw new RideError({ message: code === 'qr_forbidden' && !pruned ? 'qr_quota' : code }); // el 403 también es el tope de 3 objetos
  }
  const at = await unwrap(supabase.rpc('set_my_qr', { p_path: path }));
  void pruneQr(uid, [path]);
  return { path, updatedAt: Date.parse(at) };
}

export async function removeMyQr(uid: string): Promise<void> {
  await unwrap(supabase.rpc('clear_my_qr'));
  if (!esDemo()) void pruneQr(uid, []);
}

// Imagen del QR de una ruta, desde la caché en memoria o descargándola (para compartir con la ruta recién releída).
export const getQrImage = (path: string) => queryClient.fetchQuery({ queryKey: qrImageKey(path), queryFn: () => downloadQr(path), staleTime: Infinity });

// Temporales de compartir: se borran al inicio del siguiente shareQr y al cerrar sesión (la app de destino puede seguir leyéndolos tras el menú).
const TMP = 'qr-cobro-';
export function clearQrTemp(): void {
  try {
    for (const f of Paths.cache.list()) if (f instanceof File && f.name.startsWith(TMP)) f.delete();
  } catch {
    /* sin caché legible: nada que borrar */
  }
}

// Pasa el QR a la app del banco: archivo temporal en caché y menú de compartir. Devuelve false si el teléfono no puede compartir.
export async function shareQr(dataUri: string): Promise<boolean> {
  if (isDemoQr(dataUri) || !(await Sharing.isAvailableAsync())) return false;
  const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(dataUri);
  if (!m) throw new RideError({ message: 'qr_load_failed' });
  clearQrTemp();
  const file = new File(Paths.cache, `${TMP}${Date.now()}.${m[1] === 'image/png' ? 'png' : 'jpg'}`);
  file.create();
  file.write(m[2], { encoding: 'base64' });
  await Sharing.shareAsync(file.uri, { mimeType: m[1], dialogTitle: 'Abrir el QR en mi banco' });
  return true;
}

// --- Cobro declarado ---
let listening = false;
// Una ronda: reenvía los cobros pendientes. Un rechazo definitivo los descarta; la red o el servidor los dejan para el próximo intento.
async function flushRound(): Promise<boolean> {
  let sent = false;
  if (!(await supabase.auth.getSession()).data.session) return false; // sin sesión el servidor respondería not_allowed y se descartarían cobros que la misma cuenta aún puede enviar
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
  return sent;
}
// Quien llama durante una ronda recibe su misma promesa (y se encadena otra ronda): true si el servidor aceptó alguno.
export const flushPayments = singleFlight(flushRound);

// Un solo oyente: al volver la app a primer plano se reenvían los cobros pendientes.
function ensureFlushOnActive() {
  if (listening) return;
  listening = true;
  AppState.addEventListener('change', (s) => s === 'active' && void flushPayments());
}

// Cierre de sesión: un intento de envío antes de descartar los pendientes, sin bloquear más de unos segundos.
export const flushBeforeSignOut = () => Promise.race([flushPayments(), new Promise<void>((r) => setTimeout(r, 4000))]);

// Guarda la respuesta y la envía en segundo plano: no bloquea al conductor ni afirma que el cobro quedó registrado.
export function declarePayment(rideId: string, method: PaymentMethod): void {
  ensureFlushOnActive();
  usePendingPayments.getState().add(rideId, method);
  void flushPayments();
}
