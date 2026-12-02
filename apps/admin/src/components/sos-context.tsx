"use client";

import type { Database } from "@vyro/db-types";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { mensajeError, supabase } from "@/lib/supabase";

export type Incidente = Database["public"]["Functions"]["admin_list_sos"]["Returns"][number];
type Ctx = {
  incidentes: Incidente[];
  cargando: boolean;
  error?: string;
  atender: (id: string) => Promise<string | undefined>; // devuelve el mensaje de error, si lo hay
  pendientes: number;
};
const SosCtx = createContext<Ctx | null>(null);

// Comparte las alertas SOS entre la pantalla y la insignia del menú; se refresca cada 30 s.
export function SosProvider({ children }: { children: ReactNode }) {
  const [incidentes, setIncidentes] = useState<Incidente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string>();

  const recargar = useCallback(async () => {
    const { data, error } = await supabase().rpc("admin_list_sos", { p_only_open: false });
    if (error) setError(mensajeError(error));
    else {
      setIncidentes(data);
      setError(undefined);
    }
    setCargando(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial: el setState ocurre tras el await
    void recargar();
    const t = setInterval(recargar, 30_000);
    return () => clearInterval(t);
  }, [recargar]);

  const atender = async (id: string) => {
    const { error } = await supabase().rpc("admin_resolve_sos", { p_sos_id: id });
    await recargar();
    return error ? mensajeError(error) : undefined;
  };
  const pendientes = incidentes.filter((i) => !i.handled_at).length;
  return <SosCtx value={{ incidentes, cargando, error, atender, pendientes }}>{children}</SosCtx>;
}

export function useSos() {
  const c = useContext(SosCtx);
  if (!c) throw new Error("useSos fuera de SosProvider");
  return c;
}
