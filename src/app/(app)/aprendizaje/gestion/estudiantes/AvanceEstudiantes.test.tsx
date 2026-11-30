import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { AvanceFila } from "@/lib/aprendizaje/estudiantes";
import { AvanceEstudiantes } from "./AvanceEstudiantes";

const fila = (over: Partial<AvanceFila>): AvanceFila => ({
  appUserId: "u1",
  nombre: "Ana Pérez",
  email: "ana@empresa.com",
  departamento: "Contabilidad",
  leccionesVistas: 1,
  totalLecciones: 4,
  porcentaje: 25,
  nota: null,
  estado: "en_progreso",
  iniciado: "2026-11-20T14:00:00Z",
  completado: null,
  ultimaActividad: "2026-11-22T14:00:00Z",
  cursoId: "c1",
  cursoTitulo: "Ciberseguridad",
  ...over,
});

const cursos = [
  { id: "c1", titulo: "Ciberseguridad" },
  { id: "c2", titulo: "Excel básico" },
];
const filas = [
  fila({}),
  fila({ cursoId: "c2", cursoTitulo: "Excel básico", porcentaje: 100, estado: "completado", completado: "2026-11-25T14:00:00Z", nota: 92 }),
  fila({ appUserId: "u2", nombre: "Luis Gómez", email: "luis@empresa.com", departamento: "Tecnología", porcentaje: 50, leccionesVistas: 2 }),
];

describe("AvanceEstudiantes", () => {
  it("shows each person with their courses when opened", () => {
    render(<AvanceEstudiantes cursos={cursos} filas={filas} />);
    expect(screen.getByText("2 cursos · 1 completado")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ana Pérez/ }));
    expect(screen.getByText("Excel básico", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText(/Completado 25 nov/)).toBeInTheDocument();
    expect(screen.getByText("1 de 4 lecciones")).toBeInTheDocument();
  });

  it("filters by department, course and name", () => {
    render(<AvanceEstudiantes cursos={cursos} filas={filas} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Departamento" }), { target: { value: "Tecnología" } });
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();
    expect(screen.getByText("Luis Gómez")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Limpiar filtros/ }));
    fireEvent.change(screen.getByRole("combobox", { name: "Curso" }), { target: { value: "c2" } });
    expect(screen.queryByText("Luis Gómez")).not.toBeInTheDocument();
    expect(screen.getByText("1 curso · 1 completado")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Limpiar filtros/ }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar estudiante" }), { target: { value: "gomez" } });
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();
  });

  it("groups by course and opens the course given in the link", () => {
    render(<AvanceEstudiantes cursos={cursos} filas={filas} cursoInicial="c1" />);
    expect(screen.getByRole("tab", { name: /Por curso/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("2 estudiantes")).toBeInTheDocument();
    expect(screen.getByText("Ana Pérez · Contabilidad")).toBeInTheDocument();
    expect(screen.getByText("Luis Gómez · Tecnología")).toBeInTheDocument();
  });

  it("explains when nobody has started", () => {
    render(<AvanceEstudiantes cursos={cursos} filas={[]} />);
    expect(screen.getByText("Nadie ha empezado un curso todavía")).toBeInTheDocument();
  });
});
