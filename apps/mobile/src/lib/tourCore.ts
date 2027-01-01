// Lógica pura de los tours guiados: avance, hueco, posición de la tarjeta y estado guardado.
export type TourId = 'passenger-home' | 'waiting-offers' | 'driver-home';
export type TourSeen = Partial<Record<TourId, boolean>>;
export type Rect = { x: number; y: number; width: number; height: number };

// Los APK anteriores guardaron el estado sin `tours`: cualquier cosa que no sea un objeto cuenta como "nada visto".
export const toursFrom = (v: unknown): TourSeen => (v && typeof v === 'object' && !Array.isArray(v) ? (v as TourSeen) : {});

// null = no quedan pasos.
export const nextStep = (index: number, total: number): number | null => (index + 1 < total ? index + 1 : null);

// Hueco en coordenadas del overlay. null = el elemento no está o mide 0.
export function holeFrom(target: Rect, origin: { x: number; y: number }, pad: number): Rect | null {
  if (!(target.width > 0 && target.height > 0)) return null;
  return { x: target.x - origin.x - pad, y: target.y - origin.y - pad, width: target.width + pad * 2, height: target.height + pad * 2 };
}

// Con menos alto que esto la tarjeta no se puede usar: se prefiere tapar parte del hueco.
export const CARD_MIN = 220;

export type Placement = { top: number; maxHeight: number; side: 'above' | 'below' | null };

// `side` es dónde queda la tarjeta respecto del hueco; null = sin flecha (sin hueco o solapada).
export function placeCard(hole: Rect | null, cardH: number, screenH: number, insets: { top: number; bottom: number }, gap: number): Placement {
  const min = insets.top + gap;
  const max = screenH - insets.bottom - gap;
  const full = max - min;
  if (!hole) {
    const h = Math.min(cardH, full);
    return { top: min + (full - h) / 2, maxHeight: full, side: null };
  }
  const above = hole.y - gap - min;
  const below = max - (hole.y + hole.height + gap);
  const side = above >= cardH ? 'above' : below >= cardH ? 'below' : above >= below ? 'above' : 'below';
  const room = side === 'above' ? above : below;
  if (room < Math.min(cardH, CARD_MIN)) {
    const h = Math.min(cardH, full);
    return { top: side === 'above' ? min : max - h, maxHeight: full, side: null };
  }
  return { top: side === 'above' ? hole.y - gap - Math.min(cardH, room) : hole.y + hole.height + gap, maxHeight: room, side };
}
