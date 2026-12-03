"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Moneda } from "@/lib/inventario/costos";
import {
  disponiblesDe,
  type AccesorioDePersona,
  type AsignacionStock,
  type DatosStock,
  type ItemStock,
  type MovimientoStock,
  type TipoMovimiento,
  type TipoStock,
} from "@/lib/inventario/stock";
import type { PermisosInventario } from "@/lib/inventario/tipos";
import { leerImpresoras, usosDeStock } from "@/lib/inventario/impresorasServidor";
import { COLORES_SUMINISTRO, type ColorSuministro } from "@/lib/inventario/impresoras";
import { suministroConStock } from "@/lib/inventario/impresorasStock";
import { columnasToner, esTipoCartucho, normalizarModelos, type CamposToner, type ImpresoraConSuministros } from "@/lib/inventario/tonerModelo";

// Accesorios y Consumibles (user, 2026-12-01). Reading needs "Ver"; moving
// stock (entradas, salidas, assigning and returning accessories) and editing
// items "Editar"; correcting a count by hand and deleting "Administrar",
// since those rewrite what the history says. Writes go through the service
// role and every stock change leaves a row in inv_stock_movimientos.

type Admin = ReturnType<typeof createAdminClient>;
interface Resultado {
  error?: string;
}

const SIN_PERMISO = "No tienes permiso para hacer esto en el Inventario de TI.";
// Two people moving the same item at once: the update only applies if the
// total is still the one we read, so neither change is silently lost.
const CAMBIO_A_LA_VEZ = "Otra persona cambió este artículo al mismo tiempo. Intenta de nuevo.";
const TASA_POR_DEFECTO = 63.5;

async function sesion() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" });
  const f = data?.[0];
  const permisos: PermisosInventario = {
    ver: Boolean(f?.can_view),
    crear: Boolean(f?.can_add),
    editar: Boolean(f?.can_edit),
    borrar: Boolean(f?.can_delete),
    administrar: Boolean(f?.can_manage),
    autorizar: Boolean(f?.can_authorize),
  };
  return { user, permisos };
}

function revalidar() {
  revalidatePath("/inventario-ti");
}

interface ItemRow {
  id: string;
  tipo: TipoStock;
  nombre: string;
  categoria: string | null;
  modelo: string | null;
  compatible_con: string | null;
  unidad: string;
  total: number;
  minimo: number;
  costo_unitario: number | string | null;
  moneda: Moneda;
  ubicacion_id: string | null;
  proveedor: string | null;
  notas: string | null;
  activo: boolean;
  /** Missing before migration 20261203120000. */
  modelos_impresora?: string[] | null;
  color_toner?: string | null;
  tipo_suministro?: string | null;
}

// "*": the printer-model columns only exist after migration 20261203120000.
const SELECT_ITEM = "*";

function aItem(r: ItemRow): ItemStock {
  return {
    id: r.id,
    tipo: r.tipo,
    nombre: r.nombre,
    categoria: r.categoria,
    modelo: r.modelo,
    compatibleCon: r.compatible_con,
    unidad: r.unidad,
    total: r.total,
    minimo: r.minimo,
    costoUnitario: r.costo_unitario === null ? null : Number(r.costo_unitario),
    moneda: r.moneda,
    ubicacionId: r.ubicacion_id,
    proveedor: r.proveedor,
    notas: r.notas,
    activo: r.activo,
    modelosImpresora: normalizarModelos(r.modelos_impresora ?? []),
    colorToner: COLORES_SUMINISTRO.includes(r.color_toner as ColorSuministro) ? (r.color_toner as ColorSuministro) : null,
    tipoSuministro: esTipoCartucho(r.tipo_suministro) ? r.tipo_suministro : null,
  };
}

/** The monitored printers and their cartridges, to tell which consumable each one uses by model. */
async function impresorasMonitoreadas(admin: Admin): Promise<ImpresoraConSuministros[]> {
  try {
    const impresoras = await leerImpresoras(admin, { soloActivas: true });
    return impresoras.map((i) => ({ activoId: i.activoId, nombre: i.nombre, modelo: i.modelo, modeloReportado: i.modeloReportado, suministros: i.suministros.filter(suministroConStock) }));
  } catch {
    return [];
  }
}

type PersonaJoin = { first_name: string | null; last_name: string | null } | null;
const nombrePersona = (c: PersonaJoin) => (c ? `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() : "") || "Persona";

async function leerItem(admin: Admin, id: string): Promise<ItemStock | null> {
  const { data } = await admin.from("inv_stock_items").select(SELECT_ITEM).eq("id", id).maybeSingle();
  return data ? aItem(data as ItemRow) : null;
}

/** Units of an accessory still held by people. */
async function asignadosDe(admin: Admin, itemId: string): Promise<number> {
  const { data } = await admin.from("inv_stock_asignaciones").select("cantidad").eq("item_id", itemId).is("devuelto_at", null);
  return ((data ?? []) as { cantidad: number }[]).reduce((s, a) => s + a.cantidad, 0);
}

async function registrar(
  admin: Admin,
  m: { itemId: string; tipo: TipoMovimiento; cantidad: number; detalle?: string | null; contactoId?: string | null; appUserId: string | null },
) {
  await admin.from("inv_stock_movimientos").insert({
    item_id: m.itemId,
    tipo: m.tipo,
    cantidad: m.cantidad,
    detalle: m.detalle?.trim() || null,
    contacto_id: m.contactoId ?? null,
    app_user_id: m.appUserId,
  });
}

/** Sets the total only if nobody changed it since it was read. */
async function cambiarTotal(admin: Admin, item: ItemStock, nuevo: number): Promise<boolean> {
  const { data } = await admin
    .from("inv_stock_items")
    .update({ total: nuevo, updated_at: new Date().toISOString() })
    .eq("id", item.id)
    .eq("total", item.total)
    .select("id")
    .maybeSingle();
  return Boolean(data);
}

const entero = (n: number) => Number.isInteger(n) && n > 0;

async function nombresUsuarios(admin: Admin, ids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  const nombres = new Map<string, string>();
  if (!unicos.length) return nombres;
  const { data } = await admin.from("app_users").select("id, email, full_name").in("id", unicos);
  for (const u of (data ?? []) as { id: string; email: string; full_name: string | null }[]) nombres.set(u.id, u.full_name || u.email);
  return nombres;
}

export async function cargarStock(tipo: TipoStock): Promise<DatosStock | null> {
  const { permisos } = await sesion();
  if (!permisos.ver) return null;
  const admin = createAdminClient();
  const [{ data: filas }, { data: ubis }, { data: aj }] = await Promise.all([
    admin.from("inv_stock_items").select(SELECT_ITEM).eq("tipo", tipo).order("nombre"),
    admin.from("inv_ubicaciones").select("id, nombre").order("nombre"),
    admin.from("inv_costos_ajustes").select("tasa_usd").eq("id", true).maybeSingle(),
  ]);
  const items = ((filas ?? []) as ItemRow[]).map(aItem);
  const ids = items.map((i) => i.id);

  let asignaciones: AsignacionStock[] = [];
  let movimientos: MovimientoStock[] = [];
  if (ids.length) {
    const [{ data: asig }, { data: movs }] = await Promise.all([
      tipo === "accesorio"
        ? admin
            .from("inv_stock_asignaciones")
            .select("id, item_id, contacto_id, cantidad, entregado_at, notas, contacts(first_name, last_name)")
            .in("item_id", ids)
            .is("devuelto_at", null)
            .order("entregado_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      // Only the recent history: the panel shows the latest moves per item.
      admin
        .from("inv_stock_movimientos")
        // "*": sin_existencia only exists after migration 20261203110000.
        .select("*, contacts(first_name, last_name)")
        .in("item_id", ids)
        .order("created_at", { ascending: false })
        .limit(500),
    ]);
    asignaciones = (
      (asig ?? []) as unknown as { id: string; item_id: string; contacto_id: string; cantidad: number; entregado_at: string; notas: string | null; contacts: PersonaJoin }[]
    ).map((a) => ({ id: a.id, itemId: a.item_id, contactoId: a.contacto_id, persona: nombrePersona(a.contacts), cantidad: a.cantidad, entregadoAt: a.entregado_at, notas: a.notas }));
    const filasMov = (movs ?? []) as unknown as {
      id: string;
      item_id: string;
      tipo: TipoMovimiento;
      cantidad: number;
      detalle: string | null;
      contacto_id: string | null;
      app_user_id: string | null;
      created_at: string;
      sin_existencia?: boolean;
      contacts: PersonaJoin;
    }[];
    const quien = await nombresUsuarios(admin, filasMov.map((m) => m.app_user_id ?? ""));
    movimientos = filasMov.map((m) => ({
      id: m.id,
      itemId: m.item_id,
      tipo: m.tipo,
      cantidad: m.cantidad,
      detalle: m.detalle,
      contactoId: m.contacto_id,
      persona: m.contacto_id ? nombrePersona(m.contacts) : null,
      quien: m.app_user_id ? (quien.get(m.app_user_id) ?? null) : null,
      createdAt: m.created_at,
      sinExistencia: Boolean(m.sin_existencia),
    }));
  }
  // Toner: which printers use each item — their own links (Impresoras,
  // 2026-12-03) and the monitored printers, resolved by model on the screen.
  const [usos, impresoras] = tipo === "consumible" ? await Promise.all([usosDeStock(admin, ids), impresorasMonitoreadas(admin)]) : [[], []];

  return {
    permisos,
    items,
    asignaciones,
    movimientos,
    ubicaciones: (ubis ?? []) as { id: string; nombre: string }[],
    tasaUsd: aj ? Number(aj.tasa_usd) : TASA_POR_DEFECTO,
    usos,
    impresoras,
  };
}

export interface ItemStockInput {
  id?: string;
  tipo: TipoStock;
  nombre: string;
  categoria: string;
  modelo: string;
  compatibleCon: string;
  unidad: string;
  /** Only on create: the stock it starts with (logged as an entrada). */
  total: number;
  minimo: number;
  /** null = unknown */
  costoUnitario: number | null;
  moneda: Moneda;
  ubicacionId: string;
  proveedor: string;
  notas: string;
  activo: boolean;
  /** Consumables: the printer models it fits (stored normalized), its color and type. Omitted = unchanged. */
  modelosImpresora?: CamposToner["modelosImpresora"];
  colorToner?: CamposToner["colorToner"];
  tipoSuministro?: CamposToner["tipoSuministro"];
}

const texto = (s: string) => s.trim() || null;


export async function guardarItem(input: ItemStockInput): Promise<Resultado & { id?: string }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };

  const nombre = input.nombre.trim();
  if (!nombre) return { error: "Escribe el nombre del artículo." };
  if (input.tipo !== "accesorio" && input.tipo !== "consumible") return { error: "Tipo no válido." };
  if (input.moneda !== "DOP" && input.moneda !== "USD") return { error: "Moneda no válida." };
  if (!Number.isInteger(input.minimo) || input.minimo < 0) return { error: "El mínimo debe ser un número entero mayor o igual a 0." };
  if (input.costoUnitario !== null && (!Number.isFinite(input.costoUnitario) || input.costoUnitario < 0)) return { error: "El costo unitario no es válido." };

  // The printer fields only belong to consumables.
  const toner = input.tipo === "consumible" ? columnasToner(input) : { fila: {} };
  if ("error" in toner) return { error: toner.error };

  const fila = {
    ...toner.fila,
    nombre,
    categoria: texto(input.categoria),
    modelo: texto(input.modelo),
    compatible_con: texto(input.compatibleCon),
    unidad: input.unidad.trim() || "unidad",
    minimo: input.minimo,
    costo_unitario: input.costoUnitario === null ? null : Math.round(input.costoUnitario * 100) / 100,
    moneda: input.moneda,
    ubicacion_id: input.ubicacionId || null,
    proveedor: texto(input.proveedor),
    notas: texto(input.notas),
    activo: Boolean(input.activo),
    updated_at: new Date().toISOString(),
  };
  const admin = createAdminClient();

  if (input.id) {
    // The total only changes through movements (or an Ajuste), so editing
    // the details never rewrites the stock without a trace.
    const { data, error } = await admin.from("inv_stock_items").update(fila).eq("id", input.id).select("id").maybeSingle();
    if (error) return { error: "No se pudo guardar el artículo. Intenta de nuevo." };
    if (!data) return { error: "El artículo ya no existe." };
    revalidar();
    return { id: data.id as string };
  }

  if (!Number.isInteger(input.total) || input.total < 0) return { error: "La cantidad inicial debe ser un número entero mayor o igual a 0." };
  const { data, error } = await admin
    .from("inv_stock_items")
    .insert({ ...fila, tipo: input.tipo, total: input.total })
    .select("id")
    .single();
  if (error || !data) return { error: "No se pudo crear el artículo. Intenta de nuevo." };
  if (input.total > 0) await registrar(admin, { itemId: data.id, tipo: "entrada", cantidad: input.total, detalle: "Existencia inicial", appUserId: user.id });
  revalidar();
  return { id: data.id as string };
}

/** Units bought or received: both types add to the total. */
export async function registrarEntrada(id: string, cantidad: number, detalle: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  if (!entero(cantidad)) return { error: "La cantidad debe ser un número entero mayor que 0." };
  const admin = createAdminClient();
  const item = await leerItem(admin, id);
  if (!item) return { error: "El artículo ya no existe." };
  if (!(await cambiarTotal(admin, item, item.total + cantidad))) return { error: CAMBIO_A_LA_VEZ };
  await registrar(admin, { itemId: id, tipo: "entrada", cantidad, detalle, appUserId: user.id });
  revalidar();
  return {};
}

/**
 * Units that leave for good: a consumable used or handed out (optionally to
 * someone), an accessory broken or lost. Units people hold can't leave this
 * way — they have to be returned first.
 */
export async function registrarSalida(id: string, cantidad: number, detalle: string, contactoId?: string | null): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  if (!entero(cantidad)) return { error: "La cantidad debe ser un número entero mayor que 0." };
  const admin = createAdminClient();
  const item = await leerItem(admin, id);
  if (!item) return { error: "El artículo ya no existe." };
  if (contactoId) {
    const { data: c } = await admin.from("contacts").select("status").eq("id", contactoId).maybeSingle();
    if (!c) return { error: "La persona no existe en la Agenda." };
    if (c.status !== "active") return { error: "Solo se puede entregar a personas activas." };
  }
  const asignados = item.tipo === "accesorio" ? await asignadosDe(admin, id) : 0;
  const disponibles = disponiblesDe(item, asignados);
  if (cantidad > disponibles) return { error: `Solo hay ${disponibles} disponibles.` };
  if (!(await cambiarTotal(admin, item, item.total - cantidad))) return { error: CAMBIO_A_LA_VEZ };
  await registrar(admin, { itemId: id, tipo: "salida", cantidad: -cantidad, detalle, contactoId: contactoId || null, appUserId: user.id });
  revalidar();
  return {};
}

export async function asignarAccesorio(id: string, contactoId: string, cantidad: number, notas = ""): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  if (!entero(cantidad)) return { error: "La cantidad debe ser un número entero mayor que 0." };
  const admin = createAdminClient();
  const item = await leerItem(admin, id);
  if (!item) return { error: "El artículo ya no existe." };
  if (item.tipo !== "accesorio") return { error: "Solo los accesorios se asignan a personas." };
  if (!item.activo) return { error: "Este accesorio está inactivo." };
  const { data: c } = await admin.from("contacts").select("status").eq("id", contactoId).maybeSingle();
  if (!c) return { error: "La persona no existe en la Agenda." };
  if (c.status !== "active") return { error: "Solo se puede asignar a personas activas." };

  const disponibles = disponiblesDe(item, await asignadosDe(admin, id));
  if (cantidad > disponibles) return { error: `Solo hay ${disponibles} disponibles.` };
  const { data: fila, error } = await admin
    .from("inv_stock_asignaciones")
    .insert({ item_id: id, contacto_id: contactoId, cantidad, notas: texto(notas), registrado_por: user.id })
    .select("id")
    .single();
  if (error || !fila) return { error: "No se pudo asignar el accesorio. Intenta de nuevo." };
  // Two assignments at once could both pass the check above: re-count and
  // undo ours if together they hand out more than TI owns.
  if ((await asignadosDe(admin, id)) > item.total) {
    await admin.from("inv_stock_asignaciones").delete().eq("id", fila.id);
    return { error: CAMBIO_A_LA_VEZ };
  }
  await registrar(admin, { itemId: id, tipo: "asignacion", cantidad: -cantidad, detalle: texto(notas), contactoId, appUserId: user.id });
  revalidar();
  return {};
}

export async function devolverAccesorio(asignacionId: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  // Only an open assignment is closed, so a double click can't return it twice.
  const { data } = await admin
    .from("inv_stock_asignaciones")
    .update({ devuelto_at: new Date().toISOString() })
    .eq("id", asignacionId)
    .is("devuelto_at", null)
    .select("item_id, contacto_id, cantidad")
    .maybeSingle();
  if (!data) return { error: "Esta asignación ya fue devuelta o no existe." };
  await registrar(admin, { itemId: data.item_id, tipo: "devolucion", cantidad: data.cantidad, contactoId: data.contacto_id, appUserId: user.id });
  revalidar();
  return {};
}

/** A physical count that doesn't match: sets the total by hand, with the reason. */
export async function ajustarStock(id: string, nuevoTotal: number, motivo: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.administrar) return { error: "Solo quien administra el Inventario de TI puede ajustar el stock." };
  if (!Number.isInteger(nuevoTotal) || nuevoTotal < 0) return { error: "El total debe ser un número entero mayor o igual a 0." };
  if (!motivo.trim()) return { error: "Escribe el motivo del ajuste." };
  const admin = createAdminClient();
  const item = await leerItem(admin, id);
  if (!item) return { error: "El artículo ya no existe." };
  if (item.tipo === "accesorio") {
    const asignados = await asignadosDe(admin, id);
    if (nuevoTotal < asignados) return { error: `Hay ${asignados} asignados a personas; el total no puede ser menor.` };
  }
  if (nuevoTotal === item.total) return {};
  if (!(await cambiarTotal(admin, item, nuevoTotal))) return { error: CAMBIO_A_LA_VEZ };
  await registrar(admin, { itemId: id, tipo: "ajuste", cantidad: nuevoTotal - item.total, detalle: motivo, appUserId: user.id });
  revalidar();
  return {};
}

/** Deletes an item without history; one with history is only deactivated so its audit trail survives. */
export async function borrarItem(id: string): Promise<Resultado & { desactivado?: boolean }> {
  const { permisos } = await sesion();
  if (!permisos.administrar) return { error: "Solo quien administra el Inventario de TI puede borrar artículos. Puedes marcarlo como inactivo." };
  const admin = createAdminClient();
  const asignados = await asignadosDe(admin, id);
  if (asignados > 0) return { error: `Hay ${asignados} asignados a personas. Regístralos como devueltos primero.` };
  const { count } = await admin.from("inv_stock_movimientos").select("id", { count: "exact", head: true }).eq("item_id", id);
  if (count) {
    const { error } = await admin.from("inv_stock_items").update({ activo: false, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return { error: "No se pudo desactivar el artículo." };
    revalidar();
    return { desactivado: true };
  }
  const { error } = await admin.from("inv_stock_items").delete().eq("id", id);
  if (error) return { error: "No se pudo borrar el artículo." };
  revalidar();
  return {};
}

/** The accessories a person holds, for the Personas drawer. */
export async function accesoriosDePersona(contactoId: string): Promise<AccesorioDePersona[]> {
  const { permisos } = await sesion();
  if (!permisos.ver) return [];
  const admin = createAdminClient();
  const { data } = await admin
    .from("inv_stock_asignaciones")
    .select("id, cantidad, entregado_at, inv_stock_items(nombre, modelo)")
    .eq("contacto_id", contactoId)
    .is("devuelto_at", null)
    .order("entregado_at", { ascending: false });
  return ((data ?? []) as unknown as { id: string; cantidad: number; entregado_at: string; inv_stock_items: { nombre: string; modelo: string | null } | null }[]).map((a) => ({
    id: a.id,
    nombre: a.inv_stock_items?.nombre ?? "Accesorio",
    modelo: a.inv_stock_items?.modelo ?? null,
    cantidad: a.cantidad,
    entregadoAt: a.entregado_at,
  }));
}
