import { createClient } from "npm:@supabase/supabase-js@2";
import { handle, parseServiceAccount } from "./lib.ts";

// service_role solo para las RPC push_* (únicas con grant a ese rol). El llamante se autentica con el secreto compartido (verify_jwt=false).
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve((req) =>
  handle(req, {
    fetch,
    sa: parseServiceAccount(Deno.env.get("FCM_SERVICE_ACCOUNT")),
    secret: Deno.env.get("PUSH_SHARED_SECRET") ?? "",
    rpc: async (fn, args) => await db.rpc(fn, args),
  })
);
