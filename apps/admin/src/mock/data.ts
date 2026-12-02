// Datos de ejemplo de la fase 1. La fase 2 los reemplaza por consultas a Supabase.

export type DocKind = "Licencia" | "CI" | "RUAT" | "SOAT" | "Inspección vehicular" | "Fotos del vehículo" | "Selfie";
export const DOC_KINDS: DocKind[] = ["Licencia", "CI", "RUAT", "SOAT", "Inspección vehicular", "Fotos del vehículo", "Selfie"];

export type TipoVehiculo = "taxi" | "moto";
export type Propiedad = "propietario" | "chofer";
export const TIPO_LABEL: Record<TipoVehiculo, string> = { taxi: "Taxi", moto: "Moto" };
export const PROPIEDAD_LABEL: Record<Propiedad, string> = { propietario: "Propietario", chofer: "Chofer" };

// "Hoy" fijo para la maqueta: coincide con las fechas de los datos y evita diferencias servidor/cliente.
// La fase 2 usa la fecha real.
export const HOY = "2026-11-26";
export const vencido = (iso: string) => iso < HOY;

export type Vehiculo = {
  tipo: TipoVehiculo;
  propiedad: Propiedad;
  dueno?: string; // nombre del propietario cuando el conductor es chofer
  marca: string;
  modelo: string;
  anio: number;
  color: string;
  placa: string;
  soatVence: string; // ISO yyyy-mm-dd
  inspeccionVence: string;
};

export type Solicitud = {
  id: string;
  nombre: string;
  ci: string;
  telefono: string;
  nroInterno: string;
  enviada: string;
  vehiculo: Vehiculo;
};

export const solicitudes: Solicitud[] = [
  { id: "s1", nombre: "Marcelo Antelo Vaca", ci: "5123478 SC", telefono: "+591 70000 0001", nroInterno: "114", enviada: "26 nov, 08:12", vehiculo: { tipo: "taxi", propiedad: "propietario", marca: "Toyota", modelo: "Vitz", anio: 2012, color: "Blanco", placa: "0001-DEM", soatVence: "2027-03-15", inspeccionVence: "2027-01-20" } },
  { id: "s2", nombre: "Rosa Mamani Quispe", ci: "7894561 SC", telefono: "+591 60000 0002", nroInterno: "207", enviada: "25 nov, 17:40", vehiculo: { tipo: "taxi", propiedad: "chofer", dueno: "Eulogio Peña Rivero", marca: "Suzuki", modelo: "Alto", anio: 2015, color: "Amarillo", placa: "0002-DEM", soatVence: "2027-06-30", inspeccionVence: "2027-02-10" } },
  { id: "s3", nombre: "Julio César Roca Justiniano", ci: "4456120 SC", telefono: "+591 70000 0003", nroInterno: "058", enviada: "25 nov, 11:03", vehiculo: { tipo: "taxi", propiedad: "propietario", marca: "Nissan", modelo: "Tiida", anio: 2010, color: "Gris", placa: "0003-DEM", soatVence: "2027-01-05", inspeccionVence: "2026-12-18" } },
  { id: "s4", nombre: "Verónica Súarez Parada", ci: "8120937 SC", telefono: "+591 60000 0004", nroInterno: "231", enviada: "24 nov, 15:26", vehiculo: { tipo: "taxi", propiedad: "propietario", marca: "Hyundai", modelo: "i10", anio: 2018, color: "Plomo", placa: "0004-DEM", soatVence: "2027-04-22", inspeccionVence: "2027-04-22" } },
  { id: "s5", nombre: "Jhonny Cuéllar Medina", ci: "9034512 SC", telefono: "+591 70000 0013", nroInterno: "M-015", enviada: "26 nov, 10:05", vehiculo: { tipo: "moto", propiedad: "propietario", marca: "Honda", modelo: "CG 150", anio: 2021, color: "Rojo", placa: "3471-HNT", soatVence: "2026-10-31", inspeccionVence: "2027-03-02" } },
  { id: "s6", nombre: "Alejandra Pinto Saucedo", ci: "6712890 SC", telefono: "+591 60000 0014", nroInterno: "M-016", enviada: "25 nov, 09:30", vehiculo: { tipo: "moto", propiedad: "chofer", dueno: "Hernán Saucedo Melgar", marca: "Yamaha", modelo: "YBR 125", anio: 2022, color: "Azul", placa: "4128-KLM", soatVence: "2027-05-12", inspeccionVence: "2027-05-12" } },
];

export type EstadoConductor = "aprobado" | "suspendido";

export type Conductor = {
  id: string;
  nombre: string;
  nroInterno: string;
  telefono: string;
  vehiculo: string;
  placa: string;
  tipo: TipoVehiculo;
  propiedad: Propiedad;
  dueno?: string;
  soatVence: string;
  inspeccionVence: string;
  estado: EstadoConductor;
  viajes: number;
  calificacion: number;
};

export const conductores: Conductor[] = [
  { id: "c1", nombre: "Carlos Rivero Egüez", nroInterno: "012", telefono: "+591 70000 0005", vehiculo: "Toyota Corolla 2014 · Blanco", placa: "0005-DEM", tipo: "taxi", propiedad: "propietario", soatVence: "2027-02-14", inspeccionVence: "2027-01-09", estado: "aprobado", viajes: 1284, calificacion: 4.9 },
  { id: "c2", nombre: "Ana Lía Chávez Moreno", nroInterno: "045", telefono: "+591 60000 0006", vehiculo: "Suzuki Swift 2016 · Rojo", placa: "0006-DEM", tipo: "taxi", propiedad: "chofer", dueno: "Mirtha Egüez Lara", soatVence: "2027-05-03", inspeccionVence: "2027-03-21", estado: "aprobado", viajes: 902, calificacion: 4.8 },
  { id: "c3", nombre: "Pedro Gutiérrez Salvatierra", nroInterno: "078", telefono: "+591 70000 0007", vehiculo: "Nissan Versa 2013 · Plomo", placa: "0007-DEM", tipo: "taxi", propiedad: "propietario", soatVence: "2027-01-30", inspeccionVence: "2026-09-12", estado: "suspendido", viajes: 455, calificacion: 3.9 },
  { id: "c4", nombre: "Luis Fernando Añez Rojas", nroInterno: "093", telefono: "+591 60000 0008", vehiculo: "Toyota Vitz 2011 · Amarillo", placa: "0008-DEM", tipo: "taxi", propiedad: "propietario", soatVence: "2027-08-19", inspeccionVence: "2027-06-15", estado: "aprobado", viajes: 2210, calificacion: 4.7 },
  { id: "c5", nombre: "María Elena Tapia Cuéllar", nroInterno: "131", telefono: "+591 70000 0009", vehiculo: "Kia Picanto 2017 · Blanco", placa: "0009-DEM", tipo: "taxi", propiedad: "chofer", dueno: "Ángel Cuéllar Roca", soatVence: "2027-03-08", inspeccionVence: "2027-03-08", estado: "aprobado", viajes: 633, calificacion: 4.9 },
  { id: "c6", nombre: "Ramiro Soliz Vargas", nroInterno: "150", telefono: "+591 60000 0010", vehiculo: "Hyundai Accent 2012 · Negro", placa: "0010-DEM", tipo: "taxi", propiedad: "propietario", soatVence: "2027-02-02", inspeccionVence: "2027-02-02", estado: "suspendido", viajes: 121, calificacion: 3.5 },
  { id: "c7", nombre: "Diego Barba Mendoza", nroInterno: "188", telefono: "+591 70000 0011", vehiculo: "Suzuki Alto 2019 · Celeste", placa: "0011-DEM", tipo: "taxi", propiedad: "propietario", soatVence: "2027-07-11", inspeccionVence: "2027-04-30", estado: "aprobado", viajes: 340, calificacion: 4.6 },
  { id: "c8", nombre: "Gladys Ribera Pedraza", nroInterno: "202", telefono: "+591 60000 0012", vehiculo: "Toyota Yaris 2015 · Gris", placa: "0012-DEM", tipo: "taxi", propiedad: "propietario", soatVence: "2027-09-05", inspeccionVence: "2027-05-27", estado: "aprobado", viajes: 778, calificacion: 4.8 },
  { id: "c9", nombre: "Wilder Choque Mamani", nroInterno: "M-003", telefono: "+591 70000 0015", vehiculo: "Honda CB 125 2020 · Negro", placa: "2215-HNT", tipo: "moto", propiedad: "propietario", soatVence: "2027-04-09", inspeccionVence: "2027-02-25", estado: "aprobado", viajes: 412, calificacion: 4.8 },
  { id: "c10", nombre: "Brayan Egüez Suárez", nroInterno: "M-007", telefono: "+591 60000 0016", vehiculo: "Yamaha YBR 125 2019 · Rojo", placa: "1983-KLM", tipo: "moto", propiedad: "chofer", dueno: "Rosmery Suárez Coca", soatVence: "2026-11-10", inspeccionVence: "2027-01-14", estado: "aprobado", viajes: 268, calificacion: 4.5 },
  { id: "c11", nombre: "Jaime Roca Flores", nroInterno: "M-011", telefono: "+591 70000 0017", vehiculo: "Bajaj Pulsar 180 2022 · Azul", placa: "3306-HNT", tipo: "moto", propiedad: "propietario", soatVence: "2027-06-01", inspeccionVence: "2027-06-01", estado: "aprobado", viajes: 175, calificacion: 4.7 },
];

export type Zona = "urbano" | "intermunicipal" | "expreso";
export const ZONA_LABEL: Record<Zona, string> = { urbano: "Urbano", intermunicipal: "Intermunicipal", expreso: "Expreso aeropuerto" };

export type EstadoViaje = "en curso" | "completado" | "cancelado";

export type Viaje = {
  id: string;
  fecha: string; // ISO yyyy-mm-dd
  hora: string;
  pasajero: string;
  conductor: string;
  origen: string;
  destino: string;
  tipo: TipoVehiculo;
  zona: Zona;
  tarifa: number; // Bs
  estado: EstadoViaje;
};

export const viajes: Viaje[] = [
  { id: "v1043", fecha: "2026-11-26", hora: "09:47", pasajero: "Andrea Lijerón", conductor: "Wilder Choque Mamani", origen: "Barrio Equipetrol", destino: "Av. Alemana y 3er anillo", tipo: "moto", zona: "urbano", tarifa: 9, estado: "en curso" },
  { id: "v1042", fecha: "2026-11-26", hora: "09:41", pasajero: "Camila Soria", conductor: "Carlos Rivero Egüez", origen: "Plaza 24 de Septiembre", destino: "Aeropuerto Viru Viru", tipo: "taxi", zona: "expreso", tarifa: 85, estado: "en curso" },
  { id: "v1041", fecha: "2026-11-26", hora: "09:35", pasajero: "Jorge Peña", conductor: "Ana Lía Chávez Moreno", origen: "Equipetrol, Av. San Martín", destino: "Mercado Los Pozos", tipo: "taxi", zona: "urbano", tarifa: 22, estado: "en curso" },
  { id: "v1040", fecha: "2026-11-26", hora: "09:28", pasajero: "Lucía Vaca", conductor: "Luis Fernando Añez Rojas", origen: "Cristo Redentor, 2° anillo", destino: "Hospital Japonés", tipo: "taxi", zona: "urbano", tarifa: 18, estado: "en curso" },
  { id: "v1039", fecha: "2026-11-26", hora: "08:50", pasajero: "Mario Terceros", conductor: "María Elena Tapia Cuéllar", origen: "Plaza Blacutt", destino: "Terminal Bimodal", tipo: "taxi", zona: "urbano", tarifa: 30, estado: "completado" },
  { id: "v1038", fecha: "2026-11-26", hora: "08:12", pasajero: "Fabiola Núñez", conductor: "Diego Barba Mendoza", origen: "4° anillo y Beni", destino: "Ventura Mall", tipo: "taxi", zona: "urbano", tarifa: 25, estado: "completado" },
  { id: "v1037", fecha: "2026-11-25", hora: "21:05", pasajero: "Iván Cuéllar", conductor: "Gladys Ribera Pedraza", origen: "Las Palmas", destino: "Cine Center", tipo: "taxi", zona: "urbano", tarifa: 20, estado: "cancelado" },
  { id: "v1036", fecha: "2026-11-25", hora: "19:40", pasajero: "Sofía Molina", conductor: "Carlos Rivero Egüez", origen: "Barrio Hamacas", destino: "Catedral", tipo: "taxi", zona: "urbano", tarifa: 28, estado: "completado" },
  { id: "v1035", fecha: "2026-11-25", hora: "18:02", pasajero: "Rodrigo Peredo", conductor: "Ana Lía Chávez Moreno", origen: "Urbarí", destino: "Avenida Cañoto", tipo: "taxi", zona: "urbano", tarifa: 24, estado: "completado" },
  { id: "v1044", fecha: "2026-11-24", hora: "16:20", pasajero: "Nelson Ribera", conductor: "Jaime Roca Flores", origen: "Plan 3000", destino: "Cotoca", tipo: "moto", zona: "intermunicipal", tarifa: 28, estado: "completado" },
  { id: "v1034", fecha: "2026-11-24", hora: "13:15", pasajero: "Daniela Justiniano", conductor: "Luis Fernando Añez Rojas", origen: "Plan 3000", destino: "Plaza 24 de Septiembre", tipo: "taxi", zona: "urbano", tarifa: 35, estado: "completado" },
  { id: "v1045", fecha: "2026-11-24", hora: "10:30", pasajero: "Patricia Arteaga", conductor: "Carlos Rivero Egüez", origen: "Plaza 24 de Septiembre", destino: "Cotoca", tipo: "taxi", zona: "intermunicipal", tarifa: 60, estado: "completado" },
  { id: "v1033", fecha: "2026-11-24", hora: "07:55", pasajero: "Esteban Roca", conductor: "Pedro Gutiérrez Salvatierra", origen: "Villa 1° de Mayo", destino: "Parque Urbano", tipo: "taxi", zona: "urbano", tarifa: 27, estado: "cancelado" },
];

// Posiciones de los taxis en la maqueta del mapa (porcentaje del recuadro).
export type TaxiEnVivo = { id: string; nroInterno: string; x: number; y: number; ocupado: boolean };
export const taxisEnVivo: TaxiEnVivo[] = [
  { id: "t1", nroInterno: "012", x: 62, y: 28, ocupado: true },
  { id: "t2", nroInterno: "045", x: 38, y: 44, ocupado: true },
  { id: "t3", nroInterno: "093", x: 54, y: 62, ocupado: true },
  { id: "t4", nroInterno: "131", x: 22, y: 30, ocupado: false },
  { id: "t5", nroInterno: "188", x: 78, y: 55, ocupado: false },
  { id: "t6", nroInterno: "202", x: 45, y: 80, ocupado: false },
  { id: "t7", nroInterno: "058", x: 15, y: 68, ocupado: false },
  { id: "t8", nroInterno: "M-003", x: 70, y: 40, ocupado: true },
];

export type Incidente = {
  id: string;
  hora: string;
  pasajero: string;
  conductor: string;
  viaje: string;
  ubicacion: string;
  tipo: TipoVehiculo; // del vehículo del viaje
  contactoConfianza: { nombre: string; telefono: string };
  atendida: boolean;
};

// Más reciente primero.
export const incidentes: Incidente[] = [
  { id: "i4", hora: "26 nov, 09:52", pasajero: "Andrea Lijerón", conductor: "Wilder Choque Mamani", viaje: "v1043", ubicacion: "Av. Alemana, entre 2° y 3er anillo", tipo: "moto", contactoConfianza: { nombre: "Rosario Lijerón (madre)", telefono: "+591 70000 0101" }, atendida: false },
  { id: "i3", hora: "26 nov, 09:22", pasajero: "Lucía Vaca", conductor: "Luis Fernando Añez Rojas", viaje: "v1040", ubicacion: "3er anillo externo y Av. Roca y Coronado, frente a la gasolinera", tipo: "taxi", contactoConfianza: { nombre: "Marcela Vaca (hermana)", telefono: "+591 70000 0102" }, atendida: false },
  { id: "i2", hora: "26 nov, 07:48", pasajero: "Fabiola Núñez", conductor: "Diego Barba Mendoza", viaje: "v1038", ubicacion: "Av. Banzer km 5, cerca del peaje", tipo: "taxi", contactoConfianza: { nombre: "Gonzalo Núñez (esposo)", telefono: "+591 60000 0103" }, atendida: false },
  { id: "i1", hora: "25 nov, 22:10", pasajero: "Iván Cuéllar", conductor: "Gladys Ribera Pedraza", viaje: "v1037", ubicacion: "Las Palmas, calle 7 esq. Av. Mutualista", tipo: "taxi", contactoConfianza: { nombre: "Teresa Cuéllar (madre)", telefono: "+591 70000 0104" }, atendida: true },
  { id: "i0", hora: "23 nov, 01:36", pasajero: "Sofía Molina", conductor: "Ramiro Soliz Vargas", viaje: "v1021", ubicacion: "Av. Cristo Redentor y 4° anillo", tipo: "taxi", contactoConfianza: { nombre: "Raúl Molina (padre)", telefono: "+591 60000 0105" }, atendida: true },
];

export type Tarifa = { base: number; km: number; min: number; minima: number }; // Bs
export type Configuracion = {
  tarifas: Record<TipoVehiculo, Record<Zona, Tarifa>>;
  radioKm: Record<TipoVehiculo, number>;
  kmLibres: Record<TipoVehiculo, number>; // km de recogida sin costo
  expiracionOfertaS: number;
  expiracionPedidoMin: number;
  paradaLargaMin: number;
};
// Valores provisionales a confirmar con el sindicato, salvo 3 Bs/km del taxi y 1 Bs/km de la moto (reunión).
export const configuracionInicial: Configuracion = {
  tarifas: {
    taxi: {
      urbano: { base: 5, km: 3, min: 0.5, minima: 10 },
      intermunicipal: { base: 8, km: 3.5, min: 0.5, minima: 20 },
      expreso: { base: 10, km: 3, min: 0.5, minima: 50 },
    },
    moto: {
      urbano: { base: 3, km: 1, min: 0.2, minima: 5 },
      intermunicipal: { base: 5, km: 1.5, min: 0.2, minima: 10 },
      expreso: { base: 5, km: 1.2, min: 0.2, minima: 25 },
    },
  },
  radioKm: { taxi: 3, moto: 3 },
  kmLibres: { taxi: 1, moto: 1 },
  expiracionOfertaS: 45,
  expiracionPedidoMin: 5,
  paradaLargaMin: 5,
};

export const adminActual = { nombre: "Héctor Parada", rol: "Secretario general" };
