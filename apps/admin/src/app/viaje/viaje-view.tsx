"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { asset } from "@/lib/format";
import { leerViaje, type ViajeCompartido } from "@/lib/viaje-publico";

const ViajeMapa = dynamic(() => import("@/components/viaje-mapa"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-surface-2 motion-reduce:animate-none" aria-hidden />,
});

const TEXTO: Record<ViajeCompartido["status"], string> = {
  assigned: "En camino a buscar a tu contacto",
  driver_arrived: "Esperando en el punto de recogida",
  in_progress: "En viaje",
  completed: "Viaje terminado",
  cancelled: "Viaje cancelado",
};
const FINAL = (s: ViajeCompartido["status"]) => s === "completed" || s === "cancelled";
const CADA_MS = 10_000;

function tokenDelFragmento(): string | null {
  const m = /(?:^#|&)t=([0-9a-fA-F]{32})(?:&|$)/.exec(window.location.hash);
  return m ? m[1].toLowerCase() : null;
}

function hace(seg: number): string {
  if (seg < 60) return "Última posición hace unos segundos";
  const min = Math.round(seg / 60);
  return `Última posición hace ${min} min`;
}

export function ViajeView() {
  const [viaje, setViaje] = useState<ViajeCompartido | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "no_disponible">("cargando");
  const [sinRed, setSinRed] = useState(false);
  const [recibido, setRecibido] = useState(0); // Date.now() local de la última lectura: la edad no depende del reloj del teléfono
  const [ahora, setAhora] = useState(0);
  const [reducir, setReducir] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const act = () => setReducir(mq.matches);
    act();
    mq.addEventListener("change", act);
    return () => mq.removeEventListener("change", act);
  }, []);

  const cargar = useCallback(async (token: string): Promise<boolean> => {
    try {
      const v = await leerViaje(token);
      setSinRed(false);
      if (!v) {
        setEstado("no_disponible");
        setViaje(null);
        return false;
      }
      setRecibido(Date.now());
      setAhora(Date.now());
      setViaje(v);
      setEstado("ok");
      return !FINAL(v.status);
    } catch {
      setSinRed(true); // conserva lo último y sigue intentando
      return true;
    }
  }, []);

  useEffect(() => {
    const token = tokenDelFragmento();
    if (!token) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sin token en el fragmento solo se sabe en el cliente
      setEstado("no_disponible");
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let activo = true;
    const ciclo = async () => {
      clearTimeout(timer);
      if (document.hidden) return; // pestaña oculta: se reanuda en visibilitychange
      const seguir = await cargar(token);
      if (activo && seguir) timer = setTimeout(ciclo, CADA_MS);
    };
    const alVer = () => {
      if (!document.hidden) void ciclo();
    };
    document.addEventListener("visibilitychange", alVer);
    void ciclo();
    return () => {
      activo = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", alVer);
    };
  }, [cargar]);

  // Refresca el "hace X" entre lecturas.
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  let cuerpo;
  if (estado === "cargando") {
    cuerpo = <p className="card text-center text-text-muted" role="status">Cargando el viaje…</p>;
  } else if (estado === "no_disponible" || !viaje) {
    cuerpo = (
      <div className="card text-center" role="status">
        <h1 className="text-xl font-semibold">Este enlace ya no está disponible</h1>
        <p className="mt-2 text-text-muted">El viaje terminó o quien lo compartió dejó de compartirlo.</p>
      </div>
    );
  } else {
    const fin = FINAL(viaje.status);
    const edad = viaje.position
      ? Math.max(0, (Date.parse(viaje.server_time) - Date.parse(viaje.position.updated_at)) / 1000 + (ahora - recibido) / 1000)
      : null;
    const auto = [viaje.vehicle_color, viaje.vehicle_brand, viaje.vehicle_model].filter(Boolean).join(" ");
    cuerpo = (
      <>
        <section className="card" aria-labelledby="estado">
          <p className="text-sm text-text-muted">Viaje en vivo</p>
          <h1 id="estado" aria-live="polite" className="mt-1 text-2xl font-semibold leading-tight">{TEXTO[viaje.status]}</h1>
          {sinRed && !fin && (
            <p role="alert" className="mt-3 rounded-input border border-border bg-surface-2 px-3 py-2 text-sm text-primary">
              Sin conexión. Mostramos lo último que recibimos y seguimos intentando.
            </p>
          )}
        </section>

        {!fin && (
          <section className="overflow-hidden rounded-card border border-border" aria-label="Mapa">
            <div className="h-72 w-full sm:h-96">
              <ViajeMapa taxi={viaje.position} destino={viaje.destination} reducir={reducir} />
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
