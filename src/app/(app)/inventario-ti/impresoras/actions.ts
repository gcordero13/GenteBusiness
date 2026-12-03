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
  type MonedaCotizacion,
} from "@/lib/inventario/impresoras";
import { leerCotizacionesAbiertas, type Admin } from "@/lib/inventario/impresorasServidor";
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
  await registrarEvento(admin, user.id, activoId, "editado", "Se dejó de monitorear la impresora");
  revalidatePath(RUTA);
  return {};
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
