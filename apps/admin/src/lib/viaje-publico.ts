import { createClient } from "@supabase/supabase-js";
import type { Database } from "@vyro/db-types";

export type ViajeCompartido = {
  status: "assigned" | "driver_arrived" | "in_progress" | "completed" | "cancelled";
  driver_name: string | null;
  vehicle_brand: string | null;
  vehicle_model: string | null;
  vehicle_color: string | null;
  plate: string | null;
  member_number: string | null;
  destination_text: string | null;
  destination: { lng: number; lat: number } | null;
  position: { lng: number; lat: number; updated_at: string } | null;
  server_time: string;
};

let cliente: ReturnType<typeof createClient<Database>> | undefined;

// red: la petición no llegó al servidor (sin conexión, caída o tope de tiempo); si no, el servidor respondió con error.
export class ErrorViaje extends Error {
  constructor(message: string, readonly red: boolean) {
    super(message);
  }
}

// Cliente aparte del panel: sin sesión persistida ni lectura de la URL, para no leer ni pisar la sesión de un admin del mismo navegador.
export async function leerViaje(token: string, signal: AbortSignal): Promise<ViajeCompartido | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new ErrorViaje("sin configuración", false);
  cliente ??= createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error, status } = await cliente.rpc("get_shared_trip", { p_token: token }).abortSignal(signal);
  if (error) throw new ErrorViaje(error.message, status === 0); // status 0: fetch falló o se abortó
  return data as ViajeCompartido | null;
}
