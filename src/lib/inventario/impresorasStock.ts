import { sinAcentos } from "./lista";
import type { CambioToner, Impresora, Suministro, TipoSuministro, TonerStock, Zona } from "./impresoras";
import { encajaPorModelo, modeloImpresora, tonerParaSuministro } from "./tonerModelo";

// Impresoras + almacén (user, 2026-12-03): the toner of the warehouse linked
// to each printer supply, the cartridge change detected from two readings
// (LOW → FULL) that takes one unit out of the warehouse, and the zones view.
// Pure: the agent route, the server actions and the screen share it.

/** A supply at or under this % before... (user 2026-12-03: "menor a 70 % y sube a 100 %") */
export const CAMBIO_ANTES_MAX = 70;
/** ...and at or over this % now was replaced: a cartridge change. */
export const CAMBIO_DESPUES_MIN = 95;
/** A change of the same printer + supply within this many hours is the same one (a reading posted again). */
export const HORAS_VENTANA_CAMBIO = 6;
/** Only cartridges are replaced from the warehouse; waste boxes and others are not. */
export const TIPOS_CON_CAMBIO: TipoSuministro[] = ["toner", "tinta", "tambor"];

const NOMBRE_CAMBIO: Record<TipoSuministro, string> = { toner: "tóner", tinta: "tinta", tambor: "tambor", residuos: "residuos", otro: "suministro" };

/** The supply can be linked to a warehouse item (its changes take units out). */
export const suministroConStock = (s: Pick<Suministro, "tipo">): boolean => TIPOS_CON_CAMBIO.includes(s.tipo);

export interface CambioDetectado {
  indice: number;
  nombre: string;
  tipo: TipoSuministro;
  antes: number;
  despues: number;
}

/** LOW → FULL on a cartridge: ≤ 70 % before and ≥ 95 % now, both known. */
export function esCambioDeCartucho(antes: { porcentaje: number | null } | null | undefined, ahora: { tipo: TipoSuministro; porcentaje: number | null }): boolean {
  if (!TIPOS_CON_CAMBIO.includes(ahora.tipo)) return false;
  if (!antes || antes.porcentaje === null || antes.porcentaje === undefined || ahora.porcentaje === null || ahora.porcentaje === undefined) return false;
  return antes.porcentaje <= CAMBIO_ANTES_MAX && ahora.porcentaje >= CAMBIO_DESPUES_MIN;
}

/** The supplies of a new reading that were replaced since the previous one (matched by indice). */
export function detectarCambios(
  anteriores: Pick<Suministro, "indice" | "porcentaje">[],
  nuevos: Pick<Suministro, "indice" | "nombre" | "tipo" | "porcentaje">[],
): CambioDetectado[] {
  const antes = new Map(anteriores.map((s) => [s.indice, s]));
  const cambios: CambioDetectado[] = [];
  for (const s of nuevos) {
    const previo = antes.get(s.indice);
    if (!esCambioDeCartucho(previo, s)) continue;
    cambios.push({ indice: s.indice, nombre: s.nombre, tipo: s.tipo, antes: previo!.porcentaje as number, despues: s.porcentaje as number });
  }
  return cambios;
}

/** A change of the same supply already recorded within ±6 h of `momento` (so a re-posted reading adds nothing). */
export function cambioReciente(cambios: { indice: number; detectadoAt: string }[], indice: number, momento: string | number | Date): boolean {
  const t = typeof momento === "number" ? momento : momento instanceof Date ? momento.getTime() : Date.parse(momento);
  if (Number.isNaN(t)) return false;
  const ventana = HORAS_VENTANA_CAMBIO * 3_600_000;
  return cambios.some((c) => {
    if (c.indice !== indice) return false;
    const d = Date.parse(c.detectadoAt);
    return !Number.isNaN(d) && Math.abs(t - d) < ventana;
  });
}

/** Pages printed with the previous cartridge: counter now − counter at the previous change; null when unknown or the counter went back. */
export function paginasRendidas(contador: number | null | undefined, anterior: number | null | undefined): number | null {
  if (contador === null || contador === undefined || anterior === null || anterior === undefined) return null;
  if (!Number.isFinite(contador) || !Number.isFinite(anterior) || contador < anterior) return null;
  return contador - anterior;
}

/** The movement's text: "Cambio de tóner detectado en RICOH IM C300 (Black Toner): de 8 % a 100 %". */
export function detalleCambioToner(impresora: string, suministro: string, antes: number | null, despues: number | null, tipo: TipoSuministro = "toner"): string {
  const pct = (n: number | null) => (n === null ? "?" : `${n} %`);
  return `Cambio de ${NOMBRE_CAMBIO[tipo]} detectado en ${impresora} (${suministro}): de ${pct(antes)} a ${pct(despues)}`;
}

/** Changes whose exit had no units on hand (or no linked item) and whose entry TI hasn't registered yet. */
export const salidasSinExistencia = (cambios: CambioToner[]): CambioToner[] => cambios.filter((c) => c.sinExistencia && !c.regularizadoAt);

// ── Linking a supply to a warehouse item ──────────────────────────────────

const norma = (s: string | null | undefined) => sinAcentos(s ?? "").replace(/\s+/g, " ").trim();

/**
 * The item fits the printer: its "compatible con" (one or several models
 * separated by , ; / or "y"), its model or its name mentions the printer's
 * model, or the other way around.
 */
export function stockCompatible(item: Pick<TonerStock, "nombre" | "modelo" | "compatibleCon">, modeloImpresora: string | null | undefined): boolean {
  const modelo = norma(modeloImpresora);
  if (modelo.length < 3) return false;
  const piezas = [...norma(item.compatibleCon).split(/\s*(?:[,;/]|\sy\s)\s*/), norma(item.modelo)].filter((p) => p.length >= 3);
  if (piezas.some((p) => p.includes(modelo) || modelo.includes(p))) return true;
  return norma(item.nombre).includes(modelo);
}

/**
 * The items to offer in a supply's select: compatible with the printer's
 * model first (its "Modelos de impresora compatibles", or the free-text
 * "compatible con"), then the rest; only active ones (plus the linked one
 * even if it was deactivated), each group by name. `modelo` is a text or the
 * printer itself (reported model first).
 */
export function opcionesStock(
  stock: TonerStock[],
  modelo: string | null | undefined | { modelo?: string | null; modeloReportado?: string | null },
  vinculadoId?: string | null,
): { compatibles: TonerStock[]; otros: TonerStock[] } {
  const impresora = typeof modelo === "object" && modelo !== null ? modelo : { modelo: modelo ?? null };
  const texto = modeloImpresora(impresora)?.etiqueta ?? null;
  const visibles = stock.filter((i) => i.activo || i.id === vinculadoId).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const compatibles = visibles.filter((i) => encajaPorModelo(i, impresora) || stockCompatible(i, texto) || (!!impresora.modelo && stockCompatible(i, impresora.modelo)));
  const ids = new Set(compatibles.map((i) => i.id));
  return { compatibles, otros: visibles.filter((i) => !ids.has(i.id)) };
}

// ── Assigning a consumable from the warehouse side (2026-12-03) ───────────

/** A monitored printer and its cartridges, for "Asignar a impresora" in Consumibles. */
export interface ImpresoraParaStock {
  activoId: string;
  nombre: string;
  modelo: string | null;
  modeloReportado: string | null;
  ip: string;
  ubicacion: string | null;
  /** Only the supplies that can be linked (toner, ink, drum). */
  suministros: Suministro[];
}

/**
 * The printers to offer for a warehouse item: the ones whose model the item
 * is compatible with first (its "compatible con", model or name; the
 * printer's inventory model, else the reported one), then the rest; each
 * group by name.
 */
export function impresorasParaConsumible(
  impresoras: ImpresoraParaStock[],
  item: Pick<TonerStock, "nombre" | "modelo" | "compatibleCon" | "modelosImpresora">,
): { compatibles: ImpresoraParaStock[]; otras: ImpresoraParaStock[] } {
  const ordenadas = [...impresoras].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  // Its models (by the reported model), else the free text against the
  // inventory's model, else the reported one.
  const encaja = (i: ImpresoraParaStock) => encajaPorModelo(item, i) || stockCompatible(item, i.modelo ?? i.modeloReportado);
  return { compatibles: ordenadas.filter(encaja), otras: ordenadas.filter((i) => !encaja(i)) };
}

/** A supply against the item being assigned: already uses it, uses another item, or free. */
export function vinculoSuministro(s: Pick<Suministro, "stockItemId">, itemId: string): "este" | "otro" | "libre" {
  if (!s.stockItemId) return "libre";
  return s.stockItemId === itemId ? "este" : "otro";
}

/**
 * Like vinculoSuministro, counting the consumable the supply uses by its
 * printer's model too: `otroId` is the one it uses now (if not this one) and
 * `porModelo` says it comes from the model, not from its own link.
 */
export function usoDelSuministro(
  impresora: Pick<ImpresoraParaStock, "modelo" | "modeloReportado" | "suministros">,
  s: Suministro,
  itemId: string,
  items: TonerStock[],
): { vinculo: "este" | "otro" | "libre"; otroId: string | null; porModelo: boolean } {
  const r = tonerParaSuministro(impresora, s, items);
  if (!r.itemId) return { vinculo: "libre", otroId: null, porModelo: false };
  const este = r.itemId === itemId;
  return { vinculo: este ? "este" : "otro", otroId: este ? null : r.itemId, porModelo: r.origen === "modelo" };
}

/** "3 disponibles" / "1 disponible" / "Sin existencia". */
export function textoDisponibles(total: number): string {
  if (total <= 0) return "Sin existencia";
  return total === 1 ? "1 disponible" : `${total} disponibles`;
}

// ── Zones ─────────────────────────────────────────────────────────────────

export interface GrupoZona {
  /** null = printers without a zone. */
  zona: Zona | null;
  impresoras: Impresora[];
  /** Of these, the ones with a responsible person. */
  conPersona: number;
}

/**
 * Printers grouped by zone, zones by name and "Sin zona" last. With
 * `vacias` the zones without printers are listed too (the Zonas view).
 */
export function agruparPorZona(impresoras: Impresora[], zonas: Zona[], opciones: { vacias?: boolean } = {}): GrupoZona[] {
  const porZona = new Map<string | null, Impresora[]>();
  for (const i of impresoras) {
    const clave = i.ubicacionId && zonas.some((z) => z.id === i.ubicacionId) ? i.ubicacionId : null;
    const lista = porZona.get(clave) ?? [];
    lista.push(i);
    porZona.set(clave, lista);
  }
  const grupos: GrupoZona[] = [...zonas]
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    .map((z) => ({ zona: z, impresoras: porZona.get(z.id) ?? [] }))
    .filter((g) => opciones.vacias || g.impresoras.length > 0)
    .map((g) => ({ ...g, conPersona: g.impresoras.filter((i) => !!i.contactoId).length }));
  const sinZona = porZona.get(null) ?? [];
  if (sinZona.length > 0) grupos.push({ zona: null, impresoras: sinZona, conPersona: sinZona.filter((i) => !!i.contactoId).length });
  return grupos;
}
