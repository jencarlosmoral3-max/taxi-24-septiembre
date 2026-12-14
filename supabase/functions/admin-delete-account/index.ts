// Baja pedida al sindicato: misma lógica que delete-account pero SIEMPRE exige user_id (nunca cae en la baja propia).
// Existe aparte para que el panel falle cerrado: si esta función no está desplegada, el gateway da 404 y no se borra nada
// (la delete-account vieja ignora el cuerpo y borraría al admin que llama).
import { createClient } from "npm:@supabase/supabase-js@2";
import { handle } from "../delete-account/lib.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve((req) =>
  handle(req, {
    deleteAccount: async (authorization, target) => {
      // adminOnly garantiza target; sin él no se llama a la base.
      if (!target) return { data: null, error: { message: "invalid_user" } };
      const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
      return await user.rpc("admin_delete_account", { p_user: target.user_id, p_reason: target.reason });
    },
    removeFiles: async (bucket, paths) => await admin.storage.from(bucket).remove(paths),
  }, true)
);
