import { buildMessage, clearCache, handle, parseServiceAccount, signJwt, type Deps, type ServiceAccount } from "./lib.ts";

const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
const unb64 = (s: string) => atob(s.replaceAll("-", "+").replaceAll("_", "/"));

// Clave RSA de prueba generada al vuelo: no hay ningún secreto real en el repo.
async function testSa(): Promise<ServiceAccount> {
  const k = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", k.privateKey));
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`;
  return { client_email: "svc@proj.iam.gserviceaccount.com", private_key: pem, project_id: "proj-1" };
}

Deno.test("parseServiceAccount: valida campos y tolera basura", () => {
  eq(parseServiceAccount(undefined), null);
  eq(parseServiceAccount("{"), null);
  eq(parseServiceAccount('{"client_email":"a"}'), null);
  eq(parseServiceAccount('{"client_email":"a","private_key":"b","project_id":"c","x":1}'), { client_email: "a", private_key: "b", project_id: "c" });
});

Deno.test("signJwt: forma RS256 y claims", async () => {
  const jwt = await signJwt(await testSa(), 1000);
  const [h, c, s] = jwt.split(".");
  eq(JSON.parse(unb64(h)), { alg: "RS256", typ: "JWT" });
  const claims = JSON.parse(unb64(c));
  eq([claims.iss, claims.aud, claims.iat, claims.exp], ["svc@proj.iam.gserviceaccount.com", "https://oauth2.googleapis.com/token", 1000, 4600]);
  eq(claims.scope, "https://www.googleapis.com/auth/firebase.messaging");
  eq(s.length > 300 && !/[+/=]/.test(s), true);
});

Deno.test("buildMessage: textos en español, data y prioridad alta", () => {
  const m = buildMessage("tok", "ride_requested", { ride_id: "r1", origin_text: "Casa", destination_text: "Centro", offered_fare_cents: 1500 })!.message;
  eq(m.notification, { title: "Nuevo pedido cerca", body: "Casa → Centro · Bs 15" });
  eq(m.data, { kind: "ride_requested", ride_id: "r1" });
  eq(m.android, { priority: "HIGH", ttl: "120s", notification: { channel_id: "pedidos", sound: "default", visibility: "PRIVATE", tag: "r1" } });
  eq(buildMessage("t", "offer_received", { price_cents: 1250 })!.message.notification.body, "Un conductor te ofrece Bs 12.50");
  eq(buildMessage("t", "otro", {}), null);
  const s = buildMessage("t", "sos", { event_id: "e1", ride_id: null })!.message;
  eq(s.notification, { title: "Alerta SOS", body: "Alguien pidió ayuda. Revisa la alerta en Vyro o en el panel del sindicato." });
  eq(s.data, { kind: "sos", ride_id: "", event_id: "e1" });
  eq([s.android.priority, s.android.ttl, s.android.notification.tag], ["HIGH", "1800s", "e1"]);
  const a = buildMessage("t", "driver_approved", {})!.message;
  eq([a.notification.title, a.notification.body, a.data.kind], ["¡Ya eres conductor de Vyro!", "Tu solicitud fue aprobada. Ponte en línea para recibir viajes.", "driver_approved"]);
  const r = buildMessage("t", "driver_rejected", {})!.message;
  eq([r.notification.title, r.notification.body], ["Tu solicitud necesita cambios", "Abre Vyro para ver qué corregir."]);
});

Deno.test("buildMessage: ride_message por código, tag por viaje y código desconocido sin push", () => {
  const m = buildMessage("t", "ride_message", { ride_id: "r1", code: "traffic", from: "driver" })!.message;
  eq(m.notification, { title: "Tu conductor", body: "Hay tráfico, demoro un poco" });
  eq(m.data, { kind: "ride_message", ride_id: "r1", from: "driver" });
  eq([m.android.priority, m.android.ttl, m.android.notification.tag], ["HIGH", "120s", "msg:r1"]);
  eq(buildMessage("t", "ride_message", { ride_id: "r1", code: "at_door", from: "passenger" })!.message.notification, { title: "Tu pasajero", body: "Estoy en la puerta" });
  for (const code of ["coming_2min", "cant_find_you", "arriving", "outside"]) eq(buildMessage("t", "ride_message", { ride_id: "r1", code })!.message.notification.body.length > 0, true);
  for (const code of ["hola", undefined, null, "__proto__", "constructor", "toString"]) eq(buildMessage("t", "ride_message", { ride_id: "r1", code }), null);
});

type Call = { url: string };
function mk(opts: { rows: unknown[]; fcm?: (token: string) => Response }) {
  clearCache();
  const calls: Call[] = [];
  const rpcs: [string, unknown][] = [];
  const mkDeps = async (): Promise<Deps> => ({
    secret: "s3cret",
    sa: await testSa(),
    fetch: ((u: string, init?: RequestInit) => {
      calls.push({ url: String(u) });
      if (String(u).startsWith("https://oauth2.googleapis.com/token")) return Promise.resolve(Response.json({ access_token: "AT", expires_in: 3600 }));
      const token = JSON.parse(String(init!.body)).message.token;
      return Promise.resolve(opts.fcm ? opts.fcm(token) : Response.json({ name: "ok" }));
    }) as typeof fetch,
    rpc: (fn, args) => { rpcs.push([fn, args]); return Promise.resolve({ data: fn === "push_claim" ? opts.rows : null, error: null }); },
  });
  return { calls, rpcs, mkDeps };
}
const req = (secret?: string) => new Request("http://x/push", { method: "POST", headers: secret ? { "x-push-secret": secret } : {} });

Deno.test("handle: sin secreto correcto 401 y no toca la base", async () => {
  const t = mk({ rows: [] });
  eq((await handle(req("mal"), await t.mkDeps())).status, 401);
  eq((await handle(req(), await t.mkDeps())).status, 401);
  eq(t.rpcs.length, 0);
});

Deno.test("handle: envía a cada token, marca hecho y cachea el access token", async () => {
  const t = mk({ rows: [{ id: 1, kind: "driver_arrived", payload: { ride_id: "r" }, tokens: ["a", "b"] }, { id: 2, kind: "ride_cancelled", payload: {}, tokens: ["c"] }] });
  const r = await handle(req("s3cret"), await t.mkDeps());
  eq(await r.json(), { sent: 3, dropped: 0 });
  eq(t.calls.filter((c) => c.url.includes("oauth2")).length, 1);
  eq(t.calls.filter((c) => c.url === "https://fcm.googleapis.com/v1/projects/proj-1/messages:send").length, 3);
  eq(t.rpcs.find(([f]) => f === "push_done"), ["push_done", { p_ids: [1, 2] }]);
});

Deno.test("handle: UNREGISTERED borra el token; error transitorio deja la fila para reintento", async () => {
  const t = mk({
    rows: [{ id: 1, kind: "driver_arrived", payload: {}, tokens: ["muerto", "bueno"] }, { id: 2, kind: "driver_arrived", payload: {}, tokens: ["falla"] }],
    fcm: (tok) => tok === "muerto" ? Response.json({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 }) : tok === "falla" ? new Response("x", { status: 503 }) : Response.json({}),
  });
  const r = await handle(req("s3cret"), await t.mkDeps());
  eq(await r.json(), { sent: 1, dropped: 1 });
  eq(t.rpcs.filter(([f]) => f === "push_drop_token"), [["push_drop_token", { p_token: "muerto" }]]);
  eq(t.rpcs.find(([f]) => f === "push_done"), ["push_done", { p_ids: [1] }]);
});

Deno.test("handle: 400 cuenta como hecho (sin reintento ni borrado); 503 y 429 dejan la fila", async () => {
  const t = mk({
    rows: [{ id: 1, kind: "driver_arrived", payload: {}, tokens: ["malo"] }, { id: 2, kind: "driver_arrived", payload: {}, tokens: ["caido"] }, { id: 3, kind: "driver_arrived", payload: {}, tokens: ["lento"] }],
    fcm: (tok) => tok === "malo" ? new Response("INVALID_ARGUMENT", { status: 400 }) : tok === "caido" ? new Response("x", { status: 503 }) : new Response("x", { status: 429 }),
  });
  eq(await (await handle(req("s3cret"), await t.mkDeps())).json(), { sent: 0, dropped: 0 });
  eq(t.rpcs.find(([f]) => f === "push_done"), ["push_done", { p_ids: [1] }]);
  eq(t.rpcs.some(([f]) => f === "push_drop_token"), false);
});

// Formas reales del error FCM v1 (google.rpc.BadRequest + FcmError).
const fcmErr = (status: number, st: string, errorCode: string, field?: string) =>
  Response.json({ error: { code: status, status: st, details: [
    ...(field ? [{ "@type": "type.googleapis.com/google.rpc.BadRequest", fieldViolations: [{ field, description: "x" }] }] : []),
    { "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode },
  ] } }, { status });

Deno.test("handle: SENDER_ID_MISMATCH (403) e INVALID_ARGUMENT sobre message.token borran el token y cierran la fila", async () => {
  const t = mk({
    rows: [{ id: 1, kind: "sos", payload: { event_id: "e" }, tokens: ["otro-proyecto", "token-roto", "bueno"] }],
    fcm: (tok) => tok === "otro-proyecto" ? fcmErr(403, "PERMISSION_DENIED", "SENDER_ID_MISMATCH")
      : tok === "token-roto" ? fcmErr(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT", "message.token") : Response.json({}),
  });
  eq(await (await handle(req("s3cret"), await t.mkDeps())).json(), { sent: 1, dropped: 2 });
  eq(t.rpcs.filter(([f]) => f === "push_drop_token").map(([, a]) => (a as { p_token: string }).p_token).sort(), ["otro-proyecto", "token-roto"]);
  eq(t.rpcs.find(([f]) => f === "push_done"), ["push_done", { p_ids: [1] }]);
});

Deno.test("handle: lote entero con SENDER_ID_MISMATCH (credencial de otro proyecto) no borra y reintenta", async () => {
  const t = mk({
    rows: [{ id: 1, kind: "sos", payload: { event_id: "e" }, tokens: ["a", "b"] }, { id: 2, kind: "driver_arrived", payload: {}, tokens: ["c"] }],
    fcm: () => fcmErr(403, "PERMISSION_DENIED", "SENDER_ID_MISMATCH"),
  });
  eq(await (await handle(req("s3cret"), await t.mkDeps())).json(), { sent: 0, dropped: 0 });
  eq(t.rpcs.some(([f]) => f === "push_drop_token" || f === "push_done" || f === "push_mark_sent"), false);
});

Deno.test("handle: lote mixto borra solo el token con SENDER_ID_MISMATCH", async () => {
  const t = mk({
    rows: [{ id: 1, kind: "driver_arrived", payload: {}, tokens: ["otro", "bueno"] }],
    fcm: (tok) => tok === "otro" ? fcmErr(403, "PERMISSION_DENIED", "SENDER_ID_MISMATCH") : Response.json({}),
  });
  eq(await (await handle(req("s3cret"), await t.mkDeps())).json(), { sent: 1, dropped: 1 });
  eq(t.rpcs.filter(([f]) => f === "push_drop_token"), [["push_drop_token", { p_token: "otro" }]]);
  eq(t.rpcs.find(([f]) => f === "push_done"), ["push_done", { p_ids: [1] }]);
});

Deno.test("handle: UNREGISTERED borra aunque ningún otro envío del lote salga bien", async () => {
  const t = mk({ rows: [{ id: 1, kind: "driver_arrived", payload: {}, tokens: ["muerto"] }], fcm: () => fcmErr(404, "NOT_FOUND", "UNREGISTERED") });
  eq(await (await handle(req("s3cret"), await t.mkDeps())).json(), { sent: 0, dropped: 1 });
  eq(t.rpcs.find(([f]) => f === "push_done"), ["push_done", { p_ids: [1] }]);
});

Deno.test("handle: INVALID_ARGUMENT por el payload (otro campo) o sin detalle NO borra tokens", async () => {
  for (const r of [fcmErr(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT", "message.android.ttl"), fcmErr(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT"), new Response("INVALID_ARGUMENT", { status: 400 })]) {
    const t = mk({ rows: [{ id: 1, kind: "driver_arrived", payload: {}, tokens: ["a"] }], fcm: () => r.clone() });
    eq(await (await handle(req("s3cret"), await t.mkDeps())).json(), { sent: 0, dropped: 0 });
    eq(t.rpcs.some(([f]) => f === "push_drop_token"), false);
    eq(t.rpcs.find(([f]) => f === "push_done"), ["push_done", { p_ids: [1] }]); // 400: cerrada sin reintento
  }
});

Deno.test("handle: un 403 sin SENDER_ID_MISMATCH (credencial) sigue reintentando y no borra", async () => {
  const t = mk({ rows: [{ id: 1, kind: "sos", payload: { event_id: "e" }, tokens: ["a"] }], fcm: () => fcmErr(403, "PERMISSION_DENIED", "THIRD_PARTY_AUTH_ERROR") });
  await handle(req("s3cret"), await t.mkDeps());
  eq(t.rpcs.some(([f]) => f === "push_drop_token" || f === "push_done"), false);
});

Deno.test("handle: un 404 sin UNREGISTERED no borra el token", async () => {
  const t = mk({ rows: [{ id: 1, kind: "driver_arrived", payload: {}, tokens: ["a"] }], fcm: () => new Response("nope", { status: 404 }) });
  eq(await (await handle(req("s3cret"), await t.mkDeps())).json(), { sent: 0, dropped: 0 });
  eq(t.rpcs.some(([f]) => f === "push_drop_token"), false);
});

Deno.test("handle: 401 limpia el access token y 401/403 dejan el sos pendiente (nunca hecho)", async () => {
  for (const status of [401, 403]) {
    const t = mk({ rows: [{ id: 1, kind: "sos", payload: { event_id: "e" }, tokens: ["a"] }], fcm: () => new Response("x", { status }) });
    const d = await t.mkDeps();
    eq(await (await handle(req("s3cret"), d)).json(), { sent: 0, dropped: 0 });
    eq(t.rpcs.some(([f]) => f === "push_done"), false);
    eq(t.rpcs.some(([f]) => f === "push_drop_token"), false);
    // tras un 401 el siguiente despacho pide un access token nuevo; tras un 403 se reutiliza
    await handle(req("s3cret"), d);
    eq(t.calls.filter((c) => c.url.includes("oauth2")).length, status === 401 ? 2 : 1);
  }
});

Deno.test("handle: error de red deja la fila pendiente", async () => {
  const t = mk({ rows: [{ id: 1, kind: "driver_arrived", payload: {}, tokens: ["a"] }], fcm: () => { throw new Error("red"); } });
  await handle(req("s3cret"), await t.mkDeps());
  eq(t.rpcs.some(([f]) => f === "push_done"), false);
});

Deno.test("handle: reintento parcial guarda los atendidos y no les reenvia", async () => {
  const t = mk({
    rows: [{ id: 1, kind: "driver_arrived", payload: {}, tokens: ["ok", "falla", "ya"], sent_tokens: ["ya"] }],
    fcm: (tok) => tok === "falla" ? new Response("x", { status: 503 }) : Response.json({}),
  });
  const sentTo: string[] = [];
  const d = await t.mkDeps();
  const inner = d.fetch;
  d.fetch = ((u: string, init?: RequestInit) => { if (!u.includes("oauth")) sentTo.push(JSON.parse(String(init!.body)).message.token); return inner(u, init); }) as typeof fetch;
  eq(await (await handle(req("s3cret"), d)).json(), { sent: 1, dropped: 0 });
  eq(sentTo.sort(), ["falla", "ok"]);
  eq(t.rpcs.find(([f]) => f === "push_mark_sent"), ["push_mark_sent", { p_id: 1, p_tokens: ["ok"] }]);
  eq(t.rpcs.some(([f]) => f === "push_done"), false);
});

Deno.test("handle: los tokens de una fila se envian en paralelo", async () => {
  const t = mk({ rows: [{ id: 1, kind: "driver_arrived", payload: {}, tokens: ["a", "b", "c"] }] });
  const d = await t.mkDeps();
  let inflight = 0, peak = 0;
  d.fetch = (async (u: string) => {
    if (u.includes("oauth")) return Response.json({ access_token: "AT", expires_in: 3600 });
    peak = Math.max(peak, ++inflight);
    await new Promise((r) => setTimeout(r, 10));
    inflight--;
    return Response.json({});
  }) as typeof fetch;
  eq(await (await handle(req("s3cret"), d)).json(), { sent: 3, dropped: 0 });
  eq(peak, 3);
});
