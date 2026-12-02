"use client";

import { useState } from "react";
import { TIPO_LABEL, ZONA_LABEL, configuracionInicial, type TipoVehiculo, type Zona } from "@/mock/data";

type Spec = { key: string; label: string; unidad: string; min: number; max: number; step: number };

const TIPOS: TipoVehiculo[] = ["taxi", "moto"];
const ZONAS: Zona[] = ["urbano", "intermunicipal", "expreso"];
const COLS = [
  { campo: "base", titulo: "Base", unidad: "Bs", min: 1, max: 100, step: 0.5 },
  { campo: "km", titulo: "Por km", unidad: "Bs", min: 0.5, max: 20, step: 0.1 },
  { campo: "min", titulo: "Por minuto", unidad: "Bs", min: 0, max: 5, step: 0.1 },
  { campo: "minima", titulo: "Mínima", unidad: "Bs", min: 1, max: 200, step: 0.5 },
] as const;
// Únicos valores confirmados en la reunión con el sindicato (el resto es provisional).
const CONFIRMADOS = new Set(["tarifa.taxi.urbano.km", "tarifa.moto.urbano.km"]);

const nombreCelda = (t: TipoVehiculo, z: Zona, titulo: string) => `${TIPO_LABEL[t]} ${ZONA_LABEL[z].toLowerCase()}, ${titulo.toLowerCase()}`;

const specs: Spec[] = [
  ...TIPOS.flatMap((t) =>
    ZONAS.flatMap((z) => COLS.map((c) => ({ key: `tarifa.${t}.${z}.${c.campo}`, label: `Tarifa ${nombreCelda(t, z, c.titulo)}`, unidad: c.unidad, min: c.min, max: c.max, step: c.step }))),
  ),
  ...TIPOS.flatMap((t): Spec[] => [
    { key: `radio.${t}`, label: `Radio de búsqueda de ${TIPO_LABEL[t].toLowerCase()}`, unidad: "km", min: 1, max: 15, step: 0.5 },
    { key: `libres.${t}`, label: `Km libres de recogida de ${TIPO_LABEL[t].toLowerCase()}`, unidad: "km", min: 0, max: 5, step: 0.5 },
  ]),
  { key: "expiracionOfertaS", label: "Expiración de ofertas", unidad: "segundos", min: 15, max: 180, step: 1 },
  { key: "expiracionPedidoMin", label: "Expiración de pedidos", unidad: "minutos", min: 1, max: 30, step: 1 },
  { key: "paradaLargaMin", label: "Alerta de parada larga", unidad: "minutos", min: 1, max: 60, step: 1 },
];

const ayudaGeneral: Record<string, string> = {
  expiracionOfertaS: "Tiempo que una oferta del conductor sigue vigente.",
  expiracionPedidoMin: "Tiempo que un pedido espera ofertas antes de cancelarse.",
  paradaLargaMin: "Minutos detenido en pleno viaje antes de avisar al pasajero y a la central.",
};

function inicial(): Record<string, string> {
  const c = configuracionInicial;
  const v: Record<string, string> = {
    expiracionOfertaS: String(c.expiracionOfertaS),
    expiracionPedidoMin: String(c.expiracionPedidoMin),
    paradaLargaMin: String(c.paradaLargaMin),
  };
  for (const t of TIPOS) {
    v[`radio.${t}`] = String(c.radioKm[t]);
    v[`libres.${t}`] = String(c.kmLibres[t]);
    for (const z of ZONAS) for (const col of COLS) v[`tarifa.${t}.${z}.${col.campo}`] = String(c.tarifas[t][z][col.campo]);
  }
  return v;
}

const coma = (n: number) => String(n).replace(".", ",");

function validar(s: Spec, valor: string): string | undefined {
  const raw = valor.trim().replace(",", ".");
  const n = Number(raw);
  const veces = n / s.step;
  if (!/^\d+(\.\d+)?$/.test(raw)) return "Ingresa un número, por ejemplo 12,5.";
  if (s.step === 1 && !/^\d+$/.test(raw)) return "Debe ser un número entero.";
  if (n < s.min || n > s.max) return `Debe estar entre ${coma(s.min)} y ${coma(s.max)} ${s.unidad}.`;
  if (Math.abs(veces - Math.round(veces)) > 1e-9) return `Debe ser múltiplo de ${coma(s.step)}.`;
}

export function ConfiguracionView() {
  const [vals, setVals] = useState<Record<string, string>>(inicial);
  const [errores, setErrores] = useState<Record<string, string | undefined>>({});
  const [guardado, setGuardado] = useState(false);

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    const nuevos: Record<string, string | undefined> = {};
    for (const s of specs) nuevos[s.key] = validar(s, vals[s.key]);
    setErrores(nuevos);
    const primero = specs.find((s) => nuevos[s.key]);
    if (primero) document.getElementById(primero.key)?.focus();
    setGuardado(!primero); // mock: la fase 2 persiste en Supabase
  }

  // Campo numérico reutilizado en las tablas y en la lista de parámetros generales.
  const entrada = (key: string, extra?: { sufijo?: string }) => {
    const s = specs.find((x) => x.key === key)!;
    const err = errores[key];
    return (
      <>
        <input
          id={key}
          name={key}
          inputMode="decimal"
          aria-label={`${s.label} (${s.unidad})${extra?.sufijo ?? ""}`}
          value={vals[key]}
          onChange={(e) => { setVals((v) => ({ ...v, [key]: e.target.value })); setErrores((x) => ({ ...x, [key]: undefined })); setGuardado(false); }}
          aria-invalid={!!err}
          aria-describedby={err ? `${key}-msg` : undefined}
          className={`field w-24 tabular-nums ${err ? "border-danger" : ""}`}
        />
        {err && <p id={`${key}-msg`} role="alert" className="msg-error mt-2 max-w-40 text-xs">{err}</p>}
      </>
    );
  };

  return (
    <>
      <h1 className="text-2xl font-semibold">Configuración</h1>
      <p className="mt-1 text-text-muted">Parámetros que aplican a todos los pedidos de Vyro.</p>

      <form onSubmit={guardar} noValidate className="mt-6 flex max-w-4xl flex-col gap-6">
        <section aria-labelledby="h-tarifas" className="card">
          <h2 id="h-tarifas" className="text-lg font-semibold">Tarifas por tipo y zona</h2>
          <p className="mt-1 text-sm text-text-muted">
            La zona se detecta sola: Viru Viru es expreso aeropuerto y fuera del área urbana es intermunicipal. Todos los montos en Bs.
          </p>
          <div className="mt-4 overflow-x-auto rounded-input border border-border">
            <table className="w-full min-w-[640px] border-collapse">
              <caption className="sr-only">Tarifas en bolivianos por tipo de vehículo y zona</caption>
              <thead>
                <tr>
                  <th scope="col" className="th">Tipo y zona</th>
                  {COLS.map((c) => <th key={c.campo} scope="col" className="th">{c.titulo} (Bs)</th>)}
                </tr>
              </thead>
              <tbody>
                {TIPOS.flatMap((t) =>
                  ZONAS.map((z) => (
                    <tr key={`${t}-${z}`}>
                      <th scope="row" className="td text-left font-medium">
                        {TIPO_LABEL[t]}
                        <span className="block text-xs font-normal text-text-muted">{ZONA_LABEL[z]}</span>
                      </th>
                      {COLS.map((c) => {
                        const key = `tarifa.${t}.${z}.${c.campo}`;
                        const prov = !CONFIRMADOS.has(key);
                        return (
                          <td key={c.campo} className="td align-top">
                            <div className="flex items-start gap-1">
                              <div>{entrada(key, { sufijo: prov ? ", provisional" : ", confirmado" })}</div>
                              {prov && <span aria-hidden="true" className="pt-3 text-text-muted">*</span>}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-text-muted">
            * Valor provisional, por confirmar con el sindicato. Solo 3 Bs por km del taxi y 1 Bs por km de la moto (zona urbana) salen de la reunión.
          </p>
        </section>

        <section aria-labelledby="h-tipo" className="card">
          <h2 id="h-tipo" className="text-lg font-semibold">Búsqueda y recogida por tipo</h2>
          <p className="mt-1 text-sm text-text-muted">
            El radio es la distancia máxima entre el pasajero y los conductores que reciben el pedido. Los km libres de recogida no se cobran.
          </p>
          <div className="mt-4 overflow-x-auto rounded-input border border-border">
            <table className="w-full min-w-[420px] border-collapse">
              <caption className="sr-only">Radio de búsqueda y km libres de recogida por tipo de vehículo</caption>
              <thead>
                <tr>
                  <th scope="col" className="th">Tipo</th>
                  <th scope="col" className="th">Radio de búsqueda (km)</th>
                  <th scope="col" className="th">Km libres de recogida (km)</th>
                </tr>
              </thead>
              <tbody>
                {TIPOS.map((t) => (
                  <tr key={t}>
                    <th scope="row" className="td text-left font-medium">{TIPO_LABEL[t]}</th>
                    <td className="td align-top">{entrada(`radio.${t}`)}</td>
                    <td className="td align-top">{entrada(`libres.${t}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="h-gen" className="card flex flex-col gap-6">
          <h2 id="h-gen" className="text-lg font-semibold">Tiempos y alertas</h2>
          {specs.filter((s) => s.key in ayudaGeneral).map((s) => (
            <div key={s.key}>
              <label htmlFor={s.key} className="label">{s.label} ({s.unidad})</label>
              <input
                id={s.key}
                name={s.key}
                inputMode="decimal"
                value={vals[s.key]}
                onChange={(e) => { setVals((v) => ({ ...v, [s.key]: e.target.value })); setErrores((x) => ({ ...x, [s.key]: undefined })); setGuardado(false); }}
                aria-invalid={!!errores[s.key]}
                aria-describedby={`${s.key}-msg`}
                className={`field tabular-nums ${errores[s.key] ? "border-danger" : ""}`}
              />
              <p id={`${s.key}-msg`} role={errores[s.key] ? "alert" : undefined} className={`mt-2 text-sm ${errores[s.key] ? "msg-error" : "text-text-muted"}`}>
                {errores[s.key] ?? ayudaGeneral[s.key]}
              </p>
            </div>
          ))}
        </section>

        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className="btn-primary">Guardar cambios</button>
          <p role="status" className="text-sm font-medium text-success">
            {guardado ? "Cambios guardados (demo, no se guardan)." : ""}
          </p>
        </div>
      </form>
    </>
  );
}
