import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { EstudianteAvance } from "@/lib/aprendizaje/estudiantes";
import { EstudiantesCurso } from "./EstudiantesCurso";

const base: Omit<EstudianteAvance, "appUserId" | "nombre" | "email"> = {
  departamento: null,
  leccionesVistas: 1,
  totalLecciones: 4,
  porcentaje: 25,
  nota: null,
  estado: "en_progreso",
  iniciado: "2026-11-20T14:00:00Z",
  completado: null,
  ultimaActividad: "2026-11-22T14:00:00Z",
};

const estudiantes: EstudianteAvance[] = [
  { ...base, appUserId: "u1", nombre: "Ana Pérez", email: "ana@empresa.com", departamento: "Contabilidad", nota: 55 },
  {
    ...base,
    appUserId: "u2",
    nombre: "Luis Gómez",
    email: "luis@empresa.com",
    leccionesVistas: 4,
    porcentaje: 100,
    nota: 92,
    estado: "completado",
    completado: "2026-11-25T14:00:00Z",
  },
];

describe("EstudiantesCurso", () => {
  it("lists each student with progress, grade and the summary", () => {
    render(<EstudiantesCurso estudiantes={estudiantes} conEvaluacion notaMinima={70} />);
    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("1 de 4 lecciones")).toBeInTheDocument();
    expect(screen.getByText("92")).toBeInTheDocument();
    expect(screen.getByText(/Completado 25 nov/)).toBeInTheDocument();
    expect(screen.getByText("63%")).toBeInTheDocument(); // average progress
  });

  it("filters by status and search", () => {
    render(<EstudiantesCurso estudiantes={estudiantes} conEvaluacion notaMinima={70} />);
    fireEvent.click(screen.getByRole("button", { name: /Completados/ }));
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Todos/ }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar estudiante" }), { target: { value: "conta" } });
    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.queryByText("Luis Gómez")).not.toBeInTheDocument();
  });

  it("explains when nobody has started", () => {
    render(<EstudiantesCurso estudiantes={[]} conEvaluacion={false} notaMinima={70} />);
    expect(screen.getByText("Nadie ha empezado este curso todavía")).toBeInTheDocument();
  });
});
