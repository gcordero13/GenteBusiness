import { describe, expect, it } from "vitest";
import {
  FILTROS_INICIALES,
  SIN_DEPARTAMENTO,
  agruparPorCurso,
  agruparPorPersona,
  avanceEstudiantes,
  departamentosDe,
  filtrarAvance,
  resumenGeneral,
  type AvanceFila,
} from "./estudiantes";

const lecciones = [
  { id: "l1", quiz: null },
  { id: "l2", quiz: { questionsPerAttempt: 5, weight: 60 } },
  { id: "l3", quiz: { questionsPerAttempt: 5, weight: 40 } },
];

const usuarios = new Map([
  ["u1", { nombre: "Ana Pérez", email: "ana@empresa.com", departamento: "Contabilidad" }],
  ["u2", { nombre: null, email: "luis@empresa.com", departamento: null }],
]);

describe("avanceEstudiantes", () => {
  const filas = avanceEstudiantes({
    lecciones,
    inscripciones: [
      { app_user_id: "u1", started_at: "2026-11-20T10:00:00Z", completed_at: null },
      { app_user_id: "u2", started_at: "2026-11-21T10:00:00Z", completed_at: "2026-11-25T15:00:00Z" },
    ],
    progreso: [
      { app_user_id: "u1", leccion_id: "l1", completed_at: "2026-11-22T10:00:00Z" },
      { app_user_id: "u2", leccion_id: "l1", completed_at: "2026-11-22T10:00:00Z" },
      { app_user_id: "u2", leccion_id: "l2", completed_at: "2026-11-23T10:00:00Z" },
      { app_user_id: "u2", leccion_id: "l3", completed_at: "2026-11-25T15:00:00Z" },
      { app_user_id: "u2", leccion_id: "borrada", completed_at: "2026-11-26T10:00:00Z" },
    ],
    intentos: [
      { app_user_id: "u1", leccion_id: "l2", score: 50, submitted_at: "2026-11-28T09:00:00Z" },
      { app_user_id: "u2", leccion_id: "l2", score: 70, submitted_at: "2026-11-23T10:00:00Z" },
      { app_user_id: "u2", leccion_id: "l2", score: 90, submitted_at: "2026-11-24T10:00:00Z" },
      { app_user_id: "u2", leccion_id: "l3", score: 100, submitted_at: "2026-11-25T15:00:00Z" },
    ],
    usuarios,
  });

  it("counts the lessons each person has finished, ignoring deleted ones", () => {
    const ana = filas.find((f) => f.appUserId === "u1")!;
    const luis = filas.find((f) => f.appUserId === "u2")!;
    expect([ana.leccionesVistas, ana.totalLecciones, ana.porcentaje]).toEqual([1, 3, 33]);
    expect([luis.leccionesVistas, luis.porcentaje]).toEqual([3, 100]);
  });

  it("grades with the best score of each quiz, weighted", () => {
    expect(filas.find((f) => f.appUserId === "u2")!.nota).toBe(94); // 60×90 + 40×100
    expect(filas.find((f) => f.appUserId === "u1")!.nota).toBe(30); // 60×50
  });

  it("uses the email when there is no name, and the latest activity first", () => {
    expect(filas.map((f) => f.nombre)).toEqual(["Ana Pérez", "luis@empresa.com"]);
    expect(filas[0].ultimaActividad).toBe("2026-11-28T09:00:00Z");
    expect(filas[0].estado).toBe("en_progreso");
    expect(filas[1].estado).toBe("completado");
  });

  it("has no grade when the course has no quizzes or the person took none", () => {
    const [sinQuiz] = avanceEstudiantes({
      lecciones: [{ id: "l1", quiz: null }],
      inscripciones: [{ app_user_id: "u1", started_at: "2026-11-20T10:00:00Z", completed_at: null }],
      progreso: [],
      intentos: [],
      usuarios,
    });
    expect(sinQuiz.nota).toBeNull();
    expect(sinQuiz.porcentaje).toBe(0);
    expect(sinQuiz.ultimaActividad).toBe("2026-11-20T10:00:00Z");
  });
});

const fila = (over: Partial<AvanceFila>): AvanceFila => ({
  appUserId: "u1",
  nombre: "Ana Pérez",
  email: "ana@empresa.com",
  departamento: "Contabilidad",
  leccionesVistas: 1,
  totalLecciones: 2,
  porcentaje: 50,
  nota: null,
  estado: "en_progreso",
  iniciado: "2026-11-20T10:00:00Z",
  completado: null,
  ultimaActividad: "2026-11-21T10:00:00Z",
  cursoId: "c1",
  cursoTitulo: "Ciberseguridad",
  ...over,
});

describe("vista general", () => {
  const filas = [
    fila({ nota: 80 }),
    fila({ cursoId: "c2", cursoTitulo: "Excel", porcentaje: 100, estado: "completado", nota: 90, ultimaActividad: "2026-11-28T10:00:00Z" }),
    fila({ appUserId: "u2", nombre: "Luis Gómez", email: "luis@empresa.com", departamento: "Tecnología", porcentaje: 0 }),
    fila({ appUserId: "u3", nombre: "Rosa Díaz", email: "rosa@empresa.com", departamento: null, porcentaje: 100, estado: "completado" }),
  ];

  it("filters by course, department, status and person", () => {
    const ids = (f: Partial<typeof FILTROS_INICIALES>) =>
      filtrarAvance(filas, { ...FILTROS_INICIALES, ...f }).map((r) => `${r.appUserId}/${r.cursoId}`);
    expect(ids({ cursoId: "c2" })).toEqual(["u1/c2"]);
    expect(ids({ departamento: "Tecnología" })).toEqual(["u2/c1"]);
    expect(ids({ departamento: SIN_DEPARTAMENTO })).toEqual(["u3/c1"]);
    expect(ids({ estado: "completado" })).toEqual(["u1/c2", "u3/c1"]);
    expect(ids({ busqueda: "perez" })).toEqual(["u1/c1", "u1/c2"]);
    expect(ids({ busqueda: "luis@" })).toEqual(["u2/c1"]);
  });

  it("lists departments and totals", () => {
    expect(departamentosDe(filas)).toEqual(["Contabilidad", "Tecnología"]);
    expect(resumenGeneral(filas)).toEqual({ personas: 3, inscripciones: 4, enProgreso: 2, completados: 2, avancePromedio: 63 });
  });

  it("groups by person with their courses, latest activity first", () => {
    const [ana, ...resto] = agruparPorPersona(filas);
    expect(ana.nombre).toBe("Ana Pérez");
    expect(ana.cursos.map((c) => c.cursoTitulo)).toEqual(["Excel", "Ciberseguridad"]);
    expect([ana.completados, ana.avancePromedio, ana.notaPromedio]).toEqual([1, 75, 85]);
    expect(resto.map((p) => p.notaPromedio)).toEqual([null, null]);
  });

  it("groups by course, most students first", () => {
    const grupos = agruparPorCurso(filas);
    expect(grupos.map((g) => [g.titulo, g.estudiantes.length, g.completados, g.avancePromedio])).toEqual([
      ["Ciberseguridad", 3, 1, 50],
      ["Excel", 1, 1, 100],
    ]);
  });
});
