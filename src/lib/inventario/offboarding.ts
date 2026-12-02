// Offboarding of an inactivated person (user, 2026-12-01): when someone is
// deactivated in the Agenda a "Respaldo PST" task is created automatically in
// the Proyectos project "Offboarding de usuarios" and worked from the IT
// inventory's Tareas tab. These are the pure rules both the server actions and
// the tab use, so the status, the percent and who may tick a step are decided
// in exactly one place (and can be tested without a database).

export type NumeroPaso = 1 | 2 | 3 | 4 | 5;
export const NUMEROS_PASO: NumeroPaso[] = [1, 2, 3, 4, 5];
export const TOTAL_PASOS = NUMEROS_PASO.length;

export const NOMBRE_PROYECTO_OFFBOARDING = "Offboarding de usuarios";
/** Days between the deactivation and the task's due date. */
export const DIAS_PARA_VENCER = 3;

export interface PasoHecho {
  /** ISO timestamp of when it was ticked. */
  hechoAt: string;
  /** app_users id of who ticked it. */
  por: string | null;
}

/** Steps ticked so far; a missing number means "not done". */
export type PasosTarea = Partial<Record<NumeroPaso, PasoHecho>>;

export type EstadoTareaOffboarding = "pendiente" | "en_progreso" | "completada";

export const ESTADOS_TAREA: Record<EstadoTareaOffboarding, { label: string; tono: "warn" | "info" | "ok" }> = {
  pendiente: { label: "Pendiente", tono: "warn" },
  en_progreso: { label: "En progreso", tono: "info" },
  completada: { label: "Completada", tono: "ok" },
};

export interface Automatizaciones {
  crearTareaPst: boolean;
  alertaDiariaRetiro: boolean;
  liberarLicenciaAlCompletar: boolean;
  rutaRespaldo: string;
}

/** What applies while the settings row doesn't exist yet (migration not run): everything on, as in the mockup. */
export const AUTOMATIZACIONES_POR_DEFECTO: Automatizaciones = {
  crearTareaPst: true,
  alertaDiariaRetiro: true,
  liberarLicenciaAlCompletar: true,
  rutaRespaldo: "\\\\srv-archivos\\Respaldos\\PST",
};

/** A technician who can be given a task: an active user with "Editar" on the inventory. */
export interface Tecnico {
  id: string;
  nombre: string;
}

/** One offboarding task as the Tareas tab shows it. */
export interface TareaOffboarding {
  id: string;
  titulo: string;
  contactoId: string;
  persona: {
    nombre: string;
    email: string | null;
    puesto: string | null;
    departamento: string | null;
    /** ISO; null when unknown. */
    inactivoDesde: string | null;
    /** Reactivated in the Agenda after the task was created (the task stays). */
    activo: boolean;
  };
  pasos: PasosTarea;
  /** Who ticked each step, by app_users id → name. */
  nombres: Record<string, string>;
  rutaRespaldo: string;
  asignadoId: string | null;
  asignado: string | null;
  /** YYYY-MM-DD */
  vence: string;
  creadaAt: string;
  planTareaId: string | null;
  proyectoId: string | null;
}

export interface DatosTareas {
  tareas: TareaOffboarding[];
  automatizaciones: Automatizaciones;
  tecnicos: Tecnico[];
  /** Today in Santo Domingo, YYYY-MM-DD (overdue is decided against it). */
  hoy: string;
}

/** Label of each step. Step 3 names the folder the task was created with (base path + year). */
export function textoPaso(paso: NumeroPaso, rutaRespaldo: string): string {
  switch (paso) {
    case 1:
      return "Exportar el buzón a archivo PST";
    case 2:
      return "Verificar tamaño e integridad del PST";
    case 3:
      return `Guardar en ${rutaRespaldo}`;
    case 4:
      return "Convertir a buzón compartido o reenviar correo al supervisor";
    case 5:
      return "Liberar licencia de Microsoft 365";
  }
}

/** The folder of a task: the configured base path plus the year it was created in. */
export function rutaConAnio(base: string, anio: number): string {
  return `${base.trim().replace(/\\+$/, "")}\\${anio}`;
}

export const tituloTarea = (nombre: string) => `Respaldo PST · ${nombre}`;

export const esNumeroPaso = (n: unknown): n is NumeroPaso => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= TOTAL_PASOS;

/**
 * Reads the `pasos` jsonb as stored ({"1": {"hecho_at", "por"}, …}). Anything
 * malformed counts as not done rather than failing the whole list.
 */
export function leerPasos(raw: unknown): PasosTarea {
  const pasos: PasosTarea = {};
  if (!raw || typeof raw !== "object") return pasos;
  for (const n of NUMEROS_PASO) {
    const p = (raw as Record<string, unknown>)[String(n)];
    if (p && typeof p === "object" && typeof (p as { hecho_at?: unknown }).hecho_at === "string") {
      const por = (p as { por?: unknown }).por;
      pasos[n] = { hechoAt: (p as { hecho_at: string }).hecho_at, por: typeof por === "string" ? por : null };
    }
  }
  return pasos;
}

export const pasosHechos = (pasos: PasosTarea) => NUMEROS_PASO.filter((n) => pasos[n]).length;

/** Each step is a fifth of the work (the percent shown in Proyectos too). */
export const porcentajeTarea = (pasos: PasosTarea) => pasosHechos(pasos) * (100 / TOTAL_PASOS);

export function estadoTarea(pasos: PasosTarea): EstadoTareaOffboarding {
  const n = pasosHechos(pasos);
  if (n === 0) return "pendiente";
  return n === TOTAL_PASOS ? "completada" : "en_progreso";
}

/**
 * Which default estado of the Proyectos project mirrors the task: Completado
 * at 5/5 (Proyectos itself forces 100 % ⇔ Completado on leaf tasks), En
 * proceso once a step is done, Asignado when someone has it, else En espera.
 */
export function kindEstadoPlan(pasos: PasosTarea, asignado: boolean): "completado" | "en_proceso" | "asignado" | "en_espera" {
  const n = pasosHechos(pasos);
  if (n === TOTAL_PASOS) return "completado";
  if (n > 0) return "en_proceso";
  return asignado ? "asignado" : "en_espera";
}

/**
 * Why a step can't be ticked, or null when it can. Ticking needs "Editar" on
 * the inventory and an assigned technician (somebody must own the work before
 * it's recorded as done). Used by the server action and the drawer alike.
 */
export function motivoNoMarcar(opts: { puedeEditar: boolean; asignado: string | null }): string | null {
  if (!opts.puedeEditar) return "No tienes permiso para marcar los pasos.";
  if (!opts.asignado) return "Asigna la tarea para poder marcar los pasos.";
  return null;
}

/** Whole days until the due date (negative = overdue); dates are YYYY-MM-DD. */
export function diasParaVencer(vence: string, hoy: string): number {
  return Math.round((Date.parse(`${vence}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000);
}

/** Overdue only while unfinished: a completed task is never late. */
export const tareaVencida = (vence: string, hoy: string, pasos: PasosTarea) => estadoTarea(pasos) !== "completada" && diasParaVencer(vence, hoy) < 0;

/** YYYY-MM-DD plus n days. */
export function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The description of the task in Proyectos: who left and the five steps with
 * a tick, rewritten on each change so whoever looks at it there sees the same
 * progress (the steps themselves are only ticked from the inventory, where
 * the license release and the "needs an assignee" rule live). Same text as
 * the migration writes when it creates the task.
 */
export function descripcionPlan(opts: { nombre: string; email: string | null; rutaRespaldo: string; pasos: PasosTarea }): string {
  const quien = opts.email ? `${opts.nombre} (${opts.email})` : opts.nombre;
  return [
    `Tarea automática creada al inactivar a ${quien} en la Agenda.`,
    "Los pasos se marcan en Inventario TI › Tareas:",
    ...NUMEROS_PASO.map((n) => `${opts.pasos[n] ? "☑" : "☐"} ${n}. ${textoPaso(n, opts.rutaRespaldo)}`),
  ].join("\n");
}
