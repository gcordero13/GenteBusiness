"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/siteUrl";
import { sendPushToAppUsers } from "@/lib/sendPushNotification";
import { sendTareaAsignadaEmail } from "@/lib/sendTareaAsignadaEmail";
import {
  AUTOMATIZACIONES_POR_DEFECTO,
  descripcionPlan,
  esNumeroPaso,
  kindEstadoPlan,
  leerPasos,
  motivoNoMarcar,
  NUMEROS_PASO,
  porcentajeTarea,
  tituloTarea,
  type Automatizaciones,
  type DatosTareas,
  type PasosTarea,
  type TareaOffboarding,
  type Tecnico,
} from "@/lib/inventario/offboarding";
import type { PermisosInventario } from "@/lib/inventario/tipos";

// Offboarding tasks of the IT inventory (user, 2026-12-01). Created by the
// contacts trigger of migration 20261202190000 when someone is deactivated;
// worked from here. Superusuario = "Administrar" on inventario_ti (assigns
// and changes the automations), técnico = "Editar" (ticks steps). The UI
// hides what each one can't do, but every rule is enforced again here and
// the writes go through the service role (the tables have no write policies).

type Admin = ReturnType<typeof createAdminClient>;
interface Resultado {
  error?: string;
}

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

const hoyRD = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

function revalidar(proyectoId?: string | null) {
  revalidatePath("/inventario-ti");
  // The same task is shown in Proyectos.
  revalidatePath("/planificacion");
  if (proyectoId) revalidatePath(`/planificacion/proyectos/${proyectoId}`);
}

interface TareaRow {
  id: string;
  contacto_id: string;
  plan_tarea_id: string | null;
  pasos: unknown;
  asignado: string | null;
  ruta_respaldo: string;
  vence: string;
  completada_at: string | null;
  created_at: string;
}
const TAREA_SELECT = "id, contacto_id, plan_tarea_id, pasos, asignado, ruta_respaldo, vence, completada_at, created_at";

interface AutomatizacionesRow {
  crear_tarea_pst: boolean;
  alerta_diaria_retiro: boolean;
  liberar_licencia_al_completar: boolean;
  ruta_respaldo: string;
  proyecto_id: string | null;
}

interface ContactoRow {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  position: string | null;
  status: string;
  deactivated_at: string | null;
  departments: { name: string } | null;
}

const nombreDe = (c: { first_name: string; last_name: string }) => `${c.first_name} ${c.last_name}`.replace(/\s+/g, " ").trim();

async function nombresUsuarios(admin: Admin, ids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  const nombres = new Map<string, string>();
  if (!unicos.length) return nombres;
  const { data: us } = await admin.from("app_users").select("id, email, full_name").in("id", unicos);
  const usuarios = (us ?? []) as { id: string; email: string; full_name: string | null }[];
  const { data: cs } = await admin.from("contacts").select("email, first_name, last_name").in("email", usuarios.map((u) => u.email));
  const porEmail = new Map(((cs ?? []) as { email: string; first_name: string; last_name: string }[]).map((c) => [c.email.toLowerCase(), nombreDe(c)]));
  for (const u of usuarios) nombres.set(u.id, porEmail.get(u.email.toLowerCase()) ?? u.full_name ?? u.email);
  return nombres;
}

/** Active users whose profile has "Editar" on the inventory: the only people a task can be given to. */
async function listarTecnicos(admin: Admin): Promise<Tecnico[]> {
  const { data: modulo } = await admin.from("modules").select("id").eq("key", "inventario_ti").maybeSingle();
  if (!modulo) return [];
  const { data: perfiles } = await admin.from("role_profile_permissions").select("role_profile_id").eq("module_id", modulo.id).eq("can_edit", true);
  const perfilIds = ((perfiles ?? []) as { role_profile_id: string }[]).map((p) => p.role_profile_id);
  if (!perfilIds.length) return [];
  const { data: us } = await admin.from("app_users").select("id").in("role_profile_id", perfilIds).eq("status", "active");
  const ids = ((us ?? []) as { id: string }[]).map((u) => u.id);
  const nombres = await nombresUsuarios(admin, ids);
  return ids.map((id) => ({ id, nombre: nombres.get(id) ?? "Usuario" })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

async function leerAutomatizaciones(admin: Admin): Promise<{ auto: Automatizaciones; proyectoId: string | null }> {
  const { data } = await admin
    .from("inv_automatizaciones")
    .select("crear_tarea_pst, alerta_diaria_retiro, liberar_licencia_al_completar, ruta_respaldo, proyecto_id")
    .maybeSingle();
  const r = data as AutomatizacionesRow | null;
  if (!r) return { auto: AUTOMATIZACIONES_POR_DEFECTO, proyectoId: null };
  return {
    auto: {
      crearTareaPst: r.crear_tarea_pst,
      alertaDiariaRetiro: r.alerta_diaria_retiro,
      liberarLicenciaAlCompletar: r.liberar_licencia_al_completar,
      rutaRespaldo: r.ruta_respaldo,
    },
    proyectoId: r.proyecto_id,
  };
}

/**
 * The project was shared with the inventory team when it was created; people
 * who joined later get it on their first visit here so "Ver en Proyectos"
 * opens for them too (Editar for superusuarios, who assign; Ver for técnicos,
 * who reach their own tasks through Proyectos' assignee rule anyway).
 * Best-effort: never fails the load.
 */
async function compartirProyecto(admin: Admin, proyectoId: string, userId: string, administrar: boolean) {
  try {
    const { data: p } = await admin.from("plan_proyectos").select("created_by").eq("id", proyectoId).maybeSingle();
    if (!p || p.created_by === userId) return;
    const { data: ya } = await admin
      .from("plan_proyecto_compartidos")
      .select("id")
      .eq("proyecto_id", proyectoId)
      .eq("shared_with_app_user_id", userId)
      .maybeSingle();
    if (ya) return;
    await admin.from("plan_proyecto_compartidos").insert({
      proyecto_id: proyectoId,
      shared_with_app_user_id: userId,
      access_level: administrar ? "editar" : "ver",
      shared_by: p.created_by,
    });
  } catch (err) {
    console.error("compartirProyecto failed", err);
  }
}

/** Everything the Tareas tab shows; null without "Ver". */
export async function cargarTareas(): Promise<DatosTareas | null> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.ver) return null;
  const admin = createAdminClient();
  const [{ data: filas, error }, { auto, proyectoId }, tecnicos] = await Promise.all([
    admin.from("inv_offboarding_tareas").select(TAREA_SELECT).order("created_at", { ascending: false }),
    leerAutomatizaciones(admin),
    listarTecnicos(admin),
  ]);
  if (error) throw new Error("No se pudieron cargar las tareas.");
  const rows = (filas ?? []) as TareaRow[];

  if (proyectoId && permisos.editar) await compartirProyecto(admin, proyectoId, user.id, permisos.administrar);

  const contactoIds = [...new Set(rows.map((r) => r.contacto_id))];
  const planIds = rows.map((r) => r.plan_tarea_id).filter((x): x is string => !!x);
  const pasosPorFila = new Map(rows.map((r) => [r.id, leerPasos(r.pasos)]));
  const usuarioIds = rows.flatMap((r) => [r.asignado ?? "", ...NUMEROS_PASO.map((n) => pasosPorFila.get(r.id)?.[n]?.por ?? "")]);
  const [{ data: cs }, { data: pts }, nombres] = await Promise.all([
    contactoIds.length
      ? admin.from("contacts").select("id, first_name, last_name, email, position, status, deactivated_at, departments(name)").in("id", contactoIds)
      : Promise.resolve({ data: [] }),
    planIds.length ? admin.from("plan_tareas").select("id, proyecto_id").in("id", planIds) : Promise.resolve({ data: [] }),
    nombresUsuarios(admin, usuarioIds),
  ]);
  const contacto = new Map(((cs ?? []) as unknown as ContactoRow[]).map((c) => [c.id, c]));
  const proyectoDe = new Map(((pts ?? []) as { id: string; proyecto_id: string }[]).map((t) => [t.id, t.proyecto_id]));

  const tareas: TareaOffboarding[] = rows.map((r) => {
    const c = contacto.get(r.contacto_id);
    const nombre = c ? nombreDe(c) : "Persona";
    const pasos = pasosPorFila.get(r.id) ?? {};
    const deEstaTarea: Record<string, string> = {};
    for (const n of NUMEROS_PASO) {
      const por = pasos[n]?.por;
      if (por && nombres.has(por)) deEstaTarea[por] = nombres.get(por)!;
    }
    return {
      id: r.id,
      titulo: tituloTarea(nombre),
      contactoId: r.contacto_id,
      persona: {
        nombre,
        email: c?.email ?? null,
        puesto: c?.position ?? null,
        departamento: c?.departments?.name ?? null,
        inactivoDesde: c?.deactivated_at ?? null,
        activo: c?.status === "active",
      },
      pasos,
      nombres: deEstaTarea,
      rutaRespaldo: r.ruta_respaldo,
      asignadoId: r.asignado,
      asignado: r.asignado ? (nombres.get(r.asignado) ?? "Usuario") : null,
      vence: r.vence,
      creadaAt: r.created_at,
      planTareaId: r.plan_tarea_id,
      proyectoId: r.plan_tarea_id ? (proyectoDe.get(r.plan_tarea_id) ?? null) : null,
    };
  });

  return { tareas, automatizaciones: auto, tecnicos, hoy: hoyRD() };
}

async function leerTarea(admin: Admin, id: string): Promise<TareaRow | null> {
  const { data } = await admin.from("inv_offboarding_tareas").select(TAREA_SELECT).eq("id", id).maybeSingle();
  return (data as TareaRow | null) ?? null;
}

/**
 * Mirrors the task into its Proyectos twin: assignee, percent (steps × 20),
 * the estado that matches (see kindEstadoPlan) and the description with the
 * ticked steps. Returns the project id for revalidation. Skipped when the
 * Proyectos task was deleted there (the link is then null).
 */
async function sincronizarPlan(admin: Admin, fila: TareaRow, pasos: PasosTarea): Promise<string | null> {
  if (!fila.plan_tarea_id) return null;
  const { data: t } = await admin.from("plan_tareas").select("proyecto_id").eq("id", fila.plan_tarea_id).maybeSingle();
  if (!t) return null;
  const [{ data: estado }, { data: c }] = await Promise.all([
    admin.from("plan_estados").select("id").eq("proyecto_id", t.proyecto_id).eq("kind", kindEstadoPlan(pasos, !!fila.asignado)).maybeSingle(),
    admin.from("contacts").select("first_name, last_name, email").eq("id", fila.contacto_id).maybeSingle(),
  ]);
  const persona = c as { first_name: string; last_name: string; email: string | null } | null;
  await admin
    .from("plan_tareas")
    .update({
      assignee_id: fila.asignado,
      percent_complete: porcentajeTarea(pasos),
      ...(estado ? { estado_id: estado.id } : {}),
      ...(persona ? { description: descripcionPlan({ nombre: nombreDe(persona), email: persona.email, rutaRespaldo: fila.ruta_respaldo, pasos }) } : {}),
    })
    .eq("id", fila.plan_tarea_id);
  return t.proyecto_id as string;
}

/** Superusuario only: gives the task to a technician (or takes it back with null). */
export async function asignarTarea(id: string, appUserId: string | null): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.administrar) return { error: "Solo los superusuarios pueden asignar tareas." };
  const admin = createAdminClient();
  if (appUserId !== null) {
    const tecnicos = await listarTecnicos(admin);
    if (!tecnicos.some((t) => t.id === appUserId)) return { error: "Esa persona no puede recibir tareas del inventario." };
  }
  const fila = await leerTarea(admin, id);
  if (!fila) return { error: "La tarea ya no existe." };
  if (fila.asignado === appUserId) return {};

  const { error } = await admin.from("inv_offboarding_tareas").update({ asignado: appUserId }).eq("id", id);
  if (error) return { error: "No se pudo asignar la tarea." };
  const actualizada = { ...fila, asignado: appUserId };
  const proyectoId = await sincronizarPlan(admin, actualizada, leerPasos(fila.pasos));

  if (appUserId && appUserId !== user.id) await notificarAsignacion(admin, actualizada, appUserId, user.id, proyectoId);
  revalidar(proyectoId);
  return {};
}

// Same notice Proyectos sends when a task is assigned (email), plus a push
// that opens the inventory's Tareas tab, where the steps are ticked. Never
// fails the assignment: delivery problems are only logged.
async function notificarAsignacion(admin: Admin, fila: TareaRow, asignadoId: string, porId: string, proyectoId: string | null) {
  try {
    const [{ data: u }, { data: c }, nombres, sitio] = await Promise.all([
      admin.from("app_users").select("email").eq("id", asignadoId).maybeSingle(),
      admin.from("contacts").select("first_name, last_name").eq("id", fila.contacto_id).maybeSingle(),
      nombresUsuarios(admin, [asignadoId, porId]),
      getSiteUrl(),
    ]);
    const titulo = tituloTarea(c ? nombreDe(c as { first_name: string; last_name: string }) : "Persona");
    const urlTareas = `${sitio}/inventario-ti?tab=tareas`;
    await sendPushToAppUsers([asignadoId], { title: "Te asignaron una tarea", body: titulo, url: urlTareas });
    if (u?.email) {
      await sendTareaAsignadaEmail({
        assigneeEmail: u.email,
        assigneeName: nombres.get(asignadoId) ?? u.email,
        tareaTitle: titulo,
        proyectoName: "Offboarding de usuarios",
        assignedByName: nombres.get(porId) ?? "Alguien",
        proyectoUrl: proyectoId ? `${sitio}/planificacion/proyectos/${proyectoId}` : urlTareas,
      });
    }
  } catch (err) {
    console.error("notificarAsignacion failed", err);
  }
}

/**
 * Técnico ("Editar"): ticks or unticks a step of an assigned task. With the
 * license automation on, ticking step 5 releases the person's Office 365
 * seats (they stop counting in the budget); unticking it puts back exactly
 * the seats it released.
 */
export async function marcarPasoTarea(id: string, paso: number, hecho: boolean): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user) return { error: "No autorizado." };
  if (!esNumeroPaso(paso) || typeof hecho !== "boolean") return { error: "Paso no válido." };
  const admin = createAdminClient();
  const fila = await leerTarea(admin, id);
  if (!fila) return { error: "La tarea ya no existe." };
  const motivo = motivoNoMarcar({ puedeEditar: permisos.editar, asignado: fila.asignado });
  if (motivo) return { error: motivo };

  const raw: Record<string, unknown> = fila.pasos && typeof fila.pasos === "object" ? { ...(fila.pasos as Record<string, unknown>) } : {};
  const pasosAntes = leerPasos(raw);
  if (Boolean(pasosAntes[paso]) === hecho) return {};

  const ahora = new Date().toISOString();
  if (hecho) {
    const nuevo: Record<string, unknown> = { hecho_at: ahora, por: user.id };
    if (paso === 5) {
      const { auto } = await leerAutomatizaciones(admin);
      if (auto.liberarLicenciaAlCompletar) {
        const r = await liberarOffice(admin, fila.contacto_id, ahora);
        if ("error" in r) return { error: r.error };
        nuevo.asignaciones = r.ids;
      }
    }
    raw[String(paso)] = nuevo;
  } else {
    if (paso === 5) {
      const previo = raw["5"] as { asignaciones?: unknown } | undefined;
      const ids = Array.isArray(previo?.asignaciones) ? previo.asignaciones.filter((x): x is string => typeof x === "string") : [];
      const r = await restaurarOffice(admin, fila.contacto_id, ids);
      if (r.error) return r;
    }
    delete raw[String(paso)];
  }

  const pasos = leerPasos(raw);
  const completa = NUMEROS_PASO.every((n) => pasos[n]);
  const { error } = await admin
    .from("inv_offboarding_tareas")
    .update({ pasos: raw, completada_at: completa ? (fila.completada_at ?? ahora) : null })
    .eq("id", id);
  if (error) {
    // Reopening a finished task while the person already has a newer open one
    // (one open offboarding per person).
    return { error: error.code === "23505" ? "Esta persona ya tiene otra tarea de offboarding abierta." : "No se pudo guardar el paso." };
  }
  const proyectoId = await sincronizarPlan(admin, fila, pasos);
  revalidar(proyectoId);
  return {};
}

/** Releases every Office 365 seat the person still holds; returns which ones. */
async function liberarOffice(admin: Admin, contactoId: string, ahora: string): Promise<{ ids: string[] } | { error: string }> {
  const { data: lic } = await admin.from("inv_licencias").select("id").eq("familia", "office365");
  const licIds = ((lic ?? []) as { id: string }[]).map((l) => l.id);
  if (!licIds.length) return { ids: [] };
  // "activa" too: people deactivated before the por-liberar trigger existed still hold active seats.
  const { data, error } = await admin
    .from("inv_licencia_asignaciones")
    .update({ estado: "liberada", liberada_at: ahora })
    .eq("contacto_id", contactoId)
    .in("licencia_id", licIds)
    .in("estado", ["activa", "por_liberar"])
    .select("id");
  if (error) return { error: "No se pudo liberar la licencia de Microsoft 365." };
  return { ids: ((data ?? []) as { id: string }[]).map((a) => a.id) };
}

/** Puts back the seats step 5 released: por liberar while the person is inactive, active if they came back. */
async function restaurarOffice(admin: Admin, contactoId: string, ids: string[]): Promise<Resultado> {
  if (!ids.length) return {};
  const { data: c } = await admin.from("contacts").select("status").eq("id", contactoId).maybeSingle();
  const { error } = await admin
    .from("inv_licencia_asignaciones")
    .update({ estado: c?.status === "active" ? "activa" : "por_liberar", liberada_at: null })
    .in("id", ids)
    .eq("estado", "liberada");
  return error ? { error: "No se pudo restaurar la licencia de Microsoft 365." } : {};
}

/** Superusuario only: the automation switches and the backup folder. */
export async function guardarAutomatizaciones(input: Automatizaciones): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.administrar) return { error: "Solo los superusuarios pueden cambiar automatizaciones." };
  const flags = [input?.crearTareaPst, input?.alertaDiariaRetiro, input?.liberarLicenciaAlCompletar];
  if (flags.some((f) => typeof f !== "boolean")) return { error: "Datos no válidos." };
  const ruta = typeof input.rutaRespaldo === "string" ? input.rutaRespaldo.trim() : "";
  if (!ruta) return { error: "Escribe la ruta de respaldo." };
  if (ruta.length > 200 || /[\r\n]/.test(ruta)) return { error: "La ruta de respaldo no es válida." };

  const admin = createAdminClient();
  const { error } = await admin.from("inv_automatizaciones").upsert({
    id: true,
    crear_tarea_pst: input.crearTareaPst,
    alerta_diaria_retiro: input.alertaDiariaRetiro,
    liberar_licencia_al_completar: input.liberarLicenciaAlCompletar,
    ruta_respaldo: ruta,
    updated_at: new Date().toISOString(),
    updated_by: user.id,
  });
  if (error) return { error: "No se pudieron guardar las automatizaciones." };
  revalidar();
  return {};
}
