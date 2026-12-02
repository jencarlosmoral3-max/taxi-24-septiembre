import { fechaCompleta } from "@/lib/format";
import { vencido } from "@/mock/data";

// Fecha de vencimiento con aviso en texto (no solo color) cuando ya pasó.
export function Vigencia({ fecha }: { fecha: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="tabular-nums">{fechaCompleta(fecha)}</span>
      {vencido(fecha) && <span className="chip border border-danger bg-danger-strong text-white">Vencido</span>}
    </span>
  );
}
