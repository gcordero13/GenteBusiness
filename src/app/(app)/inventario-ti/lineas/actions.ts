"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Moneda } from "@/lib/inventario/costos";
import type { PermisosInventario } from "@/lib/inventario/tipos";
import { nombrePlan, normalizarIccid, normalizarNumero, type EstadoLinea, type EventoLinea, type Linea, type PlanLinea } from "./modelo";

// Líneas (SIM) of the IT inventory (user, 2026-12-01). A line is its own
// record, not a GSB asset: number, ICCID, operator and a plan from an
// editable catalog; held by a person or a seat and INSTALLED in a phone /
// tablet / GPS of the inventory. Every move is written to inv_lineas_historial
// so plan changes and who had it are never lost. Writes go through the
// service role after checking the module's flags here (the tables only have
// read policies).

type Admin = ReturnType<typeof createAdminClient>;
interface Resultado {
  error?: string;
}

const SIN_PERMISO = "No tienes permiso para hacer esto en el Inventario de TI.";
// Assets a SIM can't go into any more: they're gone or retired.
const ACTIVOS_NO_INSTALABLES = new Set(["archivado", "vendido", "robado"]);
const ESTADOS: EstadoLinea[] = ["activa", "disponible", "suspendida", "cancelada"];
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

const limpio = (s: string | null | undefined) => {
  const t = (s ?? "").trim();
  return t ? t : null;
};

async function registrar(admin: Admin, appUserId: string, lineaId: string, eventos: { tipo: string; detalle: string }[]) {
  if (!eventos.length) return;
  await admin.from("inv_lineas_historial").insert(eventos.map((e) => ({ linea_id: lineaId, tipo: e.tipo, detalle: e.detalle, app_user_id: appUserId })));
}

/** Postgres unique violations, told the way TI would read them. */
function errorUnico(error: { code?: string; message?: string } | null, porDefecto: string): string {
  if (error?.code === "23505") {
    const m = error.message ?? "";
    if (m.includes("iccid")) return "Ya existe una línea con ese ICCID.";
    if (m.includes("numero")) return "Ya existe una línea con ese número.";
    if (m.includes("operador")) return "Ya existe un plan con ese nombre para ese operador.";
    return "Ya existe un registro igual.";
  }
  return error?.message ?? porDefecto;
}

// ── Reading ─────────────────────────────────────────────────────────────

interface PlanRow {
  id: string;
  operador: string;
  nombre: string;
  datos_gb: number | string | null;
  minutos: number | null;
  precio: number | string;
  moneda: Moneda;
  activo: boolean;
}

interface LineaRow {
  id: string;
  numero: string;
  iccid: string | null;
  operador: string;
  plan_id: string | null;
  estado: EstadoLinea;
  contacto_id: string | null;
  puesto: string | null;
  company_id: string | null;
  instalada_en_activo_id: string | null;
  notas: string | null;
  updated_at: string;
}

const PLAN_SELECT = "id, operador, nombre, datos_gb, minutos, precio, moneda, activo";
const LINEA_SELECT = "id, numero, iccid, operador, plan_id, estado, contacto_id, puesto, company_id, instalada_en_activo_id, notas, updated_at";

const aPlan = (p: PlanRow, lineas: number): PlanLinea => ({
  id: p.id,
  operador: p.operador,
  nombre: p.nombre,
  datosGb: p.datos_gb == null ? null : Number(p.datos_gb),
  minutos: p.minutos,
  precio: Number(p.precio),
  moneda: p.moneda,
  activo: p.activo,
  lineas,
});

export interface DatosLineas {
  lineas: Linea[];
  planes: PlanLinea[];
  /** RD$ per US$ (inv_costos_ajustes) to bring USD plans to pesos. */
  tasaUsd: number;
}

export async function cargarLineas(): Promise<DatosLineas | null> {
  const { permisos } = await sesion();
  if (!permisos.ver) return null;
  const admin = createAdminClient();
  const [{ data: ls, error }, { data: ps }, { data: aj }] = await Promise.all([
    admin.from("inv_lineas").select(LINEA_SELECT).order("numero").limit(5000),
    admin.from("inv_planes_linea").select(PLAN_SELECT).order("operador").order("nombre"),
    admin.from("inv_costos_ajustes").select("tasa_usd").maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const filas = (ls ?? []) as LineaRow[];

  const contactoIds = [...new Set(filas.map((f) => f.contacto_id).filter((x): x is string => !!x))];
  const activoIds = [...new Set(filas.map((f) => f.instalada_en_activo_id).filter((x): x is string => !!x))];
  const [{ data: cs }, { data: as }] = await Promise.all([
    contactoIds.length ? admin.from("contacts").select("id, first_name, last_name").in("id", contactoIds) : Promise.resolve({ data: [] }),
    activoIds.length ? admin.from("inv_activos").select("id, nombre, etiqueta, imei").in("id", activoIds) : Promise.resolve({ data: [] }),
  ]);
  const persona = new Map(((cs ?? []) as { id: string; first_name: string; last_name: string }[]).map((c) => [c.id, `${c.first_name} ${c.last_name}`.trim()]));
  const activo = new Map(((as ?? []) as { id: string; nombre: string; etiqueta: string; imei: string | null }[]).map((a) => [a.id, a]));

  // A cancelled line no longer uses its plan, so it doesn't count towards it.
  const usoPlan = new Map<string, number>();
  for (const f of filas) if (f.plan_id && f.estado !== "cancelada") usoPlan.set(f.plan_id, (usoPlan.get(f.plan_id) ?? 0) + 1);
  // But any line (even cancelled) keeps a plan from being deleted.
  const planes = ((ps ?? []) as PlanRow[]).map((p) => aPlan(p, usoPlan.get(p.id) ?? 0));
  const planDe = new Map(planes.map((p) => [p.id, p]));

  return {
    tasaUsd: Number((aj as { tasa_usd: number | string } | null)?.tasa_usd ?? TASA_POR_DEFECTO) || TASA_POR_DEFECTO,
    planes,
    lineas: filas.map((f) => {
      const a = f.instalada_en_activo_id ? activo.get(f.instalada_en_activo_id) : undefined;
      return {
        id: f.id,
        numero: f.numero,
        iccid: f.iccid,
        operador: f.operador,
        planId: f.plan_id,
        plan: f.plan_id ? (planDe.get(f.plan_id) ?? null) : null,
        estado: f.estado,
        contactoId: f.contacto_id,
        persona: f.contacto_id ? (persona.get(f.contacto_id) ?? "Persona") : null,
        puesto: f.puesto,
        empresaId: f.company_id,
        activo: a ? { id: a.id, nombre: a.nombre, etiqueta: a.etiqueta, imei: a.imei } : null,
        notas: f.notas,
        actualizadaAt: f.updated_at,
      };
    }),
  };
}

/** The history of one line, newest first (loaded when its drawer opens). */
export async function historialLinea(id: string): Promise<EventoLinea[]> {
  const { permisos } = await sesion();
  if (!permisos.ver) return [];
  const admin = createAdminClient();
  const { data } = await admin.from("inv_lineas_historial").select("id, tipo, detalle, app_user_id, created_at").eq("linea_id", id).order("created_at", { ascending: false });
  const filas = (data ?? []) as { id: string; tipo: string; detalle: string | null; app_user_id: string | null; created_at: string }[];

  // Who did it: their Agenda name when they have one, else the account's.
  const userIds = [...new Set(filas.map((f) => f.app_user_id).filter((x): x is string => !!x))];
  const quien = new Map<string, string>();
  if (userIds.length) {
    const { data: us } = await admin.from("app_users").select("id, email, full_name").in("id", userIds);
    const usuarios = (us ?? []) as { id: string; email: string; full_name: string | null }[];
    const { data: cs } = await admin.from("contacts").select("email, first_name, last_name").in("email", usuarios.map((u) => u.email));
    const porEmail = new Map(((cs ?? []) as { email: string; first_name: string; last_name: string }[]).map((c) => [c.email.toLowerCase(), `${c.first_name} ${c.last_name}`.trim()]));
    for (const u of usuarios) quien.set(u.id, porEmail.get(u.email.toLowerCase()) ?? u.full_name ?? u.email);
  }
  return filas.map((f) => ({ id: f.id, tipo: f.tipo, detalle: f.detalle, quien: f.app_user_id ? (quien.get(f.app_user_id) ?? null) : null, fecha: f.created_at }));
}

/** The lines installed in an asset, for its drawer (dual-SIM phones can have two). */
export async function lineasDeActivo(activoId: string): Promise<{ id: string; numero: string; operador: string; plan: string | null }[]> {
  const { permisos } = await sesion();
  if (!permisos.ver) return [];
  const admin = createAdminClient();
  const { data } = await admin
    .from("inv_lineas")
    .select("id, numero, operador, estado, inv_planes_linea(nombre)")
    .eq("instalada_en_activo_id", activoId)
    .neq("estado", "cancelada")
    .order("numero");
  return ((data ?? []) as unknown as { id: string; numero: string; operador: string; inv_planes_linea: { nombre: string } | null }[]).map((l) => ({
    id: l.id,
    numero: l.numero,
    operador: l.operador,
    plan: l.inv_planes_linea?.nombre ?? null,
  }));
}

// ── Plans catalog ───────────────────────────────────────────────────────

export interface PlanInput {
  id?: string;
  operador: string;
  nombre: string;
  datosGb: number | null;
  /** null = unknown, -1 = unlimited, 0 = data only */
  minutos: number | null;
  precio: number;
  moneda: Moneda;
  activo: boolean;
}

export async function guardarPlan(input: PlanInput): Promise<Resultado & { id?: string }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.administrar) return { error: SIN_PERMISO };
  const operador = limpio(input.operador);
  const nombre = limpio(input.nombre);
  if (!operador) return { error: "Indica el operador." };
  if (!nombre) return { error: "Indica el nombre del plan." };
  if (input.datosGb != null && (!Number.isFinite(input.datosGb) || input.datosGb < 0)) return { error: "Los datos (GB) no son válidos." };
  if (input.minutos != null && (!Number.isInteger(input.minutos) || input.minutos < -1)) return { error: "Los minutos no son válidos." };
  if (!Number.isFinite(input.precio) || input.precio < 0) return { error: "El precio no es válido." };
  if (input.moneda !== "DOP" && input.moneda !== "USD") return { error: "La moneda no es válida." };

  const admin = createAdminClient();
  const fila = { operador, nombre, datos_gb: input.datosGb, minutos: input.minutos, precio: input.precio, moneda: input.moneda, activo: input.activo };
  if (input.id) {
    // Lines must share their plan's operator, so a plan in use keeps its operator.
    const { data: antes } = await admin.from("inv_planes_linea").select("operador").eq("id", input.id).maybeSingle();
    if (!antes) return { error: "El plan ya no existe." };
    if (antes.operador !== operador) {
      const { count } = await admin.from("inv_lineas").select("id", { count: "exact", head: true }).eq("plan_id", input.id);
      if (count) return { error: "Este plan tiene líneas: no se puede cambiar su operador." };
    }
    const { error } = await admin.from("inv_planes_linea").update(fila).eq("id", input.id);
    if (error) return { error: errorUnico(error, "No se pudo guardar el plan.") };
    revalidar();
    return { id: input.id };
  }
  const { data, error } = await admin.from("inv_planes_linea").insert(fila).select("id").single();
  if (error || !data) return { error: errorUnico(error, "No se pudo guardar el plan.") };
  revalidar();
  return { id: data.id };
}

/** Only a plan no line has ever pointed to can go; otherwise deactivate it. */
export async function borrarPlan(id: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.administrar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { count } = await admin.from("inv_lineas").select("id", { count: "exact", head: true }).eq("plan_id", id);
  if (count) return { error: "Este plan tiene líneas. Desactívalo en lugar de borrarlo." };
  const { error } = await admin.from("inv_planes_linea").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidar();
  return {};
}

// ── Lines ───────────────────────────────────────────────────────────────

export interface LineaInput {
  id?: string;
  numero: string;
  iccid: string | null;
  operador: string;
  planId: string | null;
  companyId: string | null;
  notas: string | null;
}

async function plan(admin: Admin, id: string | null): Promise<{ id: string; operador: string; nombre: string; activo: boolean } | null> {
  if (!id) return null;
  const { data } = await admin.from("inv_planes_linea").select("id, operador, nombre, activo").eq("id", id).maybeSingle();
  return (data as { id: string; operador: string; nombre: string; activo: boolean } | null) ?? null;
}

async function linea(admin: Admin, id: string): Promise<LineaRow | null> {
  const { data } = await admin.from("inv_lineas").select(LINEA_SELECT).eq("id", id).maybeSingle();
  return (data as LineaRow | null) ?? null;
}

export async function guardarLinea(input: LineaInput): Promise<Resultado & { id?: string }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const numero = normalizarNumero(input.numero);
  if (!numero) return { error: "Escribe un número de teléfono válido." };
  const iccid = input.iccid?.trim() ? normalizarIccid(input.iccid) : null;
  if (input.iccid?.trim() && !iccid) return { error: "El ICCID debe tener entre 18 y 22 dígitos." };
  const operador = limpio(input.operador);
  if (!operador) return { error: "Indica el operador." };

  const admin = createAdminClient();
  const nuevo = await plan(admin, input.planId);
  if (input.planId && !nuevo) return { error: "El plan ya no existe." };
  if (nuevo && nuevo.operador !== operador) return { error: `El plan «${nuevo.nombre}» es de ${nuevo.operador}, no de ${operador}.` };

  const fila = {
    numero,
    iccid,
    operador,
    plan_id: nuevo?.id ?? null,
    company_id: input.companyId || null,
    notas: limpio(input.notas),
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const antes = await linea(admin, input.id);
    if (!antes) return { error: "La línea ya no existe." };
    const { error } = await admin.from("inv_lineas").update(fila).eq("id", input.id);
    if (error) return { error: errorUnico(error, "No se pudo guardar la línea.") };
    const eventos: { tipo: string; detalle: string }[] = [];
    const cambios = [
      antes.numero !== numero && `número ${antes.numero} → ${numero}`,
      (antes.iccid ?? null) !== iccid && `ICCID ${antes.iccid ?? "—"} → ${iccid ?? "—"}`,
      antes.operador !== operador && `operador ${antes.operador} → ${operador}`,
    ].filter(Boolean);
    if (cambios.length) eventos.push({ tipo: "editada", detalle: `Editada: ${cambios.join(", ")}` });
    // A plan picked in the form is still a plan change, so it goes to the history the same way.
    if ((antes.plan_id ?? null) !== (nuevo?.id ?? null)) {
      const viejo = await plan(admin, antes.plan_id);
      eventos.push({ tipo: "plan", detalle: `Cambio de plan: ${viejo?.nombre ?? "Sin plan"} → ${nuevo?.nombre ?? "Sin plan"}` });
    }
    await registrar(admin, user.id, input.id, eventos);
    revalidar();
    return { id: input.id };
  }

  const { data, error } = await admin.from("inv_lineas").insert({ ...fila, estado: "disponible" }).select("id").single();
  if (error || !data) return { error: errorUnico(error, "No se pudo crear la línea.") };
  await registrar(admin, user.id, data.id, [{ tipo: "creada", detalle: `Creada${nuevo ? ` con el plan ${nuevo.nombre}` : ""}` }]);
  revalidar();
  return { id: data.id };
}

export type DestinoLinea = { tipo: "persona"; contactoId: string } | { tipo: "puesto"; puesto: string } | { tipo: "ninguno" };

export async function asignarLinea(id: string, destino: DestinoLinea): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const antes = await linea(admin, id);
  if (!antes) return { error: "La línea ya no existe." };
  if (antes.estado === "cancelada" && destino.tipo !== "ninguno") return { error: "La línea está cancelada. Reactívala antes de asignarla." };

  let contactoId: string | null = null;
  let puesto: string | null = null;
  let titular: string | null = null;
  if (destino.tipo === "persona") {
    const { data: c } = await admin.from("contacts").select("id, first_name, last_name, status").eq("id", destino.contactoId).maybeSingle();
    if (!c) return { error: "La persona ya no existe en la Agenda." };
    if (c.status !== "active") return { error: "Solo se asignan líneas a personas activas." };
    contactoId = c.id;
    titular = `${c.first_name} ${c.last_name}`.trim();
  } else if (destino.tipo === "puesto") {
    puesto = limpio(destino.puesto);
    if (!puesto) return { error: "Escribe el puesto." };
    titular = puesto;
  }
  if (contactoId === antes.contacto_id && puesto === antes.puesto) return {};

  // Being held means it's in use; a suspended line stays suspended (TI did that on purpose).
  const estado: EstadoLinea =
    antes.estado === "suspendida" || antes.estado === "cancelada" ? antes.estado : destino.tipo === "ninguno" ? "disponible" : "activa";
  const { error } = await admin
    .from("inv_lineas")
    .update({ contacto_id: contactoId, puesto, estado, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { error: error.message };

  const eventos: { tipo: string; detalle: string }[] = [];
  const anterior = await titularDe(admin, antes);
  if (anterior) eventos.push({ tipo: "retiro", detalle: `Retirada de ${anterior}` });
  if (titular) eventos.push({ tipo: "asignacion", detalle: `Asignada a ${titular}` });
  await registrar(admin, user.id, id, eventos);
  revalidar();
  return {};
}

async function titularDe(admin: Admin, l: LineaRow): Promise<string | null> {
  if (l.puesto) return l.puesto;
  if (!l.contacto_id) return null;
  const { data } = await admin.from("contacts").select("first_name, last_name").eq("id", l.contacto_id).maybeSingle();
  return data ? `${data.first_name} ${data.last_name}`.trim() : "Persona";
}

async function nombreActivo(admin: Admin, id: string | null): Promise<{ nombre: string; imei: string | null; estado: string } | null> {
  if (!id) return null;
  const { data } = await admin.from("inv_activos").select("nombre, etiqueta, imei, estado").eq("id", id).maybeSingle();
  return data ? { nombre: `${data.nombre} (${data.etiqueta})`, imei: data.imei, estado: data.estado } : null;
}

/** Puts the SIM in a phone / tablet / GPS (null = takes it out). One asset may hold several (dual SIM). */
export async function instalarLinea(id: string, activoId: string | null): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const antes = await linea(admin, id);
  if (!antes) return { error: "La línea ya no existe." };
  if ((antes.instalada_en_activo_id ?? null) === (activoId || null)) return {};
  const nuevo = await nombreActivo(admin, activoId || null);
  if (activoId) {
    if (!nuevo) return { error: "El equipo ya no existe." };
    if (ACTIVOS_NO_INSTALABLES.has(nuevo.estado)) return { error: "Ese equipo está archivado, vendido o robado: no se le puede instalar una línea." };
  }
  const { error } = await admin
    .from("inv_lineas")
    .update({ instalada_en_activo_id: activoId || null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { error: error.message };

  const eventos: { tipo: string; detalle: string }[] = [];
  const viejo = await nombreActivo(admin, antes.instalada_en_activo_id);
  if (viejo) eventos.push({ tipo: "desinstalada", detalle: `Retirada de ${viejo.nombre}` });
  if (nuevo) eventos.push({ tipo: "instalada", detalle: `Instalada en ${nuevo.nombre}${nuevo.imei ? ` · IMEI ${nuevo.imei}` : ""}` });
  await registrar(admin, user.id, id, eventos);
  revalidar();
  return {};
}

export async function cambiarPlan(id: string, planId: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const antes = await linea(admin, id);
  if (!antes) return { error: "La línea ya no existe." };
  if (antes.plan_id === planId) return {};
  const nuevo = await plan(admin, planId);
  if (!nuevo) return { error: "El plan ya no existe." };
  // The SIM belongs to its operator: moving to another operator is a new line (portability).
  if (nuevo.operador !== antes.operador) return { error: `Solo se puede cambiar a planes de ${antes.operador}.` };
  if (!nuevo.activo) return { error: "Ese plan ya no se ofrece." };
  const { error } = await admin.from("inv_lineas").update({ plan_id: planId, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { error: error.message };
  const viejo = await plan(admin, antes.plan_id);
  await registrar(admin, user.id, id, [{ tipo: "plan", detalle: `Cambio de plan: ${viejo ? nombrePlan(viejo) : "Sin plan"} → ${nombrePlan(nuevo)}` }]);
  revalidar();
  return {};
}

const TEXTO_ESTADO: Record<EstadoLinea, string> = {
  activa: "Reactivada",
  disponible: "Marcada disponible",
  suspendida: "Suspendida",
  cancelada: "Cancelada",
};

export async function cambiarEstadoLinea(id: string, estado: EstadoLinea): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  if (!ESTADOS.includes(estado)) return { error: "Estado no válido." };
  const admin = createAdminClient();
  const antes = await linea(admin, id);
  if (!antes) return { error: "La línea ya no existe." };
  if (antes.estado === estado) return {};

  const cambio: Record<string, unknown> = { estado, updated_at: new Date().toISOString() };
  const detalles = [TEXTO_ESTADO[estado]];
  // A cancelled SIM is dead: it leaves its holder and its device so neither keeps showing it.
  if (estado === "cancelada") {
    const titular = await titularDe(admin, antes);
    const equipo = await nombreActivo(admin, antes.instalada_en_activo_id);
    Object.assign(cambio, { contacto_id: null, puesto: null, instalada_en_activo_id: null });
    if (titular) detalles.push(`retirada de ${titular}`);
    if (equipo) detalles.push(`sacada de ${equipo.nombre}`);
  }
  const { error } = await admin.from("inv_lineas").update(cambio).eq("id", id);
  if (error) return { error: error.message };
  await registrar(admin, user.id, id, [{ tipo: "estado", detalle: detalles.join(" · ") }]);
  revalidar();
  return {};
}
