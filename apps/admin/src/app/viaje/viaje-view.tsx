"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { Component, useEffect, useState, type ReactNode } from "react";
import { asset } from "@/lib/format";
import { ErrorViaje, leerViaje, type ViajeCompartido } from "@/lib/viaje-publico";

const ViajeMapa = dynamic(() => import("@/components/viaje-mapa"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-surface-2 motion-reduce:animate-none" aria-hidden />,
});

// Sin WebGL o si falla el chunk del mapa, el resto de la página (placa, botón al 110) sigue en pie.
class LimiteMapa extends Component<{ children: ReactNode }, { fallo: boolean }> {
  state = { fallo: false };
  static getDerivedStateFromError() {
    return { fallo: true };
  }
  render() {
    return this.state.fallo ? (
      <div role="status" className="flex h-full w-full items-center justify-center bg-surface-2 px-4 text-center text-text-muted">No se pudo mostrar el mapa</div>
    ) : (
      this.props.children
    );
  }
}

const TEXTO: Record<ViajeCompartido["status"], string> = {
  assigned: "En camino a buscar a tu contacto",
  driver_arrived: "Esperando en el punto de recogida",
  in_progress: "En viaje",
  completed: "Viaje terminado",
  cancelled: "Viaje cancelado",
};
const FINAL = (s: ViajeCompartido["status"]) => s === "completed" || s === "cancelled";
const CADA_MS = 10_000;
const TOPE_MS = 10_000;
const FALLA = {
  red: "Sin conexión. Mostramos lo último que recibimos y seguimos intentando.",
  servidor: "No pudimos cargar el viaje. Seguimos intentando.",
};
const FALLA_INICIAL = { ...FALLA, red: "Sin conexión. Seguimos intentando." }; // aún no hay nada que mostrar

function tokenDelFragmento(): string | null {
  const m = /(?:^#|&)t=([0-9a-fA-F]{32})(?:&|$)/.exec(window.location.hash);
  return m ? m[1].toLowerCase() : null;
}

const hace = (seg: number) => `Última posición hace ${Math.round(seg / 60)} min`; // solo se muestra pasado el minuto

// Lo leído va atado a su token: al abrir otro link en la misma pestaña, nada del anterior se muestra.
type Lectura = { token: string; viaje: ViajeCompartido | null; noDisponible: boolean; falla: "red" | "servidor" | null; recibido: number };

export function ViajeView() {
  const [token, setToken] = useState<string | null | undefined>(undefined); // undefined: aún sin leer el fragmento
  const [lectura, setLectura] = useState<Lectura | null>(null);
  const [ahora, setAhora] = useState(0);
  const [reducir, setReducir] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const act = () => setReducir(mq.matches);
    act();
    mq.addEventListener("change", act);
    return () => mq.removeEventListener("change", act);
  }, []);

  useEffect(() => {
    const act = () => setToken(tokenDelFragmento());
    act();
    window.addEventListener("hashchange", act);
    return () => window.removeEventListener("hashchange", act);
  }, []);

  useEffect(() => {
    if (!token) return;
    const poner = (cambio: Partial<Lectura>) =>
      setLectura((p) => ({ ...(p?.token === token ? p : { viaje: null, noDisponible: false, falla: null, recibido: 0 }), token, ...cambio }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let activo = true;
    let seq = 0;
    let vuelo: AbortController | undefined;
    const ciclo = async () => {
      clearTimeout(timer);
      vuelo?.abort(); // una lectura nueva anula la anterior: la vieja nunca pisa a la nueva
      if (document.hidden) return; // pestaña oculta: se reanuda en visibilitychange
      const mia = ++seq;
      const ac = (vuelo = new AbortController());
      const tope = setTimeout(() => ac.abort(), TOPE_MS);
      let seguir = true;
      try {
        const v = await leerViaje(token, ac.signal);
        if (!activo || mia !== seq) return;
        if (v) {
          setAhora(Date.now());
          poner({ viaje: v, noDisponible: false, falla: null, recibido: Date.now() });
          seguir = !FINAL(v.status);
        } else {
          poner({ viaje: null, noDisponible: true, falla: null });
          seguir = false;
        }
      } catch (e) {
        if (!activo || mia !== seq) return;
        poner({ falla: e instanceof ErrorViaje && !e.red ? "servidor" : "red" }); // conserva lo último y sigue intentando
      } finally {
        clearTimeout(tope);
      }
      if (seguir) timer = setTimeout(ciclo, CADA_MS);
    };
    const alVer = () => {
      if (!document.hidden) void ciclo();
    };
    document.addEventListener("visibilitychange", alVer);
    void ciclo();
    return () => {
      activo = false;
      clearTimeout(timer);
      vuelo?.abort();
      document.removeEventListener("visibilitychange", alVer);
    };
  }, [token]);

  // Refresca el "hace X" entre lecturas.
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const l = lectura?.token === token ? lectura : null;
  const viaje = l?.viaje ?? null;
  let cuerpo;
  if (token === null || l?.noDisponible) {
    cuerpo = (
      <div className="card text-center" role="status">
        <h1 className="text-xl font-semibold">Este enlace ya no está disponible</h1>
        <p className="mt-2 text-text-muted">El viaje terminó o quien lo compartió dejó de compartirlo.</p>
      </div>
    );
  } else if (!viaje) {
    cuerpo = l?.falla ? (
      <p className="card text-center text-text-muted" role="alert">{FALLA_INICIAL[l.falla]}</p>
    ) : (
      <p className="card text-center text-text-muted" role="status">Cargando el viaje…</p>
    );
  } else {
    const fin = FINAL(viaje.status);
    const edad = viaje.position
      ? Math.max(0, (Date.parse(viaje.server_time) - Date.parse(viaje.position.updated_at)) / 1000 + (ahora - (l?.recibido ?? 0)) / 1000)
      : null;
    const auto = [viaje.vehicle_color, viaje.vehicle_brand, viaje.vehicle_model].filter(Boolean).join(" ");
    cuerpo = (
      <>
        <section className="card" aria-labelledby="estado">
          <p className="text-sm text-text-muted">Viaje en vivo</p>
          <h1 id="estado" aria-live="polite" className="mt-1 text-2xl font-semibold leading-tight">{TEXTO[viaje.status]}</h1>
          {l?.falla && !fin && (
            <p role="alert" className="mt-3 rounded-input border border-border bg-surface-2 px-3 py-2 text-sm text-primary">
              {FALLA[l.falla]}
            </p>
          )}
        </section>

        {!fin && (
          <section className="overflow-hidden rounded-card border border-border" aria-label="Mapa">
            <div className="h-72 w-full sm:h-96">
              <LimiteMapa>
                <ViajeMapa taxi={viaje.position} destino={viaje.destination} reducir={reducir} />
              </LimiteMapa>
            </div>
            <p className="bg-surface px-4 py-2 text-sm text-text-muted">
              {edad === null ? "Aún no hay posición del taxi." : edad > 60 ? hace(edad) : "Posición en vivo"}
            </p>
          </section>
        )}

        <section className="card" aria-label="Datos del taxi">
          <p className="text-sm text-text-muted">Placa</p>
          <p translate="no" className="mt-1 text-5xl font-semibold tracking-widest text-primary" aria-label={`Placa ${viaje.plate ?? ""}`}>{viaje.plate ?? "—"}</p>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-base">
            <dt className="text-text-muted">Conductor</dt>
            <dd>{viaje.driver_name ?? "—"}</dd>
            <dt className="text-text-muted">Vehículo</dt>
            <dd>{auto || "—"}</dd>
            <dt className="text-text-muted">N.º de socio</dt>
            <dd>{viaje.member_number ?? "—"}</dd>
            {!fin && (
              <>
                <dt className="text-text-muted">Destino</dt>
                <dd>{viaje.destination_text ?? "—"}</dd>
              </>
            )}
          </dl>
        </section>
      </>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <Image src={asset("/vyro-wordmark-light.png")} alt="Vyro" width={96} height={35} priority />
        <span className="text-sm text-text-muted">Sindicato 24 de Septiembre</span>
      </header>
      {cuerpo}
      <footer className="mt-auto pt-2">
        <a href="tel:110" className="btn-secondary w-full">Emergencia: llamar al 110</a>
      </footer>
    </main>
  );
}
