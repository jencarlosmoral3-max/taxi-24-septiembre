// Eliminación de cuenta: llama a delete_my_account() con el JWT del usuario (o, si el body trae {user_id, reason}, a admin_delete_account: baja pedida al sindicato) (anonimiza en la base y devuelve las rutas de sus
// archivos) y luego borra esos archivos con service_role. Las rutas del bucket driver-qr llegan con prefijo "qr:"; el resto es driver-docs. Si Storage falla, la cuenta ya está eliminada: no se
// falla la respuesta y las rutas quedan en private.admin_audit para reintentar a mano.

export type Res = { data: unknown; error: { message: string } | null };
export type Bucket = "driver-docs" | "driver-qr";
export type Deps = {
  // target: baja pedida al sindicato (admin_delete_account); sin target, la propia (delete_my_account).
  deleteAccount: (authorization: string, target?: { user_id: string; reason: string }) => Promise<Res>;
  removeFiles: (bucket: Bucket, paths: string[]) => Promise<{ error: { message: string } | null }>;
};

const BATCH = 100;
const QR = "qr:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN_ERRORS = ["reason_invalid", "self_delete", "target_is_admin", "target_not_found"];
// CORS: el panel (otro origen) llama desde el navegador. Se autoriza con el Bearer, no con cookies: "*" no expone nada más.
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS" };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  const auth = req.headers.get("authorization");
  if (!auth) return reply(401, { error: "unauthorized" });

  // Sin cuerpo (o sin user_id) es la baja propia, como siempre. Con user_id la RPC valida que el JWT sea de un admin.
  const body = await req.json().catch(() => null);
  const user_id = body?.user_id;
  // Un user_id presente pero inválido nunca cae en la baja propia.
  if (user_id !== undefined && !(typeof user_id === "string" && UUID.test(user_id))) return reply(400, { error: "invalid_user" });
  const { data, error } = await d.deleteAccount(auth, user_id !== undefined ? { user_id, reason: String(body.reason ?? "") } : undefined);
  if (error) {
    if (error.message.includes("active_ride")) return reply(409, { error: "active_ride" });
    if (error.message.includes("not_allowed")) return reply(403, { error: "not_allowed" });
    const code = ADMIN_ERRORS.find((c) => error.message.includes(c));
    if (code) return reply(code === "target_not_found" ? 404 : 400, { error: code });
    return reply(500, { error: "error" });
  }

  const paths = Array.isArray(data) ? data.filter((p): p is string => typeof p === "string") : [];
  let removed = 0, failed = 0;
  for (const bucket of ["driver-docs", "driver-qr"] as const) {
    const own = bucket === "driver-qr" ? paths.filter((p) => p.startsWith(QR)).map((p) => p.slice(QR.length)) : paths.filter((p) => !p.startsWith(QR));
    for (let i = 0; i < own.length; i += BATCH) {
      const chunk = own.slice(i, i + BATCH);
      try {
        const { error: e } = await d.removeFiles(bucket, chunk);
        if (e) failed += chunk.length;
        else removed += chunk.length;
      } catch {
        failed += chunk.length;
      }
    }
  }
  return reply(200, { ok: true, storage_removed: removed, storage_failed: failed });
}
