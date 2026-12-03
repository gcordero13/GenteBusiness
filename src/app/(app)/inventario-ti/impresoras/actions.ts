"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  UMBRAL_MAX,
  UMBRAL_MIN,
  UMBRAL_POR_DEFECTO,
  claveSuministro,
  clavesEnCotizacion,
  correoValido,
  esIPv4,
  normalizarWhatsApp,
  transicionCotizacion,
  umbralValido,
  whatsappValido,
  type CanalCotizacion,
  type DatosImpresoras,
  type EstadoCotizacion,
  type ItemCotizacion,
  type ColorSuministro,
  type MonedaCotizacion,
  type TipoSuministro,
} from "@/lib/inventario/impresoras";
import { DETALLE_SIN_MONITOREO, leerCotizacionesAbiertas, leerImpresoras, leerStockToner, type Admin } from "@/lib/inventario/impresorasServidor";
import { columnasToner, tonerParaSuministro, type CamposToner, type OrigenToner } from "@/lib/inventario/tonerModelo";
import { detalleCambioToner, suministroConStock, type ImpresoraParaStock } from "@/lib/inventario/impresorasStock";
import type { Moneda } from "@/lib/inventario/costos";
import { sendCotizacionEmail } from "@/lib/sendInventarioEmail";
import { PROVEEDOR_SELECT, SIN_PERMISO, cargarDatos, categoriaImpresoras, sesionImpresoras, solicitanteDe, type ProveedorRow } from "./servidor";

// Server side of the Impresoras tab (Inventario de TI, user 2026-12-02).
// Reading needs "Ver"; creating / editing printers and suppliers, sending
// quotes and changing their state need "Editar". Writes go through the
// service role (the tables have no write policies). The agent on SVRVM
// reads the printers; nothing here talks to a printer.

interface Resultado {
  error?: string;
}

const RUTA = "/inventario-ti";
const ESTADOS: EstadoCotizacion[] = ["enviada", "cotizada", "comprada", "cancelada"];
const MAX_ITEMS = 50;
const MAX_MENSAJE = 4000;

const limpio = (v: string | null | undefined, max = 200): string | null => {
  const t = (v ?? "").trim();
  return t ? t.slice(0, max) : null;
};

/** Everything the Impresoras tab needs; null without "Ver". */
export async function cargarImpresoras(): Promise<DatosImpresoras | null> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.ver) return null;
  return cargarDatos(createAdminClient(), permisos, user);
}

// ── Printers ──────────────────────────────────────────────────────────────

export interface ImpresoraInput {
  ip: string;
  /** SNMP community (read-only); empty = "public". */
  comunidad?: string | null;
  ubicacionId: string | null;
  contactoId: string | null;
  proveedorId: string | null;
  umbral: number;
}

export interface NuevaImpresoraInput extends ImpresoraInput {
  nombre: string;
  modelo?: string | null;
  fabricante?: string | null;
  serie?: string | null;
}

export interface EditarImpresoraInput extends ImpresoraInput {
  nombre: string;
  modelo?: string | null;
  fabricante?: string | null;
}

/** Checks the printer's fields; returns the inv_impresoras columns or an error. */
async function validarImpresora(admin: Admin, input: ImpresoraInput, activoId: string | null): Promise<{ fila: Record<string, unknown> } | { error: string }> {
  const ip = (input.ip ?? "").trim();
  if (!esIPv4(ip)) return { error: "Escribe una IP válida, por ejemplo 192.168.30.136." };
  const umbral = Number(input.umbral ?? UMBRAL_POR_DEFECTO);
  if (!umbralValido(umbral)) return { error: `El umbral de alerta debe ser un número entero entre ${UMBRAL_MIN} y ${UMBRAL_MAX}.` };
  const comunidad = limpio(input.comunidad, 60) ?? "public";

  const { data: otra } = await admin.from("inv_impresoras").select("activo_id, activa").eq("ip", ip).maybeSingle();
  const duena = otra as { activo_id: string; activa: boolean } | null;
  if (duena && duena.activo_id !== activoId) {
    return { error: duena.activa ? "Ya hay otra impresora con esa IP." : "Esa IP es de una impresora que ya no se monitorea: cámbiale la IP o vuelve a monitorearla." };
  }
  if (input.ubicacionId) {
    const { data } = await admin.from("inv_ubicaciones").select("id").eq("id", input.ubicacionId).maybeSingle();
    if (!data) return { error: "Esa zona ya no existe. Recarga la página." };
  }
  if (input.contactoId) {
    const { data } = await admin.from("contacts").select("id, status").eq("id", input.contactoId).maybeSingle();
    if (!data) return { error: "Esa persona ya no está en la Agenda." };
    if ((data as { status: string }).status !== "active") return { error: "Esa persona está desactivada en la Agenda." };
  }
  if (input.proveedorId) {
    const { data } = await admin.from("inv_proveedores").select("id, activo").eq("id", input.proveedorId).maybeSingle();
    if (!data) return { error: "Ese proveedor ya no existe. Recarga la página." };
    if (!(data as { activo: boolean }).activo) return { error: "Ese proveedor está desactivado." };
  }
  return {
    fila: {
      ip,
      comunidad,
      ubicacion_id: input.ubicacionId || null,
      contacto_id: input.contactoId || null,
      proveedor_id: input.proveedorId || null,
      umbral,
    },
  };
}

async function registrarEvento(admin: Admin, appUserId: string, activoId: string, tipo: string, detalle: string | null) {
  await admin.from("inv_eventos").insert({ activo_id: activoId, tipo, detalle, app_user_id: appUserId });
}

const errorIp = (mensaje: string) => (mensaje.includes("inv_impresoras_ip_key") ? "Ya hay otra impresora con esa IP." : mensaje);

/** Creates the inventory asset (category "Impresoras") and starts monitoring it. */
export async function crearImpresora(input: NuevaImpresoraInput): Promise<Resultado & { id?: string }> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const nombre = limpio(input.nombre);
  if (!nombre) return { error: "Escribe el nombre de la impresora." };
  const admin = createAdminClient();
  const v = await validarImpresora(admin, input, null);
  if ("error" in v) return v;

  const categoriaId = await categoriaImpresoras(admin);
  const { data: activo, error } = await admin
    .from("inv_activos")
    .insert({
      nombre,
      modelo: limpio(input.modelo),
      fabricante: limpio(input.fabricante),
      serie: limpio(input.serie),
      categoria_id: categoriaId,
      ubicacion_id: input.ubicacionId || null,
      estado: "disponible",
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !activo) return { error: error?.message ?? "No se pudo crear el activo." };
  const id = (activo as { id: string }).id;

  const { error: errorImpresora } = await admin.from("inv_impresoras").insert({ activo_id: id, ...v.fila, activa: true, actualizado_at: new Date().toISOString() });
  if (errorImpresora) {
    // Without its printer row the asset would be a half-made printer: undo it.
    await admin.from("inv_activos").delete().eq("id", id);
    return { error: errorIp(errorImpresora.message) };
  }
  await registrarEvento(admin, user.id, id, "creado", `Impresora monitoreada en ${String(v.fila.ip)}`);
  revalidatePath(RUTA);
  return { id };
}

/** Edits a monitored printer (and its asset's name / model / maker). */
export async function editarImpresora(activoId: string, input: EditarImpresoraInput): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const nombre = limpio(input.nombre);
  if (!nombre) return { error: "Escribe el nombre de la impresora." };
  const admin = createAdminClient();
  const { data: actual } = await admin.from("inv_impresoras").select("activo_id, ip, comunidad").eq("activo_id", activoId).maybeSingle();
  if (!actual) return { error: "Esa impresora ya no existe. Recarga la página." };
  const v = await validarImpresora(admin, input, activoId);
  if ("error" in v) return v;

  const a = actual as { ip: string; comunidad: string };
  const fila: Record<string, unknown> = { ...v.fila };
  // A new address or community: the agent reads it again at once (leer_ya).
  if (a.ip !== v.fila.ip || a.comunidad !== v.fila.comunidad) fila.actualizado_at = new Date().toISOString();
  const { error } = await admin.from("inv_impresoras").update(fila).eq("activo_id", activoId);
  if (error) return { error: errorIp(error.message) };

  const cambiosActivo: Record<string, unknown> = { nombre, updated_at: new Date().toISOString() };
  if (input.modelo !== undefined) cambiosActivo.modelo = limpio(input.modelo);
  if (input.fabricante !== undefined) cambiosActivo.fabricante = limpio(input.fabricante);
  if (input.ubicacionId) cambiosActivo.ubicacion_id = input.ubicacionId;
  await admin.from("inv_activos").update(cambiosActivo).eq("id", activoId);
  await registrarEvento(admin, user.id, activoId, "editado", a.ip !== v.fila.ip ? `IP de impresora: ${String(v.fila.ip)}` : "Datos de impresora");
  revalidatePath(RUTA);
  return {};
}

/** Starts monitoring an existing "Impresoras" asset (or monitors it again). */
export async function monitorearActivo(activoId: string, input: ImpresoraInput): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { data: activo } = await admin.from("inv_activos").select("id, categoria_id").eq("id", activoId).maybeSingle();
  if (!activo) return { error: "Ese activo ya no existe. Recarga la página." };
  const categoriaId = await categoriaImpresoras(admin);
  if (!categoriaId || (activo as { categoria_id: string | null }).categoria_id !== categoriaId) return { error: "Ese activo no es de la categoría Impresoras." };

  const { data: existente } = await admin.from("inv_impresoras").select("activo_id, activa").eq("activo_id", activoId).maybeSingle();
  if ((existente as { activa: boolean } | null)?.activa) return { error: "Esa impresora ya se está monitoreando." };
  const v = await validarImpresora(admin, input, activoId);
  if ("error" in v) return v;

  const fila = { ...v.fila, activa: true, actualizado_at: new Date().toISOString() };
  const { error } = existente
    ? await admin.from("inv_impresoras").update(fila).eq("activo_id", activoId)
    : await admin.from("inv_impresoras").insert({ activo_id: activoId, ...fila });
  if (error) return { error: errorIp(error.message) };
  await registrarEvento(admin, user.id, activoId, "editado", `Impresora monitoreada en ${String(v.fila.ip)}`);
  revalidatePath(RUTA);
  return {};
}

/** Stops monitoring (the asset stays in the inventory; its readings are kept). */
export async function quitarMonitoreo(activoId: string): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { data } = await admin.from("inv_impresoras").update({ activa: false }).eq("activo_id", activoId).select("activo_id");
  if (!data || (data as unknown[]).length === 0) return { error: "Esa impresora ya no existe. Recarga la página." };
  await registrarEvento(admin, user.id, activoId, "editado", DETALLE_SIN_MONITOREO);
  revalidatePath(RUTA);
  return {};
}

/**
 * "Volver a monitorear" a printer taken out of monitoring, as it was (same
 * IP, community, zone and supplier). actualizado_at = now so the agent reads
 * it at once (leer_ya). Refused while another monitored printer has its IP.
 */
export async function reactivarMonitoreo(activoId: string): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { data } = await admin.from("inv_impresoras").select("activo_id, ip, activa").eq("activo_id", activoId).maybeSingle();
  const fila = data as { activo_id: string; ip: string; activa: boolean } | null;
  if (!fila) return { error: "Esa impresora ya no existe. Recarga la página." };
  if (fila.activa) return { error: "Esa impresora ya se está monitoreando." };

  const { data: activo } = await admin.from("inv_activos").select("id, estado").eq("id", activoId).maybeSingle();
  const estado = (activo as { estado: string } | null)?.estado;
  if (!activo) return { error: "Ese activo ya no existe en el inventario. Recarga la página." };
  if (estado === "vendido" || estado === "archivado") return { error: `Esa impresora está ${estado === "vendido" ? "vendida" : "archivada"} en el inventario: no se puede volver a monitorear.` };

  const { data: conIp } = await admin.from("inv_impresoras").select("activo_id").eq("ip", fila.ip).eq("activa", true);
  const otra = ((conIp ?? []) as { activo_id: string }[]).find((o) => o.activo_id !== activoId);
  if (otra) {
    const { data: a } = await admin.from("inv_activos").select("nombre").eq("id", otra.activo_id).maybeSingle();
    const nombre = (a as { nombre: string } | null)?.nombre ?? "otra impresora";
    return { error: `La IP ${fila.ip} ya la usa ${nombre}, que sí se monitorea. Cámbiale la IP a una de las dos (Editar) y vuelve a intentarlo.` };
  }

  const { data: hecha, error } = await admin
    .from("inv_impresoras")
    .update({ activa: true, actualizado_at: new Date().toISOString() })
    .eq("activo_id", activoId)
    .select("activo_id");
  if (error) return { error: errorIp(error.message) };
  if (!hecha || (hecha as unknown[]).length === 0) return { error: "Esa impresora ya no existe. Recarga la página." };
  await registrarEvento(admin, user.id, activoId, "editado", `Se volvió a monitorear la impresora en ${fila.ip}`);
  revalidatePath(RUTA);
  return {};
}

/**
 * The monitored printers with their cartridges (toner, ink, drum), for
 * "Asignar a impresora" in Consumibles; null without "Ver". The link itself
 * is vincularStock.
 */
export async function impresorasParaStock(): Promise<ImpresoraParaStock[] | null> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.ver) return null;
  const impresoras = await leerImpresoras(createAdminClient(), { soloActivas: true });
  return impresoras.map((i) => ({
    activoId: i.activoId,
    nombre: i.nombre,
    modelo: i.modelo,
    modeloReportado: i.modeloReportado,
    ip: i.ip,
    ubicacion: i.ubicacion,
    suministros: i.suministros.filter(suministroConStock),
  }));
}

/** Sets only the supplier of a printer (from the quote dialog, for supplies without one). */
export async function asignarProveedor(activoId: string, proveedorId: string | null): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  if (proveedorId) {
    const { data } = await admin.from("inv_proveedores").select("id, activo").eq("id", proveedorId).maybeSingle();
    if (!data || !(data as { activo: boolean }).activo) return { error: "Ese proveedor no está disponible." };
  }
  const { data } = await admin.from("inv_impresoras").update({ proveedor_id: proveedorId || null }).eq("activo_id", activoId).select("activo_id");
  if (!data || (data as unknown[]).length === 0) return { error: "Esa impresora ya no existe. Recarga la página." };
  revalidatePath(RUTA);
  return {};
}

// ── Suppliers ─────────────────────────────────────────────────────────────

export interface ProveedorInput {
  nombre: string;
  contacto?: string | null;
  whatsapp?: string | null;
  correo?: string | null;
  notas?: string | null;
}

function filaProveedor(input: ProveedorInput): { fila: Record<string, unknown> } | { error: string } {
  const nombre = limpio(input.nombre);
  if (!nombre) return { error: "Escribe el nombre del proveedor." };
  const whatsapp = normalizarWhatsApp(input.whatsapp);
  if (whatsapp && !whatsappValido(whatsapp)) return { error: "El WhatsApp debe tener entre 8 y 15 dígitos con el código de país, por ejemplo 18095551234." };
  const correo = limpio(input.correo, 200);
  if (correo && !correoValido(correo)) return { error: "El correo no es válido." };
  return { fila: { nombre, contacto: limpio(input.contacto), whatsapp, correo: correo?.toLowerCase() ?? null, notas: limpio(input.notas, 1000) } };
}

export async function crearProveedor(input: ProveedorInput): Promise<Resultado & { id?: string }> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const v = filaProveedor(input);
  if ("error" in v) return v;
  const admin = createAdminClient();
  const { data, error } = await admin.from("inv_proveedores").insert({ ...v.fila, activo: true }).select("id").single();
  if (error || !data) return { error: error?.message ?? "No se pudo crear el proveedor." };
  revalidatePath(RUTA);
  return { id: (data as { id: string }).id };
}

export async function editarProveedor(id: string, input: ProveedorInput & { activo?: boolean }): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const v = filaProveedor(input);
  if ("error" in v) return v;
  const admin = createAdminClient();
  const fila = { ...v.fila, ...(typeof input.activo === "boolean" ? { activo: input.activo } : {}) };
  const { data, error } = await admin.from("inv_proveedores").update(fila).eq("id", id).select("id");
  if (error) return { error: error.message };
  if (!data || (data as unknown[]).length === 0) return { error: "Ese proveedor ya no existe. Recarga la página." };
  revalidatePath(RUTA);
  return {};
}

/** Suppliers keep their quotes' history: they are deactivated, never deleted. */
export async function desactivarProveedor(id: string): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { data } = await admin.from("inv_proveedores").update({ activo: false }).eq("id", id).select("id");
  if (!data || (data as unknown[]).length === 0) return { error: "Ese proveedor ya no existe. Recarga la página." };
  revalidatePath(RUTA);
  return {};
}

// ── Quotes ────────────────────────────────────────────────────────────────

export interface CotizacionInput {
  proveedor_id: string;
  canal: CanalCotizacion;
  items: { activo_id: string; suministro_indice: number; cantidad: number }[];
  /** The message as TI left it (pre-written, editable). */
  mensaje: string;
}

/**
 * Records a quote request. By email the server sends it to the supplier
 * (reply-to = whoever sends it); by WhatsApp it is only recorded and the
 * screen opens wa.me with the message. Printer, supply and level are read
 * here, not taken from the screen.
 */
export async function crearCotizacion(input: CotizacionInput): Promise<Resultado & { id?: string }> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  if (input.canal !== "whatsapp" && input.canal !== "correo") return { error: "Canal no válido." };
  const mensaje = (input.mensaje ?? "").trim();
  if (!mensaje) return { error: "Escribe el mensaje para el proveedor." };
  if (mensaje.length > MAX_MENSAJE) return { error: "El mensaje es demasiado largo." };
  if (!Array.isArray(input.items) || input.items.length === 0) return { error: "Elige al menos un suministro." };
  if (input.items.length > MAX_ITEMS) return { error: "Demasiados suministros en una sola cotización." };
  for (const it of input.items) {
    if (!it || typeof it.activo_id !== "string" || !Number.isInteger(it.suministro_indice)) return { error: "Suministro no válido." };
    if (!Number.isInteger(it.cantidad) || it.cantidad < 1 || it.cantidad > 999) return { error: "La cantidad debe ser un número entero entre 1 y 999." };
  }
  const claves = input.items.map((it) => claveSuministro(it.activo_id, it.suministro_indice));
  if (new Set(claves).size !== claves.length) return { error: "Hay un suministro repetido." };

  const admin = createAdminClient();
  const { data: p } = await admin.from("inv_proveedores").select(PROVEEDOR_SELECT).eq("id", input.proveedor_id).maybeSingle();
  const proveedor = p as ProveedorRow | null;
  if (!proveedor) return { error: "Ese proveedor ya no existe. Recarga la página." };
  if (!proveedor.activo) return { error: "Ese proveedor está desactivado." };
  if (input.canal === "whatsapp" && !whatsappValido(proveedor.whatsapp)) return { error: `${proveedor.nombre} no tiene WhatsApp registrado.` };
  if (input.canal === "correo" && !correoValido(proveedor.correo)) return { error: `${proveedor.nombre} no tiene correo registrado.` };

  // The printers and supplies as they are now.
  const ids = [...new Set(input.items.map((it) => it.activo_id))];
  const [{ data: activos }, { data: impresoras }, { data: suministros }, abiertas] = await Promise.all([
    admin.from("inv_activos").select("id, nombre, modelo").in("id", ids),
    admin.from("inv_impresoras").select("activo_id, modelo_reportado").in("activo_id", ids),
    admin.from("inv_impresora_suministros").select("activo_id, indice, nombre, porcentaje").in("activo_id", ids),
    leerCotizacionesAbiertas(admin),
  ]);
  const activoDe = new Map(((activos ?? []) as { id: string; nombre: string; modelo: string | null }[]).map((a) => [a.id, a]));
  const impresoraDe = new Map(((impresoras ?? []) as { activo_id: string; modelo_reportado: string | null }[]).map((i) => [i.activo_id, i]));
  const suministroDe = new Map(
    ((suministros ?? []) as { activo_id: string; indice: number; nombre: string; porcentaje: number | null }[]).map((s) => [claveSuministro(s.activo_id, s.indice), s]),
  );
  const yaEnCotizacion = clavesEnCotizacion(abiertas);

  const items: ItemCotizacion[] = [];
  for (const it of input.items) {
    const clave = claveSuministro(it.activo_id, it.suministro_indice);
    const impresora = impresoraDe.get(it.activo_id);
    const activo = activoDe.get(it.activo_id);
    const s = suministroDe.get(clave);
    if (!impresora || !activo || !s) return { error: "Uno de los suministros ya no existe. Recarga la página." };
    if (yaEnCotizacion.has(clave)) return { error: `${s.nombre} de ${activo.nombre} ya está en una cotización abierta.` };
    items.push({
      activo_id: it.activo_id,
      impresora: activo.nombre,
      modelo: activo.modelo ?? impresora.modelo_reportado,
      suministro_indice: it.suministro_indice,
      suministro: s.nombre,
      porcentaje: s.porcentaje,
      cantidad: it.cantidad,
    });
  }

  if (input.canal === "correo") {
    const solicitante = await solicitanteDe(admin, user);
    try {
      await sendCotizacionEmail({ to: proveedor.correo as string, replyTo: solicitante.email, proveedor: proveedor.nombre, solicitante: solicitante.nombre, mensaje });
    } catch (e) {
      return { error: `No se pudo enviar el correo${e instanceof Error && e.message ? `: ${e.message}` : "."}` };
    }
  }

  const ahora = new Date().toISOString();
  const { data, error } = await admin
    .from("inv_cotizaciones")
    .insert({ proveedor_id: proveedor.id, canal: input.canal, estado: "enviada", items, mensaje, creado_por: user.id, created_at: ahora, actualizado_at: ahora })
    .select("id")
    .single();
  if (error || !data) return { error: error?.message ?? "No se pudo registrar la cotización." };
  revalidatePath(RUTA);
  return { id: (data as { id: string }).id };
}

/** enviada → cotizada (amount and currency optional) → comprada / cancelada. */
export async function cambiarEstadoCotizacion(
  id: string,
  estado: EstadoCotizacion,
  monto?: number | null,
  moneda?: MonedaCotizacion | null,
  notas?: string | null,
): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  if (!ESTADOS.includes(estado)) return { error: "Estado no válido." };
  if (monto !== undefined && monto !== null && (!Number.isFinite(monto) || monto < 0)) return { error: "El monto no es válido." };
  if (moneda !== undefined && moneda !== null && moneda !== "DOP" && moneda !== "USD") return { error: "Moneda no válida." };

  const admin = createAdminClient();
  const { data: actual } = await admin.from("inv_cotizaciones").select("id, estado, monto, moneda").eq("id", id).maybeSingle();
  if (!actual) return { error: "Esa cotización ya no existe. Recarga la página." };
  const a = actual as { estado: EstadoCotizacion; monto: number | string | null; moneda: MonedaCotizacion | null };
  if (!transicionCotizacion(a.estado, estado)) return { error: "Esa cotización ya está cerrada o no puede volver a ese estado." };

  const cambios: Record<string, unknown> = { estado, actualizado_at: new Date().toISOString() };
  if (monto !== undefined) {
    cambios.monto = monto === null ? null : Math.round(monto * 100) / 100;
    cambios.moneda = monto === null ? null : (moneda ?? a.moneda ?? "DOP");
  } else if (moneda !== undefined) {
    cambios.moneda = moneda;
  }
  if (notas !== undefined) cambios.notas = limpio(notas, 1000);
  const { error } = await admin.from("inv_cotizaciones").update(cambios).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(RUTA);
  return {};
}

// ── Warehouse toner (2026-12-03) ──────────────────────────────────────────
// Each printer supply can be linked to the stock item of its cartridge; the
// agent route then takes one unit out when it sees the cartridge replaced.

async function leerSuministro(admin: Admin, activoId: string, indice: number) {
  const { data } = await admin.from("inv_impresora_suministros").select("*").eq("activo_id", activoId).eq("indice", indice).maybeSingle();
  return data as { activo_id: string; indice: number; nombre: string; tipo: TipoSuministro; color?: ColorSuministro | null; stock_item_id?: string | null } | null;
}

/**
 * The consumable a printer supply would use by model alone (its own link
 * ignored): its reported model, else the inventory's, against every
 * consumable's "Modelos de impresora compatibles". null: none or several.
 */
async function itemDelModelo(admin: Admin, activoId: string, s: { tipo: TipoSuministro; color?: ColorSuministro | null }): Promise<string | null> {
  const [{ data: impresora }, { data: activo }, { data: suministros }, stock] = await Promise.all([
    admin.from("inv_impresoras").select("activo_id, modelo_reportado").eq("activo_id", activoId).maybeSingle(),
    admin.from("inv_activos").select("id, modelo").eq("id", activoId).maybeSingle(),
    admin.from("inv_impresora_suministros").select("indice, tipo").eq("activo_id", activoId),
    leerStockToner(admin),
  ]);
  const conModelo = {
    modelo: (activo as { modelo?: string | null } | null)?.modelo ?? null,
    modeloReportado: (impresora as { modelo_reportado?: string | null } | null)?.modelo_reportado ?? null,
    suministros: (suministros ?? []) as { tipo: TipoSuministro }[],
  };
  return tonerParaSuministro(conModelo, { tipo: s.tipo, color: s.color ?? null, stockItemId: null }, stock).itemId;
}

async function leerConsumible(admin: Admin, id: string) {
  const { data } = await admin.from("inv_stock_items").select("id, tipo, nombre, activo, total").eq("id", id).maybeSingle();
  return data as { id: string; tipo: string; nombre: string; activo: boolean; total: number } | null;
}

/**
 * Links a printer supply to a warehouse consumable: an exception to the
 * consumable of its model. null removes the exception ("Usar el del
 * modelo"), so the supply uses its model's consumable again, if any.
 */
export async function vincularStock(activoId: string, indice: number, stockItemId: string | null): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  if (!Number.isInteger(indice)) return { error: "Suministro no válido." };
  const admin = createAdminClient();
  const s = await leerSuministro(admin, activoId, indice);
  if (!s) return { error: "Ese suministro ya no existe. Recarga la página." };
  if (stockItemId) {
    if (!suministroConStock(s)) return { error: "Solo el tóner, la tinta y el tambor se vinculan al almacén." };
    const item = await leerConsumible(admin, stockItemId);
    if (!item || item.tipo !== "consumible") return { error: "Ese artículo del almacén ya no existe. Recarga la página." };
    if (!item.activo && item.id !== s.stock_item_id) return { error: "Ese artículo del almacén está inactivo." };
  }
  const { error } = await admin
    .from("inv_impresora_suministros")
    .update({ stock_item_id: stockItemId || null })
    .eq("activo_id", activoId)
    .eq("indice", indice);
  if (error) return { error: "No se pudo vincular el tóner. Intenta de nuevo." };
  revalidatePath(RUTA);
  return {};
}

export interface TonerAlmacenInput extends CamposToner {
  nombre: string;
  modelo?: string | null;
  /** Free text, kept for reference (the models decide which printers use it). */
  compatibleCon?: string | null;
  total: number;
  minimo: number;
  costoUnitario?: number | null;
  moneda?: Moneda;
}

const CATEGORIA_STOCK: Record<TipoSuministro, string> = { toner: "Tóner", tinta: "Tinta", tambor: "Tambor", residuos: "Otros", otro: "Otros" };

/**
 * "+ Registrar tóner en almacén": creates the consumable (its initial units
 * as an entrada) with the printer models it fits, its color and type. When
 * the supply's model then resolves to it, every printer of that model uses
 * it and the supply keeps no link of its own (origen "modelo"); otherwise
 * the supply is linked to it as an exception (origen "impresora").
 */
export async function crearTonerAlmacen(activoId: string, indice: number, input: TonerAlmacenInput): Promise<Resultado & { id?: string; origen?: OrigenToner }> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const nombre = limpio(input.nombre);
  if (!nombre) return { error: "Escribe el nombre del tóner." };
  if (!Number.isInteger(input.total) || input.total < 0) return { error: "Las unidades en almacén deben ser un número entero mayor o igual a 0." };
  if (!Number.isInteger(input.minimo) || input.minimo < 0) return { error: "El mínimo debe ser un número entero mayor o igual a 0." };
  const costo = input.costoUnitario ?? null;
  if (costo !== null && (!Number.isFinite(costo) || costo < 0)) return { error: "El costo unitario no es válido." };
  const moneda = input.moneda ?? "DOP";
  if (moneda !== "DOP" && moneda !== "USD") return { error: "Moneda no válida." };
  const toner = columnasToner(input);
  if ("error" in toner) return { error: toner.error };

  const admin = createAdminClient();
  const s = await leerSuministro(admin, activoId, indice);
  if (!s) return { error: "Ese suministro ya no existe. Recarga la página." };
  if (!suministroConStock(s)) return { error: "Solo el tóner, la tinta y el tambor se vinculan al almacén." };

  const { data, error } = await admin
    .from("inv_stock_items")
    .insert({
      ...toner.fila,
      tipo: "consumible",
      nombre,
      categoria: CATEGORIA_STOCK[s.tipo],
      modelo: limpio(input.modelo),
      compatible_con: limpio(input.compatibleCon),
      unidad: "unidad",
      total: input.total,
      minimo: input.minimo,
      costo_unitario: costo === null ? null : Math.round(costo * 100) / 100,
      moneda,
      activo: true,
      updated_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) return { error: "No se pudo registrar el tóner en el almacén. Intenta de nuevo." };
  const id = (data as { id: string }).id;
  if (input.total > 0) {
    await admin.from("inv_stock_movimientos").insert({ item_id: id, tipo: "entrada", cantidad: input.total, detalle: "Existencia inicial", app_user_id: user.id });
  }
  // By model when its models make it this supply's consumable; else an exception for this printer.
  const origen: OrigenToner = (await itemDelModelo(admin, activoId, s)) === id ? "modelo" : "impresora";
  const { error: errorVinculo } = await admin
    .from("inv_impresora_suministros")
    .update({ stock_item_id: origen === "modelo" ? null : id })
    .eq("activo_id", activoId)
    .eq("indice", indice);
  if (errorVinculo) return { error: "El tóner quedó en el almacén, pero no se pudo vincular. Elígelo en la lista." };
  revalidatePath(RUTA);
  return { id, origen };
}

interface CambioPendienteRow {
  id: string;
  activo_id: string;
  suministro_indice: number;
  suministro: string;
  stock_item_id: string | null;
  porcentaje_antes: number | null;
  porcentaje_despues: number | null;
  detectado_at: string;
  movimiento_id: string | null;
  sin_existencia: boolean;
  regularizado_at: string | null;
}

/**
 * A cartridge change recorded "sin existencia": the unit was used but never
 * entered. Registers that entry (an 'entrada' of 1) WITHOUT changing the
 * total — the exit already happened. A change without a linked item needs
 * `stockItemId`: its exit is recorded now too (also without touching the
 * total) and the supply is linked to that item if it has none.
 */
export async function registrarEntradaFaltante(cambioId: string, stockItemId?: string | null): Promise<Resultado> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { data } = await admin
    .from("inv_impresora_cambios")
    .select("id, activo_id, suministro_indice, suministro, stock_item_id, porcentaje_antes, porcentaje_despues, detectado_at, movimiento_id, sin_existencia, regularizado_at")
    .eq("id", cambioId)
    .maybeSingle();
  const cambio = data as CambioPendienteRow | null;
  if (!cambio) return { error: "Ese cambio de tóner ya no existe. Recarga la página." };
  if (!cambio.sin_existencia || cambio.regularizado_at) return { error: "Ese cambio ya tiene su entrada registrada." };
  const itemId = cambio.stock_item_id ?? stockItemId ?? null;
  if (!itemId) return { error: "Elige el tóner del almacén para registrar la entrada." };
  const item = await leerConsumible(admin, itemId);
  if (!item || item.tipo !== "consumible") return { error: "Ese artículo del almacén ya no existe. Recarga la página." };

  // Claimed first, so a double click can't register it twice.
  const { data: tomado } = await admin
    .from("inv_impresora_cambios")
    .update({ regularizado_at: new Date().toISOString() })
    .eq("id", cambio.id)
    .is("regularizado_at", null)
    .select("id")
    .maybeSingle();
  if (!tomado) return { error: "Ese cambio ya tiene su entrada registrada." };
  const soltar = async () => {
    await admin.from("inv_impresora_cambios").update({ regularizado_at: null }).eq("id", cambio.id);
    return { error: "No se pudo registrar la entrada. Intenta de nuevo." };
  };

  const { data: activo } = await admin.from("inv_activos").select("id, nombre").eq("id", cambio.activo_id).maybeSingle();
  const impresora = (activo as { nombre: string } | null)?.nombre ?? "la impresora";
  const cuando = new Intl.DateTimeFormat("es-DO", { timeZone: "America/Santo_Domingo", day: "numeric", month: "short", year: "numeric" }).format(new Date(cambio.detectado_at));

  const cambios: Record<string, unknown> = {};
  if (!cambio.stock_item_id) {
    // The exit was never written to the warehouse: record it now (total untouched).
    const { data: salida, error } = await admin
      .from("inv_stock_movimientos")
      .insert({
        item_id: itemId,
        tipo: "salida",
        cantidad: -1,
        detalle: detalleCambioToner(impresora, cambio.suministro, cambio.porcentaje_antes, cambio.porcentaje_despues),
        sin_existencia: true,
        app_user_id: user.id,
        created_at: cambio.detectado_at,
      })
      .select("id")
      .single();
    if (error || !salida) return soltar();
    cambios.stock_item_id = itemId;
    cambios.movimiento_id = (salida as { id: string }).id;
  }
  const { data: entrada, error } = await admin
    .from("inv_stock_movimientos")
    .insert({
      item_id: itemId,
      tipo: "entrada",
      cantidad: 1,
      detalle: `Entrada no registrada: cartucho usado en ${impresora} (${cambio.suministro}) el ${cuando}`,
      app_user_id: user.id,
    })
    .select("id")
    .single();
  if (error || !entrada) return soltar();
  cambios.entrada_movimiento_id = (entrada as { id: string }).id;
  await admin.from("inv_impresora_cambios").update(cambios).eq("id", cambio.id);

  // The next change of this supply takes its unit from that item: by its
  // model already, or else as an exception for this printer.
  if (!cambio.stock_item_id) {
    const s = await leerSuministro(admin, cambio.activo_id, cambio.suministro_indice);
    if (s && !s.stock_item_id && (await itemDelModelo(admin, cambio.activo_id, s)) !== itemId) {
      await admin.from("inv_impresora_suministros").update({ stock_item_id: itemId }).eq("activo_id", cambio.activo_id).eq("indice", cambio.suministro_indice);
    }
  }
  revalidatePath(RUTA);
  return {};
}

// ── Zones (2026-12-03) ────────────────────────────────────────────────────
// "Editar" creates and renames zones from the Impresoras tab; deleting them
// and choosing the warehouse stay in Ajustes ("Administrar").

export interface ZonaInput {
  id?: string;
  nombre: string;
  /** Optional, e.g. "Piso 2, junto a RRHH". */
  descripcion?: string | null;
}

const ZONA_DUPLICADA = "Ya hay una zona con ese nombre.";
/** % and _ are wildcards for ilike: written literally. */
const literalIlike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function guardarZonaImpresoras(input: ZonaInput): Promise<Resultado & { id?: string }> {
  const { user, permisos } = await sesionImpresoras();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const nombre = limpio(input.nombre, 80);
  if (!nombre) return { error: "Escribe el nombre de la zona." };
  const descripcion = limpio(input.descripcion, 200);
  const admin = createAdminClient();

  const { data: iguales } = await admin.from("inv_ubicaciones").select("id, nombre").ilike("nombre", literalIlike(nombre));
  if (((iguales ?? []) as { id: string }[]).some((z) => z.id !== input.id)) return { error: ZONA_DUPLICADA };

  if (input.id) {
    const { data: actual } = await admin.from("inv_ubicaciones").select("*").eq("id", input.id).maybeSingle();
    if (!actual) return { error: "Esa zona ya no existe. Recarga la página." };
    const fila: Record<string, unknown> = { nombre };
    // descripcion only exists after migration 20261203110000.
    if (descripcion !== null || "descripcion" in (actual as Record<string, unknown>)) fila.descripcion = descripcion;
    const { error } = await admin.from("inv_ubicaciones").update(fila).eq("id", input.id);
    if (error) return { error: error.message.includes("duplicate") ? ZONA_DUPLICADA : "No se pudo guardar la zona." };
    revalidatePath(RUTA);
    return { id: input.id };
  }

  const { data, error } = await admin
    .from("inv_ubicaciones")
    .insert({ nombre, ...(descripcion !== null ? { descripcion } : {}) })
    .select("id")
    .single();
  if (error || !data) return { error: error?.message.includes("duplicate") ? ZONA_DUPLICADA : "No se pudo crear la zona." };
  revalidatePath(RUTA);
  return { id: (data as { id: string }).id };
}
