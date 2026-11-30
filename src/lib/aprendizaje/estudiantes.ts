// Who is taking a course and how far they are (asked by the user 2026-11-29),
// for the Estudiantes tab in Gestión. Pure: the action loads the rows.
import { notaCurso, pesoTotal } from "./evaluacion";
import type { LeccionQuiz } from "./types";

export type EstadoEstudiante = "en_progreso" | "completado";

export interface EstudianteAvance {
  appUserId: string;
  /** Contact name, or the email when there is none. */
  nombre: string;
  email: string;
  departamento: string | null;
  leccionesVistas: number;
  totalLecciones: number;
  /** 0-100, rounded. */
  porcentaje: number;
  /** Weighted course grade, or null when the course has no quizzes or the person took none. */
  nota: number | null;
  estado: EstadoEstudiante;
  iniciado: string;
  completado: string | null;
  ultimaActividad: string;
}

export interface UsuarioEstudiante {
  nombre: string | null;
  email: string;
  departamento: string | null;
}

const maxFecha = (a: string, b: string | null | undefined) => (b && b > a ? b : a);

export function avanceEstudiantes(input: {
  lecciones: { id: string; quiz: LeccionQuiz | null }[];
  inscripciones: { app_user_id: string; started_at: string; completed_at: string | null }[];
  progreso: { app_user_id: string; leccion_id: string; completed_at: string }[];
  intentos: { app_user_id: string; leccion_id: string | null; score: number | null; submitted_at: string | null }[];
  usuarios: ReadonlyMap<string, UsuarioEstudiante>;
}): EstudianteAvance[] {
  const leccionIds = new Set(input.lecciones.map((l) => l.id));
  const totalLecciones = input.lecciones.length;
  const conQuiz = pesoTotal(input.lecciones) > 0;

  return input.inscripciones
    .map((ins) => {
      const id = ins.app_user_id;
      let ultima = maxFecha(ins.started_at, ins.completed_at);

      const vistas = new Set<string>();
      for (const p of input.progreso) {
        if (p.app_user_id !== id || !leccionIds.has(p.leccion_id)) continue;
        vistas.add(p.leccion_id);
        ultima = maxFecha(ultima, p.completed_at);
      }

      const mejor = new Map<string, number>();
      for (const i of input.intentos) {
        if (i.app_user_id !== id || !i.submitted_at || !i.leccion_id) continue;
        mejor.set(i.leccion_id, Math.max(i.score ?? 0, mejor.get(i.leccion_id) ?? 0));
        ultima = maxFecha(ultima, i.submitted_at);
      }

      const usuario = input.usuarios.get(id);
      const email = usuario?.email ?? "";
      return {
        appUserId: id,
        nombre: usuario?.nombre || email || "Usuario sin nombre",
        email,
        departamento: usuario?.departamento ?? null,
        leccionesVistas: vistas.size,
        totalLecciones,
        porcentaje: totalLecciones > 0 ? Math.round((vistas.size / totalLecciones) * 100) : 0,
        nota: conQuiz && mejor.size > 0 ? notaCurso(input.lecciones, mejor) : null,
        estado: ins.completed_at ? ("completado" as const) : ("en_progreso" as const),
        iniciado: ins.started_at,
        completado: ins.completed_at,
        ultimaActividad: ultima,
      };
    })
    .sort((a, b) => b.ultimaActividad.localeCompare(a.ultimaActividad));
}

export function resumenAvance(filas: EstudianteAvance[]) {
  const completados = filas.filter((f) => f.estado === "completado").length;
  return {
    inscritos: filas.length,
    enProgreso: filas.length - completados,
    completados,
    avancePromedio: filas.length > 0 ? Math.round(filas.reduce((s, f) => s + f.porcentaje, 0) / filas.length) : 0,
  };
}

export type FiltroEstudiantes = "todos" | EstadoEstudiante;

const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filtrarEstudiantes(filas: EstudianteAvance[], filtro: FiltroEstudiantes, busqueda: string) {
  const q = sinAcentos(busqueda.trim());
  return filas.filter(
    (f) =>
      (filtro === "todos" || f.estado === filtro) &&
      (!q || sinAcentos(`${f.nombre} ${f.email} ${f.departamento ?? ""}`).includes(q)),
  );
}
