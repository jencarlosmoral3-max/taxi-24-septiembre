import { handle, type Deps } from "./lib.ts";

const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
const req = (init: RequestInit = { method: "POST", headers: { authorization: "Bearer x" } }) => new Request("http://f/delete-account", init);
const deps = (o: Partial<Deps> = {}): Deps => ({ deleteAccount: async () => ({ data: [], error: null }), removeFiles: async () => ({ error: null }), ...o });

Deno.test("solo POST y exige Authorization; no toca la base", async () => {
  let called = 0;
  const d = deps({ deleteAccount: async () => { called++; return { data: [], error: null }; } });
  eq((await handle(req({ method: "GET" }), d)).status, 405);
  eq((await handle(req({ method: "POST" }), d)).status, 401);
  eq(called, 0);
});

Deno.test("errores de la RPC: active_ride 409, not_allowed 403, otro 500", async () => {
  for (const [msg, status, code] of [["active_ride", 409, "active_ride"], ["not_allowed", 403, "not_allowed"], ["boom", 500, "error"]] as const) {
    const r = await handle(req(), deps({ deleteAccount: async () => ({ data: null, error: { message: msg } }) }));
    eq([r.status, (await r.json()).error], [status, code]);
  }
});

Deno.test("borra los archivos en lotes de 100 y cuenta", async () => {
  const paths = Array.from({ length: 250 }, (_, i) => `u/${i}.jpg`);
  const sizes: number[] = [];
  const r = await handle(req(), deps({ deleteAccount: async () => ({ data: paths, error: null }), removeFiles: async (_b, p) => { sizes.push(p.length); return { error: null }; } }));
  eq(sizes, [100, 100, 50]);
  eq(await r.json(), { ok: true, storage_removed: 250, storage_failed: 0 });
});

Deno.test("si Storage falla (error o excepción) la respuesta sigue siendo ok", async () => {
  const mk = (rm: Deps["removeFiles"]) => handle(req(), deps({ deleteAccount: async () => ({ data: ["u/a", "u/b"], error: null }), removeFiles: rm }));
  const a = await mk(async () => ({ error: { message: "x" } }));
  eq([a.status, await a.json()], [200, { ok: true, storage_removed: 0, storage_failed: 2 }]);
  const b = await mk(async () => { throw new Error("net"); });
  eq([b.status, await b.json()], [200, { ok: true, storage_removed: 0, storage_failed: 2 }]);
});

Deno.test("sin archivos no llama a Storage; ignora datos que no son texto", async () => {
  let called = 0;
  const r = await handle(req(), deps({ deleteAccount: async () => ({ data: [1, null], error: null }), removeFiles: async () => { called++; return { error: null }; } }));
  eq([called, await r.json()], [0, { ok: true, storage_removed: 0, storage_failed: 0 }]);
});

Deno.test("las rutas qr: van al bucket driver-qr sin el prefijo y el resto a driver-docs", async () => {
  const calls: [string, string[]][] = [];
  const r = await handle(req(), deps({
    deleteAccount: async () => ({ data: ["u/doc.jpg", "qr:u/a.png", "qr:u/b.jpg"], error: null }),
    removeFiles: async (b, p) => { calls.push([b, p]); return { error: null }; },
  }));
  eq(calls, [["driver-docs", ["u/doc.jpg"]], ["driver-qr", ["u/a.png", "u/b.jpg"]]]);
  eq(await r.json(), { ok: true, storage_removed: 3, storage_failed: 0 });
});

Deno.test("si falla un bucket el otro se borra igual y se cuenta el fallo", async () => {
  const r = await handle(req(), deps({
    deleteAccount: async () => ({ data: ["u/doc.jpg", "qr:u/a.png"], error: null }),
    removeFiles: async (b) => (b === "driver-docs" ? { error: { message: "x" } } : { error: null }),
  }));
  eq(await r.json(), { ok: true, storage_removed: 1, storage_failed: 1 });
});
