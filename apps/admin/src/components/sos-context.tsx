"use client";

import type { Database } from "@vyro/db-types";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { esDemo, mensajeError, supabase } from "@/lib/supabase";

export type Incidente = Database["public"]["Functions"]["admin_list_sos"]["Returns"][number];
type Ctx = {
  incidentes: Incidente[];
  cargando: boolean;
  error?: string;
  atender: (id: string) => Promise<string | undefined>; // devuelve el mensaje de error, si lo hay
  pendientes: number;
};
const SosCtx = createContext<Ctx | null>(null);

let audio: AudioContext | undefined;
// Pitido corto con Web Audio. Si el navegador bloquea el audio (sin gesto previo) no se hace nada: el título y la insignia avisan igual.
function pitar() {
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
    const o = audio.createOscillator();
    o.connect(audio.destination);
    o.frequency.value = 880;
    o.start();
    o.stop(audio.currentTime + 0.4);
  } catch {
    /* sin audio */
  }
}

// Comparte las alertas SOS entre la pantalla y la insignia del menú. Llegan por el canal privado admin:sos
// y se sondean cada 30 s como respaldo (si el canal cae, el sondeo sigue).
export function SosProvider({ children }: { children: ReactNode }) {
  const [incidentes, setIncidentes] = useState<Incidente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string>();
  const vistos = useRef<Set<string>>(null); // null hasta la primera carga: no pitar por lo que ya estaba abierto

  const recargar = useCallback(async () => {
    const { data, error } = await supabase().rpc("admin_list_sos", { p_only_open: false });
    if (error) setError(mensajeError(error));
    else {
      const nuevas = data.filter((i) => !i.handled_at && vistos.current && !vistos.current.has(i.id));
      vistos.current = new Set(data.map((i) => i.id));
      if (nuevas.length) pitar();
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

  useEffect(() => {
    if (esDemo()) return; // el cliente de prueba no tiene realtime
    const sb = supabase();
    let canal: ReturnType<typeof sb.channel> | undefined;
    let muerto = false;
    sb.auth.getSession().then(async ({ data }) => {
      await sb.realtime.setAuth(data.session?.access_token ?? null); // canal privado: el token inicial se fija antes de unirse
      if (muerto) return;
      canal = sb.channel("admin:sos", { config: { private: true } }).on("broadcast", { event: "*" }, () => void recargar()).subscribe();
    }).catch(() => {}); // sin canal queda el sondeo
    return () => {
      muerto = true;
      if (canal) void sb.removeChannel(canal);
    };
  }, [recargar]);

  const atender = async (id: string) => {
    const { error } = await supabase().rpc("admin_resolve_sos", { p_sos_id: id });
    await recargar();
    return error ? mensajeError(error) : undefined;
  };
  const pendientes = incidentes.filter((i) => !i.handled_at).length;
  // Next reescribe document.title al cambiar de sección (a veces después de los efectos): se vigila y se repone el prefijo.
  useEffect(() => {
    if (!pendientes) return;
    const prefijo = `(${pendientes}) SOS sin atender · `;
    const poner = () => {
      if (!document.title.startsWith(prefijo)) document.title = prefijo + document.title; // ya con prefijo no escribe: sin bucle
    };
    poner();
    const obs = new MutationObserver(poner);
    obs.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      obs.disconnect();
      if (document.title.startsWith(prefijo)) document.title = document.title.slice(prefijo.length); // solo quita el prefijo
    };
  }, [pendientes]);
  return <SosCtx value={{ incidentes, cargando, error, atender, pendientes }}>{children}</SosCtx>;
}

export function useSos() {
  const c = useContext(SosCtx);
  if (!c) throw new Error("useSos fuera de SosProvider");
  return c;
}
