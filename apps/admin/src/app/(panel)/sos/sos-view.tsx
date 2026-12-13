"use client";

import type { Database } from "@vyro/db-types";
import { useRef, useState } from "react";
import { useSos } from "@/components/sos-context";
import { fechaHora, telefono } from "@/lib/format";
import { TIPO_LABEL } from "@/lib/labels";
import { mensajeError, supabase } from "@/lib/supabase";

type Contacto = { id: string; nombre?: string; telefono?: string; vacio?: boolean; error?: string };
type Telefonos = { id: string; cargando?: boolean; filas?: Database["public"]["Functions"]["admin_get_sos_phones"]["Returns"]; error?: string };
const ROL: Record<string, string> = { passenger: "Pasajero", driver: "Conductor", reporter: "Quien activó la alerta" };

export function SosView() {
  const { incidentes, cargando, error, atender, pendientes } = useSos();
  const [selId, setSelId] = useState<string>();
  const [contacto, setContacto] = useState<Contacto>();
  const [telefonos, setTelefonos] = useState<Telefonos>();
  const [errorAccion, setErrorAccion] = useState<string>();
  const detRef = useRef<HTMLHeadingElement>(null);
  const sel = incidentes.find((i) => i.id === selId) ?? incidentes[0];

  if (cargando) return <p role="status">Cargando alertas…</p>;
  if (error && incidentes.length === 0) return <p role="alert" className="msg-error">No se pudieron cargar las alertas: {error}</p>;

  async function verContacto(id: string) {
    const { data, error } = await supabase().rpc("admin_get_sos_contact", { p_sos_id: id });
    if (error) return setContacto({ id, error: mensajeError(error) });
    setContacto(data.length ? { id, nombre: data[0].name, telefono: data[0].phone } : { id, vacio: true });
  }

  // Cada consulta queda auditada en el servidor, por eso es a pedido y no al abrir la alerta.
  async function verTelefonos(id: string) {
    setTelefonos({ id, cargando: true });
    const { data, error } = await supabase().rpc("admin_get_sos_phones", { p_sos_id: id });
    setTelefonos(error ? { id, error: mensajeError(error) } : { id, filas: data });
  }

  async function resolver(id: string) {
    setErrorAccion(await atender(id));
    detRef.current?.focus();
  }

  return (
    <>
      <h1 className="text-2xl font-semibold">SOS e incidencias</h1>
      <p className="mt-1 text-text-muted" aria-live="polite">
        {pendientes === 0 ? "Sin alertas pendientes" : `${pendientes} sin atender`}
      </p>
      {error && <p role="alert" className="msg-error mt-2 text-sm">{error}</p>}

      {!sel && <p className="card mt-6 text-text-muted">No hay alertas SOS registradas.</p>}
      {sel && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[360px_1fr]">
          <section aria-label="Alertas">
            <ul className="flex flex-col gap-2">
              {incidentes.map((i) => {
                const atendida = !!i.handled_at;
                return (
                  <li key={i.id}>
                    <button
                      type="button"
                      aria-current={i.id === sel.id ? "true" : undefined}
                      onClick={() => { setSelId(i.id); setErrorAccion(undefined); }}
                      className={`w-full rounded-card border p-4 text-left transition-colors ${
                        atendida
                          ? `bg-surface hover:bg-surface-2 ${i.id === sel.id ? "border-text-muted" : "border-border"}`
                          : `bg-danger-strong/15 hover:bg-danger-strong/25 ${i.id === sel.id ? "border-danger ring-2 ring-danger" : "border-danger"}`
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-medium">{i.reporter_name ?? "Usuario"}</span>
                        <span className={`chip ${atendida ? "bg-surface-2 text-text-muted" : "bg-danger-strong text-white"}`}>
                          {atendida ? "Atendida" : "Sin atender"}
                        </span>
                      </span>
                      <span className="mt-1 block text-sm text-text-muted">{fechaHora(i.created_at)}</span>
                      <span className="mt-1 block text-sm">{i.origin_text ? `${i.origin_text} → ${i.destination_text ?? ""}` : "Sin viaje asociado"}</span>
                      {i.service_kind && <span className="mt-1 block text-xs text-text-muted">{TIPO_LABEL[i.service_kind]}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="det" className={`card flex flex-col gap-6 ${sel.handled_at ? "" : "border-danger"}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="det" ref={detRef} tabIndex={-1} className="text-xl font-semibold">Alerta SOS{sel.ride_id ? " en viaje" : ""}</h2>
                <p className="text-sm text-text-muted">{fechaHora(sel.created_at)}</p>
              </div>
              <span className={`chip ${sel.handled_at ? "bg-success-strong text-white" : "bg-danger-strong text-white"}`}>
                {sel.handled_at ? "Atendida" : "Sin atender"}
              </span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
              <dt className="text-text-muted">Quién la activó</dt><dd>{sel.reporter_name ?? "—"}</dd>
              <dt className="text-text-muted">Pasajero</dt><dd>{sel.passenger_name ?? "—"}</dd>
              <dt className="text-text-muted">Conductor</dt><dd>{sel.driver_name ?? "—"}</dd>
              <dt className="text-text-muted">Vehículo</dt><dd>{sel.service_kind ? TIPO_LABEL[sel.service_kind] : "—"}</dd>
              <dt className="text-text-muted">Recorrido</dt><dd>{sel.origin_text ? `${sel.origin_text} → ${sel.destination_text ?? ""}` : "—"}</dd>
              <dt className="text-text-muted">Ubicación</dt>
              <dd>
                {sel.lat != null && sel.lng != null ? (
                  <a className="underline" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps?q=${sel.lat},${sel.lng}`}>
                    Ver en el mapa ({sel.lat.toFixed(5)}, {sel.lng.toFixed(5)})
                  </a>
                ) : "Sin ubicación"}
              </dd>
            </dl>
            <section aria-labelledby="h-telefonos" className="rounded-input border border-border bg-surface-2 p-4">
              <h3 id="h-telefonos" className="text-base font-semibold">Llamar a los involucrados</h3>
              {telefonos?.id !== sel.id && (
                <button type="button" className="btn-secondary mt-3" onClick={() => verTelefonos(sel.id)}>Ver teléfonos</button>
              )}
              {telefonos?.id === sel.id && telefonos.cargando && <p role="status" className="mt-2 text-sm text-text-muted">Cargando teléfonos…</p>}
              {telefonos?.id === sel.id && telefonos.error && (
                <>
                  <p role="alert" className="mt-2 text-sm msg-error">{telefonos.error}</p>
                  <button type="button" className="btn-secondary mt-3" onClick={() => verTelefonos(sel.id)}>Reintentar</button>
                </>
              )}
              {telefonos?.id === sel.id && telefonos.filas?.length === 0 && (
                <p className="mt-2 text-sm text-text-muted">Ninguno tiene un teléfono registrado.</p>
              )}
              {telefonos?.id === sel.id && telefonos.filas?.map((f) => (
                <div key={f.phone} className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm">
                    <span className="text-text-muted">{ROL[f.role] ?? f.role}{f.is_reporter && f.role !== "reporter" ? " · activó la alerta" : ""}</span>
                    <br />
                    {f.name ?? "—"}
                  </p>
                  <a href={`tel:+${f.phone}`} className="btn-secondary">Llamar al {telefono(f.phone)}</a>
                </div>
              ))}
            </section>
            <section aria-labelledby="h-contacto" className="rounded-input border border-border bg-surface-2 p-4">
              <h3 id="h-contacto" className="text-base font-semibold">Contacto de confianza</h3>
              {contacto?.id !== sel.id && (
                <button type="button" className="btn-secondary mt-3" onClick={() => verContacto(sel.id)}>Ver contacto</button>
              )}
              {contacto?.id === sel.id && contacto.error && <p role="alert" className="mt-2 text-sm msg-error">{contacto.error}</p>}
              {contacto?.id === sel.id && contacto.vacio && <p className="mt-2 text-sm text-text-muted">El usuario no registró un contacto de confianza.</p>}
              {contacto?.id === sel.id && contacto.telefono && (
                <>
                  <p className="mt-1 text-sm">{contacto.nombre}</p>
                  <a href={`tel:+${contacto.telefono}`} className="btn-secondary mt-3">Llamar al {telefono(contacto.telefono)}</a>
                </>
              )}
            </section>
            {errorAccion && <p role="alert" className="msg-error text-sm">{errorAccion}</p>}
            {!sel.handled_at && (
              <div className="border-t border-border pt-5">
                <button type="button" className="btn-primary" onClick={() => resolver(sel.id)}>Marcar atendida</button>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
