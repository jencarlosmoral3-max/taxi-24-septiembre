import type { Database } from "@vyro/db-types";

export type Enums = Database["public"]["Enums"];

export const TIPO_LABEL: Record<Enums["vehicle_kind"], string> = { taxi: "Taxi", moto: "Moto" };
export const PROPIEDAD_LABEL: Record<Enums["vehicle_ownership"], string> = { owner: "Propietario", hired: "Chofer" };
export const ZONA_LABEL: Record<Enums["fare_zone"], string> = { urban: "Urbano", intermunicipal: "Intermunicipal", express: "Expreso aeropuerto" };
export const ESTADO_VIAJE_LABEL: Record<Enums["ride_status"], string> = {
  requested: "Solicitado",
  assigned: "Asignado",
  driver_arrived: "Conductor llegó",
  in_progress: "En curso",
  completed: "Completado",
  cancelled_passenger: "Cancelado (pasajero)",
  cancelled_driver: "Cancelado (conductor)",
  expired: "Expirado",
};
export const VIAJE_EN_VIVO: Enums["ride_status"][] = ["assigned", "driver_arrived", "in_progress"];
export const DOC_LABEL: Record<Enums["document_type"], string> = {
  license: "Licencia",
  ci_front: "CI (frente)",
  ci_back: "CI (dorso)",
  ruat: "RUAT",
  soat: "SOAT",
  inspection: "Inspección vehicular",
  vehicle_photo: "Foto del vehículo",
  selfie: "Selfie",
};
export const DOC_TYPES = Object.keys(DOC_LABEL) as Enums["document_type"][];
