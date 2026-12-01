// IT budget (user, 2026-12-01, from the mockup): what lines (plan price),
// licenses and services cost every month today, the same projected to next
// year with an adjustment %, plus replacing the equipment that reaches the
// end of its useful life by the end of next year. Grouped by department,
// company or person. Pure: the tab feeds it what it loaded and the rate and
// adjustment the user is trying out.

import type { Frecuencia, Moneda } from "./costos";
import type { EstadoActivo } from "./tipos";

export type ModoGrupo = "departamento" | "empresa" | "persona";

export const GRUPO_COMPARTIDO = "Compartido / ubicación";
export const GRUPO_SIN_ASIGNAR = "Sin asignar";
export const GRUPO_GENERAL = "General";
export const GRUPO_SIN_DEPARTAMENTO = "Sin departamento";
export const GRUPO_SIN_EMPRESA = "Sin empresa";

/** Who a cost belongs to, which decides its group in each mode. */
export type Titular =
  | { tipo: "persona"; nombre: string; departamento: string | null; empresa: string | null }
  /** A seat, a place or a device nobody holds personally. */
  | { tipo: "compartido"; empresa: string | null }
  /** A service: it belongs to a department (or the whole company). */
  | { tipo: "servicio"; departamento: string | null; empresa: string | null }
  /** Paid for but not given to anyone (spare license seats, SIMs in stock, equipment in the warehouse). */
  | { tipo: "sin_asignar"; empresa: string | null };

export interface LineaPresupuesto {
  estado: "activa" | "disponible" | "suspendida" | "cancelada";
  /** The plan's monthly price; null = no plan. */
  precio: number | null;
  moneda: Moneda;
  titular: Titular;
}

export interface LicenciaPresupuesto {
  costo: number;
  costoBase: "por_puesto" | "total";
  puestos: number | null;
  moneda: Moneda;
  frecuencia: Frecuencia;
  activa: boolean;
  empresa: string | null;
  /** One per seat in use (estado activa or por_liberar: still paid until released). */
  asignaciones: Titular[];
}

export interface ServicioPresupuesto {
  costo: number;
  moneda: Moneda;
  frecuencia: Frecuencia;
  activo: boolean;
  departamento: string | null;
  empresa: string | null;
}

export interface ActivoPresupuesto {
  costo: number | null;
  /** YYYY-MM-DD */
  fechaCompra: string | null;
  vidaUtilMeses: number | null;
  estado: EstadoActivo;
  titular: Titular;
}

export interface EntradaPresupuesto {
  lineas: LineaPresupuesto[];
  licencias: LicenciaPresupuesto[];
  servicios: ServicioPresupuesto[];
  activos: ActivoPresupuesto[];
  tasaUsd: number;
  /** % added to the recurring cost for next year (5 = +5 %). */
  ajustePct: number;
  /** The current year; the budget is for the next one. */
  anio: number;
}

export interface FilaPresupuesto {
  grupo: string;
  lineasMes: number;
  licenciasMes: number;
  serviciosMes: number;
  totalMes: number;
  anualActual: number;
  recurrenteProximo: number;
  reposicion: number;
  nReposicion: number;
  presupuesto: number;
}

export interface Presupuesto {
  /** The year being budgeted (anio + 1). */
  anioPresupuesto: number;
  filas: FilaPresupuesto[];
  total: FilaPresupuesto;
}

/** Lines that are cancelled no longer bill; a spare or suspended SIM still carries its plan until it's cancelled. */
const LINEA_SIN_COSTO = new Set<LineaPresupuesto["estado"]>(["cancelada"]);
/** Equipment that won't be replaced: it's gone, being sold or retired. */
const ACTIVO_SIN_REPOSICION = new Set<EstadoActivo>(["archivado", "robado", "danado", "vendido", "publicado"]);
/** Same default as the book value: three years is what TI uses for most equipment. */
const VIDA_UTIL_DEFECTO = 36;

export function grupoDe(t: Titular, modo: ModoGrupo): string {
  if (modo === "empresa") return t.empresa || GRUPO_SIN_EMPRESA;
  if (t.tipo === "sin_asignar") return GRUPO_SIN_ASIGNAR;
  if (t.tipo === "compartido") return GRUPO_COMPARTIDO;
  if (t.tipo === "servicio") return modo === "departamento" ? t.departamento || GRUPO_GENERAL : GRUPO_COMPARTIDO;
  return modo === "departamento" ? t.departamento || GRUPO_SIN_DEPARTAMENTO : t.nombre;
}

/** Unrounded RD$ per month, so rounding happens once per cell instead of per item. */
function pesosMes(monto: number, moneda: Moneda, frecuencia: Frecuencia, tasaUsd: number): number {
  const pesos = moneda === "USD" ? monto * tasaUsd : monto;
  if (frecuencia === "anual") return pesos / 12;
  if (frecuencia === "unico") return 0;
  return pesos;
}

/**
 * Splits a license's charge per period over who uses it: per seat, each
 * assigned seat costs one seat and the seats bought but not given go to
 * "Sin asignar" (if more are assigned than bought, the bought ones are shared
 * evenly); a total amount is shared evenly by the assigned seats. Nothing
 * assigned → all of it is "Sin asignar".
 */
export function repartoLicencia(l: Pick<LicenciaPresupuesto, "costo" | "costoBase" | "puestos">, asignadas: number): { porPuesto: number; sinAsignar: number } {
  const total = l.costoBase === "total" ? l.costo : l.costo * (l.puestos ?? asignadas);
  if (asignadas === 0) return { porPuesto: 0, sinAsignar: total };
  const porPuesto = l.costoBase === "por_puesto" ? Math.min(l.costo, total / asignadas) : total / asignadas;
  return { porPuesto, sinAsignar: Math.max(0, total - porPuesto * asignadas) };
}

/** Whether purchase date + useful life falls on or before Dec 31 of `anioLimite` (already past counts too). */
export function cumpleVidaUtil(fechaCompra: string, vidaUtilMeses: number | null, anioLimite: number): boolean {
  const [y, m] = fechaCompra.slice(0, 10).split("-").map(Number);
  const mesFin = y * 12 + (m - 1) + (vidaUtilMeses || VIDA_UTIL_DEFECTO);
  return mesFin <= anioLimite * 12 + 11;
}

interface Acumulado {
  lineas: number;
  licencias: number;
  servicios: number;
  reposicion: number;
  nReposicion: number;
}

export function calcularPresupuesto(e: EntradaPresupuesto, modo: ModoGrupo): Presupuesto {
  const anioPresupuesto = e.anio + 1;
  const grupos = new Map<string, Acumulado>();
  const sumar = (t: Titular, campo: keyof Acumulado, monto: number) => {
    const g = grupoDe(t, modo);
    const a = grupos.get(g) ?? { lineas: 0, licencias: 0, servicios: 0, reposicion: 0, nReposicion: 0 };
    a[campo] += monto;
    grupos.set(g, a);
  };

  for (const l of e.lineas) {
    if (LINEA_SIN_COSTO.has(l.estado) || l.precio === null) continue;
    sumar(l.titular, "lineas", pesosMes(l.precio, l.moneda, "mensual", e.tasaUsd));
  }

  for (const l of e.licencias) {
    if (!l.activa) continue;
    const { porPuesto, sinAsignar } = repartoLicencia(l, l.asignaciones.length);
    for (const t of l.asignaciones) sumar(t, "licencias", pesosMes(porPuesto, l.moneda, l.frecuencia, e.tasaUsd));
    if (sinAsignar > 0) sumar({ tipo: "sin_asignar", empresa: l.empresa }, "licencias", pesosMes(sinAsignar, l.moneda, l.frecuencia, e.tasaUsd));
  }

  for (const s of e.servicios) {
    if (!s.activo) continue;
    sumar({ tipo: "servicio", departamento: s.departamento, empresa: s.empresa }, "servicios", pesosMes(s.costo, s.moneda, s.frecuencia, e.tasaUsd));
  }

  for (const a of e.activos) {
    if (ACTIVO_SIN_REPOSICION.has(a.estado) || a.costo === null || !a.fechaCompra) continue;
    if (!cumpleVidaUtil(a.fechaCompra, a.vidaUtilMeses, anioPresupuesto)) continue;
    sumar(a.titular, "reposicion", a.costo);
    sumar(a.titular, "nReposicion", 1);
  }

  const factor = 1 + e.ajustePct / 100;
  const filas: FilaPresupuesto[] = [];
  for (const [grupo, a] of grupos) {
    const lineasMes = Math.round(a.lineas);
    const licenciasMes = Math.round(a.licencias);
    const serviciosMes = Math.round(a.servicios);
    const totalMes = lineasMes + licenciasMes + serviciosMes;
    // From the unrounded month, so a RD$ 1,000 / year item stays RD$ 1,000 a year (not 83 × 12).
    const anual = (a.lineas + a.licencias + a.servicios) * 12;
    const anualActual = Math.round(anual);
    const recurrenteProximo = Math.round(anual * factor);
    const reposicion = Math.round(a.reposicion);
    // A free license or a zero-priced plan shouldn't add an empty row.
    if (anualActual === 0 && a.nReposicion === 0) continue;
    filas.push({
      grupo,
      lineasMes,
      licenciasMes,
      serviciosMes,
      totalMes,
      anualActual,
      recurrenteProximo,
      reposicion,
      nReposicion: a.nReposicion,
      presupuesto: recurrenteProximo + reposicion,
    });
  }
  filas.sort((x, y) => y.presupuesto - x.presupuesto || x.grupo.localeCompare(y.grupo, "es"));

  // The total adds the rounded cells so the table and the CSV add up exactly.
  const total: FilaPresupuesto = {
    grupo: "Total",
    lineasMes: 0,
    licenciasMes: 0,
    serviciosMes: 0,
    totalMes: 0,
    anualActual: 0,
    recurrenteProximo: 0,
    reposicion: 0,
    nReposicion: 0,
    presupuesto: 0,
  };
  for (const f of filas) {
    for (const k of Object.keys(total) as (keyof FilaPresupuesto)[]) {
      if (k !== "grupo") total[k] += f[k];
    }
  }
  return { anioPresupuesto, filas, total };
}

/** Header and rows of the budget CSV (plain numbers, so a spreadsheet can add them). */
export function filasCsvPresupuesto(p: Presupuesto): (string | number)[][] {
  const y = p.anioPresupuesto;
  return [
    ["Grupo", "Lineas_mes", "Licencias_mes", "Servicios_mes", "Total_mes", "Anual_actual", `Recurrente_${y}`, `Reposicion_${y}`, `Presupuesto_${y}`],
    ...[...p.filas, p.total].map((f) => [
      f.grupo,
      f.lineasMes,
      f.licenciasMes,
      f.serviciosMes,
      f.totalMes,
      f.anualActual,
      f.recurrenteProximo,
      f.reposicion,
      f.presupuesto,
    ]),
  ];
}

// ── From the loaded rows to the budget's input ───────────────────────────

export interface PersonaRef {
  nombre: string;
  departamento: string | null;
  empresa: string | null;
}

/** A person when known; otherwise a seat/place (with `puesto`) or nothing assigned. */
export function titularDe(
  ref: { contactoId: string | null; puesto?: string | null; empresa: string | null },
  personas: Map<string, PersonaRef>,
): Titular {
  const p = ref.contactoId ? personas.get(ref.contactoId) : undefined;
  if (p) return { tipo: "persona", nombre: p.nombre, departamento: p.departamento, empresa: p.empresa || ref.empresa };
  // A holder id we can't find (e.g. contact deleted) still means it's in use, not spare.
  if (ref.contactoId || ref.puesto) return { tipo: "compartido", empresa: ref.empresa };
  return { tipo: "sin_asignar", empresa: ref.empresa };
}
