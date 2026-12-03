import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import {
  COLORES_SUMINISTRO,
  COTIZACION_ABIERTA,
  type ColorSuministro,
  type CambioToner,
  type Cotizacion,
  type EstadoCotizacion,
  type Impresora,
  type ItemCotizacion,
  type Suministro,
  type TipoSuministro,
  type TonerStock,
} from "./impresoras";
import type { UsoImpresora } from "./stock";
import { esTipoCartucho, normalizarModelos } from "./tonerModelo";

// Reading the monitored printers with the service role, shared by the
// Impresoras tab's actions, the inventory alerts panel and the daily TI
// email. Plain queries joined here (no embedded selects) so the in-memory
// test client covers them.

export type Admin = ReturnType<typeof createAdminClient>;

export interface ImpresoraRow {
  activo_id: string;
  ip: string;
  comunidad: string;
  ubicacion_id: string | null;
  contacto_id: string | null;
  proveedor_id: string | null;
  umbral: number;
  activa: boolean;
  ultima_lectura_at: string | null;
  ultima_respuesta_at: string | null;
  en_linea: boolean | null;
  estado: string | null;
  alertas: string[] | null;
  modelo_reportado: string | null;
  serie_reportada: string | null;
  contador_paginas: number | string | null;
  error: string | null;
  actualizado_at: string | null;
  created_at: string;
}

export const IMPRESORA_SELECT =
  "activo_id, ip, comunidad, ubicacion_id, contacto_id, proveedor_id, umbral, activa, ultima_lectura_at, ultima_respuesta_at, en_linea, estado, alertas, modelo_reportado, serie_reportada, contador_paginas, error, actualizado_at, created_at";

interface SuministroRow {
  activo_id: string;
  indice: number;
  nombre: string;
  tipo: TipoSuministro;
  color: ColorSuministro | null;
  porcentaje: number | null;
  nivel: number | null;
  capacidad: number | null;
  /** Missing before migration 20261203110000. */
  stock_item_id?: string | null;
}

interface CotizacionRow {
  id: string;
  proveedor_id: string;
  canal: Cotizacion["canal"];
  estado: EstadoCotizacion;
  items: ItemCotizacion[] | null;
  mensaje: string;
  monto: number | string | null;
  moneda: Cotizacion["moneda"];
  notas: string | null;
  creado_por: string | null;
  created_at: string;
  actualizado_at: string;
}

export const COTIZACION_SELECT = "id, proveedor_id, canal, estado, items, mensaje, monto, moneda, notas, creado_por, created_at, actualizado_at";

export function trozos<T>(lista: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < lista.length; i += n) out.push(lista.slice(i, i + n));
  return out;
}

const unicos = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => !!x))];

/** Rows of `tabla` whose `col` is in `ids`, in chunks (long `in` lists break the URL). */
async function porIds<T>(admin: Admin, tabla: string, columnas: string, col: string, ids: string[]): Promise<T[]> {
  const filas: T[] = [];
  for (const parte of trozos(ids, 200)) {
    const { data, error } = await admin.from(tabla).select(columnas).in(col, parte);
    if (error) throw error;
    filas.push(...((data ?? []) as unknown as T[]));
  }
  return filas;
}

export const nombreContacto = (c: { first_name?: string | null; last_name?: string | null }) => `${c.first_name ?? ""} ${c.last_name ?? ""}`.replace(/\s+/g, " ").trim();

/** Every printer (or only the active ones) with its asset, zone, person, supplier and supplies. */
export async function leerImpresoras(admin: Admin, opciones: { soloActivas?: boolean } = {}): Promise<Impresora[]> {
  let consulta = admin.from("inv_impresoras").select(IMPRESORA_SELECT);
  if (opciones.soloActivas) consulta = consulta.eq("activa", true);
  const { data, error } = await consulta;
  if (error) throw error;
  const filas = (data ?? []) as unknown as ImpresoraRow[];
  if (filas.length === 0) return [];
  const ids = filas.map((f) => f.activo_id);

  const [activos, suministros] = await Promise.all([
    porIds<{ id: string; etiqueta: string; nombre: string; modelo: string | null; fabricante: string | null; serie: string | null; company_id: string | null }>(
      admin,
      "inv_activos",
      "id, etiqueta, nombre, modelo, fabricante, serie, company_id",
      "id",
      ids,
    ),
    // "*": stock_item_id only exists after migration 20261203110000.
    porIds<SuministroRow>(admin, "inv_impresora_suministros", "*", "activo_id", ids),
  ]);
  const activoDe = new Map(activos.map((a) => [a.id, a]));

  const [ubicaciones, contactos, proveedores, empresas] = await Promise.all([
    porIds<{ id: string; nombre: string }>(admin, "inv_ubicaciones", "id, nombre", "id", unicos(filas.map((f) => f.ubicacion_id))),
    porIds<{ id: string; first_name: string | null; last_name: string | null }>(admin, "contacts", "id, first_name, last_name", "id", unicos(filas.map((f) => f.contacto_id))),
    porIds<{ id: string; nombre: string }>(admin, "inv_proveedores", "id, nombre", "id", unicos(filas.map((f) => f.proveedor_id))),
    porIds<{ id: string; name: string }>(admin, "companies", "id, name", "id", unicos(activos.map((a) => a.company_id))),
  ]);
  const ubicacion = new Map(ubicaciones.map((u) => [u.id, u.nombre]));
  const persona = new Map(contactos.map((c) => [c.id, nombreContacto(c)]));
  const proveedor = new Map(proveedores.map((p) => [p.id, p.nombre]));
  const empresa = new Map(empresas.map((e) => [e.id, e.name]));
  const suministrosDe = new Map<string, Suministro[]>();
  for (const s of suministros) {
    const lista = suministrosDe.get(s.activo_id) ?? [];
    lista.push({
      indice: s.indice,
      nombre: s.nombre,
      tipo: s.tipo,
      color: s.color,
      porcentaje: s.porcentaje,
      nivel: s.nivel,
      capacidad: s.capacidad,
      stockItemId: s.stock_item_id ?? null,
    });
    suministrosDe.set(s.activo_id, lista);
  }

  return filas
    .map((f): Impresora => {
      const a = activoDe.get(f.activo_id);
      return {
        activoId: f.activo_id,
        etiqueta: a?.etiqueta ?? "",
        nombre: a?.nombre ?? f.ip,
        modelo: a?.modelo ?? null,
        fabricante: a?.fabricante ?? null,
        serie: a?.serie ?? null,
        empresa: a?.company_id ? (empresa.get(a.company_id) ?? null) : null,
        ip: f.ip,
        comunidad: f.comunidad,
        ubicacionId: f.ubicacion_id,
        ubicacion: f.ubicacion_id ? (ubicacion.get(f.ubicacion_id) ?? null) : null,
        contactoId: f.contacto_id,
        persona: f.contacto_id ? (persona.get(f.contacto_id) ?? null) : null,
        proveedorId: f.proveedor_id,
        proveedor: f.proveedor_id ? (proveedor.get(f.proveedor_id) ?? null) : null,
        umbral: f.umbral,
        activa: f.activa,
        ultimaLecturaAt: f.ultima_lectura_at,
        ultimaRespuestaAt: f.ultima_respuesta_at,
        enLinea: f.en_linea,
        estado: f.estado,
        alertas: f.alertas ?? [],
        modeloReportado: f.modelo_reportado,
        serieReportada: f.serie_reportada,
        contadorPaginas: f.contador_paginas === null ? null : Number(f.contador_paginas),
        error: f.error,
        createdAt: f.created_at,
        suministros: (suministrosDe.get(f.activo_id) ?? []).sort((x, y) => x.indice - y.indice),
      };
    })
    .sort((x, y) => x.nombre.localeCompare(y.nombre, "es"));
}

function aCotizacion(r: CotizacionRow, proveedor: Map<string, string>, quien: Map<string, string>): Cotizacion {
  return {
    id: r.id,
    proveedorId: r.proveedor_id,
    proveedor: proveedor.get(r.proveedor_id) ?? "Proveedor",
    canal: r.canal,
    estado: r.estado,
    items: Array.isArray(r.items) ? r.items : [],
    mensaje: r.mensaje,
    monto: r.monto === null ? null : Number(r.monto),
    moneda: r.moneda,
    notas: r.notas,
    creadoPor: r.creado_por ? (quien.get(r.creado_por) ?? null) : null,
    createdAt: r.created_at,
    actualizadoAt: r.actualizado_at,
  };
}

/**
 * Open quotes (all of them) plus the latest closed ones, newest first, with
 * the supplier's and the sender's names.
 */
export async function leerCotizaciones(admin: Admin, recientes = 60): Promise<Cotizacion[]> {
  const [abiertas, ultimas] = await Promise.all([
    admin.from("inv_cotizaciones").select(COTIZACION_SELECT).in("estado", COTIZACION_ABIERTA).order("created_at", { ascending: false }),
    admin.from("inv_cotizaciones").select(COTIZACION_SELECT).order("created_at", { ascending: false }).limit(recientes),
  ]);
  if (abiertas.error) throw abiertas.error;
  if (ultimas.error) throw ultimas.error;
  const porId = new Map<string, CotizacionRow>();
  for (const r of [...((abiertas.data ?? []) as unknown as CotizacionRow[]), ...((ultimas.data ?? []) as unknown as CotizacionRow[])]) porId.set(r.id, r);
  const filas = [...porId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (filas.length === 0) return [];
  const [proveedores, usuarios] = await Promise.all([
    porIds<{ id: string; nombre: string }>(admin, "inv_proveedores", "id, nombre", "id", unicos(filas.map((f) => f.proveedor_id))),
    porIds<{ id: string; full_name: string | null; email: string | null }>(admin, "app_users", "id, full_name, email", "id", unicos(filas.map((f) => f.creado_por))),
  ]);
  const proveedor = new Map(proveedores.map((p) => [p.id, p.nombre]));
  const quien = new Map(usuarios.map((u) => [u.id, u.full_name || u.email || ""]));
  return filas.map((r) => aCotizacion(r, proveedor, quien));
}

/** Only what the alerts need from the open quotes (which supplies are being quoted). */
export async function leerCotizacionesAbiertas(admin: Admin): Promise<{ estado: EstadoCotizacion; items: ItemCotizacion[] }[]> {
  const { data, error } = await admin.from("inv_cotizaciones").select("estado, items").in("estado", COTIZACION_ABIERTA);
  if (error) throw error;
  return ((data ?? []) as { estado: EstadoCotizacion; items: ItemCotizacion[] | null }[]).map((c) => ({ estado: c.estado, items: Array.isArray(c.items) ? c.items : [] }));
}

// ── Warehouse toner and cartridge changes (2026-12-03) ───────────────────

interface CambioRow {
  id: string;
  activo_id: string;
  suministro_indice: number;
  suministro: string;
  stock_item_id: string | null;
  porcentaje_antes: number | null;
  porcentaje_despues: number | null;
  contador_paginas: number | string | null;
  paginas_rendidas: number | string | null;
  detectado_at: string;
  movimiento_id: string | null;
  sin_existencia: boolean;
  regularizado_at: string | null;
}

export const CAMBIO_SELECT =
  "id, activo_id, suministro_indice, suministro, stock_item_id, porcentaje_antes, porcentaje_despues, contador_paginas, paginas_rendidas, detectado_at, movimiento_id, sin_existencia, regularizado_at";

const numeroONulo = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));

export const aCambio = (r: CambioRow): CambioToner => ({
  id: r.id,
  activoId: r.activo_id,
  indice: r.suministro_indice,
  suministro: r.suministro,
  stockItemId: r.stock_item_id,
  porcentajeAntes: r.porcentaje_antes,
  porcentajeDespues: r.porcentaje_despues,
  contadorPaginas: numeroONulo(r.contador_paginas),
  paginasRendidas: numeroONulo(r.paginas_rendidas),
  detectadoAt: r.detectado_at,
  movimientoId: r.movimiento_id,
  sinExistencia: Boolean(r.sin_existencia),
  regularizadoAt: r.regularizado_at,
});

/**
 * The latest cartridge changes (newest first) plus every exit still without
 * stock, however old. Empty when the table doesn't exist yet (migration
 * 20261203110000 not run), so the tab keeps working.
 */
export async function leerCambios(admin: Admin, recientes = 300): Promise<CambioToner[]> {
  try {
    const [ultimos, pendientes] = await Promise.all([
      admin.from("inv_impresora_cambios").select(CAMBIO_SELECT).order("detectado_at", { ascending: false }).limit(recientes),
      admin.from("inv_impresora_cambios").select(CAMBIO_SELECT).eq("sin_existencia", true).is("regularizado_at", null).order("detectado_at", { ascending: false }),
    ]);
    if (ultimos.error || pendientes.error) return [];
    const porId = new Map<string, CambioRow>();
    for (const r of [...((ultimos.data ?? []) as unknown as CambioRow[]), ...((pendientes.data ?? []) as unknown as CambioRow[])]) porId.set(r.id, r);
    return [...porId.values()].sort((a, b) => b.detectado_at.localeCompare(a.detectado_at)).map(aCambio);
  } catch {
    return [];
  }
}

/** An inv_stock_items row (the model columns are missing before migration 20261203120000). */
export interface TonerStockRow {
  id: string;
  nombre: string;
  modelo: string | null;
  compatible_con: string | null;
  total: number;
  minimo: number;
  activo: boolean;
  modelos_impresora?: string[] | null;
  color_toner?: string | null;
  tipo_suministro?: string | null;
}

export const aTonerStock = (r: TonerStockRow): TonerStock => ({
  id: r.id,
  nombre: r.nombre,
  modelo: r.modelo,
  compatibleCon: r.compatible_con,
  total: r.total,
  minimo: r.minimo,
  activo: r.activo,
  modelosImpresora: normalizarModelos(r.modelos_impresora ?? []),
  colorToner: COLORES_SUMINISTRO.includes(r.color_toner as ColorSuministro) ? (r.color_toner as ColorSuministro) : null,
  tipoSuministro: esTipoCartucho(r.tipo_suministro) ? r.tipo_suministro : null,
});

/** Every warehouse consumable (toner, ink, drums… — active or not, the screen filters). */
export async function leerStockToner(admin: Admin): Promise<TonerStock[]> {
  // "*": the model columns only exist after migration 20261203120000.
  const { data, error } = await admin.from("inv_stock_items").select("*").eq("tipo", "consumible").order("nombre");
  if (error) return [];
  return ((data ?? []) as TonerStockRow[]).map(aTonerStock);
}

/** The printer supplies linked to each stock item ("which printers use it"), for the Consumibles tab. */
export async function usosDeStock(admin: Admin, itemIds: string[]): Promise<UsoImpresora[]> {
  if (itemIds.length === 0) return [];
  try {
    const suministros = await porIds<SuministroRow>(admin, "inv_impresora_suministros", "*", "stock_item_id", itemIds);
    if (suministros.length === 0) return [];
    const ids = unicos(suministros.map((s) => s.activo_id));
    const [activos, impresoras] = await Promise.all([
      porIds<{ id: string; nombre: string }>(admin, "inv_activos", "id, nombre", "id", ids),
      porIds<{ activo_id: string; activa: boolean }>(admin, "inv_impresoras", "activo_id, activa", "activo_id", ids),
    ]);
    const nombre = new Map(activos.map((a) => [a.id, a.nombre]));
    const activa = new Map(impresoras.map((i) => [i.activo_id, i.activa]));
    return suministros
      .filter((s) => s.stock_item_id)
      .map(
        (s): UsoImpresora => ({
          itemId: s.stock_item_id as string,
          activoId: s.activo_id,
          impresora: nombre.get(s.activo_id) ?? "Impresora",
          suministro: s.nombre,
          indice: s.indice,
          color: s.color ?? null,
          porcentaje: s.porcentaje ?? null,
          activa: activa.get(s.activo_id) ?? false,
        }),
      )
      .sort((a, b) => a.impresora.localeCompare(b.impresora, "es") || (a.indice ?? 0) - (b.indice ?? 0));
  } catch {
    return [];
  }
}

/** The detail of the inventory event "Dejar de monitorear" writes (its date is shown on inactive printers). */
export const DETALLE_SIN_MONITOREO = "Se dejó de monitorear la impresora";

/** When each printer stopped being monitored: the latest "Dejar de monitorear" event per asset. */
export async function fechasSinMonitoreo(admin: Admin, activoIds: string[]): Promise<Map<string, string>> {
  const fechas = new Map<string, string>();
  if (activoIds.length === 0) return fechas;
  try {
    for (const parte of trozos(activoIds, 200)) {
      const { data, error } = await admin.from("inv_eventos").select("activo_id, created_at").eq("detalle", DETALLE_SIN_MONITOREO).in("activo_id", parte);
      if (error) break;
      for (const e of (data ?? []) as { activo_id: string; created_at: string }[]) {
        const previa = fechas.get(e.activo_id);
        if (!previa || e.created_at > previa) fechas.set(e.activo_id, e.created_at);
      }
    }
  } catch {
    // Without the date the card just doesn't show it.
  }
  return fechas;
}
