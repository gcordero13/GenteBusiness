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

/** One person in one course, for the general view across every course. */
export interface AvanceFila extends EstudianteAvance {
  cursoId: string;
  cursoTitulo: string;
}

export type FiltroEstado = "todos" | EstadoEstudiante;

export interface FiltrosAvance {
  busqueda: string;
  /** "" = every course. */
  cursoId: string;
  /** "" = every department; SIN_DEPARTAMENTO = people without one. */
  departamento: string;
  estado: FiltroEstado;
}

export const SIN_DEPARTAMENTO = "__sin__";
export const FILTROS_INICIALES: FiltrosAvance = { busqueda: "", cursoId: "", departamento: "", estado: "todos" };

const sinAcentos = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function filtrarAvance(filas: AvanceFila[], f: FiltrosAvance): AvanceFila[] {
  const q = sinAcentos(f.busqueda.trim());
  return filas.filter(
    (r) =>
      (!f.cursoId || r.cursoId === f.cursoId) &&
      (!f.departamento ||
        (f.departamento === SIN_DEPARTAMENTO ? r.departamento === null : r.departamento === f.departamento)) &&
      (f.estado === "todos" || r.estado === f.estado) &&
      (!q || sinAcentos(`${r.nombre} ${r.email}`).includes(q)),
  );
}

/** Departments present in the rows, alphabetical. */
export function departamentosDe(filas: AvanceFila[]): string[] {
  return [...new Set(filas.map((f) => f.departamento).filter((d): d is string => d !== null))].sort((a, b) =>
    a.localeCompare(b, "es"),
  );
}

const promedio = (ns: number[]) => (ns.length > 0 ? Math.round(ns.reduce((s, n) => s + n, 0) / ns.length) : null);
const notas = (filas: AvanceFila[]) => filas.map((f) => f.nota).filter((n): n is number => n !== null);

export function resumenGeneral(filas: AvanceFila[]) {
  const completados = filas.filter((f) => f.estado === "completado").length;
  return {
    personas: new Set(filas.map((f) => f.appUserId)).size,
    inscripciones: filas.length,
    enProgreso: filas.length - completados,
    completados,
    avancePromedio: promedio(filas.map((f) => f.porcentaje)) ?? 0,
  };
}

export interface GrupoPersona {
  appUserId: string;
  nombre: string;
  email: string;
  departamento: string | null;
  cursos: AvanceFila[];
  completados: number;
  avancePromedio: number;
  notaPromedio: number | null;
  ultimaActividad: string;
}

/** One entry per person with their courses, latest activity first. */
export function agruparPorPersona(filas: AvanceFila[]): GrupoPersona[] {
  const grupos = new Map<string, AvanceFila[]>();
  for (const f of filas) grupos.set(f.appUserId, [...(grupos.get(f.appUserId) ?? []), f]);
  return [...grupos.values()]
    .map((cursos) => {
      const ordenados = [...cursos].sort((a, b) => b.ultimaActividad.localeCompare(a.ultimaActividad));
      const p = ordenados[0];
      return {
        appUserId: p.appUserId,
        nombre: p.nombre,
        email: p.email,
        departamento: p.departamento,
        cursos: ordenados,
        completados: cursos.filter((c) => c.estado === "completado").length,
        avancePromedio: promedio(cursos.map((c) => c.porcentaje)) ?? 0,
        notaPromedio: promedio(notas(cursos)),
        ultimaActividad: p.ultimaActividad,
      };
    })
    .sort((a, b) => b.ultimaActividad.localeCompare(a.ultimaActividad));
}

export interface GrupoCurso {
  cursoId: string;
  titulo: string;
  estudiantes: AvanceFila[];
  completados: number;
  avancePromedio: number;
  notaPromedio: number | null;
}

/** One entry per course that has someone in the rows, most students first. */
export function agruparPorCurso(filas: AvanceFila[]): GrupoCurso[] {
  const grupos = new Map<string, AvanceFila[]>();
  for (const f of filas) grupos.set(f.cursoId, [...(grupos.get(f.cursoId) ?? []), f]);
  return [...grupos.values()]
    .map((estudiantes) => ({
      cursoId: estudiantes[0].cursoId,
      titulo: estudiantes[0].cursoTitulo,
      estudiantes,
      completados: estudiantes.filter((e) => e.estado === "completado").length,
      avancePromedio: promedio(estudiantes.map((e) => e.porcentaje)) ?? 0,
      notaPromedio: promedio(notas(estudiantes)),
    }))
    .sort((a, b) => b.estudiantes.length - a.estudiantes.length || a.titulo.localeCompare(b.titulo, "es"));
}
