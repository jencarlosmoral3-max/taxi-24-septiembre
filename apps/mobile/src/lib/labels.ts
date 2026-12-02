// Textos y topes por tipo de vehiculo y zona (pantallas del pasajero). Sin imports de react-native: los corre el check de Node.
import type { Enums } from '@vyro/db-types';

export type VehicleKind = Enums<'vehicle_kind'>;
export type FareZone = Enums<'fare_zone'>;

export const KIND_LABEL: Record<VehicleKind, string> = { taxi: 'Taxi', moto: 'Moto' };
export const VEHICLE_NOUN: Record<VehicleKind, { tu: string; el: string }> = { taxi: { tu: 'tu taxi', el: 'el taxi' }, moto: { tu: 'tu moto', el: 'la moto' } };
export const ZONE_LABEL: Record<FareZone, string> = { urban: 'Urbano', intermunicipal: 'Intermunicipal', express: 'Expreso aeropuerto' };
export const MAX_PASSENGERS: Record<VehicleKind, number> = { taxi: 4, moto: 1 };
