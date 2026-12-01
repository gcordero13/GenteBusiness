// Licenses of the IT inventory (user, 2026-12-01): Office 365 and any other
// product, each with its fixed cost, and the seats assigned to people or
// devices. Types shared by the server actions and the tab, plus the pure
// math behind the KPIs (kept here so it can be tested without a database).
import { costoLicencia, mensual, mensualPesos, type Frecuencia, type Moneda } from "@/lib/inventario/costos";

export type FamiliaLicencia = "office365" | "otra";
export type TipoLicencia = "por_usuario" | "por_equipo" | "global";
export type CostoBase = "por_puesto" | "total";
export type EstadoAsignacion = "activa" | "por_liberar" | "liberada";

export const FAMILIAS: Record<FamiliaLicencia, string> = { office365: "Office 365", otra: "Otras" };
export const TIPOS_LICENCIA: Record<TipoLicencia, string> = { por_usuario: "Por usuario", por_equipo: "Por equipo", global: "Global" };
export const COSTOS_BASE: Record<CostoBase, string> = { por_puesto: "Por puesto", total: "Total" };

export interface Licencia {
  id: string;
  nombre: string;
  fabricante: string | null;
  familia: FamiliaLicencia;
  tipo: TipoLicencia;
  /** Seats bought; null = unlimited / not counted. */
  puestos: number | null;
  costo: number;
  costoBase: CostoBase;
  moneda: Moneda;
  frecuencia: Frecuencia;
  /** YYYY-MM-DD */
  renovacion: string | null;
  proveedor: string | null;
  companyId: string | null;
  empresa: string | null;
  notas: string | null;
  activa: boolean;
  asignadas: { activa: number; porLiberar: number; liberada: number };
}

export interface AsignacionLicencia {
  id: string;
  licenciaId: string;
  contactoId: string | null;
  persona: string | null;
  departamento: string | null;
  email: string | null;
  /** null when the seat is on a device only. */
  personaActiva: boolean | null;
  activoId: string | null;
  /** "GSB-01021 · Laptop Tesorería 01" */
  activo: string | null;
  cuenta: string | null;
  estado: EstadoAsignacion;
  asignadaAt: string;
  liberadaAt: string | null;
}

export interface DatosLicencias {
  licencias: Licencia[];
  asignaciones: AsignacionLicencia[];
  tasaUsd: number;
}

/** A seat of someone who left still costs until it's released, so it counts as in use. */
export const enUso = (l: Pick<Licencia, "asignadas">) => l.asignadas.activa + l.asignadas.porLiberar;

/** What the license costs per month, in RD$. */
export function mensualLicencia(l: Licencia, tasaUsd: number): number {
  return mensualPesos(costoLicencia(l, enUso(l)), l.moneda, l.frecuencia, tasaUsd);
}

export interface UsoPuestos {
  usados: number;
  total: number | null;
  /** 0–100 (capped); 0 without a seat count. */
  pct: number;
  tono: "ok" | "warn" | "bad";
  agotada: boolean;
}

/** Seats bar: red when full, amber above 85 %. */
export function usoPuestos(l: Licencia): UsoPuestos {
  const usados = enUso(l);
  if (l.puestos === null) return { usados, total: null, pct: 0, tono: "ok", agotada: false };
  const pct = l.puestos === 0 ? 100 : Math.min(100, Math.round((usados / l.puestos) * 100));
  const lleno = usados >= l.puestos;
  return { usados, total: l.puestos, pct, tono: lleno ? "bad" : pct > 85 ? "warn" : "ok", agotada: lleno };
}

export interface ResumenLicencias {
  productos: number;
  enUso: number;
  comprados: number;
  costoMensual: number;
  /** Monthly US$ of the licenses billed in dollars (shown next to the rate). */
  usdMensual: number;
  hayUsd: boolean;
  porLiberar: number;
  /** RD$ per month that releasing the "por liberar" seats would save. */
  ahorroMensual: number;
}

export function resumenLicencias(licencias: Licencia[], asignaciones: AsignacionLicencia[], tasaUsd: number): ResumenLicencias {
  const activas = licencias.filter((l) => l.activa);
  const porId = new Map(licencias.map((l) => [l.id, l]));
  const porLiberar = asignaciones.filter((a) => a.estado === "por_liberar");
  const usd = activas.filter((l) => l.moneda === "USD");
  return {
    productos: activas.length,
    enUso: activas.reduce((s, l) => s + enUso(l), 0),
    comprados: activas.reduce((s, l) => s + (l.puestos ?? 0), 0),
    costoMensual: activas.reduce((s, l) => s + mensualLicencia(l, tasaUsd), 0),
    usdMensual: Math.round(usd.reduce((s, l) => s + mensual(costoLicencia(l, enUso(l)), l.frecuencia), 0) * 100) / 100,
    hayUsd: usd.length > 0,
    porLiberar: porLiberar.length,
    // Only per-seat pricing gets cheaper by freeing a seat (then buying fewer
    // seats at renewal); a license paid as one total costs the same.
    ahorroMensual: porLiberar.reduce((s, a) => {
      const l = porId.get(a.licenciaId);
      return l && l.activa && l.costoBase === "por_puesto" ? s + mensualPesos(l.costo, l.moneda, l.frecuencia, tasaUsd) : s;
    }, 0),
  };
}
