import { fechaCompleta, vencido } from "@/lib/format";

// Fecha de vencimiento con aviso en texto (no solo color) cuando ya pasó o falta.
export function Vigencia({ fecha }: { fecha: string | null }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="tabular-nums">{fecha ? fechaCompleta(fecha) : "Sin fecha"}</span>
      {(!fecha || vencido(fecha)) && <span className="chip border border-danger bg-danger-strong text-white">{fecha ? "Vencido" : "No vigente"}</span>}
    </span>
  );
}
