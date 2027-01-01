import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@vyro/db-types";
import { clienteDemo, esDemo } from "./demo";

export { esDemo };

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

let client: SupabaseClient<Database> | undefined;

// Tope de red, como en la app: sin él, un diálogo que guarda no se puede cerrar mientras la red esté colgada. La baja de cuenta borra archivos y tarda más.
const fetchConTope: typeof fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  const tope = AbortSignal.timeout(url.includes("/functions/v1/") ? 90_000 : 15_000);
  return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, tope]) : tope });
};

// Perezoso: el export estático prerenderiza las páginas sin variables de entorno ni localStorage.
export function supabase(): SupabaseClient<Database> {
  // Antes del chequeo de env: el modo prueba funciona sin Supabase. Cast único: el falso solo implementa lo que usa el panel.
  if (esDemo()) return clienteDemo as unknown as SupabaseClient<Database>;
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Falta configurar NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  // sessionStorage: evita que otras pestañas o sitios del origen github.io lean la sesión desde localStorage. No aísla del todo: auth-js la
  // publica por un BroadcastChannel que cualquier página del mismo origen puede escuchar; el aislamiento completo requiere un origen propio.
  // Mismo storage para sesión y verificador PKCE (auth-js usa `storage` para ambos); el login vuelve en la misma pestaña.
  const prefijo = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`; // clave por defecto de supabase-js
  for (const k of Object.keys(window.localStorage)) if (k.startsWith(prefijo)) window.localStorage.removeItem(k); // sesión vieja
  client = createClient<Database>(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce", storage: window.sessionStorage },
    global: { fetch: fetchConTope },
  });
  return client;
}

// Rol del JWT que ve la base (app_metadata.role); solo decide qué mostrar: la autoridad es RLS/RPC.
export function esAdmin(accessToken: string | undefined): boolean {
  if (!accessToken) return false;
  try {
    const b64 = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))) as {
      app_metadata?: { role?: string };
    };
    return claims.app_metadata?.role === "admin";
  } catch {
    return false;
  }
}

const ERRORES: Record<string, string> = {
  documents_expired: "El SOAT o la inspección están vencidos o sin fecha. Fíjalas en «Vigencias» antes de aprobar.",
  missing_documents: "Faltan documentos por subir. No se puede aprobar.",
  no_vehicle: "El conductor no tiene un vehículo registrado.",
  reason_required: "Escribe un motivo de al menos 10 caracteres.",
  invalid_state: "El estado ya cambió. Recarga la página.",
  driver_not_found: "No se encontró al conductor.",
  vehicle_not_found: "No se encontró el vehículo.",
  sos_not_found: "No se encontró la alerta.",
  invalid_input: "Datos inválidos. Revisa las fechas.",
  date_in_past: "Las fechas de vencimiento no pueden ser anteriores a hoy.",
  stale_review: "La solicitud cambió mientras la revisabas. Recarga y vuelve a revisarla.",
  union_number_taken: "Ese número de socio ya lo usa otro conductor aprobado.",
  driver_busy: "El conductor tiene un viaje en curso. Espera a que termine para suspenderlo.",
  invalid_transition: "El viaje ya cambió de estado (terminó o se canceló). Se actualizó la lista.",
  ride_not_found: "No se encontró el viaje.",
  reason_invalid: "El motivo debe tener entre 3 y 300 caracteres.",
  self_delete: "No puedes eliminar tu propia cuenta de administrador desde aquí.",
  target_is_admin: "No se puede eliminar la cuenta de otro administrador.",
  target_not_found: "No se encontró la cuenta.",
  active_ride: "La cuenta tiene un viaje en curso. Espera a que termine o ciérralo desde Viajes.",
  not_allowed: "Tu cuenta no tiene permiso para esta acción.",
  invalid_user: "La cuenta elegida no es válida. Búscala de nuevo.",
  invalid_phone: "Celular inválido. Escribe 8 dígitos que empiecen en 6 o 7.",
  account_deleted: "La cuenta está eliminada: no se puede cambiar su celular.",
  function_missing: "La función de baja no está desplegada en el servidor. No se borró nada: avisa al responsable técnico.",
};

// Los RPC lanzan códigos (message); PostgREST agrega el detalle de las restricciones. Se traducen o se muestran tal cual.
export function mensajeError(e: { message?: string } | null | undefined): string {
  const m = e?.message ?? "Error desconocido";
  if (/TimeoutError|due to timeout|timed out|Failed to fetch|Failed to send a request|NetworkError|Load failed/i.test(m)) return "No hubo respuesta del servidor. Revisa tu conexión y recarga para ver si el cambio se guardó.";
  return ERRORES[m] ?? m;
}
