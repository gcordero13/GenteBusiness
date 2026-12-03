// Accesorios y Consumibles (user, 2026-12-01): small items TI keeps by
// QUANTITY instead of one record per unit — mice, keyboards, headsets, docks
// (handed to people and returned) and toner, ink, thermal paper, labels
// (used up). Each has a minimum so TI knows what to buy before running out.
// Pure: the server actions and the UI share these rules.

import { aPesos, type Moneda } from "./costos";
import type { ColorSuministro } from "./impresoras";
import type { ImpresoraConSuministros } from "./tonerModelo";
import type { PermisosInventario } from "./tipos";

export type TipoStock = "accesorio" | "consumible";
export type NivelStock = "ok" | "bajo" | "agotado";
export type TipoMovimiento = "entrada" | "salida" | "ajuste" | "asignacion" | "devolucion";

export interface ItemStock {
  id: string;
  tipo: TipoStock;
  nombre: string;
  categoria: string | null;
  modelo: string | null;
  /** What a consumable fits, e.g. "HP LaserJet M404". */
  compatibleCon: string | null;
  unidad: string;
  /** Accessories: units owned (assigned ones included). Consumables: units on hand. */
  total: number;
  minimo: number;
  costoUnitario: number | null;
  moneda: Moneda;
  ubicacionId: string | null;
  proveedor: string | null;
  notas: string | null;
  activo: boolean;
  /** Consumables: printer model keys it fits, its color and type (Impresoras, migration 20261203120000). */
  modelosImpresora?: string[];
  colorToner?: ColorSuministro | null;
  tipoSuministro?: "toner" | "tinta" | "tambor" | null;
}

/** Units of an accessory currently held by a person (not returned yet). */
export interface AsignacionStock {
  id: string;
  itemId: string;
  contactoId: string;
  persona: string;
  cantidad: number;
  entregadoAt: string;
  notas: string | null;
}

export interface MovimientoStock {
  id: string;
  itemId: string;
  tipo: TipoMovimiento;
  /** Signed effect on what's available: +entrada/+devolución, −salida/−asignación, ajuste = new − old. */
  cantidad: number;
  detalle: string | null;
  contactoId: string | null;
  persona: string | null;
  /** Who registered it (app user's name). */
  quien: string | null;
  createdAt: string;
  /** A toner exit recorded with no units on hand: the total stayed at 0 (Impresoras, 2026-12-03). */
  sinExistencia?: boolean;
}

/** A printer supply that uses a consumable (its toner), for the Consumibles tab. */
export interface UsoImpresora {
  itemId: string;
  activoId: string;
  impresora: string;
  suministro: string;
  /** The supply's index on the printer (to unlink it). */
  indice?: number;
  color?: ColorSuministro | null;
  porcentaje?: number | null;
  /** false = the printer is no longer monitored. */
  activa?: boolean;
}

export interface DatosStock {
  permisos: PermisosInventario;
  items: ItemStock[];
  asignaciones: AsignacionStock[];
  movimientos: MovimientoStock[];
  ubicaciones: { id: string; nombre: string }[];
  tasaUsd: number;
  /** Consumables: the printers whose supplies are linked to each item. */
  usos?: UsoImpresora[];
  /** Consumables: the monitored printers with their cartridges, to resolve which consumable each uses by model. */
  impresoras?: ImpresoraConSuministros[];
}

/** An accessory held by a person, for the Personas drawer. */
export interface AccesorioDePersona {
  id: string;
  nombre: string;
  modelo: string | null;
  cantidad: number;
  entregadoAt: string;
}

export const TIPOS_STOCK: Record<TipoStock, { singular: string; plural: string; nuevo: string; bajo: string }> = {
  accesorio: { singular: "Accesorio", plural: "Accesorios", nuevo: "Nuevo accesorio", bajo: "Reponer pronto" },
  consumible: { singular: "Consumible", plural: "Consumibles", nuevo: "Nuevo consumible", bajo: "Bajo mínimo" },
};

export const MOVIMIENTOS: Record<TipoMovimiento, string> = {
  entrada: "Entrada",
  salida: "Salida",
  ajuste: "Ajuste",
  asignacion: "Asignación",
  devolucion: "Devolución",
};

/** What can still be handed out: accessories discount the units people hold. */
export function disponiblesDe(item: Pick<ItemStock, "tipo" | "total">, asignados: number): number {
  return item.tipo === "accesorio" ? Math.max(0, item.total - asignados) : Math.max(0, item.total);
}

export interface EstadoStock {
  disponibles: number;
  nivel: NivelStock;
  label: string;
  tono: "ok" | "warn" | "bad";
}

/**
 * The Stock badge of the approved mockup. At or below the minimum an
 * accessory is "Reponer pronto" (amber: people still have theirs) and a
 * consumable "Bajo mínimo" (red: printing stops when it runs out). Zero is
 * "Agotado" for both.
 */
export function estadoStock(item: Pick<ItemStock, "tipo" | "total" | "minimo">, asignados = 0): EstadoStock {
  const disponibles = disponiblesDe(item, asignados);
  if (disponibles <= 0) return { disponibles, nivel: "agotado", label: "Agotado", tono: "bad" };
  if (disponibles <= item.minimo) {
    return { disponibles, nivel: "bajo", label: TIPOS_STOCK[item.tipo].bajo, tono: item.tipo === "accesorio" ? "warn" : "bad" };
  }
  return { disponibles, nivel: "ok", label: "Suficiente", tono: "ok" };
}

/** Units to buy so it lasts a while: up to twice the minimum; nothing while it's fine. */
export function reposicionSugerida(item: Pick<ItemStock, "tipo" | "total" | "minimo">, asignados = 0): number {
  const e = estadoStock(item, asignados);
  if (e.nivel === "ok") return 0;
  return Math.max(0, item.minimo * 2 - e.disponibles);
}

/** RD$ of the suggested restock (USD at the configured rate); 0 without a unit cost. */
export function costoReposicion(item: Pick<ItemStock, "tipo" | "total" | "minimo" | "costoUnitario" | "moneda">, asignados: number, tasaUsd: number): number {
  if (item.costoUnitario === null) return 0;
  return aPesos(reposicionSugerida(item, asignados) * item.costoUnitario, item.moneda, tasaUsd);
}

/** Units held by people, per accessory. */
export function asignadosPorItem(asignaciones: Pick<AsignacionStock, "itemId" | "cantidad">[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of asignaciones) m.set(a.itemId, (m.get(a.itemId) ?? 0) + a.cantidad);
  return m;
}

export interface ResumenStock {
  articulos: number;
  disponibles: number;
  /** Items at or below the minimum (empty ones included). */
  bajos: number;
  costoReposicion: number;
  /** Low items without a unit cost, so the RD$ estimate falls short. */
  sinCosto: number;
}

/** The KPIs of the tab; inactive items don't count. */
export function resumenStock(items: ItemStock[], asignados: Map<string, number>, tasaUsd: number): ResumenStock {
  const r: ResumenStock = { articulos: 0, disponibles: 0, bajos: 0, costoReposicion: 0, sinCosto: 0 };
  for (const i of items) {
    if (!i.activo) continue;
    const n = asignados.get(i.id) ?? 0;
    const e = estadoStock(i, n);
    r.articulos += 1;
    r.disponibles += e.disponibles;
    if (e.nivel === "ok") continue;
    r.bajos += 1;
    r.costoReposicion += costoReposicion(i, n, tasaUsd);
    if (i.costoUnitario === null && reposicionSugerida(i, n) > 0) r.sinCosto += 1;
  }
  return r;
}
