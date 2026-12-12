// Eliminación de cuenta: llama a delete_my_account() con el JWT del usuario (anonimiza en la base y devuelve las rutas de sus
// archivos) y luego borra esos archivos con service_role. Las rutas del bucket driver-qr llegan con prefijo "qr:"; el resto es driver-docs. Si Storage falla, la cuenta ya está eliminada: no se
// falla la respuesta y las rutas quedan en private.admin_audit para reintentar a mano.

export type Res = { data: unknown; error: { message: string } | null };
export type Bucket = "driver-docs" | "driver-qr";
export type Deps = {
  deleteAccount: (authorization: string) => Promise<Res>;
  removeFiles: (bucket: Bucket, paths: string[]) => Promise<{ error: { message: string } | null }>;
};

const BATCH = 100;
const QR = "qr:";
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  const auth = req.headers.get("authorization");
  if (!auth) return reply(401, { error: "unauthorized" });

  const { data, error } = await d.deleteAccount(auth);
  if (error) {
    if (error.message.includes("active_ride")) return reply(409, { error: "active_ride" });
    if (error.message.includes("not_allowed")) return reply(403, { error: "not_allowed" });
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
