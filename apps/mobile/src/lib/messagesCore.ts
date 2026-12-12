// Parte pura de los mensajes rápidos (sin react-native): códigos por rol, textos, bandeja de envío y último mensaje recibido.
// La corre el check de Node: node --experimental-strip-types src/lib/__checks__/messagesCore.check.mjs

import { staleMinutes } from './rideCore.ts';

export type MsgRole = 'passenger' | 'driver';

// El servidor guarda solo el código; los textos viven aquí y en supabase/functions/push/lib.ts.
export const MESSAGE_TEXT: Record<string, string> = {
  at_door: 'Estoy en la puerta',
  coming_2min: 'Voy en 2 min',
  cant_find_you: 'No te encuentro',
  arriving: 'Ya estoy llegando',
  outside: 'Estoy afuera',
  traffic: 'Hay tráfico, demoro un poco',
};
const CODES: Record<MsgRole, string[]> = {
  passenger: ['at_door', 'coming_2min', 'cant_find_you'],
  driver: ['arriving', 'outside', 'traffic'],
};
export const codesFor = (role: MsgRole): string[] => CODES[role];
export const textOf = (code: string): string | null => (Object.hasOwn(MESSAGE_TEXT, code) ? MESSAGE_TEXT[code] : null);

export const SEND_COOLDOWN_MS = 5000; // el servidor deja 1 mensaje cada 5 s por remitente

export type MsgRow = { id: string; sender_id: string; code: string; created_at: string };

// Último mensaje de la otra parte con un código conocido (rows en cualquier orden).
export function latestIncoming(rows: MsgRow[] | undefined, me: string | undefined): MsgRow | null {
  let best: MsgRow | null = null;
  for (const r of rows ?? []) {
    if (r.sender_id === me || textOf(r.code) === null) continue;
    if (!best || r.created_at > best.created_at) best = r;
  }
  return best;
}

// Un error se reintenta (mismo client_id) solo si no es una negativa del servidor: red, tiempo agotado, error genérico o límite de 5 s.
export const retryable = (code: string | null): boolean => code === null || code === 'message_rate_limited';

// Bandeja de envío: un solo elemento, el último intento con su client_id. El reintento reutiliza el id (el servidor es idempotente).
export type OutItem = { id: string; code: string; status: 'sending' | 'sent' | 'failed'; error?: string; canRetry?: boolean };
export type OutAction =
  | { type: 'add'; id: string; code: string }
  | { type: 'retry'; id: string }
  | { type: 'sent'; id: string }
  | { type: 'failed'; id: string; error: string; canRetry: boolean }
  | { type: 'remove'; id: string };

export function outReducer(s: OutItem[], a: OutAction): OutItem[] {
  const set = (id: string, to: (x: OutItem) => OutItem) => s.map((x) => (x.id === id ? to(x) : x));
  switch (a.type) {
    case 'add':
      return [{ id: a.id, code: a.code, status: 'sending' }]; // un envío nuevo descarta el fallido anterior
    case 'retry':
      return set(a.id, (x) => ({ id: x.id, code: x.code, status: 'sending' }));
    case 'sent':
      return set(a.id, (x) => ({ id: x.id, code: x.code, status: 'sent' }));
    case 'failed':
      return set(a.id, (x) => ({ id: x.id, code: x.code, status: 'failed', error: a.error, canRetry: a.canRetry }));
    case 'remove':
      return s.filter((x) => x.id !== a.id);
  }
}

// Línea de estado del último intento propio (null = nada que decir).
export function statusLine(s: OutItem[]): { text: string; kind: 'info' | 'error' } | null {
  const x = s[s.length - 1];
  if (!x) return null;
  const t = textOf(x.code) ?? '';
  if (x.status === 'sending') return { text: `Enviando: ${t}`, kind: 'info' };
  if (x.status === 'sent') return { text: `Enviado: ${t}`, kind: 'info' };
  return { text: `No se envió: ${t}. ${x.error ?? ''}`.trim(), kind: 'error' };
}

// Si la relectura trae el id del intento pendiente (enviando o fallido), el servidor sí lo guardó aunque la respuesta se perdiera.
export const savedPending = (out: OutItem[], rows: MsgRow[] | undefined): string | null => {
  const x = out[0];
  return x && x.status !== 'sent' && rows?.some((r) => r.id === x.id) ? x.id : null;
};

// "Conductor: Ya estoy llegando · hace 2 min" (staleMinutes: null = menos de 1 min).
export function incomingLine(who: string, row: MsgRow, now: number): string {
  const m = staleMinutes(Date.parse(row.created_at), now);
  return `${who}: ${textOf(row.code) ?? ''} · ${m === null ? 'ahora' : `hace ${m} min`}`;
}

// Aviso dentro de la app (vibración): solo cuando llega un mensaje distinto al que ya estaba en pantalla. La primera lectura fija la línea base.
// Mismo código que el mensaje anterior de la otra parte: el lector de pantalla no lo anunciaría solo (el texto no cambió).
export const isRepeatCode = (prev: MsgRow | null | undefined, latest: MsgRow): boolean => !!prev && prev.code === latest.code;

export const isFreshIncoming = (baseline: string | null | undefined, latest: MsgRow | null): boolean => baseline !== undefined && !!latest && latest.id !== baseline;
