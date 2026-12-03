import { sinAcentos } from "./lista";
import { COLORES_SUMINISTRO, ETIQUETA_COLOR, type ColorSuministro, type Suministro, type TonerStock } from "./impresoras";
import type { UsoImpresora } from "./stock";

// Tóner por modelo de impresora (user, 2026-12-03): "los tóner se pueden
// vincular a un modelo de impresora y las impresoras tienen modelos, es decir
// que el tóner de una impresora puede aplicar para otra". A warehouse
// consumable lists the printer models it fits (normalized keys) plus its
// color and type; every printer of those models then uses it for the
// matching cartridge without linking each one. A per-printer link
// (inv_impresora_suministros.stock_item_id) stays as the exception and wins.
// Pure: the agent route, the server actions and both tabs share it.

export type TipoCartucho = "toner" | "tinta" | "tambor";
export const TIPOS_CARTUCHO: TipoCartucho[] = ["toner", "tinta", "tambor"];
export const ETIQUETA_CARTUCHO: Record<TipoCartucho, string> = { toner: "Tóner", tinta: "Tinta", tambor: "Tambor" };
/** At most this many models per consumable. */
export const MAX_MODELOS = 20;

export const esTipoCartucho = (t: unknown): t is TipoCartucho => TIPOS_CARTUCHO.includes(t as TipoCartucho);

/**
 * The key a printer model is compared by: accents stripped, uppercase, only
 * letters and digits, single spaces. "Ricoh  IM C300" → "RICOH IM C300",
 * "EPSON EM-C8100" → "EPSON EM C8100". Empty → "".
 */
export function claveModelo(texto: string | null | undefined): string {
  return sinAcentos(texto ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

/**
 * The printer's model: the one it reports over SNMP (reliable), else the one
 * typed in the inventory (often hand-written, "RICO IM 300"). null without either.
 */
export function modeloImpresora(i: { modelo?: string | null; modeloReportado?: string | null }): { clave: string; etiqueta: string } | null {
  for (const texto of [i.modeloReportado, i.modelo]) {
    const etiqueta = (texto ?? "").replace(/\s+/g, " ").trim();
    const clave = claveModelo(etiqueta);
    if (clave) return { clave, etiqueta };
  }
  return null;
}

/** The models of a consumable as stored: keys, no blanks, no repeats, at most 20. */
export function normalizarModelos(lista: readonly (string | null | undefined)[] | null | undefined): string[] {
  const claves: string[] = [];
  for (const m of lista ?? []) {
    const c = claveModelo(typeof m === "string" ? m : "");
    if (c && !claves.includes(c)) claves.push(c);
  }
  return claves.slice(0, MAX_MODELOS);
}

export interface CamposToner {
  /** Omitted = unchanged. */
  modelosImpresora?: string[];
  /** null or "" = none. Omitted = unchanged. */
  colorToner?: ColorSuministro | "" | null;
  /** null or "" = not said. Omitted = unchanged. */
  tipoSuministro?: TipoCartucho | "" | null;
}

/**
 * The inv_stock_items columns of a consumable's printer fields, only the
 * ones given (so an older form never touches them), or the error text.
 */
export function columnasToner(input: CamposToner): { error: string } | { fila: Record<string, unknown> } {
  const fila: Record<string, unknown> = {};
  if (input.modelosImpresora !== undefined) {
    if (!Array.isArray(input.modelosImpresora) || input.modelosImpresora.some((m) => typeof m !== "string")) return { error: "Los modelos de impresora no son válidos." };
    if (new Set(input.modelosImpresora.map(claveModelo).filter(Boolean)).size > MAX_MODELOS) return { error: `Elige como máximo ${MAX_MODELOS} modelos de impresora.` };
    fila.modelos_impresora = normalizarModelos(input.modelosImpresora);
  }
  if (input.colorToner !== undefined) {
    if (input.colorToner && !COLORES_SUMINISTRO.includes(input.colorToner)) return { error: "Color no válido." };
    fila.color_toner = input.colorToner || null;
  }
  if (input.tipoSuministro !== undefined) {
    if (input.tipoSuministro && !esTipoCartucho(input.tipoSuministro)) return { error: "Tipo de suministro no válido." };
    fila.tipo_suministro = input.tipoSuministro || null;
  }
  return { fila };
}

/** The item fits the printer by model (its "Modelos de impresora compatibles"). */
export function encajaPorModelo(item: Pick<TonerStock, "modelosImpresora">, impresora: { modelo?: string | null; modeloReportado?: string | null }): boolean {
  const m = modeloImpresora(impresora);
  return !!m && normalizarModelos(item.modelosImpresora).includes(m.clave);
}

// ── Resolving a supply's warehouse item ───────────────────────────────────

export type OrigenToner = "impresora" | "modelo";

export interface ResolucionToner {
  /** The item a cartridge change takes a unit from (null: none). */
  itemId: string | null;
  /** That item, when it is in the list given. */
  item: TonerStock | null;
  /** "impresora": the explicit link of this printer; "modelo": by the printer's model. */
  origen: OrigenToner | null;
  /** More than one active consumable fits by model: none is used until TI decides. */
  ambiguo: TonerStock[];
}

type ImpresoraModelo = { modelo?: string | null; modeloReportado?: string | null; suministros?: Pick<Suministro, "tipo">[] };
type SuministroModelo = Pick<Suministro, "tipo" | "color"> & { stockItemId?: string | null };

/**
 * Does the item fit this cartridge of a printer of its model? A colored
 * supply needs the same color (and the same type when the item says one); a
 * colorless item fits a colored supply only on a printer with a single
 * cartridge of that type (a mono printer that reports "negro"). A supply
 * without color needs the same type.
 */
function encajaCartucho(item: TonerStock, impresora: ImpresoraModelo, s: SuministroModelo): boolean {
  const color = item.colorToner ?? null;
  const tipo = item.tipoSuministro ?? null;
  if (s.color) {
    if (color) return color === s.color && (tipo === null || tipo === s.tipo);
    const mismos = (impresora.suministros ?? []).filter((x) => x.tipo === s.tipo).length;
    return tipo === s.tipo && mismos <= 1;
  }
  return tipo === s.tipo;
}

/**
 * The warehouse item of a printer supply: (a) the printer's own link wins;
 * (b) else the single active consumable whose models include the printer's
 * and that fits the cartridge (color / type); two or more → `ambiguo` and no
 * item; (c) else none. Only toner, ink and drums are ever resolved.
 */
export function tonerParaSuministro(impresora: ImpresoraModelo, suministro: SuministroModelo, items: TonerStock[]): ResolucionToner {
  const nada: ResolucionToner = { itemId: null, item: null, origen: null, ambiguo: [] };
  if (!esTipoCartucho(suministro.tipo)) return nada;
  if (suministro.stockItemId) {
    return { itemId: suministro.stockItemId, item: items.find((i) => i.id === suministro.stockItemId) ?? null, origen: "impresora", ambiguo: [] };
  }
  const m = modeloImpresora(impresora);
  if (!m) return nada;
  const candidatos = items.filter((i) => i.activo && normalizarModelos(i.modelosImpresora).includes(m.clave) && encajaCartucho(i, impresora, suministro));
  if (candidatos.length === 1) return { itemId: candidatos[0].id, item: candidatos[0], origen: "modelo", ambiguo: [] };
  if (candidatos.length > 1) return { ...nada, ambiguo: [...candidatos].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")) };
  return nada;
}

// ── Models known from the monitored printers ──────────────────────────────

export interface ModeloConocido {
  clave: string;
  /** As the printer reports it ("HP LaserJet Pro MFP M127fn"). */
  etiqueta: string;
  /** Monitored printers of this model (0: a saved model no printer has now). */
  impresoras: number;
}

/** The distinct models of the printers given (monitored ones), by name. */
export function modelosConocidos(impresoras: { modelo?: string | null; modeloReportado?: string | null; activa?: boolean }[]): ModeloConocido[] {
  const porClave = new Map<string, ModeloConocido>();
  for (const i of impresoras) {
    if (i.activa === false) continue;
    const m = modeloImpresora(i);
    if (!m) continue;
    const previo = porClave.get(m.clave);
    if (previo) previo.impresoras += 1;
    else porClave.set(m.clave, { clave: m.clave, etiqueta: m.etiqueta, impresoras: 1 });
  }
  return [...porClave.values()].sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es"));
}

/** The options of "Modelos de impresora compatibles": the known models plus the saved ones no printer has. */
export function opcionesModelos(conocidos: ModeloConocido[], guardados: readonly string[] | null | undefined): ModeloConocido[] {
  const claves = new Set(conocidos.map((m) => m.clave));
  const extra = normalizarModelos(guardados)
    .filter((c) => !claves.has(c))
    .map((c): ModeloConocido => ({ clave: c, etiqueta: c, impresoras: 0 }));
  return [...conocidos, ...extra];
}

/** "1 impresora" / "3 impresoras" / "Ninguna impresora". */
export const textoImpresoras = (n: number): string => (n <= 0 ? "Ninguna impresora" : n === 1 ? "1 impresora" : `${n} impresoras`);

// ── Suggestions for hand-typed models ─────────────────────────────────────

function distancia(a: string, b: string): number {
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const arriba = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = arriba;
    }
  }
  return fila[b.length];
}

const numeros = (clave: string): string[] => clave.match(/[0-9]+/g) ?? [];

/** How alike a hand-typed model is to a known one, 0–1 ("RICO IM 300" vs "RICOH IM C300" ≈ 0.97). */
export function parecidoModelo(texto: string, modelo: string): number {
  const a = claveModelo(texto);
  const b = claveModelo(modelo);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const pa = a.replace(/ /g, "");
  const pb = b.replace(/ /g, "");
  let p = 1 - distancia(pa, pb) / Math.max(pa.length, pb.length);
  if (pa.length >= 4 && pb.length >= 4 && (pa.includes(pb) || pb.includes(pa))) p = Math.max(p, 0.85);
  // The model number decides: "300" fits "C300", not "430".
  const na = numeros(a);
  const nb = numeros(b);
  if (na.length > 0 && nb.length > 0) p += na.every((n) => nb.includes(n)) ? 0.15 : -0.15;
  return Math.max(0, Math.min(1, p));
}

/** The known models a hand-typed "compatible con" probably means, best first (at most `max`). */
export function sugerirModelos(texto: string | null | undefined, conocidos: ModeloConocido[], max = 3): ModeloConocido[] {
  const piezas = (texto ?? "")
    .split(/\s*(?:[,;/]|\sy\s)\s*/)
    .map((p) => p.trim())
    .filter((p) => claveModelo(p).length >= 3);
  if (piezas.length === 0) return [];
  return conocidos
    .map((m) => ({ m, p: Math.max(...piezas.map((x) => parecidoModelo(x, m.etiqueta))) }))
    .filter((x) => x.p >= 0.6)
    .sort((x, y) => y.p - x.p || x.m.etiqueta.localeCompare(y.m.etiqueta, "es"))
    .slice(0, max)
    .map((x) => x.m);
}

/** The colorant a consumable's name mentions ("Tóner negro…", "Cyan Toner"); null when none or several. */
export function colorDeTexto(texto: string | null | undefined): ColorSuministro | null {
  const t = sinAcentos(texto ?? "");
  const hallados = new Set<ColorSuministro>();
  if (/\b(negro|black)\b/.test(t)) hallados.add("negro");
  if (/\b(cian|cyan)\b/.test(t)) hallados.add("cian");
  if (/\bmagenta\b/.test(t)) hallados.add("magenta");
  if (/\b(amarillo|yellow)\b/.test(t)) hallados.add("amarillo");
  return hallados.size === 1 ? [...hallados][0] : null;
}

/** The cartridge type a name or category mentions; null when it doesn't say. */
export function tipoDeTexto(texto: string | null | undefined): TipoCartucho | null {
  const t = sinAcentos(texto ?? "");
  if (/\b(tambor|drum|fotoconductor|photoconductor|imaging)\b/.test(t)) return "tambor";
  if (/\b(tinta|ink)\b/.test(t)) return "tinta";
  if (/\b(toner|cartridge|cartucho)\b/.test(t)) return "toner";
  return null;
}

// ── Who uses each consumable ──────────────────────────────────────────────

export interface ImpresoraConSuministros {
  activoId: string;
  nombre: string;
  modelo: string | null;
  modeloReportado: string | null;
  suministros: Suministro[];
}

export interface UsoConsumible {
  itemId: string;
  activoId: string;
  impresora: string;
  /** The printer's model (as reported). */
  modelo: string | null;
  suministro: string;
  /** null: unknown (an old link without it), so it can't be removed from here. */
  indice: number | null;
  color: ColorSuministro | null;
  porcentaje: number | null;
  origen: OrigenToner;
  /** false = the printer is no longer monitored (only explicit links survive that). */
  activa: boolean;
}

export interface ChoqueConsumible {
  activoId: string;
  impresora: string;
  modelo: string | null;
  suministro: string;
  indice: number;
  items: TonerStock[];
}

/**
 * Every cartridge of the monitored printers resolved against the warehouse:
 * which consumable each one uses (by model or by its own link), and the ones
 * where two or more consumables fit by model. By printer, then supply.
 */
export function usosDelAlmacen(impresoras: ImpresoraConSuministros[], items: TonerStock[]): { usos: UsoConsumible[]; choques: ChoqueConsumible[] } {
  const usos: UsoConsumible[] = [];
  const choques: ChoqueConsumible[] = [];
  const ordenadas = [...impresoras].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  for (const i of ordenadas) {
    const modelo = modeloImpresora(i)?.etiqueta ?? null;
    for (const s of [...i.suministros].sort((a, b) => a.indice - b.indice)) {
      const r = tonerParaSuministro(i, s, items);
      if (r.itemId && r.origen) {
        usos.push({ itemId: r.itemId, activoId: i.activoId, impresora: i.nombre, modelo, suministro: s.nombre, indice: s.indice, color: s.color, porcentaje: s.porcentaje, origen: r.origen, activa: true });
      } else if (r.ambiguo.length > 0) {
        choques.push({ activoId: i.activoId, impresora: i.nombre, modelo, suministro: s.nombre, indice: s.indice, items: r.ambiguo });
      }
    }
  }
  return { usos, choques };
}

/**
 * The Consumibles tab's view of the warehouse: per item, the cartridges that
 * use it (the monitored printers resolved by model or by their own link,
 * plus the own links of printers no longer monitored), the cartridges where
 * it collides with another item, and the known printer models. Without the
 * printers (an older server) every link given counts as its own.
 */
export function consumoDelAlmacen(datos: { items: TonerStock[]; impresoras?: ImpresoraConSuministros[]; usos?: UsoImpresora[] }): {
  usos: Map<string, UsoConsumible[]>;
  choques: Map<string, ChoqueConsumible[]>;
  conocidos: ModeloConocido[];
} {
  const monitoreadas = datos.impresoras ?? [];
  const r = usosDelAlmacen(monitoreadas, datos.items);
  const ids = new Set(monitoreadas.map((i) => i.activoId));
  const otros = (datos.usos ?? [])
    .filter((u) => !ids.has(u.activoId))
    .map(
      (u): UsoConsumible => ({
        itemId: u.itemId,
        activoId: u.activoId,
        impresora: u.impresora,
        modelo: null,
        suministro: u.suministro,
        indice: u.indice ?? null,
        color: u.color ?? null,
        porcentaje: u.porcentaje ?? null,
        origen: "impresora",
        activa: datos.impresoras ? false : u.activa !== false,
      }),
    );
  const usos = new Map<string, UsoConsumible[]>();
  for (const u of [...r.usos, ...otros]) usos.set(u.itemId, [...(usos.get(u.itemId) ?? []), u]);
  const choques = new Map<string, ChoqueConsumible[]>();
  for (const c of r.choques) for (const i of c.items) choques.set(i.id, [...(choques.get(i.id) ?? []), c]);
  return { usos, choques, conocidos: modelosConocidos(monitoreadas) };
}

// ── Consumables that don't fit any printer yet ────────────────────────────

export type AvisoConsumible = { tipo: "sin_modelo"; sugerencias: ModeloConocido[] } | { tipo: "sin_color" };

/**
 * What a printer consumable is missing to be used by model: none of its
 * models is a monitored printer's ("sin_modelo", with the known models its
 * hand-typed "compatible con" probably means), or it fits a model but says
 * neither color nor type ("sin_color"). null when it's fine, inactive, not a
 * printer consumable (paper, labels…) or there are no monitored printers.
 */
export function avisoConsumible(
  item: Pick<TonerStock, "nombre" | "modelo" | "compatibleCon" | "activo" | "modelosImpresora" | "colorToner" | "tipoSuministro">,
  conocidos: ModeloConocido[],
): AvisoConsumible | null {
  if (!item.activo || conocidos.length === 0) return null;
  const claves = normalizarModelos(item.modelosImpresora);
  const esCartucho = claves.length > 0 || !!item.compatibleCon?.trim() || !!item.colorToner || !!item.tipoSuministro;
  if (!esCartucho) return null;
  const conocidas = new Set(conocidos.map((m) => m.clave));
  if (!claves.some((c) => conocidas.has(c))) {
    const desde = [item.compatibleCon, claves.join(", "), item.nombre];
    let sugerencias: ModeloConocido[] = [];
    for (const texto of desde) {
      sugerencias = sugerirModelos(texto, conocidos);
      if (sugerencias.length > 0) break;
    }
    return { tipo: "sin_modelo", sugerencias };
  }
  if (!item.colorToner && !item.tipoSuministro) return { tipo: "sin_color" };
  return null;
}

/** "Negro" / "Tóner" / "Negro · Tóner" for a consumable, or null. */
export function textoColorTipo(item: Pick<TonerStock, "colorToner" | "tipoSuministro">): string | null {
  const partes = [item.colorToner ? ETIQUETA_COLOR[item.colorToner] : null, item.tipoSuministro ? ETIQUETA_CARTUCHO[item.tipoSuministro] : null].filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}

/** The supply's color or type for messages: "Negro" / "Tambor". */
export function textoCartucho(s: Pick<Suministro, "color" | "tipo">): string {
  if (s.color) return ETIQUETA_COLOR[s.color];
  return esTipoCartucho(s.tipo) ? ETIQUETA_CARTUCHO[s.tipo] : "";
}

