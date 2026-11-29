// Pure rules of the Servicios Generales agenda and the vehicle file
// (redesign approved by the user, 2026-11-29). No Supabase here.
import {
  VEHICLE_SERVICE_TYPE_LABELS,
  formatMileage,
  type OdometerUnit,
  type VehicleServiceType,
} from "./categories";
import type { FrequencyUnit } from "./recurrence";

const DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIA_MS = 24 * 60 * 60 * 1000;

/** The fields of a maintenance record these rules read. */
export interface RegistroAgenda {
  id: string;
  category: string;
  scheduledDate: string;
  scheduledTime: string | null;
  status: "programado" | "completado" | "vencido" | "cancelado";
  assetId: string | null;
  vehicleServiceType: VehicleServiceType | null;
  mileageAtService: number | null;
  nextDueMileage: number | null;
  nextDueDate: string | null;
  cost: number | null;
  serviceDate: string | null;
}

export interface VehiculoAgenda {
  id: string;
  currentMileage: number | null;
  odometerUnit: OdometerUnit;
}

function utc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function sumarDias(iso: string, dias: number): string {
  return new Date(utc(iso) + dias * DIA_MS).toISOString().slice(0, 10);
}

export function diasEntre(desdeIso: string, hastaIso: string): number {
  return Math.round((utc(hastaIso) - utc(desdeIso)) / DIA_MS);
}

/** "Lun 1 dic". */
export function fechaCorta(iso: string): string {
  const d = new Date(utc(iso));
  return `${DIAS_CORTOS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES_CORTOS[d.getUTCMonth()]}`;
}

/** "15 mar 2027". */
export function fechaConAnio(iso: string): string {
  const d = new Date(utc(iso));
  return `${d.getUTCDate()} ${MESES_CORTOS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "9:00 a. m." from "09:00:00". */
export function horaCorta(hhmm: string | null): string | null {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
}

const UNIDAD: Record<FrequencyUnit, [string, string]> = {
  dias: ["día", "días"],
  semanas: ["semana", "semanas"],
  meses: ["mes", "meses"],
};

/** "Cada mes", "Cada 3 meses", "Cada 5,000 km o 6 meses". */
export function frecuenciaTexto(
  plan: { interval: number; unit: FrequencyUnit; everyMileage: number | null } | null,
  unidad: OdometerUnit = "km",
): string {
  if (!plan) return "Una vez";
  const [uno, varios] = UNIDAD[plan.unit] ?? ["", ""];
  const tiempo = plan.interval === 1 ? uno : `${plan.interval} ${varios}`;
  if (plan.everyMileage) return `Cada ${formatMileage(plan.everyMileage, unidad)} o ${tiempo}`;
  return `Cada ${tiempo}`;
}

const abierto = (r: RegistroAgenda) => r.status === "programado" || r.status === "vencido";

function porFecha(a: RegistroAgenda, b: RegistroAgenda): number {
  return a.scheduledDate.localeCompare(b.scheduledDate) || (a.scheduledTime ?? "").localeCompare(b.scheduledTime ?? "");
}

/** Sunday that closes the week (Mon-Sun) holding `hoyIso`. */
function finDeSemana(hoyIso: string): string {
  const dia = new Date(utc(hoyIso)).getUTCDay();
  return sumarDias(hoyIso, (7 - dia) % 7);
}

export type ClaveGrupo = "vencidos" | "semana" | "proximas";

export interface GrupoAgenda<T extends RegistroAgenda> {
  clave: ClaveGrupo;
  titulo: string;
  filas: T[];
}

/**
 * What's to be done: overdue, the rest of this week, and the following
 * weeks up to `dias` days ahead. Only open jobs; empty groups left out.
 */
export function agruparAgenda<T extends RegistroAgenda>(records: T[], hoyIso: string, dias = 30): GrupoAgenda<T>[] {
  const domingo = finDeSemana(hoyIso);
  const limite = sumarDias(hoyIso, dias);
  const abiertos = records.filter(abierto).sort(porFecha);
  const grupos: GrupoAgenda<T>[] = [
    {
      clave: "vencidos",
      titulo: "Vencidos",
      filas: abiertos.filter((r) => r.status === "vencido" || r.scheduledDate < hoyIso),
    },
    {
      clave: "semana",
      titulo: "Esta semana",
      filas: abiertos.filter((r) => r.status !== "vencido" && r.scheduledDate >= hoyIso && r.scheduledDate <= domingo),
    },
    {
      clave: "proximas",
      titulo: "Próximas semanas",
      filas: abiertos.filter((r) => r.status !== "vencido" && r.scheduledDate > domingo && r.scheduledDate <= limite),
    },
  ];
  return grupos.filter((g) => g.filas.length > 0);
}

export interface ResumenAgenda {
  vencidos: number;
  semana: number;
  proximos30: number;
  gastoMes: number;
  completadosMes: number;
}

/** The four numbers on top: overdue, this week, next 30 days, spent this month. */
export function resumenAgenda(records: RegistroAgenda[], hoyIso: string): ResumenAgenda {
  const grupos = agruparAgenda(records, hoyIso);
  const n = (clave: ClaveGrupo) => grupos.find((g) => g.clave === clave)?.filas.length ?? 0;
  const mes = hoyIso.slice(0, 7);
  const delMes = records.filter((r) => r.status === "completado" && (r.serviceDate ?? r.scheduledDate).startsWith(mes));
  return {
    vencidos: n("vencidos"),
    semana: n("semana"),
    proximos30: n("semana") + n("proximas"),
    gastoMes: delMes.reduce((total, r) => total + (r.cost ?? 0), 0),
    completadosMes: delMes.length,
  };
}

/** "RD$ 48,500". */
export function pesos(monto: number): string {
  return `RD$ ${monto.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export interface PendienteVehiculo {
  tipo: VehicleServiceType;
  nombre: string;
  /** "Faltan 650 km", "En 13 días", "Pasado por 200 km", "Vencido hace 3 días". */
  falta: string;
  detalle: string;
  /** Close (≤ 1,000 km/mi or ≤ 30 days) or past due. */
  alerta: boolean;
  /** 0-100, how much of the interval has gone by. */
  avance: number;
  /** Lower = more urgent; used to sort. */
  urgencia: number;
}

const UMBRAL_DISTANCIA = 1000;
const UMBRAL_DIAS = 30;

function textoDias(dias: number): string {
  if (dias < 0) return dias === -1 ? "Vencido ayer" : `Vencido hace ${-dias} días`;
  if (dias === 0) return "Hoy";
  if (dias === 1) return "Mañana";
  if (dias <= 60) return `En ${dias} días`;
  return `En ${Math.round(dias / 30)} meses`;
}

/**
 * What each vehicle check (aceite, gomas, seguro...) needs next, from the
 * last time it was done - its next due mileage and/or date - or from an
 * open job when it was never done here. Most urgent first.
 */
export function pendientesVehiculo(
  vehiculo: VehiculoAgenda,
  records: RegistroAgenda[],
  hoyIso: string,
): PendienteVehiculo[] {
  const propios = records.filter((r) => r.assetId === vehiculo.id && r.vehicleServiceType);
  const tipos = Array.from(new Set(propios.map((r) => r.vehicleServiceType as VehicleServiceType)));
  const unidad = vehiculo.odometerUnit;
  const actual = vehiculo.currentMileage;
  const pendientes: PendienteVehiculo[] = [];

  for (const tipo of tipos) {
    const delTipo = propios.filter((r) => r.vehicleServiceType === tipo);
    const ultimo = delTipo
      .filter((r) => r.status === "completado")
      .sort((a, b) => (b.serviceDate ?? b.scheduledDate).localeCompare(a.serviceDate ?? a.scheduledDate))[0];
    const abiertoTipo = delTipo.filter(abierto).sort(porFecha)[0];

    const dueMileage = ultimo?.nextDueMileage ?? abiertoTipo?.nextDueMileage ?? null;
    const dueDate = ultimo?.nextDueDate ?? abiertoTipo?.scheduledDate ?? null;
    if (dueMileage == null && dueDate == null) continue;

    const restante = dueMileage != null && actual != null ? dueMileage - actual : null;
    const dias = dueDate ? diasEntre(hoyIso, dueDate) : null;

    let avance = 0;
    if (restante != null && ultimo?.mileageAtService != null && dueMileage! > ultimo.mileageAtService) {
      avance = ((actual! - ultimo.mileageAtService) / (dueMileage! - ultimo.mileageAtService)) * 100;
    } else if (dias != null && ultimo) {
      const desde = ultimo.serviceDate ?? ultimo.scheduledDate;
      const total = diasEntre(desde, dueDate!);
      avance = total > 0 ? ((total - dias) / total) * 100 : 100;
    } else if (dias != null) {
      avance = dias <= 0 ? 100 : Math.max(0, 100 - (dias / 90) * 100);
    }

    // Distance usually decides for wear items; the date for papers (seguro, marbete).
    const porDistancia = restante != null && (dias == null || restante / 50 < dias);
    const falta = porDistancia
      ? restante! < 0
        ? `Pasado por ${formatMileage(-restante!, unidad)}`
        : `Faltan ${formatMileage(restante!, unidad)}`
      : textoDias(dias!);

    const partes: string[] = [];
    if (dueMileage != null) partes.push(`toca a los ${formatMileage(dueMileage, unidad)}`);
    if (dueDate) partes.push(`${dueMileage != null ? "o el" : "vence el"} ${fechaConAnio(dueDate)}`);

    pendientes.push({
      tipo,
      nombre: VEHICLE_SERVICE_TYPE_LABELS[tipo],
      falta,
      detalle: partes.join(" ").replace(/^./, (c) => c.toUpperCase()),
      alerta: (restante != null && restante <= UMBRAL_DISTANCIA) || (dias != null && dias <= UMBRAL_DIAS),
      avance: Math.round(Math.min(100, Math.max(0, avance))),
      urgencia: Math.min(restante != null ? restante / 50 : Infinity, dias ?? Infinity),
    });
  }

  return pendientes.sort((a, b) => a.urgencia - b.urgencia);
}

/** Vehicles with something close or past due, each with its most urgent item. */
export function vehiculosConAtencion<V extends VehiculoAgenda>(
  vehiculos: V[],
  records: RegistroAgenda[],
  hoyIso: string,
): { vehiculo: V; pendiente: PendienteVehiculo }[] {
  return vehiculos
    .map((vehiculo) => ({ vehiculo, pendiente: pendientesVehiculo(vehiculo, records, hoyIso)[0] }))
    .filter((v): v is { vehiculo: V; pendiente: PendienteVehiculo } => Boolean(v.pendiente?.alerta))
    .sort((a, b) => a.pendiente.urgencia - b.pendiente.urgencia);
}
