import "server-only";
import { createClient } from "@/lib/supabase/server";
import { tareasPendientes, type PendienteInicio } from "@/lib/inicio";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * What the bell counts (Inicio redesign, 2026-11-28; GoServices left out at
 * the user's request): tasks assigned to me in Proyectos, vacation requests
 * waiting for my authorization, new reports (only for who can see them) and
 * courses I haven't finished. Everything goes through the user's own client,
 * so RLS and the modules' permissions decide what is counted; a failing
 * query just leaves its line out instead of breaking the home page.
 */
export async function cargarPendientes(supabase: Supabase, userId: string, hoyIso: string): Promise<PendienteInicio[]> {
  const [tareas, vacaciones, reportes, cursos, inventario, venta] = await Promise.all([
    contarTareas(supabase, userId, hoyIso),
    contarVacaciones(supabase, userId),
    contarReportes(supabase),
    contarCursos(supabase, userId),
    contarInventario(supabase),
    contarVenta(supabase),
  ]);
  return [tareas, vacaciones, reportes, cursos, ...inventario, ...venta].filter((p): p is PendienteInicio => p !== null && p.n > 0);
}

async function contarTareas(supabase: Supabase, userId: string, hoyIso: string): Promise<PendienteInicio | null> {
  const { data, error } = await supabase
    .from("plan_tareas")
    .select("due_date, percent_complete, plan_estados(kind)")
    .eq("assignee_id", userId);
  if (error || !data) return null;
  const { abiertas, vencidas } = tareasPendientes(
    data.map((t) => {
      const estado = t.plan_estados as unknown as { kind: string | null } | { kind: string | null }[] | null;
      const kind = Array.isArray(estado) ? estado[0]?.kind : estado?.kind;
      return { due_date: t.due_date as string | null, percent_complete: t.percent_complete as number | null, estado_kind: kind ?? null };
    }),
    hoyIso,
  );
  return {
    clave: "tareas",
    titulo: abiertas === 1 ? "Tarea asignada en Proyectos" : "Tareas asignadas en Proyectos",
    n: abiertas,
    nota: vencidas > 0 ? `${vencidas} ${vencidas === 1 ? "vencida" : "vencidas"}` : null,
    alerta: vencidas > 0,
    href: "/planificacion",
  };
}

async function contarVacaciones(supabase: Supabase, userId: string): Promise<PendienteInicio | null> {
  const [{ data: flags }, { data, error }] = await Promise.all([
    supabase.rpc("get_my_module_permissions", { p_module_key: "solicitudes_vacaciones" }),
    supabase
      .from("vacation_requests")
      .select("status, supervisor_app_user_id")
      .in("status", ["pendiente_supervisor", "pendiente_rrhh"]),
  ]);
  if (error || !data) return null;
  const puedeAutorizar = Boolean(flags?.[0]?.can_authorize);
  // The same rule as the Vacaciones page: the supervisor's step, or Gestión
  // Humana's step for whoever may authorize.
  const n = data.filter(
    (r) =>
      (r.status === "pendiente_supervisor" && r.supervisor_app_user_id === userId) ||
      (r.status === "pendiente_rrhh" && puedeAutorizar),
  ).length;
  return { clave: "vacaciones", titulo: "Vacaciones por autorizar", n, nota: "Esperan tu autorización", alerta: false, href: "/solicitudes/vacaciones" };
}

async function contarReportes(supabase: Supabase): Promise<PendienteInicio | null> {
  const { data: puedeVer } = await supabase.rpc("can_view_complaints");
  if (!puedeVer) return null;
  const { count, error } = await supabase.from("complaints").select("id", { count: "exact", head: true }).eq("status", "nuevo");
  if (error) return null;
  const n = count ?? 0;
  return { clave: "reportes", titulo: n === 1 ? "Reporte recibido" : "Reportes recibidos", n, nota: "Sin revisar", alerta: false, href: "/quejas?status=nuevo" };
}

async function contarCursos(supabase: Supabase, userId: string): Promise<PendienteInicio | null> {
  const { count, error } = await supabase
    .from("aprendizaje_inscripciones")
    .select("curso_id", { count: "exact", head: true })
    .eq("app_user_id", userId)
    .is("completed_at", null);
  if (error) return null;
  const n = count ?? 0;
  return { clave: "cursos", titulo: n === 1 ? "Curso sin terminar" : "Cursos sin terminar", n, nota: "En Aprende", alerta: false, href: "/aprendizaje" };
}

// Inventario de TI (2026-12-01): inactive people still holding equipment, for
// whoever can retire it, and my own delivery acts waiting for my signature.
async function contarInventario(supabase: Supabase): Promise<PendienteInicio[]> {
  const { data, error } = await supabase.rpc("inventario_resumen_campana");
  // cobros_por_aprobar arrived with the incidents migration; until it runs the
  // column is missing, so it counts as 0 instead of breaking the bell. Same
  // for licencias_por_liberar and renovaciones_proximas (costs migration), and
  // toner_bajo / impresoras_sin_respuesta (printers migration 20261203100000).
  const fila = (
    data as
      | {
          personas_por_retirar: number;
          mis_acuses_pendientes: number;
          cobros_por_aprobar?: number;
          licencias_por_liberar?: number;
          renovaciones_proximas?: number;
          toner_bajo?: number;
          impresoras_sin_respuesta?: number;
        }[]
      | null
  )?.[0];
  if (error || !fila) return [];
  return [
    {
      clave: "inventario-retirar",
      titulo: "Equipos por retirar",
      n: fila.personas_por_retirar,
      nota: fila.personas_por_retirar === 1 ? "De 1 usuario inactivo" : `De ${fila.personas_por_retirar} usuarios inactivos`,
      alerta: true,
      href: "/inventario-ti?tab=personas",
    },
    {
      clave: "inventario-acuses",
      titulo: fila.mis_acuses_pendientes === 1 ? "Acuse de equipo por firmar" : "Acuses de equipo por firmar",
      n: fila.mis_acuses_pendientes,
      nota: "Inventario de TI",
      alerta: false,
      href: "/mis-equipos",
    },
    {
      clave: "inventario-cobros",
      titulo: (fila.cobros_por_aprobar ?? 0) === 1 ? "Cobro de equipo por aprobar" : "Cobros de equipo por aprobar",
      n: fila.cobros_por_aprobar ?? 0,
      nota: "Inventario de TI",
      alerta: false,
      href: "/inventario-ti/incidentes",
    },
    {
      clave: "inventario-licencias",
      titulo: "Licencias por liberar",
      n: fila.licencias_por_liberar ?? 0,
      nota: "De usuarios inactivos",
      alerta: true,
      href: "/inventario-ti?tab=licencias",
    },
    {
      clave: "inventario-renovaciones",
      titulo: "Renovaciones en 15 días",
      n: fila.renovaciones_proximas ?? 0,
      nota: "Licencias y servicios",
      alerta: false,
      href: "/inventario-ti?tab=servicios",
    },
    {
      clave: "inventario-toner",
      titulo: "Tóner bajo",
      n: fila.toner_bajo ?? 0,
      nota: "Impresoras · sin enviar a cotizar",
      alerta: false,
      href: "/inventario-ti?tab=impresoras",
    },
    {
      clave: "inventario-impresoras",
      titulo: (fila.impresoras_sin_respuesta ?? 0) === 1 ? "Impresora sin respuesta" : "Impresoras sin respuesta",
      n: fila.impresoras_sin_respuesta ?? 0,
      nota: "Más de 24 h sin lectura del agente",
      alerta: true,
      href: "/inventario-ti?tab=impresoras",
    },
  ];
}

// Venta de activos (2026-12-01): open publications past their closing date
// with requests, for TI to award; sales waiting for approval, for approvers.
// Until its migration runs the rpc is missing and nothing is shown.
async function contarVenta(supabase: Supabase): Promise<PendienteInicio[]> {
  try {
    const { data, error } = await supabase.rpc("venta_resumen_campana");
    // por_registrar arrives with migration 20261202140000; before it, 0.
    const fila = (data as { por_adjudicar: number; por_aprobar: number; por_registrar?: number | null }[] | null)?.[0];
    if (error || !fila) return [];
    return [
      {
        clave: "venta-adjudicar",
        titulo: fila.por_adjudicar === 1 ? "Publicación por adjudicar" : "Publicaciones por adjudicar",
        n: fila.por_adjudicar ?? 0,
        nota: "Venta de activos · llegaron a la fecha de cierre",
        alerta: true,
        href: "/venta-activos?tab=solicitudes",
      },
      {
        clave: "venta-aprobar",
        titulo: fila.por_aprobar === 1 ? "Venta por aprobar" : "Ventas por aprobar",
        n: fila.por_aprobar ?? 0,
        nota: "Venta de activos",
        alerta: false,
        href: "/venta-activos?tab=ventas",
      },
      {
        clave: "venta-descuento",
        titulo: (fila.por_registrar ?? 0) === 1 ? "Descuento por registrar" : "Descuentos por registrar",
        n: fila.por_registrar ?? 0,
        nota: "Venta de activos · orden de descuento por nómina",
        alerta: false,
        href: "/venta-activos?tab=ventas",
      },
    ];
  } catch {
    return [];
  }
}
