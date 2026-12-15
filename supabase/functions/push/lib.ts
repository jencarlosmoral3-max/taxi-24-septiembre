// Envío de push por FCM HTTP v1. La base (trigger + pg_net) llama aquí con un secreto compartido; la función reclama las filas
// pendientes de private.push_outbox (push_claim), envía a cada token del usuario y marca/limpia. La cuenta de servicio vive solo
// en el secret FCM_SERVICE_ACCOUNT; nunca se loguea ni se devuelve.

export type Fetch = typeof fetch;
export type ServiceAccount = { client_email: string; private_key: string; project_id: string };
export type Row = { id: number; kind: string; payload: Record<string, unknown>; tokens: string[]; sent_tokens?: string[] };
export type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
export type Deps = { fetch: Fetch; sa: ServiceAccount | null; secret: string; rpc: Rpc; now?: () => number };

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
export const CHANNEL = "pedidos";

const b64u = (b: ArrayBuffer | string) => {
  const bytes = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = "";
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};

export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  try {
    const o = JSON.parse(raw ?? "");
    if (typeof o.client_email === "string" && typeof o.private_key === "string" && typeof o.project_id === "string") {
      return { client_email: o.client_email, private_key: o.private_key, project_id: o.project_id };
    }
  } catch { /* secret ausente o mal formado */ }
  return null;
}

// JWT RS256 firmado con WebCrypto (aserción para el intercambio OAuth2 de la cuenta de servicio).
export async function signJwt(sa: ServiceAccount, nowS: number): Promise<string> {
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64u(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: nowS, exp: nowS + 3600 }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claims}`));
  return `${head}.${claims}.${b64u(sig)}`;
}

let cached: { token: string; exp: number } | null = null;
export const clearCache = () => { cached = null; };

export async function accessToken(f: Fetch, sa: ServiceAccount, nowMs: number): Promise<string> {
  if (cached && cached.exp - 60_000 > nowMs) return cached.token;
  const assertion = await signJwt(sa, Math.floor(nowMs / 1000));
  const r = await f(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`oauth ${r.status}`);
  const j = await r.json() as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new Error("oauth sin access_token");
  cached = { token: j.access_token, exp: nowMs + (j.expires_in ?? 3600) * 1000 };
  return cached.token;
}

const bs = (cents: unknown) => typeof cents === "number" ? `Bs ${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}` : "";
const cut = (v: unknown, n = 40) => typeof v === "string" ? (v.length > n ? v.slice(0, n - 1) + "…" : v) : "";

// Textos de los mensajes rápidos (la base guarda solo el código). Sin nombres ni direcciones.
const RIDE_MESSAGES: Record<string, { title: string; body: string }> = {
  at_door: { title: "Tu pasajero", body: "Estoy en la puerta" },
  coming_2min: { title: "Tu pasajero", body: "Voy en 2 min" },
  cant_find_you: { title: "Tu pasajero", body: "No te encuentro" },
  arriving: { title: "Tu conductor", body: "Ya estoy llegando" },
  outside: { title: "Tu conductor", body: "Estoy afuera" },
  traffic: { title: "Tu conductor", body: "Hay tráfico, demoro un poco" },
};

export function texts(kind: string, p: Record<string, unknown>): { title: string; body: string } | null {
  switch (kind) {
    case "ride_requested":
      return { title: "Nuevo pedido cerca", body: [`${cut(p.origin_text)} → ${cut(p.destination_text)}`, bs(p.offered_fare_cents)].filter(Boolean).join(" · ") };
    case "offer_received":
      return { title: "Nueva oferta", body: `Un conductor te ofrece ${bs(p.price_cents)}`.trim() };
    case "offer_accepted":
      return { title: "Te aceptaron la oferta", body: "Ve a recoger al pasajero." };
    case "ride_assigned":
      return { title: "Conductor asignado", body: "Tu conductor va en camino." };
    case "driver_arrived":
      return { title: "Tu conductor llegó", body: "Te está esperando." };
    case "ride_cancelled":
      return { title: "Viaje cancelado", body: "El viaje fue cancelado." };
    case "driver_approved":
      return { title: "¡Ya eres conductor de Vyro!", body: "Tu solicitud fue aprobada. Ponte en línea para recibir viajes." };
    case "driver_rejected":
      return { title: "Tu solicitud necesita cambios", body: "Abre Vyro para ver qué corregir." };
    case "sos":
      return { title: "Alerta SOS", body: "Alguien pidió ayuda. Revisa la alerta en Vyro o en el panel del sindicato." };
    case "ride_message": {
      const c = String(p.code); // código desconocido: sin push (no se envía texto raro)
      return Object.hasOwn(RIDE_MESSAGES, c) ? RIDE_MESSAGES[c] : null;
    }
    default:
      return null;
  }
}

export function buildMessage(token: string, kind: string, p: Record<string, unknown>) {
  const t = texts(kind, p);
  if (!t) return null;
  return {
    message: {
      token,
      notification: { title: t.title, body: t.body },
      data: { kind, ride_id: String(p.ride_id ?? ""), ...(kind === "sos" ? { event_id: String(p.event_id ?? "") } : {}), ...(kind === "ride_message" ? { from: String(p.from ?? "") } : {}) },
      android: {
        priority: "HIGH",
        ttl: kind === "sos" ? "1800s" : "120s", // un SOS vale lo mismo que su plazo de reintento en push_claim (30 min)
        notification: { channel_id: CHANNEL, sound: "default", visibility: "PRIVATE", tag: kind === "ride_message" ? `msg:${String(p.ride_id ?? "")}` : String((kind === "sos" ? p.event_id : p.ride_id) ?? "") }, // un mensaje nuevo reemplaza al anterior del mismo viaje
      },
    },
  };
}

// Forma real del error FCM v1: { error: { status, details: [{ fieldViolations: [{ field }] } (google.rpc.BadRequest), { errorCode } (FcmError)] } }.
// Solo se borra el token cuando el error lo identifica a él: UNREGISTERED o INVALID_ARGUMENT cuya violación es el campo message.token.
// SENDER_ID_MISMATCH (403) es ambiguo: puede ser un token de otro proyecto o nuestra cuenta de servicio de otro proyecto; lo decide handle(). Un INVALID_ARGUMENT por otro campo (payload mal formado) NO borra tokens: se vaciaría la tabla de golpe.
function tokenInvalido(txt: string): "unregistered" | "mismatch" | null {
  let e: { status?: unknown; details?: unknown } | undefined;
  try {
    e = JSON.parse(txt)?.error;
  } catch {
    return txt.includes("UNREGISTERED") ? "unregistered" : null; // cuerpo que no es JSON
  }
  const det = (Array.isArray(e?.details) ? e.details : []) as { errorCode?: string; fieldViolations?: { field?: string }[] }[];
  const codes = det.map((d) => d?.errorCode);
  if (codes.includes("UNREGISTERED")) return "unregistered";
  if (codes.includes("SENDER_ID_MISMATCH")) return "mismatch";
  const invalidArg = e?.status === "INVALID_ARGUMENT" || codes.includes("INVALID_ARGUMENT");
  return invalidArg && det.some((d) => Array.isArray(d?.fieldViolations) && d.fieldViolations.some((v) => v?.field === "message.token")) ? "unregistered" : null;
}

// ok | unregistered (borrar token) | mismatch (SENDER_ID_MISMATCH: borrar solo si otro envío del lote salió bien) | retry (401, 403, 429, 5xx, red o timeout) | done (cualquier otro 4xx: reintentar no sirve)
export type SendResult = "ok" | "unregistered" | "mismatch" | "retry" | "done";

export async function sendOne(f: Fetch, sa: ServiceAccount, access: string, body: unknown): Promise<SendResult> {
  let r: Response;
  try {
    r = await f(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return "retry";
  }
  if (r.ok) return "ok";
  const txt = await r.text().catch(() => "");
  const inv = tokenInvalido(txt);
  if (inv) return inv;
  // 401/403: credencial rota o caducada, no un aviso malo; reintentar (un SOS no puede quedar como hecho por esto)
  if (r.status === 401) clearCache();
  if (r.status === 401 || r.status === 403) return "retry";
  return r.status === 429 || r.status >= 500 ? "retry" : "done";
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// Comparación en tiempo constante del secreto compartido.
function sameSecret(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (!sameSecret(d.secret, req.headers.get("x-push-secret") ?? "")) return json(401, { error: "unauthorized" });
  if (!d.sa) return json(500, { error: "not_configured" });

  const claim = await d.rpc("push_claim", { p_limit: 50 });
  if (claim.error) return json(500, { error: "claim_failed" });
  const rows = (claim.data ?? []) as Row[];
  if (!rows.length) return json(200, { sent: 0 });

  let access: string;
  try {
    access = await accessToken(d.fetch, d.sa, (d.now ?? Date.now)());
  } catch {
    return json(502, { error: "oauth_failed" }); // las filas quedan reclamadas; se reintentan tras 1 min
  }

  const done: number[] = [];
  const dead = new Set<string>();
  let sent = 0;
  const lote: { row: Row; todo: string[]; res: SendResult[] }[] = [];
  for (const row of rows) {
    const already = new Set(row.sent_tokens ?? []);
    const todo = row.tokens.filter((t) => !already.has(t));
    const results = await Promise.allSettled(todo.map(async (token) => {
      const body = buildMessage(token, row.kind, row.payload ?? {});
      return body ? await sendOne(d.fetch, d.sa!, access, body) : "done";
    }));
    lote.push({ row, todo, res: results.map((r) => r.status === "fulfilled" ? r.value : "retry") });
  }
  // Si ningún envío del lote salió bien, un mismatch apunta a nuestra credencial (otro proyecto Firebase): no se borra nada y se reintenta.
  const algunoOk = lote.some((l) => l.res.includes("ok"));
  for (const { row, todo, res } of lote) {
    const handled: string[] = [];
    let retry = false;
    res.forEach((r0, i) => {
      const r = r0 === "mismatch" ? (algunoOk ? "unregistered" : "retry") : r0;
      if (r === "retry") { retry = true; return; }
      handled.push(todo[i]);
      if (r === "ok") sent++;
      else if (r === "unregistered") dead.add(todo[i]);
    });
    if (!retry) done.push(row.id);
    else if (handled.length) await d.rpc("push_mark_sent", { p_id: row.id, p_tokens: handled });
  }
  if (done.length) await d.rpc("push_done", { p_ids: done });
  for (const token of dead) await d.rpc("push_drop_token", { p_token: token });
  return json(200, { sent, dropped: dead.size });
}
