// Venta de activos — bulk import of free articles (user, 2026-12-01: "si se
// puede importar mucho mejor"). Whoever publishes many things at once (an
// office move, a fleet renewal) fills a spreadsheet instead of the form N
// times. Pure apart from the lazy exceljs import, so the mapping and the
// validation are unit-tested and the screen only shows the result.
//
// The rows end up as the exact input of `publicarArticulo`, and the server
// validates them again: this module only exists so mistakes show up in the
// preview, per field and in Spanish, before anything is published.

import { parseCsv } from "@/lib/csv";
import {
  CATEGORIA_MAX,
  CONDICIONES,
  CUOTAS_MAX_LIMITE,
  DESCRIPCION_MAX,
  PRECIO_MAX,
  TITULO_MAX,
  UBICACION_MAX,
  cuotasSugeridas,
  type Condicion,
} from "./reglas";

export type CampoImportar = "titulo" | "categoria" | "descripcion" | "condicion" | "anio" | "empresa" | "ubicacion" | "precio" | "cuotas" | "cierre";

export interface ColumnaImportar {
  campo: CampoImportar;
  /** The template's header ("*" marks the required ones). */
  encabezado: string;
  /** Short name used in the preview and in messages. */
  etiqueta: string;
  requerido: boolean;
  /** Column width in the template (characters). */
  ancho: number;
  /** What to write, for the Instrucciones sheet and the header's note. */
  ayuda: string;
  /** Other headers people use for the same thing (already normalized). */
  alias: string[];
}

/**
 * The template's columns, in order. Categoría is required although the first
 * draft of the template didn't star it: the server refuses an article
 * without one (the catalog filters by it).
 */
export const COLUMNAS_IMPORTAR: ColumnaImportar[] = [
  {
    campo: "titulo",
    encabezado: "Título*",
    etiqueta: "Título",
    requerido: true,
    ancho: 34,
    ayuda: `El nombre que verán los colaboradores (hasta ${TITULO_MAX} caracteres).`,
    alias: ["titulo", "nombre", "nombre del articulo", "articulo"],
  },
  {
    campo: "categoria",
    encabezado: "Categoría*",
    etiqueta: "Categoría",
    requerido: true,
    ancho: 18,
    ayuda: "Mobiliario, Vehículos, Electrodomésticos… Usa las mismas palabras para que el catálogo las agrupe.",
    alias: ["categoria", "tipo"],
  },
  {
    campo: "descripcion",
    encabezado: "Descripción",
    etiqueta: "Descripción",
    requerido: false,
    ancho: 40,
    ayuda: `Medidas, qué incluye, detalles o desperfectos (hasta ${DESCRIPCION_MAX} caracteres).`,
    alias: ["descripcion", "detalle", "detalles", "nota"],
  },
  {
    campo: "condicion",
    encabezado: "Condición*",
    etiqueta: "Condición",
    requerido: true,
    ancho: 14,
    ayuda: "Muy bueno, Bueno o Con detalles.",
    alias: ["condicion", "estado"],
  },
  {
    campo: "anio",
    encabezado: "Año",
    etiqueta: "Año",
    requerido: false,
    ancho: 8,
    ayuda: "Opcional. Por ejemplo el año de un vehículo.",
    alias: ["ano", "anio", "year", "ano de fabricacion", "ano del modelo"],
  },
  {
    campo: "empresa",
    encabezado: "Empresa",
    etiqueta: "Empresa",
    requerido: false,
    ancho: 28,
    ayuda: "Opcional. La empresa que vende, escrita como aparece en la lista.",
    alias: ["empresa", "compania", "empresa que vende"],
  },
  {
    campo: "ubicacion",
    encabezado: "Ubicación / retiro",
    etiqueta: "Ubicación / retiro",
    requerido: false,
    ancho: 28,
    ayuda: `Opcional. Dónde está o dónde se retira (hasta ${UBICACION_MAX} caracteres).`,
    alias: ["ubicacion retiro", "ubicacion", "retiro", "lugar de retiro", "ubicacion o lugar de retiro"],
  },
  {
    campo: "precio",
    encabezado: "Precio (RD$)*",
    etiqueta: "Precio",
    requerido: true,
    ancho: 14,
    ayuda: "En pesos, sin centavos si no hacen falta. Ej.: 7400 o RD$ 7,400.",
    alias: ["precio", "precio de venta", "monto"],
  },
  {
    campo: "cuotas",
    encabezado: "Cuotas máximas (1-12)",
    etiqueta: "Cuotas",
    requerido: false,
    ancho: 12,
    ayuda: `Opcional, de 1 a ${CUOTAS_MAX_LIMITE}. Vacío: se sugiere según el precio (1, 3 o 6).`,
    alias: ["cuotas maximas", "cuotas", "cuotas max", "maximo de cuotas"],
  },
  {
    campo: "cierre",
    encabezado: "Cierre (fecha)*",
    etiqueta: "Cierre",
    requerido: true,
    ancho: 14,
    ayuda: "Último día para pedirlo, hoy o después. Formato dd/mm/aaaa.",
    alias: ["cierre", "fecha de cierre", "cierre de solicitudes", "cierra el", "fecha cierre"],
  },
];

export const CAMPOS_IMPORTAR: CampoImportar[] = COLUMNAS_IMPORTAR.map((c) => c.campo);
export const COLUMNA: Record<CampoImportar, ColumnaImportar> = Object.fromEntries(COLUMNAS_IMPORTAR.map((c) => [c.campo, c])) as Record<CampoImportar, ColumnaImportar>;

/** More than this in one file is probably the wrong sheet; and it keeps the sequential publish reasonable. */
export const MAX_FILAS_IMPORTAR = 200;

/** Rows whose title starts like this are the template's sample, never published. */
const PREFIJO_EJEMPLO = "ejemplo";

/** Lower case, no accents, no "*" nor "(…)", single spaces: how headers and values are compared. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ── Cells ───────────────────────────────────────────────────────────────────

/** A cell as read from the file: exceljs gives Dates and numbers, a CSV only text. */
export type Celda = string | number | boolean | Date | null;

const esFecha = (v: unknown): v is Date => Object.prototype.toString.call(v) === "[object Date]";

/** exceljs' cell values (rich text, formulas, hyperlinks…) as a plain value. */
export function valorCelda(v: unknown): Celda {
  if (v == null) return null;
  if (esFecha(v)) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text?: string }[]).map((t) => t.text ?? "").join("");
    if ("result" in o) return valorCelda(o.result);
    if ("formula" in o || "sharedFormula" in o) return null;
    if ("text" in o) return valorCelda(o.text);
    if ("error" in o) return null;
  }
  return String(v);
}

const vacia = (v: Celda) => v == null || (typeof v === "string" && !v.trim());

// ── Values ──────────────────────────────────────────────────────────────────

const iso = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** A real calendar day (31/02 isn't), as YYYY-MM-DD. */
function diaValido(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const f = new Date(Date.UTC(y, m - 1, d));
  return f.getUTCFullYear() === y && f.getUTCMonth() === m - 1 && f.getUTCDate() === d ? iso(y, m, d) : null;
}

/** Excel's day 0 (its serials count from 1899-12-30, which absorbs the 1900 leap-year bug). */
const EPOCA_EXCEL = Date.UTC(1899, 11, 30);

/**
 * A date as YYYY-MM-DD from what a spreadsheet can hold: a Date (exceljs
 * reads date cells as UTC midnight), an Excel serial number, or text as
 * people type it here ("15/12/2026", "15-12-26") or ISO ("2026-12-15").
 */
export function leerFecha(v: Celda): string | null {
  if (v == null || typeof v === "boolean") return null;
  if (esFecha(v)) return Number.isNaN(v.getTime()) ? null : diaValido(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v < 1 || v >= 2_958_466) return null;
    const f = new Date(EPOCA_EXCEL + Math.floor(v) * 86_400_000);
    return diaValido(f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate());
  }
  const t = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(t);
  if (m) return diaValido(Number(m[1]), Number(m[2]), Number(m[3]));
  // Day first: that's how dates are written in the Dominican Republic.
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(t);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return diaValido(y, Number(m[2]), Number(m[1]));
  }
  // A serial that travelled through a CSV as text.
  if (/^\d{5}(\.\d+)?$/.test(t)) return leerFecha(Number(t));
  return null;
}

/**
 * A number as people write money here: "7400", "7,400", "RD$ 7,400.50",
 * "US$ 300". "7.400" (dots as thousands) is read as 7400, because a price of
 * RD$ 7.40 is never what someone meant.
 */
export function leerNumero(v: Celda): number | null {
  if (v == null || typeof v === "boolean" || esFecha(v)) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = v
    .replace(/\s| /g, "")
    .replace(/^(rd|us)?\$/i, "")
    .replace(/^rd/i, "");
  if (!t) return null;
  // Dots as thousands first, so "7.400" isn't read as 7.4 by the plain decimal below.
  if (/^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) || /^-?\d+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ""));
  if (/^-?\d+,\d{1,2}$/.test(t)) return Number(t.replace(",", "."));
  return null;
}

/** "muy bueno", "MUY BUENO", "Muy_bueno" → muy_bueno. */
export function leerCondicion(v: Celda): Condicion | null {
  if (typeof v !== "string") return null;
  const n = normalizar(v);
  return (Object.keys(CONDICIONES) as Condicion[]).find((c) => normalizar(CONDICIONES[c].label) === n || normalizar(c) === n) ?? null;
}

/** The company whose name matches (accents and case aside); a unique partial match also counts ("Sánchez" → "Gente Sánchez Business"). */
export function buscarEmpresa<E extends { id: string; nombre: string }>(texto: string, empresas: E[]): E | null {
  const n = normalizar(texto);
  if (!n) return null;
  const exacta = empresas.find((e) => normalizar(e.nombre) === n);
  if (exacta) return exacta;
  const parciales = empresas.filter((e) => normalizar(e.nombre).includes(n));
  return parciales.length === 1 ? parciales[0] : null;
}

// ── Rows ────────────────────────────────────────────────────────────────────

/** One row of the file, as editable text (what the preview's inline inputs show). */
export type ValoresFila = Record<CampoImportar, string>;

export interface FilaImportada {
  /** Row number in the sheet (1 = the header), for messages people can find in Excel. */
  numero: number;
  valores: ValoresFila;
}

export const filaVacia = (): ValoresFila => Object.fromEntries(CAMPOS_IMPORTAR.map((c) => [c, ""])) as ValoresFila;

/** What each column's header maps to: campo → column index. */
export function mapearEncabezados(encabezados: Celda[]): Partial<Record<CampoImportar, number>> {
  const indices: Partial<Record<CampoImportar, number>> = {};
  const textos = encabezados.map((h) => (typeof h === "string" ? normalizar(h) : ""));
  // Exact names first, then "starts with" ("Título del artículo"), so a loose match never steals an exact one.
  for (const exacto of [true, false]) {
    textos.forEach((t, i) => {
      if (!t || Object.values(indices).includes(i)) return;
      const col = COLUMNAS_IMPORTAR.find((c) => indices[c.campo] === undefined && c.alias.some((a) => (exacto ? t === a : t.startsWith(`${a} `))));
      if (col) indices[col.campo] = i;
    });
  }
  return indices;
}

/**
 * A cell as the text the preview edits. Dates become YYYY-MM-DD (what a date
 * input shows) and conditions their label; anything unreadable stays as
 * typed so the error can quote it.
 */
export function textoCelda(campo: CampoImportar, v: Celda): string {
  if (v == null) return "";
  if (campo === "cierre") return leerFecha(v) ?? (esFecha(v) ? "" : String(v).trim());
  if (campo === "condicion") {
    const c = leerCondicion(v);
    return c ? CONDICIONES[c].label : String(v).trim();
  }
  if (esFecha(v)) return leerFecha(v) ?? "";
  if (typeof v === "boolean") return v ? "Sí" : "No";
  return String(v).trim();
}

export interface TablaLeida {
  filas: FilaImportada[];
  /** Sample rows from the template that were left out. */
  omitidas: number;
  /** Required columns the file doesn't have (each row then asks for them). */
  faltantes: string[];
  /** The file can't be imported at all. */
  error?: string;
}

/**
 * The articles in a sheet: finds the header row (within the first rows, in
 * case there's a title above), skips blank rows and the template's sample.
 */
export function filasDesdeTabla(tabla: Celda[][]): TablaLeida {
  const inicio = tabla.slice(0, 10).findIndex((fila) => {
    const m = mapearEncabezados(fila);
    return m.titulo !== undefined && m.precio !== undefined;
  });
  if (inicio < 0) {
    return {
      filas: [],
      omitidas: 0,
      faltantes: [],
      error: "No encontramos los encabezados de la plantilla (Título, Precio…). Descarga la plantilla y copia tus artículos en ella.",
    };
  }
  const indices = mapearEncabezados(tabla[inicio]);
  const faltantes = COLUMNAS_IMPORTAR.filter((c) => c.requerido && indices[c.campo] === undefined).map((c) => c.etiqueta);
  const filas: FilaImportada[] = [];
  let omitidas = 0;
  for (let r = inicio + 1; r < tabla.length; r++) {
    const fila = tabla[r] ?? [];
    const celdas = CAMPOS_IMPORTAR.map((c) => (indices[c] === undefined ? null : (fila[indices[c]!] ?? null)));
    if (celdas.every(vacia)) continue;
    const valores = filaVacia();
    CAMPOS_IMPORTAR.forEach((c, i) => (valores[c] = textoCelda(c, celdas[i])));
    if (normalizar(valores.titulo).startsWith(PREFIJO_EJEMPLO)) {
      omitidas++;
      continue;
    }
    filas.push({ numero: r + 1, valores });
  }
  if (filas.length > MAX_FILAS_IMPORTAR) {
    return { filas: [], omitidas, faltantes, error: `El archivo tiene ${filas.length} artículos; importa hasta ${MAX_FILAS_IMPORTAR} por vez.` };
  }
  if (!filas.length) return { filas, omitidas, faltantes, error: "El archivo no tiene artículos debajo de los encabezados." };
  return { filas, omitidas, faltantes };
}

/**
 * A CSV as a table. Excel in Spanish saves "CSV" with semicolons, so the
 * delimiter is guessed from the header line; a byte-order mark is dropped.
 */
export function tablaDesdeCsv(texto: string): Celda[][] {
  const limpio = texto.replace(/^﻿/, "");
  const primera = limpio.split(/\r?\n/, 1)[0] ?? "";
  const cuenta = (ch: string) => primera.split(ch).length - 1;
  if (cuenta(";") <= cuenta(",")) return parseCsv(limpio);
  // parseCsv only splits on commas: outside quotes, swap ";" for "," and park
  // literal commas ("7,400") on a placeholder that comes back afterwards.
  const MARCA = "\u0000";
  let dentro = false;
  let convertido = "";
  for (const ch of limpio) {
    if (ch === '"') dentro = !dentro;
    convertido += dentro ? ch : ch === ";" ? "," : ch === "," ? MARCA : ch;
  }
  return parseCsv(convertido).map((fila) => fila.map((c) => c.split(MARCA).join(",")));
}

/**
 * A CSV's bytes as text. Excel's plain "CSV" is saved in Windows-1252, not
 * UTF-8, so "Condición" would arrive as "Condici�n": strict UTF-8 first, and
 * Windows-1252 when that fails.
 */
export function decodificarCsv(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The "Artículos" sheet of an .xlsx (or its first sheet), as a table of plain values. */
export async function tablaDesdeXlsx(datos: ArrayBuffer): Promise<Celda[][]> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(datos);
  const hoja =
    wb.worksheets.find((w) => normalizar(w.name) === "articulos") ?? wb.worksheets.find((w) => normalizar(w.name) !== "instrucciones") ?? wb.worksheets[0];
  if (!hoja) return [];
  const tabla: Celda[][] = [];
  for (let r = 1; r <= hoja.rowCount; r++) {
    const fila = hoja.getRow(r);
    const celdas: Celda[] = [];
    for (let c = 1; c <= Math.max(hoja.columnCount, fila.cellCount); c++) celdas.push(valorCelda(fila.getCell(c).value));
    tabla.push(celdas);
  }
  return tabla;
}

// ── Validation ──────────────────────────────────────────────────────────────

/** Exactly what publicarArticulo takes (kept here so the rules don't depend on the screen). */
export interface ArticuloImportado {
  titulo: string;
  categoria: string;
  descripcion: string | null;
  condicion: Condicion;
  anio: number | null;
  companyId: string | null;
  ubicacion: string | null;
  precio: number;
  cuotasMax: number;
  cierraEl: string;
}

export type ErroresFila = Partial<Record<CampoImportar, string>>;

export interface ContextoValidacion {
  /** Today in Dominican time (YYYY-MM-DD). */
  hoy: string;
  empresas: { id: string; nombre: string }[];
}

/** Today as YYYY-MM-DD in Santo Domingo (closing dates compare the way people read them). */
export const hoySantoDomingo = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

const opcionesCondicion = (Object.keys(CONDICIONES) as Condicion[]).map((c) => CONDICIONES[c].label).join(", ").replace(/, ([^,]*)$/, " o $1");

/**
 * Checks one row like the server will, and builds the article when nothing
 * is wrong. Empty Cuotas follow the price, as in the form.
 */
export function validarFila(valores: ValoresFila, { hoy, empresas }: ContextoValidacion): { errores: ErroresFila; articulo: ArticuloImportado | null } {
  const errores: ErroresFila = {};
  const v = Object.fromEntries(CAMPOS_IMPORTAR.map((c) => [c, (valores[c] ?? "").trim()])) as ValoresFila;

  if (!v.titulo) errores.titulo = "Falta el título";
  else if (v.titulo.length > TITULO_MAX) errores.titulo = `El título no puede pasar de ${TITULO_MAX} caracteres`;

  if (!v.categoria) errores.categoria = "Falta la categoría";
  else if (v.categoria.length > CATEGORIA_MAX) errores.categoria = `La categoría no puede pasar de ${CATEGORIA_MAX} caracteres`;

  if (v.descripcion.length > DESCRIPCION_MAX) errores.descripcion = `La descripción no puede pasar de ${DESCRIPCION_MAX} caracteres`;
  if (v.ubicacion.length > UBICACION_MAX) errores.ubicacion = `La ubicación no puede pasar de ${UBICACION_MAX} caracteres`;

  const condicion = leerCondicion(v.condicion);
  if (!v.condicion) errores.condicion = "Falta la condición";
  else if (!condicion) errores.condicion = `«${v.condicion}» no es una condición: usa ${opcionesCondicion}`;

  const anioMax = Number(hoy.slice(0, 4)) + 1;
  const anio = v.anio ? leerNumero(v.anio) : null;
  if (v.anio && (anio == null || !Number.isInteger(anio))) errores.anio = "El año debe ser un número entero";
  else if (anio != null && (anio < 1900 || anio > anioMax)) errores.anio = `El año debe estar entre 1900 y ${anioMax}`;

  const empresa = v.empresa ? buscarEmpresa(v.empresa, empresas) : null;
  if (v.empresa && !empresa) errores.empresa = `No encontramos la empresa «${v.empresa}»`;

  const precio = v.precio ? leerNumero(v.precio) : null;
  if (!v.precio) errores.precio = "Falta el precio";
  else if (precio == null) errores.precio = `«${v.precio}» no es un precio válido`;
  else if (precio <= 0) errores.precio = "El precio debe ser mayor que cero";
  else if (precio > PRECIO_MAX) errores.precio = "Revisa el precio: es demasiado alto";

  const cuotasLeidas = v.cuotas ? leerNumero(v.cuotas) : null;
  if (v.cuotas && (cuotasLeidas == null || !Number.isInteger(cuotasLeidas) || cuotasLeidas < 1 || cuotasLeidas > CUOTAS_MAX_LIMITE)) {
    errores.cuotas = `Las cuotas deben ser un número entero de 1 a ${CUOTAS_MAX_LIMITE}`;
  }

  const cierre = v.cierre ? leerFecha(v.cierre) : null;
  if (!v.cierre) errores.cierre = "Falta la fecha de cierre";
  else if (!cierre) errores.cierre = `No entendemos la fecha «${v.cierre}»: usa dd/mm/aaaa`;
  else if (cierre < hoy) errores.cierre = "La fecha de cierre ya pasó";

  if (Object.keys(errores).length || !condicion || precio == null || !cierre) return { errores, articulo: null };
  return {
    errores,
    articulo: {
      titulo: v.titulo,
      categoria: v.categoria,
      descripcion: v.descripcion || null,
      condicion,
      anio,
      companyId: empresa?.id ?? null,
      ubicacion: v.ubicacion || null,
      precio: Math.round(precio * 100) / 100,
      cuotasMax: cuotasLeidas ?? cuotasSugeridas(precio),
      cierraEl: cierre,
    },
  };
}

// ── Template ────────────────────────────────────────────────────────────────

const TEAL = "FF036E6C";
const NAVY = "FF12264A";
const TEAL_SUAVE = "FFE2F6F5";

/**
 * The .xlsx template: "Artículos" (styled header with notes, a sample row
 * that the import skips, drop-down lists and range checks for the first
 * MAX_FILAS_IMPORTAR rows) and "Instrucciones" (what goes in each column and
 * the valid conditions and companies the drop-downs read from).
 * exceljs is imported lazily so it only loads when someone downloads it.
 */
export async function construirPlantillaXlsx({ empresas, hoy }: { empresas: string[]; hoy: string }): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Gente Sánchez Business";
  wb.created = new Date();

  const fechaCelda = (dia: string) => new Date(`${dia}T00:00:00Z`);
  const sumar = (dia: string, n: number) => {
    const d = fechaCelda(dia);
    d.setUTCDate(d.getUTCDate() + n);
    return d;
  };
  const anioMax = Number(hoy.slice(0, 4)) + 1;
  const condiciones = (Object.keys(CONDICIONES) as Condicion[]).map((c) => CONDICIONES[c].label);

  const hoja = wb.addWorksheet("Artículos", { views: [{ state: "frozen", ySplit: 1 }], properties: { tabColor: { argb: TEAL } } });
  hoja.columns = COLUMNAS_IMPORTAR.map((c) => ({
    header: c.encabezado,
    key: c.campo,
    width: c.ancho,
    style: c.campo === "cierre" ? { numFmt: "dd/mm/yyyy" } : c.campo === "precio" ? { numFmt: "#,##0.##" } : undefined,
  }));
  const encabezado = hoja.getRow(1);
  encabezado.height = 30;
  encabezado.eachCell((cell, n) => {
    const col = COLUMNAS_IMPORTAR[n - 1];
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: col.requerido ? TEAL : NAVY } };
    cell.alignment = { vertical: "middle", wrapText: true };
    cell.note = col.ayuda;
  });

  const ejemplo = hoja.addRow({
    titulo: "Ejemplo: Escritorio ejecutivo en L",
    categoria: "Mobiliario",
    descripcion: "Madera, 1.60 m, con dos gavetas. Esta fila no se importa: escribe tus artículos debajo.",
    condicion: "Bueno",
    anio: 2019,
    empresa: empresas[0] ?? "",
    ubicacion: "Almacén de la sede central",
    precio: 7400,
    cuotas: 6,
    cierre: sumar(hoy, 10),
  });
  ejemplo.font = { italic: true, color: { argb: "FF6B7280" } };
  ejemplo.eachCell((cell) => (cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL_SUAVE } }));

  const instr = wb.addWorksheet("Instrucciones");
  // The drop-down lists read their options from this sheet (an inline list breaks with commas in company names).
  const listaEmpresas = empresas.length ? `Instrucciones!$F$2:$F$${empresas.length + 1}` : null;
  const col = (campo: CampoImportar) => COLUMNAS_IMPORTAR.findIndex((c) => c.campo === campo) + 1;
  for (let r = 2; r <= MAX_FILAS_IMPORTAR + 1; r++) {
    const fila = hoja.getRow(r);
    fila.getCell(col("condicion")).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ["Instrucciones!$E$2:$E$4"],
      showErrorMessage: true,
      errorTitle: "Condición",
      error: `Usa ${opcionesCondicion}.`,
    };
    if (listaEmpresas) {
      fila.getCell(col("empresa")).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [listaEmpresas],
        showErrorMessage: true,
        errorTitle: "Empresa",
        error: "Elige una empresa de la lista.",
      };
    }
    fila.getCell(col("anio")).dataValidation = {
      type: "whole",
      operator: "between",
      allowBlank: true,
      formulae: [1900, anioMax],
      showErrorMessage: true,
      errorTitle: "Año",
      error: `Un año entre 1900 y ${anioMax}.`,
    };
    fila.getCell(col("precio")).dataValidation = {
      type: "decimal",
      operator: "greaterThan",
      allowBlank: true,
      formulae: [0],
      showErrorMessage: true,
      errorTitle: "Precio",
      error: "El precio debe ser mayor que cero.",
    };
    fila.getCell(col("cuotas")).dataValidation = {
      type: "whole",
      operator: "between",
      allowBlank: true,
      formulae: [1, CUOTAS_MAX_LIMITE],
      showErrorMessage: true,
      errorTitle: "Cuotas máximas",
      error: `De 1 a ${CUOTAS_MAX_LIMITE} cuotas.`,
    };
    fila.getCell(col("cierre")).dataValidation = {
      type: "date",
      operator: "greaterThanOrEqual",
      allowBlank: true,
      formulae: [fechaCelda(hoy)],
      showErrorMessage: true,
      errorTitle: "Cierre",
      error: "Una fecha de hoy en adelante (dd/mm/aaaa).",
    };
  }

  instr.columns = [{ width: 24 }, { width: 13 }, { width: 70 }, { width: 3 }, { width: 16 }, { width: 34 }];
  const titulo = instr.getRow(1);
  titulo.getCell(1).value = "Cómo llenar la plantilla";
  titulo.getCell(1).font = { bold: true, size: 14, color: { argb: TEAL } };
  titulo.height = 24;
  instr.getCell("E1").value = "Condiciones";
  instr.getCell("F1").value = "Empresas";
  for (const c of ["E1", "F1"]) {
    instr.getCell(c).font = { bold: true, color: { argb: "FFFFFFFF" } };
    instr.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
  }
  condiciones.forEach((c, i) => (instr.getCell(`E${i + 2}`).value = c));
  empresas.forEach((e, i) => (instr.getCell(`F${i + 2}`).value = e));

  // Cell by cell, not row.values: that would wipe the lists in columns E and F.
  const escribir = (r: number, valores: string[]) => valores.forEach((v, i) => (instr.getRow(r).getCell(i + 1).value = v));
  escribir(3, ["Columna", "Obligatoria", "Qué escribir"]);
  for (let c = 1; c <= 3; c++) {
    const cell = instr.getRow(3).getCell(c);
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TEAL } };
  }
  COLUMNAS_IMPORTAR.forEach((c, i) => {
    escribir(4 + i, [c.encabezado.replace("*", ""), c.requerido ? "Sí" : "No", c.ayuda]);
    instr.getRow(4 + i).getCell(3).alignment = { wrapText: true, vertical: "top" };
  });
  const notas = [
    "Escribe un artículo por fila, desde la fila 3 de la hoja Artículos. La fila de ejemplo no se importa.",
    "Las fotos se agregan en la página, en cada fila, después de subir el archivo (hasta 8 por artículo; la primera es la portada).",
    "Antes de publicar verás una vista previa: corrige ahí lo que falte y publica solo lo que esté listo.",
    `Hasta ${MAX_FILAS_IMPORTAR} artículos por archivo. También puedes guardar la hoja como CSV.`,
  ];
  notas.forEach((n, i) => {
    const cell = instr.getCell(`A${5 + COLUMNAS_IMPORTAR.length + i}`);
    cell.value = `• ${n}`;
    cell.alignment = { wrapText: false };
  });

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
