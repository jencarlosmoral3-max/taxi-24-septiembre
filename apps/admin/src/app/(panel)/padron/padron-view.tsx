"use client";

import type { Database } from "@vyro/db-types";
import { useCallback, useEffect, useRef, useState } from "react";
import { Vigencia } from "@/components/vigencia";
import { fechaCompleta, fechaIso, miles, telefono, vencido } from "@/lib/format";
import { PROPIEDAD_LABEL, TIPO_LABEL, type Enums } from "@/lib/labels";
import { mensajeError, supabase } from "@/lib/supabase";

type Conductor = Database["public"]["Functions"]["admin_list_drivers"]["Returns"][number];
type Qr = Database["public"]["Functions"]["admin_driver_qrs"]["Returns"][number];

export function PadronView() {
  const listaRef = useRef<HTMLDivElement>(null);
  const [lista, setLista] = useState<Conductor[] | null>(null);
  const [qrs, setQrs] = useState<Map<string, Qr>>(new Map());
  const [qrFallo, setQrFallo] = useState(false);
  const [error, setError] = useState<string>();
  const [q, setQ] = useState("");
  const [tipo, setTipo] = useState<"todos" | Enums["vehicle_kind"]>("todos");
  const [estado, setEstado] = useState<"todos" | "approved" | "suspended">("todos");

  const peticion = useRef(0);
  const [ocupado, setOcupado] = useState(false);
  const cargar = useCallback(async () => {
    const n = ++peticion.current;
    const [{ data, error }, qr] = await Promise.all([supabase().rpc("admin_list_drivers", tipo === "todos" ? {} : { p_kind: tipo }), supabase().rpc("admin_driver_qrs")]);
    if (n !== peticion.current) return; // respuesta vieja: cambió el filtro
    if (error) return setError(mensajeError(error));
    setError(qr.error ? `No se pudieron leer los QR de cobro: ${mensajeError(qr.error)}` : undefined); // el padrón sigue útil sin la columna de QR
    setQrFallo(!!qr.error);
    setQrs(new Map((qr.data ?? []).map((x) => [x.driver_id, x])));
    setLista(data);
  }, [tipo]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial: el setState ocurre tras el await
  useEffect(() => void cargar(), [cargar]);

  async function alternar(c: Conductor) {
    if (ocupado) return;
    setOcupado(true);
    const { error } = await supabase().rpc("admin_set_driver_status", { p_driver_id: c.driver_id, p_status: c.status === "approved" ? "suspended" : "approved" });
    if (error) setError(mensajeError(error));
    else await cargar();
    setOcupado(false);
    if (estado !== "todos") listaRef.current?.focus();
  }

  const [msgQr, setMsgQr] = useState<string>();
  async function verQr(path: string) {
    setMsgQr(undefined);
    const { data, error } = await supabase().storage.from("driver-qr").createSignedUrl(path, 300);
    if (error || !data) return setMsgQr(`No se pudo abrir el QR: ${error?.message ?? "sin acceso"}`);
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const filtrados = (lista ?? []).filter(
    (c) =>
      (estado === "todos" || c.status === estado) &&
      norm(`${c.full_name ?? ""} ${c.union_member_number ?? ""} ${c.plate ?? ""} ${c.phone ?? ""}`).includes(norm(q.trim())),
  );

  if (!lista) return error ? <p role="alert" className="msg-error">No se pudo cargar el padrón: {error}</p> : <p role="status">Cargando padrón…</p>;

  return (
    <>
      <h1 className="text-2xl font-semibold">Padrón de conductores</h1>
      <p className="mt-1 text-text-muted">{lista.length} conductores registrados</p>
      {error && <p role="alert" className="msg-error mt-2 text-sm">{error}</p>}
      {msgQr && <p role="alert" className="msg-error mt-2 text-sm">{msgQr}</p>}

      <form role="search" onSubmit={(e) => e.preventDefault()} className="mt-6 flex flex-wrap gap-4">
        <div className="min-w-64 flex-1">
          <label htmlFor="q" className="label">Buscar</label>
          <input id="q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, N.º interno, placa o teléfono" className="field" />
        </div>
        <div className="w-full sm:w-44">
          <label htmlFor="tipo" className="label">Tipo</label>
          <select id="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)} className="field">
            <option value="todos">Todos</option>
            <option value="taxi">Taxis</option>
            <option value="moto">Motos</option>
          </select>
        </div>
        <div className="w-full sm:w-52">
          <label htmlFor="estado" className="label">Estado</label>
          <select id="estado" value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)} className="field">
            <option value="todos">Todos</option>
            <option value="approved">Aprobado</option>
            <option value="suspended">Suspendido</option>
          </select>
        </div>
      </form>

      <div ref={listaRef} tabIndex={-1} role="region" aria-label="Resultados" className="card mt-6 overflow-x-auto p-0">
        <table className="w-full min-w-[1250px] border-collapse">
          <caption className="sr-only">Conductores y vehículos del sindicato</caption>
          <thead>
            <tr>
              <th scope="col" className="th">Conductor</th>
              <th scope="col" className="th">N.º</th>
              <th scope="col" className="th">Vehículo</th>
              <th scope="col" className="th">Tipo</th>
              <th scope="col" className="th">Condición</th>
              <th scope="col" className="th">Placa</th>
              <th scope="col" className="th">Vigencias</th>
              <th scope="col" className="th">QR de cobro</th>
              <th scope="col" className="th text-right">Viajes</th>
              <th scope="col" className="th">Estado</th>
              <th scope="col" className="th"><span className="sr-only">Acción</span></th>
            </tr>
          </thead>
          <tbody>
            {filtrados.map((c) => {
              const sinVigencia = !c.soat_expires_at || !c.inspection_expires_at || vencido(c.soat_expires_at) || vencido(c.inspection_expires_at);
              return (
              <tr key={c.driver_id}>
                <th scope="row" className="td text-left font-medium">
                  {c.full_name ?? "Sin nombre"}
                  <span className="block text-xs font-normal text-text-muted">{telefono(c.phone)}</span>
                </th>
                <td className="td tabular-nums">{c.union_member_number ?? "—"}</td>
                <td className="td">{c.brand ? `${c.brand} ${c.model ?? ""} ${c.year ?? ""} · ${c.color ?? ""}` : "Sin vehículo"}</td>
                <td className="td">{c.kind ? TIPO_LABEL[c.kind] : "—"}</td>
                <td className="td">
                  {c.ownership ? PROPIEDAD_LABEL[c.ownership] : "—"}
                  {c.ownership === "hired" && c.owner_name && <span className="block text-xs text-text-muted">Dueño: {c.owner_name}</span>}
                </td>
                <td className="td whitespace-nowrap">{c.plate ?? "—"}</td>
                <td className="td">
                  <span className="flex flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2"><span className="text-text-muted">SOAT</span><Vigencia fecha={c.soat_expires_at} /></span>
                    <span className="flex flex-wrap items-center gap-2"><span className="text-text-muted">Inspección</span><Vigencia fecha={c.inspection_expires_at} /></span>
                  </span>
                  {sinVigencia && <span className="sr-only">Hay documentos vencidos o sin fecha.</span>}
                </td>
                <td className="td">
                  {(() => {
                    const x = qrs.get(c.driver_id);
                    if (qrFallo) return <span className="text-text-muted" aria-label="QR no disponible">—</span>;
                    return (
                      <>
                        {x?.path ? (
                          <button type="button" onClick={() => verQr(x.path!)} className="btn-secondary" aria-label={`Ver el QR de cobro de ${c.full_name ?? "conductor"}`}>Ver QR</button>
                        ) : (
                          <span className="text-text-muted">{x ? "Lo quitó" : "Sin QR"}</span>
                        )}
                        {x && <span className="mt-1 block text-xs text-text-muted">Último cambio: {fechaCompleta(fechaIso(x.updated_at))}</span>}
                      </>
                    );
                  })()}
                </td>
                <td className="td text-right tabular-nums">{miles(Number(c.completed_rides))}</td>
                <td className="td">
                  <span className={`chip ${c.status === "approved" ? "bg-success-strong text-white" : "bg-danger-strong text-white"}`}>
                    {c.status === "approved" ? "Aprobado" : "Suspendido"}
                  </span>
                  {c.status === "approved" && sinVigencia && (
                    <span className="mt-1 block text-xs msg-error">No puede operar: documentos vencidos o sin fecha</span>
                  )}
                </td>
                <td className="td text-right">
                  <button type="button" onClick={() => alternar(c)} disabled={ocupado} className="btn-secondary" aria-label={`${c.status === "approved" ? "Suspender" : "Reactivar"} a ${c.full_name ?? "conductor"}`}>
                    {c.status === "approved" ? "Suspender" : "Reactivar"}
                  </button>
                </td>
              </tr>
            );})}
            {filtrados.length === 0 && (
              <tr><td colSpan={11} className="td py-10 text-center text-text-muted">Ningún conductor coincide con la búsqueda.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
