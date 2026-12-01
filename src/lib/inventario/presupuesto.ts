// IT budget (user, 2026-12-01): "el presupuesto se separa por el opex y el
// capex … el capex se manejará en base a los equipos que se tienen que
// comprar en el próximo año".
//
// * OPEX: what lines (plan price), licenses and services cost every month
//   today, the same over a year, and next year's with an adjustment %.
// * CAPEX of next year: replacing the equipment that reaches the end of its
//   useful life by Dec 31 of that year (TI may adjust each one's cost or
//   leave it out) plus the purchases TI plans on top of that.
// * The year's budget = OPEX of next year + CAPEX.
// Grouped by department, company or person. Pure: the tab feeds it what it
// loaded and the rate and adjustment the user is trying out.

import type { Frecuencia, Moneda } from "./costos";
import type { EstadoActivo } from "./tipos";

export type ModoGrupo = "departamento" | "empresa" | "persona";

export const GRUPO_COMPARTIDO = "Compartido / ubicación";
export const GRUPO_SIN_ASIGNAR = "Sin asignar";
export const GRUPO_GENERAL = "General";
export const GRUPO_SIN_DEPARTAMENTO = "Sin departamento";
export const GRUPO_SIN_EMPRESA = "Sin empresa";
/** Planned purchases aren't anyone's yet, so "por persona" puts them together. */
export const GRUPO_PLANIFICADAS = "Compras planificadas";

export const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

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
  id: string;
  etiqueta: string;
  nombre: string;
  categoria: string | null;
  modelo: string | null;
  costo: number | null;
  /** YYYY-MM-DD */
  fechaCompra: string | null;
  vidaUtilMeses: number | null;
  estado: EstadoActivo;
  titular: Titular;
}

/** TI's adjustment of one replacement in the year's budget (an inv_capex_items row with origen reposicion). */
export interface AjusteReposicion {
  activoId: string;
  incluir: boolean;
  /** null = the computed cost (the asset's purchase cost). */
  costoUnitario: number | null;
  moneda: Moneda;
  notas: string | null;
}

/** A purchase TI plans on top of the replacements (origen planificada). */
export interface CompraPlanificada {
  id: string;
  descripcion: string;
  categoria: string | null;
  modelo: string | null;
  cantidad: number;
  costoUnitario: number;
  moneda: Moneda;
  departamento: string | null;
  empresa: string | null;
  /** 1-12; null = not decided yet, counted in January (the money has to be there from the start). */
  mes: number | null;
  incluir: boolean;
  notas: string | null;
}

export interface EntradaOpex {
  lineas: LineaPresupuesto[];
  licencias: LicenciaPresupuesto[];
  servicios: ServicioPresupuesto[];
  tasaUsd: number;
  /** % added to the recurring cost for next year (5 = +5 %). */
  ajustePct: number;
  /** The current year; the budget is for the next one. */
  anio: number;
}

export interface EntradaCapex {
  activos: ActivoPresupuesto[];
  ajustesReposicion: AjusteReposicion[];
  planificadas: CompraPlanificada[];
  tasaUsd: number;
  /** The current year; the CAPEX is for the next one. */
  anio: number;
}

export type EntradaPresupuesto = EntradaOpex & EntradaCapex;

export interface FilaOpex {
  grupo: string;
  lineasMes: number;
  licenciasMes: number;
  serviciosMes: number;
  totalMes: number;
  anualActual: number;
  /** Next year's recurring spending: the annual × (1 + adjustment). */
  opexProximo: number;
}

export interface Opex {
  /** The year being budgeted (anio + 1). */
  anioPresupuesto: number;
  filas: FilaOpex[];
  total: FilaOpex;
}

export interface ItemCapex {
  /** Unique across both origins: "r:<activoId>" or "p:<itemId>". */
  clave: string;
  origen: "reposicion" | "planificada";
  /** The asset (reposición) or the planned item's id. */
  id: string;
  grupo: string;
  descripcion: string;
  etiqueta: string | null;
  categoria: string | null;
  modelo: string | null;
  /** YYYY-MM when the asset's useful life ends (replacements only). */
  finVidaUtil: string | null;
  /** 1-12: when the money is expected to go out. */
  mes: number;
  cantidad: number;
  /** RD$ per unit (cents kept). */
  costoUnitario: number;
  /** RD$ of the item, rounded to the peso. */
  total: number;
  /** Excluded items are still listed (so they can be put back) but don't add up. */
  incluir: boolean;
  /** A replacement whose cost TI typed instead of the purchase cost. */
  costoAjustado: boolean;
  /** What the asset cost when bought (replacements only). */
  costoCompra: number | null;
  notas: string | null;
}

export interface FilaCapex {
  grupo: string;
  reposicion: number;
  nReposicion: number;
  planificadas: number;
  /** Units of the planned purchases (cantidad added up). */
  nPlanificadas: number;
  unidades: number;
  total: number;
}

export interface Capex {
  anioPresupuesto: number;
  /** Every replacement and planned purchase, included or not. */
  items: ItemCapex[];
  /** Only what's included. */
  filas: FilaCapex[];
  total: FilaCapex;
  /** RD$ per month of the year, January first (12 values). */
  porMes: number[];
}

export interface Presupuesto {
  anioPresupuesto: number;
  opex: Opex;
  capex: Capex;
  /** OPEX of the year + CAPEX. */
  total: number;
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

const aPesos = (monto: number, moneda: Moneda, tasaUsd: number) => (moneda === "USD" ? monto * tasaUsd : monto);

/** Unrounded RD$ per month, so rounding happens once per cell instead of per item. */
function pesosMes(monto: number, moneda: Moneda, frecuencia: Frecuencia, tasaUsd: number): number {
  const pesos = aPesos(monto, moneda, tasaUsd);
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

/** Year and month (1-12) in which purchase date + useful life falls. */
export function finVidaUtil(fechaCompra: string, vidaUtilMeses: number | null): { anio: number; mes: number } {
  const [y, m] = fechaCompra.slice(0, 10).split("-").map(Number);
  const indice = y * 12 + (m - 1) + (vidaUtilMeses || VIDA_UTIL_DEFECTO);
  return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
}

/** Whether purchase date + useful life falls on or before Dec 31 of `anioLimite` (already past counts too). */
export function cumpleVidaUtil(fechaCompra: string, vidaUtilMeses: number | null, anioLimite: number): boolean {
  return finVidaUtil(fechaCompra, vidaUtilMeses).anio <= anioLimite;
}

// ── OPEX ──────────────────────────────────────────────────────────────────

interface AcumuladoOpex {
  lineas: number;
  licencias: number;
  servicios: number;
}

export function calcularOpex(e: EntradaOpex, modo: ModoGrupo): Opex {
  const grupos = new Map<string, AcumuladoOpex>();
  const sumar = (t: Titular, campo: keyof AcumuladoOpex, monto: number) => {
    const g = grupoDe(t, modo);
    const a = grupos.get(g) ?? { lineas: 0, licencias: 0, servicios: 0 };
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

  const factor = 1 + e.ajustePct / 100;
  const filas: FilaOpex[] = [];
  for (const [grupo, a] of grupos) {
    const lineasMes = Math.round(a.lineas);
    const licenciasMes = Math.round(a.licencias);
    const serviciosMes = Math.round(a.servicios);
    // From the unrounded month, so a RD$ 1,000 / year item stays RD$ 1,000 a year (not 83 × 12).
    const anual = (a.lineas + a.licencias + a.servicios) * 12;
    const anualActual = Math.round(anual);
    // A free license or a zero-priced plan shouldn't add an empty row.
    if (anualActual === 0) continue;
    filas.push({
      grupo,
      lineasMes,
      licenciasMes,
      serviciosMes,
      totalMes: lineasMes + licenciasMes + serviciosMes,
      anualActual,
      opexProximo: Math.round(anual * factor),
    });
  }
  filas.sort((x, y) => y.opexProximo - x.opexProximo || x.grupo.localeCompare(y.grupo, "es"));

  // The total adds the rounded cells so the table and the CSV add up exactly.
  const total: FilaOpex = { grupo: "Total", lineasMes: 0, licenciasMes: 0, serviciosMes: 0, totalMes: 0, anualActual: 0, opexProximo: 0 };
  for (const f of filas) {
    for (const k of Object.keys(total) as (keyof FilaOpex)[]) {
      if (k !== "grupo") total[k] += f[k];
    }
  }
  return { anioPresupuesto: e.anio + 1, filas, total };
}

// ── CAPEX ─────────────────────────────────────────────────────────────────

const mes2 = (m: number) => String(m).padStart(2, "0");

function grupoPlanificada(p: CompraPlanificada, modo: ModoGrupo): string {
  if (modo === "persona") return GRUPO_PLANIFICADAS;
  // A purchase for no department in particular is for the whole company (or group).
  return (modo === "departamento" ? p.departamento : p.empresa) || GRUPO_GENERAL;
}

export function calcularCapex(e: EntradaCapex, modo: ModoGrupo): Capex {
  const anioPresupuesto = e.anio + 1;
  const ajuste = new Map(e.ajustesReposicion.map((a) => [a.activoId, a]));
  const reposiciones: ItemCapex[] = [];
  const planificadas: ItemCapex[] = [];

  for (const a of e.activos) {
    if (ACTIVO_SIN_REPOSICION.has(a.estado) || !a.fechaCompra) continue;
    const fin = finVidaUtil(a.fechaCompra, a.vidaUtilMeses);
    if (fin.anio > anioPresupuesto) continue;
    const aj = ajuste.get(a.id);
    const costoAjustado = aj?.costoUnitario != null;
    // Without a recorded cost it still has to be replaced: it's listed at 0
    // so TI sees it and types an estimate (or leaves it out).
    const unitario = costoAjustado ? aPesos(aj.costoUnitario as number, aj.moneda, e.tasaUsd) : (a.costo ?? 0);
    reposiciones.push({
      clave: `r:${a.id}`,
      origen: "reposicion",
      id: a.id,
      grupo: grupoDe(a.titular, modo),
      descripcion: a.nombre,
      etiqueta: a.etiqueta,
      categoria: a.categoria,
      modelo: a.modelo,
      finVidaUtil: `${fin.anio}-${mes2(fin.mes)}`,
      // Already past its life: it's overdue, so it's budgeted from January.
      mes: fin.anio === anioPresupuesto ? fin.mes : 1,
      cantidad: 1,
      costoUnitario: Math.round(unitario * 100) / 100,
      total: Math.round(unitario),
      incluir: aj ? aj.incluir : true,
      costoAjustado,
      costoCompra: a.costo,
      notas: aj?.notas ?? null,
    });
  }

  for (const p of e.planificadas) {
    const unitario = aPesos(p.costoUnitario, p.moneda, e.tasaUsd);
    planificadas.push({
      clave: `p:${p.id}`,
      origen: "planificada",
      id: p.id,
      grupo: grupoPlanificada(p, modo),
      descripcion: p.descripcion,
      etiqueta: null,
      categoria: p.categoria,
      modelo: p.modelo,
      finVidaUtil: null,
      mes: p.mes && p.mes >= 1 && p.mes <= 12 ? p.mes : 1,
      cantidad: p.cantidad,
      costoUnitario: Math.round(unitario * 100) / 100,
      total: Math.round(unitario * p.cantidad),
      incluir: p.incluir,
      costoAjustado: false,
      costoCompra: null,
      notas: p.notas,
    });
  }

  reposiciones.sort((x, y) => x.mes - y.mes || x.grupo.localeCompare(y.grupo, "es") || (x.etiqueta ?? "").localeCompare(y.etiqueta ?? "", "es"));
  planificadas.sort((x, y) => x.mes - y.mes || x.descripcion.localeCompare(y.descripcion, "es"));
  const items = [...reposiciones, ...planificadas];

  const grupos = new Map<string, FilaCapex>();
  const porMes = Array.from({ length: 12 }, () => 0);
  for (const it of items) {
    if (!it.incluir) continue;
    const f = grupos.get(it.grupo) ?? { grupo: it.grupo, reposicion: 0, nReposicion: 0, planificadas: 0, nPlanificadas: 0, unidades: 0, total: 0 };
    if (it.origen === "reposicion") {
      f.reposicion += it.total;
      f.nReposicion += it.cantidad;
    } else {
      f.planificadas += it.total;
      f.nPlanificadas += it.cantidad;
    }
    f.unidades += it.cantidad;
    f.total += it.total;
    grupos.set(it.grupo, f);
    porMes[it.mes - 1] += it.total;
  }
  const filas = [...grupos.values()].sort((x, y) => y.total - x.total || x.grupo.localeCompare(y.grupo, "es"));

  const total: FilaCapex = { grupo: "Total", reposicion: 0, nReposicion: 0, planificadas: 0, nPlanificadas: 0, unidades: 0, total: 0 };
  for (const f of filas) {
    for (const k of Object.keys(total) as (keyof FilaCapex)[]) {
      if (k !== "grupo") total[k] += f[k];
    }
  }
  return { anioPresupuesto, items, filas, total, porMes };
}

export function calcularPresupuesto(e: EntradaPresupuesto, modo: ModoGrupo): Presupuesto {
  const opex = calcularOpex(e, modo);
  const capex = calcularCapex(e, modo);
  return { anioPresupuesto: opex.anioPresupuesto, opex, capex, total: opex.total.opexProximo + capex.total.total };
}

// ── CSV ───────────────────────────────────────────────────────────────────

/** Header and rows of the OPEX CSV (plain numbers, so a spreadsheet can add them). */
export function filasCsvOpex(o: Opex): (string | number)[][] {
  return [
    ["Grupo", "Lineas_mes", "Licencias_mes", "Servicios_mes", "Total_mes", "Anual_actual", `OPEX_${o.anioPresupuesto}`],
    ...[...o.filas, o.total].map((f) => [f.grupo, f.lineasMes, f.licenciasMes, f.serviciosMes, f.totalMes, f.anualActual, f.opexProximo]),
  ];
}

/** One row per item that counts (excluded ones are left out), then the total. */
export function filasCsvCapex(c: Capex): (string | number)[][] {
  return [
    ["Grupo", "Origen", "Descripcion", "Etiqueta", "Categoria", "Cantidad", "Costo_unitario_RD", "Total_RD", "Mes"],
    ...c.items
      .filter((it) => it.incluir)
      .map((it) => [
        it.grupo,
        it.origen === "reposicion" ? "Reposición" : "Planificada",
        it.descripcion,
        it.etiqueta ?? "",
        it.categoria ?? "",
        it.cantidad,
        it.costoUnitario,
        it.total,
        it.mes,
      ]),
    ["Total", "", "", "", "", c.total.unidades, "", c.total.total, ""],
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
