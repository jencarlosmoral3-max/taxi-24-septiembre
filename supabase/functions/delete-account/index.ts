import { createClient } from "npm:@supabase/supabase-js@2";
import { handle } from "./lib.ts";

const url = Deno.env.get("SUPABASE_URL")!;
// service_role solo para borrar archivos de driver-docs y driver-qr; la baja de la cuenta usa el JWT del llamante (verify_jwt=true).
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve((req) =>
  handle(req, {
    deleteAccount: async (authorization, target) => {
      const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
      return target ? await user.rpc("admin_delete_account", { p_user: target.user_id, p_reason: target.reason }) : await user.rpc("delete_my_account");
    },
    removeFiles: async (bucket, paths) => await admin.storage.from(bucket).remove(paths),
  })
);
