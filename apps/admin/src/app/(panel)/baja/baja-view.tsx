"use client";

import type { Database } from "@vyro/db-types";
import { useState } from "react";
import { telefono } from "@/lib/format";
import { mensajeError, supabase } from "@/lib/supabase";

type Cuenta = Database["public"]["Functions"]["admin_find_account"]["Returns"][number];

const MOTIVO_MIN = 3;
const MOTIVO_MAX = 300;
const digitos = (s: string) => s.replace(/\D/g, "");
// Lo que el admin debe teclear para confirmar: el teléfono (con o sin 591); si no hay (o la cuenta ya está eliminada), el correo; y sin correo, el id.
const clave = (c: Cuenta) => (c.deleted ? c.id : (c.phone ?? c.email ?? c.id));
const confirma = (c: Cuenta, texto: string) =>
  !c.deleted && c.phone ? [c.phone, c.phone.slice(3)].includes(digitos(texto)) : texto.trim().toLowerCase() === clave(c).toLowerCase();

// La Edge Function devuelve { error: código } con HTTP 4xx; supabase-js lo deja en error.context (la Response).
// Un 404 sin código es el gateway diciendo que la función no existe: falla cerrado, no se borró nada.
async function codigoError(e: { message?: string; context?: unknown }): Promise<string> {
  const r = e.context as Response | undefined;
  try {
    const b = (await r!.json()) as { error?: string };
    return b.error ?? (r!.status === 404 ? "function_missing" : (e.message ?? "error"));
  } catch {
    if (r?.status === 404) return "function_missing";
    return e.message ?? "error";
  }
}

export function BajaView() {
  const [q, setQ] = useState("");
  const [cuentas, setCuentas] = useState<Cuenta[] | null>(null);
  const [error, setError] = useState<string>();
  const [elegida, setElegida] = useState<Cuenta>();
  const [texto, setTexto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<string>();

  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setError(undefined);
    setResultado(undefined);
    setElegida(undefined);
    const { data, error } = await supabase().rpc("admin_find_account", { p_query: q });
    if (error) setError(mensajeError(error));
    setCuentas(error ? null : data);
    setOcupado(false);
  }

  async function eliminar(e: React.FormEvent) {
    e.preventDefault();
    const m = motivo.trim();
    if (!elegida || ocupado || !confirma(elegida, texto) || m.length < MOTIVO_MIN || m.length > MOTIVO_MAX) return;
    setOcupado(true);
    setError(undefined);
    const { data, error } = await supabase().functions.invoke<{ ok: boolean; storage_removed: number; storage_failed: number }>("admin-delete-account", {
      body: { user_id: elegida.id, reason: m },
    });
    if (error) setError(mensajeError({ message: await codigoError(error) }));
    else {
      const fallo = data?.storage_failed ?? 0;
      if (fallo) {
        // Se conserva la cuenta, el motivo y la confirmación para reintentar el borrado de archivos (la baja ya se hizo).
        setResultado(`Cuenta eliminada. Archivos borrados: ${data?.storage_removed ?? 0}. No se pudieron borrar ${fallo}: pulsa «Reintentar archivos».`);
        setElegida({ ...elegida, deleted: true });
        setTexto(elegida.id); // con deleted la confirmación exige el id, no el teléfono o correo que quedó escrito
      } else {
        setResultado(`Cuenta eliminada. Archivos borrados: ${data?.storage_removed ?? 0}.`);
        setElegida(undefined);
        setCuentas(null);
        setTexto("");
        setMotivo("");
      }
    }
    setOcupado(false);
  }

  const puede = !!elegida && confirma(elegida, texto) && motivo.trim().length >= MOTIVO_MIN && motivo.trim().length <= MOTIVO_MAX;

  return (
    <>
      <h1 className="text-2xl font-semibold">Bajas de cuenta</h1>
      <p className="mt-1 max-w-prose text-text-muted">
        Para quien pidió al sindicato que borre su cuenta sin usar la app. Verifica antes que la persona es la titular. La baja <strong>no se puede deshacer</strong>:
        quita sus datos personales y bloquea el acceso; los viajes se conservan sin nombre.
      </p>

      <form role="search" onSubmit={buscar} className="mt-6 flex flex-wrap items-end gap-4">
        <div className="min-w-64 flex-1">
          <label htmlFor="q" className="label">Teléfono de contacto, correo o id (UUID) exactos</label>
          <input id="q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="70000000, nombre@correo.com o id" className="field" />
        </div>
        <button type="submit" className="btn-secondary" disabled={ocupado || q.trim().length < 3}>Buscar</button>
      </form>

      {error && <p role="alert" className="msg-error mt-4 text-sm">{error}</p>}
      {resultado && <p role="status" className="card mt-4 text-sm">{resultado}</p>}

      {cuentas && (
        <>
        {cuentas.length > 1 && <p role="alert" className="msg-error mt-4 text-sm">Hay {cuentas.length} cuentas con ese dato. Confirma con la persona cuál es la suya antes de eliminar.</p>}
        <ul className="mt-6 flex flex-col gap-3" aria-label="Resultados">
          {cuentas.length === 0 && <li className="text-text-muted">Ninguna cuenta coincide exactamente. Revisa el número o el correo.</li>}
          {cuentas.map((c) => (
            <li key={c.id} className="card flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">{c.full_name ?? "Sin nombre"}</p>
                <p className="text-sm text-text-muted">{telefono(c.phone)} · {c.email ?? "sin correo"}</p>
                <p className="mt-1 flex gap-2 text-xs">
                  <span className="chip bg-surface-2">{c.is_driver ? "Conductor" : "Pasajero"}</span>
                  {c.is_admin && <span className="chip bg-surface-2">Administrador</span>}
                  {c.deleted && <span className="chip bg-surface-2">Ya eliminada</span>}
                </p>
              </div>
              <button type="button" className="btn-danger" disabled={c.is_admin || ocupado} onClick={() => { setElegida(c); setTexto(""); setMotivo(""); setError(undefined); }}
                aria-label={`${c.deleted ? "Reintentar los archivos de" : "Eliminar la cuenta de"} ${c.full_name ?? "esta persona"}`}>
                {c.deleted ? "Reintentar archivos" : "Eliminar cuenta"}
              </button>
            </li>
          ))}
        </ul>
        </>
      )}

      {elegida && (
        <form onSubmit={eliminar} className="card mt-6 max-w-xl" aria-labelledby="baja-t">
          <h2 id="baja-t" className="text-lg font-semibold">{elegida.deleted ? "Reintentar los archivos de" : "Eliminar la cuenta de"} {elegida.full_name ?? "esta persona"}</h2>
          <label htmlFor="conf" className="label mt-4">
            Para confirmar escribe {!elegida.deleted && elegida.phone ? `su teléfono (${telefono(elegida.phone)})` : !elegida.deleted && elegida.email ? `su correo (${elegida.email})` : `su id (${elegida.id})`}
          </label>
          <input id="conf" value={texto} onChange={(e) => setTexto(e.target.value)} autoComplete="off" className="field" />
          <label htmlFor="mot" className="label mt-4">Motivo y cómo verificaste a la persona</label>
          <textarea id="mot" rows={3} maxLength={MOTIVO_MAX} value={motivo} onChange={(e) => setMotivo(e.target.value)} className="field py-3"
            placeholder="Ej.: pidió la baja desde el correo de la cuenta; respondió a mi mensaje" aria-describedby="mot-h" />
          <p id="mot-h" className="mt-2 text-sm text-text-muted">De {MOTIVO_MIN} a {MOTIVO_MAX} caracteres ({motivo.trim().length}/{MOTIVO_MAX}). Queda en la auditoría.</p>
          <div className="mt-5 flex flex-wrap justify-end gap-3">
            <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => setElegida(undefined)}>Cancelar</button>
            <button type="submit" className="btn-danger" disabled={!puede || ocupado}>{ocupado ? "Eliminando…" : elegida.deleted ? "Reintentar archivos" : "Eliminar para siempre"}</button>
          </div>
        </form>
      )}
    </>
  );
}
