"use client";

import type { Database } from "@vyro/db-types";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { centavos, fechaHora, fechaIso } from "@/lib/format";
import { ESTADO_VIAJE_LABEL, TIPO_LABEL, VIAJE_EN_VIVO, ZONA_LABEL, type Enums } from "@/lib/labels";
import { mensajeError, supabase, topeDeRed } from "@/lib/supabase";

type Viaje = Database["public"]["Functions"]["admin_list_rides"]["Returns"][number];

const chipEstado = (e: Enums["ride_status"]) =>
  e === "completed" ? "bg-success-strong text-white"
  : VIAJE_EN_VIVO.includes(e) ? "bg-primary text-on-primary"
  : "bg-surface-2 text-text-muted border border-border";

const tarifa = (v: Viaje) => centavos(v.final_fare_cents ?? v.offered_fare_cents);

const MOTIVO_MIN = 10;
const MOTIVO_MAX = 500;

// Cierre manual de un viaje atascado: queda como cancelado por el conductor, no suma a ganancias y no se puede deshacer.
function CerrarViaje({ viaje, onCerrado, onCambio, onCancelar }: { viaje: Viaje; onCerrado: () => void; onCambio: () => void; onCancelar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [motivo, setMotivo] = useState("");
  const [errorMotivo, setErrorMotivo] = useState(false);
  const [error, setError] = useState<string>();
  const [ocupado, setOcupado] = useState(false);
  const [cambio, setCambio] = useState(false); // el viaje ya cambió: no se puede reenviar, solo cerrar el diálogo
  const id = useId();
  const largo = motivo.trim().length;

  useEffect(() => {
    ref.current?.showModal(); // modal nativo: atrapa el foco, Esc cierra y el resto de la página queda inerte
  }, []);

  async function confirmar(e: React.FormEvent) {
    e.preventDefault();
    if (ocupado || cambio) return;
    if (largo < MOTIVO_MIN || largo > MOTIVO_MAX) return setErrorMotivo(true);
    setOcupado(true);
    setError(undefined);
    const { error } = await supabase().rpc("admin_close_ride", { p_ride_id: viaje.id, p_reason: motivo.trim() }).abortSignal(topeDeRed());
    setOcupado(false);
    if (error) {
      setError(mensajeError(error));
      if (error.message === "invalid_transition" || error.message === "ride_not_found") {
        setCambio(true); // el diálogo queda abierto con el error visible; la lista se relee por detrás
        onCambio();
      }
      return;
    }
    onCerrado();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-t`}
      aria-describedby={`${id}-d`}
      onCancel={(e) => { e.preventDefault(); if (!ocupado) onCancelar(); }}
      // Un segundo Esc cierra el <dialog> sin pasar por cancel: con la petición en curso se reabre (no perder el error).
      onClose={() => (ocupado ? ref.current?.showModal() : onCancelar())}
      className="m-auto w-[min(92vw,32rem)] rounded-card border border-border bg-surface p-6 text-text backdrop:bg-black/60"
    >
      <form onSubmit={confirmar} noValidate>
        <h2 id={`${id}-t`} className="text-lg font-semibold">Cerrar viaje</h2>
        <p className="mt-1 text-sm text-text-muted">{viaje.passenger_name ?? "Pasajero"} · {viaje.origin_text ?? "Origen"} → {viaje.destination_text ?? "Destino"}</p>
        <p id={`${id}-d`} className="mt-4 text-sm">
          El pasajero y el conductor recibirán un aviso de que el sindicato cerró este viaje. No cuenta como ganancia y <strong>no se puede deshacer</strong>.
          El motivo queda en la auditoría y ellos no lo ven.
        </p>
        <label htmlFor={`${id}-m`} className="label mt-4">Motivo del cierre</label>
        <textarea
          id={`${id}-m`}
          rows={4}
          maxLength={MOTIVO_MAX}
          value={motivo}
          onChange={(e) => { setMotivo(e.target.value); setErrorMotivo(false); }}
          aria-invalid={errorMotivo}
          aria-describedby={`${id}-h`}
          autoFocus
          className="field py-3"
          placeholder="Ej.: el conductor perdió el teléfono y el viaje quedó abierto"
        />
        <p id={`${id}-h`} role={errorMotivo ? "alert" : undefined} className={`mt-2 text-sm ${errorMotivo ? "msg-error" : "text-text-muted"}`}>
          {errorMotivo ? `Escribe un motivo de ${MOTIVO_MIN} a ${MOTIVO_MAX} caracteres.` : `De ${MOTIVO_MIN} a ${MOTIVO_MAX} caracteres (${largo}/${MOTIVO_MAX}).`}
        </p>
        {error && <p role="alert" className="msg-error mt-3 text-sm">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button type="button" className="btn-secondary" disabled={ocupado} onClick={onCancelar}>{cambio ? "Cerrar" : "Volver"}</button>
          {!cambio && <button type="submit" className="btn-danger" disabled={ocupado}>{ocupado ? "Cerrando…" : "Cerrar viaje"}</button>}
        </div>
      </form>
    </dialog>
  );
}

// shortcut: sin mapa en vivo (el RPC no expone posiciones); lista de viajes activos, refresco cada 15 s. Mapa real: fase posterior.
function EnVivo() {
  const [activos, setActivos] = useState<Viaje[] | null>(null);
  const [error, setError] = useState<string>();
  const [cerrando, setCerrando] = useState<Viaje>();
  const botonRef = useRef<HTMLElement | null>(null);

  const cargar = useCallback(async () => {
    const { data, error } = await supabase().rpc("admin_list_rides", { p_status: VIAJE_EN_VIVO, p_limit: 200 });
    if (error) setError(mensajeError(error));
    else {
      setError(undefined);
      setActivos(data);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial: el setState ocurre tras el await
    void cargar();
    const t = setInterval(cargar, 15_000);
    return () => clearInterval(t);
  }, [cargar]);

  const salir = (id: string) => setCerrando((c) => (c?.id === id ? undefined : c)); // compara el id: un cierre tardío no cierra el diálogo de otro viaje
  const cerrado = (id: string) => {
    setActivos((l) => l && l.filter((v) => v.id !== id)); // ya no está activo: se quita sin esperar la relectura
    salir(id);
    void cargar();
  };
  // El foco vuelve cuando el <dialog> ya se desmontó (antes la página sigue inerte y focus() no hace nada); si el botón desapareció, al título.
  useEffect(() => {
    const b = botonRef.current;
    if (cerrando || !b) return;
    (b.isConnected ? b : document.getElementById("activos"))?.focus();
    botonRef.current = null;
  }, [cerrando]);

  if (!activos) return error ? <p role="alert" className="msg-error">{error}</p> : <p role="status">Cargando viajes…</p>;
  return (
    <section aria-labelledby="activos">
      <h2 id="activos" tabIndex={-1} className="mb-3 text-base font-semibold">Viajes activos ({activos.length})</h2>
      {error && <p role="alert" className="msg-error mb-3 text-sm">{error}</p>}
      {activos.length === 0 && <p className="card text-text-muted">No hay viajes en curso.</p>}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {activos.map((v) => (
          <li key={v.id} className="card p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{v.passenger_name ?? "Pasajero"}</span>
              <span className="font-semibold tabular-nums">{tarifa(v)}</span>
            </div>
            <p className="mt-1 text-text-muted">{v.origin_text ?? "Origen"} → {v.destination_text ?? "Destino"}</p>
            <p className="mt-1 text-xs text-text-muted">{TIPO_LABEL[v.service_kind]} · {ZONA_LABEL[v.fare_zone]}</p>
            <p className="mt-1 text-xs text-text-muted">Conductor: {v.driver_name ?? "—"} · {fechaHora(v.created_at)}</p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className={`chip ${chipEstado(v.status)}`}>{ESTADO_VIAJE_LABEL[v.status]}</span>
              <button
                type="button"
                className="btn-secondary"
                aria-label={`Cerrar viaje de ${v.passenger_name ?? "pasajero"}`}
                onClick={(e) => { botonRef.current = e.currentTarget; setCerrando(v); }}
              >
                Cerrar viaje
              </button>
            </div>
          </li>
        ))}
      </ul>
      {cerrando && <CerrarViaje key={cerrando.id} viaje={cerrando} onCerrado={() => cerrado(cerrando.id)} onCambio={() => void cargar()} onCancelar={() => salir(cerrando.id)} />}
    </section>
  );
}

const PAGINA = 100;

function Historial() {
  const [viajes, setViajes] = useState<Viaje[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargado, setCargado] = useState(false);
  const [error, setError] = useState<string>();
  const [fecha, setFecha] = useState("");
  const [estado, setEstado] = useState<Enums["ride_status"] | "">("");
  const [tipo, setTipo] = useState("");
  const [conductor, setConductor] = useState("");

  const peticion = useRef(0);
  const cargar = useCallback(async (antes?: { at: string; id: string }) => {
    const n = ++peticion.current;
    const { data, error } = await supabase().rpc("admin_list_rides", {
      p_limit: PAGINA,
      ...(estado ? { p_status: [estado] } : {}),
      ...(antes ? { p_before: antes.at, p_before_id: antes.id } : {}),
    });
    if (n !== peticion.current) return; // respuesta vieja: cambió el filtro o hubo otra carga
    if (error) return setError(mensajeError(error));
    setError(undefined);
    setViajes((prev) => (antes ? [...prev, ...data] : data));
    setHayMas(data.length === PAGINA);
    setCargado(true);
  }, [estado]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial: el setState ocurre tras el await
  useEffect(() => void cargar(), [cargar]);

  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const filtrados = viajes.filter(
    (v) =>
      (!fecha || fechaIso(v.created_at) === fecha) &&
      (!tipo || v.service_kind === tipo) &&
      (!conductor || norm(v.driver_name ?? "").includes(norm(conductor.trim()))),
  );

  return (
    <>
      <form role="search" aria-label="Filtros del historial" onSubmit={(e) => e.preventDefault()} className="flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-48">
          <label htmlFor="fecha" className="label">Fecha</label>
          <input id="fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="field" />
        </div>
        <div className="w-full sm:w-56">
          <label htmlFor="est" className="label">Estado</label>
          <select id="est" value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)} className="field">
            <option value="">Todos</option>
            {(Object.keys(ESTADO_VIAJE_LABEL) as Enums["ride_status"][]).map((s) => <option key={s} value={s}>{ESTADO_VIAJE_LABEL[s]}</option>)}
          </select>
        </div>
        <div className="w-full sm:w-40">
          <label htmlFor="tipo-viaje" className="label">Tipo</label>
          <select id="tipo-viaje" value={tipo} onChange={(e) => setTipo(e.target.value)} className="field">
            <option value="">Todos</option>
            <option value="taxi">Taxis</option>
            <option value="moto">Motos</option>
          </select>
        </div>
        <div className="min-w-56 flex-1">
          <label htmlFor="cond" className="label">Conductor</label>
          <input id="cond" type="search" value={conductor} onChange={(e) => setConductor(e.target.value)} placeholder="Nombre del conductor" className="field" />
        </div>
        <button type="button" className="btn-secondary" onClick={() => { setFecha(""); setEstado(""); setTipo(""); setConductor(""); }}>
          Limpiar filtros
        </button>
      </form>
      {error && <p role="alert" className="msg-error mt-4 text-sm">{error}</p>}

      <div className="card mt-6 overflow-x-auto p-0">
        <table className="w-full min-w-[980px] border-collapse">
          <caption className="sr-only">Historial de viajes</caption>
          <thead>
            <tr>
              <th scope="col" className="th">Fecha</th>
              <th scope="col" className="th">Pasajero</th>
              <th scope="col" className="th">Conductor</th>
              <th scope="col" className="th">Tipo</th>
              <th scope="col" className="th">Zona</th>
              <th scope="col" className="th">Recorrido</th>
              <th scope="col" className="th text-right">Tarifa</th>
              <th scope="col" className="th">Estado</th>
            </tr>
          </thead>
          <tbody>
            {filtrados.map((v) => (
              <tr key={v.id}>
                <th scope="row" className="td text-left font-normal tabular-nums">{fechaHora(v.created_at)}</th>
                <td className="td">{v.passenger_name}</td>
                <td className="td">{v.driver_name ?? "—"}</td>
                <td className="td">{TIPO_LABEL[v.service_kind]}</td>
                <td className="td">{ZONA_LABEL[v.fare_zone]}</td>
                <td className="td text-text-muted">{v.origin_text} → {v.destination_text}</td>
                <td className="td text-right font-semibold tabular-nums">{tarifa(v)}</td>
                <td className="td"><span className={`chip ${chipEstado(v.status)}`}>{ESTADO_VIAJE_LABEL[v.status]}</span></td>
              </tr>
            ))}
            {cargado && filtrados.length === 0 && (
              <tr><td colSpan={8} className="td py-10 text-center text-text-muted">{hayMas ? "Sin resultados en los viajes cargados. Pulsa «Cargar más»." : "No hay viajes con esos filtros."}</td></tr>
            )}
            {!cargado && !error && (
              <tr><td colSpan={8} className="td py-10 text-center text-text-muted">Cargando…</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {hayMas && (
        <button type="button" className="btn-secondary mt-4" onClick={() => cargar({ at: viajes[viajes.length - 1].created_at, id: viajes[viajes.length - 1].id })}>
          Cargar más
        </button>
      )}
    </>
  );
}

export function ViajesView() {
  const tabs = [
    { id: "vivo", label: "En vivo" },
    { id: "historial", label: "Historial" },
  ] as const;
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("vivo");

  function onKeyDown(e: React.KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === tab);
    const j = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    setTab(tabs[j].id);
    document.getElementById(`tab-${tabs[j].id}`)?.focus();
  }

  return (
    <>
      <h1 className="text-2xl font-semibold">Viajes</h1>
      <div role="tablist" aria-label="Vista de viajes" className="mt-6 mb-6 flex gap-2 border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            type="button"
            onClick={() => setTab(t.id)}
            onKeyDown={onKeyDown}
            className={`min-h-12 border-b-2 px-5 text-sm font-medium ${
              tab === t.id ? "border-primary text-text" : "border-transparent text-text-muted hover:text-text"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {/* Ambos paneles montados: los filtros del historial sobreviven al cambio de pestaña. */}
      <div role="tabpanel" id="panel-vivo" aria-labelledby="tab-vivo" tabIndex={0} hidden={tab !== "vivo"}>
        <EnVivo />
      </div>
      <div role="tabpanel" id="panel-historial" aria-labelledby="tab-historial" tabIndex={0} hidden={tab !== "historial"}>
        <Historial />
      </div>
    </>
  );
}
