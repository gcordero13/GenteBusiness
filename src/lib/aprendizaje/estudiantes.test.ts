import { describe, expect, it } from "vitest";
import { avanceEstudiantes, filtrarEstudiantes, resumenAvance } from "./estudiantes";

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

  it("summarises and filters", () => {
    expect(resumenAvance(filas)).toEqual({ inscritos: 2, enProgreso: 1, completados: 1, avancePromedio: 67 });
    expect(resumenAvance([])).toEqual({ inscritos: 0, enProgreso: 0, completados: 0, avancePromedio: 0 });
    expect(filtrarEstudiantes(filas, "completado", "").map((f) => f.appUserId)).toEqual(["u2"]);
    expect(filtrarEstudiantes(filas, "todos", "conta").map((f) => f.appUserId)).toEqual(["u1"]);
    expect(filtrarEstudiantes(filas, "todos", "perez").map((f) => f.appUserId)).toEqual(["u1"]);
  });
});
