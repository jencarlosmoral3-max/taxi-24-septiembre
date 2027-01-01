import type { Database } from "@vyro/db-types";
import { asset, hoyBo } from "./format";
import { VIAJE_EN_VIVO } from "./labels";

type Fn = Database["public"]["Functions"];
type Tablas = Database["public"]["Tables"];
type Enums = Database["public"]["Enums"];
type Conductor = Fn["admin_list_drivers"]["Returns"][number];
type Viaje = Fn["admin_list_rides"]["Returns"][number];
type Sos = Fn["admin_list_sos"]["Returns"][number];
type Cuenta = Fn["admin_find_account"]["Returns"][number];
type Telefono = Fn["admin_get_sos_phones"]["Returns"][number];
type Err = { message: string } | null;
type Fila = Record<string, unknown>;

const CLAVE = "vyro-admin-demo";
// Lee sessionStorage solo en el navegador: el prerender del export estático no lo tiene.
export const esDemo = () => typeof window !== "undefined" && window.sessionStorage.getItem(CLAVE) === "1";
export const activarDemo = () => window.sessionStorage.setItem(CLAVE, "1");
export const desactivarDemo = () => window.sessionStorage.removeItem(CLAVE);

const dia = (n: number) => new Date(Date.parse(`${hoyBo()}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

type Veh = {
  id: string; plate: string; brand: string; model: string; color: string; year: number; ruat: string; kind: Enums["vehicle_kind"];
  ownership: Enums["vehicle_ownership"]; owner_name: string | null; soat_expires_at: string | null; inspection_expires_at: string | null;
  proposed_soat_expires_at: string | null; proposed_inspection_expires_at: string | null;
};
type Doc = { id: string; type: Enums["document_type"]; storage_path: string; status: Enums["document_status"]; reason: string | null; created_at: string };
type Solicitud = {
  driver_id: string; created_at: string; updated_at: string; full_name: string; phone: string; union_member_number: string;
  license_number: string; ci_number: string; vehicle: Veh; documents: Doc[];
};

const TIPOS_DOC: Enums["document_type"][] = ["license", "ci_front", "ci_back", "ruat", "soat", "vehicle_photo", "selfie", "inspection"];
const docs = (id: string, sin: Enums["document_type"][] = []): Doc[] =>
  TIPOS_DOC.filter((t) => !sin.includes(t)).map((t) => ({ id: `${id}-${t}`, type: t, storage_path: `demo/${id}/${t}.jpg`, status: "pending", reason: null, created_at: hace(300) }));

function estadoInicial() {
  const veh = (id: string, v: Partial<Veh> & Pick<Veh, "plate" | "brand" | "model" | "color" | "year" | "kind">): Veh => ({
    id, ruat: `DEMO-${id.toUpperCase()}`, ownership: "owner", owner_name: null, soat_expires_at: null, inspection_expires_at: null,
    proposed_soat_expires_at: null, proposed_inspection_expires_at: null, ...v,
  });
  const solicitudes: Solicitud[] = [
    {
      driver_id: "sol-1", created_at: hace(600), updated_at: hace(300), full_name: "Ejemplo Rojas Demo", phone: "59170000011", union_member_number: "D-101",
      license_number: "DEMO-L-1001", ci_number: "DEMO-1000001", vehicle: veh("v-sol-1", { plate: "DEMO-111", brand: "Toyota", model: "Corolla", color: "Blanco", year: 2016, kind: "taxi", soat_expires_at: dia(200), inspection_expires_at: dia(150) }),
      documents: docs("sol-1"),
    },
    {
      driver_id: "sol-2", created_at: hace(1500), updated_at: hace(900), full_name: "Prueba Mamani Ficticio", phone: "59170000012", union_member_number: "D-102",
      license_number: "DEMO-L-1002", ci_number: "DEMO-1000002",
      vehicle: veh("v-sol-2", { plate: "DEMO-222", brand: "Honda", model: "XR150", color: "Rojo", year: 2020, kind: "moto", proposed_soat_expires_at: dia(120), proposed_inspection_expires_at: dia(90) }),
      documents: docs("sol-2"),
    },
    {
      driver_id: "sol-3", created_at: hace(3000), updated_at: hace(2900), full_name: "Muestra Quispe Inventado", phone: "59170000013", union_member_number: "D-103",
      license_number: "DEMO-L-1003", ci_number: "DEMO-1000003",
      vehicle: veh("v-sol-3", { plate: "DEMO-333", brand: "Suzuki", model: "Swift", color: "Gris", year: 2014, kind: "taxi", ownership: "hired", owner_name: "Dueño Ficticio Demo", soat_expires_at: dia(-20), inspection_expires_at: dia(60) }),
      documents: docs("sol-3", ["vehicle_photo", "selfie"]),
    },
  ];
  const c = (n: number, nombre: string, v: Omit<Conductor, "driver_id" | "full_name" | "phone" | "union_member_number" | "vehicle_id" | "owner_name" | "ownership">): Conductor => ({
    driver_id: `drv-${n}`, full_name: nombre, phone: `5917000002${n}`, union_member_number: `D-0${n}0`, vehicle_id: `v-drv-${n}`, owner_name: null as never, ownership: "owner", ...v,
  });
  const conductores: Conductor[] = [
    c(1, "Ana Demo Suárez", { plate: "DEMO-001", brand: "Toyota", model: "Yaris", color: "Blanco", year: 2018, kind: "taxi", status: "approved", completed_rides: 148, rating_avg: 4.8, soat_expires_at: dia(180), inspection_expires_at: dia(120) }),
    c(2, "Beto Ficticio Vargas", { plate: "DEMO-002", brand: "Nissan", model: "Tiida", color: "Plomo", year: 2015, kind: "taxi", status: "approved", completed_rides: 96, rating_avg: 4.6, soat_expires_at: dia(12), inspection_expires_at: dia(200) }),
    c(3, "Carlos Ejemplo Pinto", { plate: "DEMO-003", brand: "Toyota", model: "Vitz", color: "Azul", year: 2012, kind: "taxi", status: "approved", completed_rides: 310, rating_avg: 4.4, soat_expires_at: dia(-8), inspection_expires_at: dia(40) }),
    c(4, "Dora Prueba Rivero", { plate: "DEMO-004", brand: "Yamaha", model: "YBR125", color: "Negro", year: 2021, kind: "moto", status: "approved", completed_rides: 57, rating_avg: 4.9, soat_expires_at: dia(300), inspection_expires_at: dia(-3) }),
    c(5, "Elmer Inventado Salvatierra", { plate: "DEMO-005", brand: "Honda", model: "CG150", color: "Rojo", year: 2019, kind: "moto", status: "approved", completed_rides: 203, rating_avg: 4.7, soat_expires_at: dia(90), inspection_expires_at: dia(75) }),
    c(6, "Fabiola Muestra Chávez", { plate: "DEMO-006", brand: "Suzuki", model: "Alto", color: "Verde", year: 2013, kind: "taxi", status: "suspended", completed_rides: 22, rating_avg: 3.9, soat_expires_at: dia(30), inspection_expires_at: dia(30) }),
  ];
  const v = (n: number, estado: Enums["ride_status"], min: number, orig: string, dest: string, kind: Enums["vehicle_kind"], zona: Enums["fare_zone"], pasajero: string, drv: number | null, oferta: number, final: number | null): Viaje => ({
    id: `ride-${n}`, created_at: hace(min), status: estado, origin_text: orig, destination_text: dest, service_kind: kind, fare_zone: zona, passenger_name: pasajero,
    driver_name: drv ? conductores[drv - 1].full_name : (null as never), driver_union_number: drv ? conductores[drv - 1].union_member_number : (null as never),
    offered_fare_cents: oferta, final_fare_cents: final as never,
  });
  const viajes: Viaje[] = [
    v(1, "in_progress", 12, "Plaza 24 de Septiembre", "Mercado Los Pozos", "taxi", "urban", "Pasajera Ficticia Uno", 1, 1800, null),
    v(2, "driver_arrived", 6, "Av. Cañoto y 2º anillo", "Terminal Bimodal", "taxi", "urban", "Pasajero Demo Dos", 2, 2500, null),
    v(3, "assigned", 3, "Equipetrol, calle demo", "Parque Urbano", "moto", "urban", "Pasajero Demo Tres", 4, 1200, null),
    v(4, "requested", 1, "Barrio Ejemplo, Av. Banzer", "Aeropuerto Viru Viru", "taxi", "express", "Pasajera Ficticia Cuatro", null, 6000, null),
    v(5, "completed", 180, "Plaza 24 de Septiembre", "Av. Santos Dumont", "taxi", "urban", "Pasajero Demo Cinco", 3, 1500, 1600),
    v(6, "completed", 420, "Mercado Abasto", "Villa 1º de Mayo", "moto", "urban", "Pasajera Ficticia Seis", 5, 900, 900),
    v(7, "cancelled_passenger", 700, "Av. Alemana", "Plaza 24 de Septiembre", "taxi", "urban", "Pasajero Demo Siete", 1, 1400, null),
    v(8, "expired", 1500, "Cotoca, calle demo", "Centro", "taxi", "intermunicipal", "Pasajera Ficticia Ocho", null, 3500, null),
  ];
  const sos: (Sos & { contacto: { name: string; phone: string }; telefonos: Telefono[] })[] = [
    { id: "sos-1", created_at: hace(4), handled_at: null as never, lat: -17.7833, lng: -63.1821, ride_id: "ride-1", origin_text: "Plaza 24 de Septiembre", destination_text: "Mercado Los Pozos",
      passenger_name: "Pasajera Ficticia Uno", driver_name: conductores[0].full_name, reporter_name: "Pasajera Ficticia Uno", service_kind: "taxi", contacto: { name: "Contacto Demo Uno", phone: "59170000091" },
      telefonos: [{ role: "passenger", name: "Pasajera Ficticia Uno", phone: "59170000093", is_reporter: true }, { role: "driver", name: conductores[0].full_name, phone: "59170000094", is_reporter: false }] },
    { id: "sos-2", created_at: hace(2000), handled_at: hace(1990), lat: -17.79, lng: -63.17, ride_id: "ride-6", origin_text: "Mercado Abasto", destination_text: "Villa 1º de Mayo",
      passenger_name: "Pasajera Ficticia Seis", driver_name: conductores[4].full_name, reporter_name: "Pasajera Ficticia Seis", service_kind: "moto", contacto: { name: "Contacto Demo Dos", phone: "59170000092" },
      telefonos: [{ role: "passenger", name: "Pasajera Ficticia Seis", phone: "59170000095", is_reporter: true }] },
  ];
  const t = (kind: Enums["vehicle_kind"], zone: Enums["fare_zone"], base: number, km: number, min: number, minima: number) =>
    ({ kind, zone, base_cents: base, per_km_cents: km, per_min_cents: min, min_fare_cents: minima, updated_at: hace(5000) });
  const tablas: Record<string, Fila[]> = {
    fare_rates: [t("taxi", "urban", 500, 300, 50, 1000), t("taxi", "intermunicipal", 800, 350, 50, 2000), t("taxi", "express", 1000, 300, 50, 5000),
      t("moto", "urban", 300, 100, 20, 500), t("moto", "intermunicipal", 500, 150, 20, 1000), t("moto", "express", 500, 120, 20, 2500)],
    service_kinds: [
      { kind: "taxi", search_radius_m: 3000, pickup_free_m: 1000, max_passengers: 4, updated_at: hace(5000) },
      { kind: "moto", search_radius_m: 3000, pickup_free_m: 1000, max_passengers: 1, updated_at: hace(5000) },
    ],
    app_config: [{ id: true, offer_ttl_s: 45, ride_ttl_s: 300, long_stop_s: 300, min_android_version_code: 0, base_cents: 500, per_km_cents: 300, per_min_cents: 50, min_fare_cents: 1000, search_radius_m: 3000, updated_at: hace(5000) }],
  };
  // QR de cobro de los conductores ficticios: el 1 y el 2 tienen uno vigente, el 5 lo quitó y el resto nunca subió.
  const qrs = [
    { driver_id: "drv-1", path: "demo/drv-1/qr.png", updated_at: hace(3000) },
    { driver_id: "drv-2", path: "demo/drv-2/qr.png", updated_at: hace(90) },
    { driver_id: "drv-5", path: null as unknown as string, updated_at: hace(6000) },
  ];
  // Cuentas ficticias para probar la baja: teléfono, correo o id exactos (59170000201, demo.pasajero@ejemplo.test, 59170000202, 59170000203, cta-1).
  const cuentas: Cuenta[] = [
    { id: "cta-1", full_name: "Pasajero Demo Ficticio", phone: "59170000201", email: "demo.pasajero@ejemplo.test", is_driver: false, is_admin: false, deleted: false },
    { id: "cta-2", full_name: "Conductor Demo Ficticio", phone: "59170000202", email: "demo.conductor@ejemplo.test", is_driver: true, is_admin: false, deleted: false },
    { id: "cta-3", full_name: "Admin Demo Ficticio", phone: "59170000203", email: "demo.admin@ejemplo.test", is_driver: false, is_admin: true, deleted: false },
  ];
  return { solicitudes, conductores, viajes, sos, tablas, qrs, cuentas };
}

let estado: ReturnType<typeof estadoInicial> | undefined;
const E = () => (estado ??= estadoInicial());

const ok = <T,>(data: T) => ({ data, error: null as Err });
const fallo = (message: string) => ({ data: null, error: { message } as Err });
type Args = Record<string, unknown> | undefined;

function rpc(nombre: string, a: Args = {}) {
  const e = E();
  switch (nombre) {
    case "admin_list_sos":
      return ok(e.sos.filter((s) => !a.p_only_open || !s.handled_at).map((s) => ({ ...s, contacto: undefined, telefonos: undefined })));
    case "admin_resolve_sos": {
      const s = e.sos.find((x) => x.id === a.p_sos_id);
      if (!s) return fallo("sos_not_found");
      s.handled_at ??= new Date().toISOString();
      return ok(null);
    }
    case "admin_get_sos_contact": {
      const s = e.sos.find((x) => x.id === a.p_sos_id);
      return s ? ok([s.contacto]) : fallo("sos_not_found");
    }
    case "admin_get_sos_phones": {
      const s = e.sos.find((x) => x.id === a.p_sos_id);
      return s ? ok(s.telefonos) : fallo("sos_not_found");
    }
    case "admin_find_account": {
      const q = String(a.p_query ?? "").trim().toLowerCase();
      const d = q.replace(/\D/g, "");
      return ok(e.cuentas.filter((c) => c.id === q || (q.includes("@") ? c.email === q : d.length >= 8 && [c.phone, c.phone?.slice(3)].includes(d))));
    }
    case "admin_driver_qrs":
      return ok(e.qrs);
    case "admin_list_drivers":
      return ok(e.conductores.filter((c) => !a.p_kind || c.kind === a.p_kind));
    case "admin_set_driver_status": {
      const c = e.conductores.find((x) => x.driver_id === a.p_driver_id);
      if (!c) return fallo("driver_not_found");
      c.status = a.p_status as Enums["driver_status"];
      return ok(null);
    }
    case "admin_set_contact_phone": {
      const c = e.conductores.find((x) => x.driver_id === a.p_user_id);
      if (!c) return fallo("target_not_found");
      const n = String(a.p_phone ?? "").trim().replace(/[\s-]|^\+/g, "");
      if (!/^(591)?[67]\d{7}$/.test(n)) return fallo("invalid_phone");
      c.phone = n.length === 8 ? `591${n}` : n;
      return ok(null);
    }
    case "admin_list_driver_applications":
      return ok(e.solicitudes);
    case "admin_set_vehicle_docs": {
      const v = e.solicitudes.find((s) => s.vehicle.id === a.p_vehicle_id)?.vehicle;
      const c = e.conductores.find((x) => x.vehicle_id === a.p_vehicle_id);
      if (!v && !c) return fallo("vehicle_not_found");
      if ([a.p_soat_expires_at, a.p_inspection_expires_at].some((f) => typeof f === "string" && f < hoyBo())) return fallo("date_in_past");
      for (const o of [v, c]) if (o) Object.assign(o, { soat_expires_at: a.p_soat_expires_at, inspection_expires_at: a.p_inspection_expires_at });
      return ok(null);
    }
    case "admin_review_driver": {
      const i = e.solicitudes.findIndex((s) => s.driver_id === a.p_driver_id);
      if (i < 0) return fallo("invalid_state");
      const s = e.solicitudes[i];
      if (a.p_approve) {
        const v = s.vehicle;
        if (!v.soat_expires_at || !v.inspection_expires_at || v.soat_expires_at < hoyBo() || v.inspection_expires_at < hoyBo()) return fallo("documents_expired");
        if (s.documents.filter((d) => d.status !== "rejected").length < TIPOS_DOC.length) return fallo("missing_documents");
        e.conductores.push({
          driver_id: s.driver_id, full_name: s.full_name, phone: s.phone, union_member_number: s.union_member_number, vehicle_id: v.id, owner_name: v.owner_name as never,
          ownership: v.ownership, plate: v.plate, brand: v.brand, model: v.model, color: v.color, year: v.year, kind: v.kind, status: "approved",
          completed_rides: 0, rating_avg: null as never, soat_expires_at: v.soat_expires_at, inspection_expires_at: v.inspection_expires_at,
        });
      } else if (String(a.p_reason ?? "").trim().length < 10) return fallo("reason_required");
      e.solicitudes.splice(i, 1);
      return ok(null);
    }
    case "admin_close_ride": {
      const v = e.viajes.find((x) => x.id === a.p_ride_id);
      if (!v) return fallo("ride_not_found");
      const motivo = String(a.p_reason ?? "").trim();
      if (motivo.length < 10) return fallo("reason_required");
      if (motivo.length > 500) return fallo("invalid_input");
      if (!VIAJE_EN_VIVO.includes(v.status)) return fallo("invalid_transition");
      v.status = "cancelled_driver"; // como el servidor: nunca completed
      return ok(null);
    }
    case "admin_list_rides": {
      const st = a.p_status as string[] | undefined;
      const antes = a.p_before as string | undefined;
      const lista = e.viajes
        .filter((v) => (!st?.length || st.includes(v.status)) && (!antes || v.created_at < antes || (v.created_at === antes && v.id < String(a.p_before_id))))
        .sort((x, y) => (y.created_at === x.created_at ? y.id.localeCompare(x.id) : y.created_at.localeCompare(x.created_at)));
      return ok(lista.slice(0, Number(a.p_limit ?? 50)));
    }
    default:
      return fallo("Función no disponible en modo prueba");
  }
}

// Consulta encadenable y thenable: las vistas hacen await sobre la cadena y la pasan a Promise.all.
class Consulta implements PromiseLike<{ data: unknown; error: Err }> {
  private patch?: Fila;
  private filtros: [string, unknown][] = [];
  private uno = false;
  constructor(private tabla: string) {}
  select() { return this; }
  update(p: Fila) { this.patch = p; return this; }
  eq(col: string, val: unknown) { this.filtros.push([col, val]); return this; }
  single() { this.uno = true; return this; }
  then<R1, R2>(f?: ((v: { data: unknown; error: Err }) => R1 | PromiseLike<R1>) | null, r?: ((e: unknown) => R2 | PromiseLike<R2>) | null) {
    const filas = (E().tablas[this.tabla] ?? []).filter((x) => this.filtros.every(([c, v]) => x[c] === v));
    if (this.patch) for (const x of filas) Object.assign(x, this.patch, { updated_at: new Date().toISOString() });
    const res = this.uno ? { data: filas[0] ?? null, error: null } : { data: filas, error: null };
    return Promise.resolve(res).then(f, r);
  }
}

// Solo lo que usa el panel hoy; si una vista nueva usa otra API, falla aquí y no contra la base real.
export const clienteDemo = {
  rpc: (n: string, a?: Args) => {
    const r = Promise.resolve(rpc(n, a));
    return Object.assign(r, { abortSignal: () => r }); // los diálogos del panel ponen un tope de red
  },
  from: (t: keyof Tablas & string) => new Consulta(t),
  // El QR de la demo es un dibujo marcado DEMO que ninguna cámara lee.
  // Imita delete-account: mismas validaciones que el servidor y los mismos códigos de error en la Response de error.context.
  functions: {
    invoke: async (_n: string, o: { body: { user_id: string; reason: string } }) => {
      const c = E().cuentas.find((x) => x.id === o.body.user_id);
      const motivo = o.body.reason.trim();
      const codigo = !c ? "target_not_found" : c.is_admin ? "target_is_admin" : motivo.length < 3 || motivo.length > 300 ? "reason_invalid" : undefined;
      if (codigo) return { data: null, error: { message: codigo, context: new Response(JSON.stringify({ error: codigo })) } };
      if (!c!.deleted) Object.assign(c!, { deleted: true, full_name: null, phone: null, email: null });
      return ok({ ok: true, storage_removed: c!.is_driver ? 2 : 0, storage_failed: 0 });
    },
  },
  storage: { from: (b: string) => ({ createSignedUrl: async () => ok({ signedUrl: asset(b === "driver-qr" ? "/qr-ejemplo.svg" : "/documento-ejemplo.svg") }) }) },
  auth: {
    getSession: async () => ok({ session: { access_token: "demo", user: { email: "modo prueba" } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => {
      desactivarDemo();
      estado = undefined;
      return { error: null };
    },
  },
};
