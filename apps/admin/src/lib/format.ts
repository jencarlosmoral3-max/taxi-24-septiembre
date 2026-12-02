// Formato determinista (sin Intl/locale) para evitar diferencias servidor/cliente.
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export const fechaCorta = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${d} ${MESES[Number(m) - 1]}`;
};

export const fechaCompleta = (iso: string) => `${fechaCorta(iso)} ${iso.slice(0, 4)}`;

export const miles = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export const bs = (n: number) => {
  const [e, d] = n.toFixed(2).split(".");
  return `Bs ${miles(Number(e))},${d}`;
};

// Los archivos de public/ no reciben basePath automáticamente con export estático.
export const asset = (p: string) => `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${p}`;

const TZ = "America/La_Paz";
// Fecha de hoy en Bolivia (yyyy-mm-dd), la misma referencia que usa la base para la vigencia de documentos.
export const hoyBo = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
export const vencido = (iso: string) => iso < hoyBo();
export const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-BO", { timeZone: TZ, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
export const fechaIso = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
export const centavos = (c: number) => bs(c / 100);
export const telefono = (p: string | null) => (p ? `+${p.slice(0, 3)} ${p.slice(3)}` : "Sin teléfono");
