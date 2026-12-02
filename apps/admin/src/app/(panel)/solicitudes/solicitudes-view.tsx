"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Vigencia } from "@/components/vigencia";
import { fechaHora, hoyBo, telefono, vencido } from "@/lib/format";
import { DOC_LABEL, DOC_TYPES, PROPIEDAD_LABEL, TIPO_LABEL, type Enums } from "@/lib/labels";
import { mensajeError, supabase } from "@/lib/supabase";

type Doc = { id: string; type: Enums["document_type"]; storage_path: string; status: Enums["document_status"]; reason: string | null; created_at: string };
type Vehiculo = {
  id: string; plate: string; brand: string | null; model: string | null; color: string | null; year: number | null; ruat: string | null;
  kind: Enums["vehicle_kind"]; ownership: Enums["vehicle_ownership"]; owner_name: string | null;
  soat_expires_at: string | null; inspection_expires_at: string | null;
  proposed_soat_expires_at: string | null; proposed_inspection_expires_at: string | null;
};
type Solicitud = {
  driver_id: string; created_at: string; updated_at: string; full_name: string | null; phone: string | null; union_member_number: string | null;
  license_number: string | null; ci_number: string | null; vehicle: Vehiculo | null; documents: Doc[];
};

// Documento vigente de cada tipo: el pendiente/aprobado; si no hay, el último (rechazado).
const docActual = (s: Solicitud, t: Enums["document_type"]) =>
  s.documents.find((d) => d.type === t && d.status !== "rejected") ?? s.documents.find((d) => d.type === t);

export function SolicitudesView() {
  const detRef = useRef<HTMLHeadingElement>(null);
  const [lista, setLista] = useState<Solicitud[] | null>(null);
  const [errorCarga, setErrorCarga] = useState<string>();
  const [selId, setSelId] = useState<string>();
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [errorMotivo, setErrorMotivo] = useState(false);
  const [ed, setEd] = useState<{ vid: string; soat: string; insp: string }>();
  const [msg, setMsg] = useState<{ ok: boolean; texto: string }>();
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    const { data, error } = await supabase().rpc("admin_list_driver_applications");
    if (error) return setErrorCarga(mensajeError(error));
    setErrorCarga(undefined);
    setLista(data as unknown as Solicitud[]);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial: el setState ocurre tras el await
  useEffect(() => void cargar(), [cargar]);

  const sel = lista?.find((s) => s.driver_id === selId) ?? lista?.[0] ?? null;
  const v = sel?.vehicle ?? null;
  // Los campos de fecha parten de lo guardado y solo se desvían mientras se edita ese mismo vehículo.
  const soat = ed && ed.vid === v?.id ? ed.soat : (v?.soat_expires_at ?? v?.proposed_soat_expires_at ?? "");
  const insp = ed && ed.vid === v?.id ? ed.insp : (v?.inspection_expires_at ?? v?.proposed_inspection_expires_at ?? "");
  // Propuesta del conductor distinta de la fecha real: se muestra al lado del campo.
  const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const propSoat = v?.proposed_soat_expires_at && v.proposed_soat_expires_at !== v.soat_expires_at ? dmy(v.proposed_soat_expires_at) : null;
  const propInsp = v?.proposed_inspection_expires_at && v.proposed_inspection_expires_at !== v.inspection_expires_at ? dmy(v.proposed_inspection_expires_at) : null;
  const faltantes = sel ? DOC_TYPES.filter((t) => !docActual(sel, t) || docActual(sel, t)?.status === "rejected") : [];
  const vigente = !!v?.soat_expires_at && !!v.inspection_expires_at && !vencido(v.soat_expires_at) && !vencido(v.inspection_expires_at);
  const motivos = [
    !v && "no tiene vehículo registrado",
    v && !vigente && "el SOAT o la inspección están sin fecha o vencidos (fíjalos en «Vigencias»)",
    faltantes.length > 0 && `faltan documentos: ${faltantes.map((t) => DOC_LABEL[t]).join(", ")}`,
  ].filter(Boolean) as string[];
  const bloqueado = motivos.length > 0;

  function elegir(id: string) {
    setSelId(id);
    setRechazando(false);
    setMotivo("");
    setErrorMotivo(false);
    setMsg(undefined);
  }

  async function ejecutar(fn: () => PromiseLike<{ error: { message?: string } | null }>, ok: string) {
    setOcupado(true);
    setMsg(undefined);
    const { error } = await fn();
    setOcupado(false);
    if (error) {
      await cargar(); // la fila pudo cambiar (updated_at, documentos): se vuelve a leer antes de reintentar
      return setMsg({ ok: false, texto: mensajeError(error) });
    }
    setMsg({ ok: true, texto: ok });
    setRechazando(false);
    setMotivo("");
    await cargar();
    detRef.current?.focus();
  }

  const verDoc = async (path: string) => {
    const { data, error } = await supabase().storage.from("driver-docs").createSignedUrl(path, 300);
    if (error || !data) return setMsg({ ok: false, texto: `No se pudo abrir el documento: ${error?.message ?? "sin acceso"}` });
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  const guardarVigencias = () => {
    if (!v) return;
    if (!soat || !insp) return setMsg({ ok: false, texto: "Indica la fecha de vencimiento del SOAT y de la inspección." });
    return ejecutar(() => supabase().rpc("admin_set_vehicle_docs", { p_vehicle_id: v.id, p_soat_expires_at: soat, p_inspection_expires_at: insp }), "Vigencias guardadas.");
  };

  function confirmarRechazo(e: React.FormEvent) {
    e.preventDefault();
    if (!sel) return;
    if (motivo.trim().length < 10) return setErrorMotivo(true);
    void ejecutar(() => supabase().rpc("admin_review_driver", { p_driver_id: sel.driver_id, p_approve: false, p_reason: motivo.trim(), p_seen_updated_at: sel.updated_at }), "Solicitud rechazada.");
  }

  if (errorCarga) return <p role="alert" className="msg-error">No se pudieron cargar las solicitudes: {errorCarga}</p>;
  if (!lista) return <p role="status">Cargando solicitudes…</p>;

  return (
    <>
      <h1 className="text-2xl font-semibold">Solicitudes de conductores</h1>
      <p className="mt-1 text-text-muted" aria-live="polite">
        {lista.length} pendientes de revisión
      </p>
      {msg && !sel && <p role="status" className={`mt-4 text-sm font-medium ${msg.ok ? "text-success" : "msg-error"}`}>{msg.texto}</p>}

      {lista.length === 0 && <p className="card mt-6 text-text-muted">No hay solicitudes pendientes.</p>}

      {sel && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[320px_1fr]">
          <section aria-label="Lista de solicitudes">
            <ul className="flex flex-col gap-2">
              {lista.map((s) => {
                const active = s.driver_id === sel.driver_id;
                return (
                  <li key={s.driver_id}>
                    <button
                      type="button"
                      onClick={() => elegir(s.driver_id)}
                      aria-current={active ? "true" : undefined}
                      className={`w-full rounded-card border p-4 text-left transition-colors ${
                        active ? "border-primary bg-surface-2" : "border-border bg-surface hover:bg-surface-2"
                      }`}
                    >
                      <span className="font-medium">{s.full_name ?? "Sin nombre"}</span>
                      <span className="mt-1 block text-sm text-text-muted">
                        Interno {s.union_member_number ?? "—"}
                        {s.vehicle && ` · ${TIPO_LABEL[s.vehicle.kind]} ${s.vehicle.brand ?? ""} ${s.vehicle.model ?? ""}`}
                      </span>
                      <span className="mt-1 block text-xs text-text-muted">Enviada {fechaHora(s.created_at)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="detalle" className="card flex flex-col gap-6">
            <div>
              <h2 id="detalle" ref={detRef} tabIndex={-1} className="text-xl font-semibold">{sel.full_name ?? "Sin nombre"}</h2>
              <p className="text-sm text-text-muted">Solicitud enviada {fechaHora(sel.created_at)}</p>
            </div>
            {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm font-medium ${msg.ok ? "text-success" : "msg-error"}`}>{msg.texto}</p>}

            <div className="grid gap-6 xl:grid-cols-2">
              <section aria-labelledby="h-datos">
                <h3 id="h-datos" className="mb-3 text-base font-semibold">Datos personales</h3>
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
                  <dt className="text-text-muted">CI</dt><dd>{sel.ci_number ?? "—"}</dd>
                  <dt className="text-text-muted">Licencia</dt><dd>{sel.license_number ?? "—"}</dd>
                  <dt className="text-text-muted">Teléfono</dt><dd>{telefono(sel.phone)}</dd>
                  <dt className="text-text-muted">N.º interno</dt><dd className="font-semibold tabular-nums">{sel.union_member_number ?? "—"}</dd>
                </dl>
              </section>
              <section aria-labelledby="h-veh">
                <h3 id="h-veh" className="mb-3 text-base font-semibold">Vehículo</h3>
                {v ? (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
                    <dt className="text-text-muted">Tipo</dt><dd>{TIPO_LABEL[v.kind]}</dd>
                    <dt className="text-text-muted">Condición</dt>
                    <dd>
                      {PROPIEDAD_LABEL[v.ownership]}
                      {v.ownership === "hired" && v.owner_name && <span className="block text-text-muted">Dueño: {v.owner_name}</span>}
                    </dd>
                    <dt className="text-text-muted">Marca y modelo</dt><dd>{v.brand} {v.model}</dd>
                    <dt className="text-text-muted">Año</dt><dd>{v.year ?? "—"}</dd>
                    <dt className="text-text-muted">Color</dt><dd>{v.color ?? "—"}</dd>
                    <dt className="text-text-muted">Placa</dt><dd className="font-semibold">{v.plate}</dd>
                    <dt className="text-text-muted">RUAT</dt><dd>{v.ruat ?? "—"}</dd>
                    <dt className="text-text-muted">SOAT vence</dt><dd><Vigencia fecha={v.soat_expires_at} /></dd>
                    <dt className="text-text-muted">Inspección vence</dt><dd><Vigencia fecha={v.inspection_expires_at} /></dd>
                  </dl>
                ) : (
                  <p className="text-sm msg-error">No registró vehículo.</p>
                )}
              </section>
            </div>

            {v && (
              <section aria-labelledby="h-vig" className="rounded-input border border-border bg-surface-2 p-4">
                <h3 id="h-vig" className="text-base font-semibold">Vigencias</h3>
                <p className="mt-1 text-sm text-text-muted">Fíjalas según los documentos subidos. Si el conductor propuso fechas, aparecen aquí como punto de partida, pero no valen hasta que pulses «Guardar vigencias». Sin fechas vigentes no se puede aprobar.</p>
                <div className="mt-3 flex flex-wrap items-end gap-4">
                  <div className="w-full sm:w-48">
                    <label htmlFor="soat" className="label">SOAT vence</label>
                    <input id="soat" type="date" min={hoyBo()} value={soat} onChange={(e) => v && setEd({ vid: v.id, soat: e.target.value, insp })} className="field" />
                    {propSoat && <p className="mt-1 text-xs text-text-muted">Propuesto por el conductor: {propSoat}</p>}
                  </div>
                  <div className="w-full sm:w-48">
                    <label htmlFor="insp" className="label">Inspección vence</label>
                    <input id="insp" type="date" min={hoyBo()} value={insp} onChange={(e) => v && setEd({ vid: v.id, soat, insp: e.target.value })} className="field" />
                    {propInsp && <p className="mt-1 text-xs text-text-muted">Propuesto por el conductor: {propInsp}</p>}
                  </div>
                  <button type="button" className="btn-secondary" disabled={ocupado} onClick={guardarVigencias}>Guardar vigencias</button>
                </div>
              </section>
            )}

            <div>
              <h3 className="mb-3 text-base font-semibold">Documentos</h3>
              <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {DOC_TYPES.map((t) => {
                  const d = docActual(sel, t);
                  return (
                    <li key={t} className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-input border border-dashed border-border bg-surface-2 p-3 text-center text-sm">
                      <span className="font-medium">{DOC_LABEL[t]}</span>
                      {d ? (
                        <>
                          {d.status === "rejected" && <span className="text-xs msg-error">Rechazado{d.reason ? `: ${d.reason}` : ""}</span>}
                          <button type="button" className="btn-secondary min-h-10 px-4" onClick={() => verDoc(d.storage_path)} aria-label={`Ver ${DOC_LABEL[t]}`}>Ver</button>
                        </>
                      ) : (
                        <span className="text-xs msg-error">Falta</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {bloqueado && (
              <p id="aprobar-bloqueo" className="msg-error rounded-input border border-danger p-4 text-sm">
                <strong>No se puede aprobar:</strong> {motivos.join("; ")}.
              </p>
            )}

            {!rechazando && (
              <div className="flex flex-wrap gap-3 border-t border-border pt-5">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={bloqueado || ocupado}
                  aria-describedby={bloqueado ? "aprobar-bloqueo" : undefined}
                  onClick={() => ejecutar(() => supabase().rpc("admin_review_driver", { p_driver_id: sel.driver_id, p_approve: true, p_document_ids: sel.documents.filter((d) => d.status !== "rejected").map((d) => d.id), p_seen_updated_at: sel.updated_at }), "Solicitud aprobada.")}
                >
                  Aprobar
                </button>
                <button type="button" className="btn-danger" disabled={ocupado} onClick={() => setRechazando(true)}>
                  Rechazar
                </button>
              </div>
            )}

            {rechazando && (
              <form onSubmit={confirmarRechazo} noValidate className="border-t border-border pt-5">
                <label htmlFor="motivo" className="label">Motivo del rechazo</label>
                <textarea
                  id="motivo"
                  rows={3}
                  value={motivo}
                  onChange={(e) => { setMotivo(e.target.value); setErrorMotivo(false); }}
                  aria-invalid={errorMotivo}
                  aria-describedby="motivo-ayuda"
                  autoFocus
                  className="field py-3"
                  placeholder="Ej.: la licencia está vencida"
                />
                <p id="motivo-ayuda" role={errorMotivo ? "alert" : undefined} className={`mt-2 text-sm ${errorMotivo ? "msg-error" : "text-text-muted"}`}>
                  {errorMotivo ? "Escribe un motivo de al menos 10 caracteres." : "El conductor verá este motivo."}
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button type="submit" className="btn-danger" disabled={ocupado}>Confirmar rechazo</button>
                  <button type="button" className="btn-secondary" onClick={() => { setRechazando(false); setErrorMotivo(false); detRef.current?.focus(); }}>
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </>
  );
}
