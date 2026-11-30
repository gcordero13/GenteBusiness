import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { VistasTutorial } from "@/lib/aprendizaje/tutorialVistas";
import { VistasTutorialDialog } from "./VistasTutorialDialog";

const vistas: VistasTutorial = {
  vieron: [
    {
      appUserId: "u1",
      nombre: "Ana Pérez",
      email: "ana@empresa.com",
      departamento: "Contabilidad",
      primeraVez: "2026-11-27T14:00:00Z",
      ultimaVez: "2026-11-28T14:00:00Z",
      veces: 3,
      terminado: true,
    },
    {
      appUserId: "u2",
      nombre: "Luis Gómez",
      email: "luis@empresa.com",
      departamento: "Tecnología",
      primeraVez: "2026-11-29T14:00:00Z",
      ultimaVez: "2026-11-29T14:00:00Z",
      veces: 1,
      terminado: false,
    },
  ],
  faltan: [{ appUserId: "u3", nombre: "Beto Díaz", email: "beto@empresa.com", departamento: "Contabilidad" }],
};

describe("VistasTutorialDialog", () => {
  it("shows who watched it, who finished the video and who is missing", () => {
    render(<VistasTutorialDialog titulo="Cómo pedir un servicio" vistas={vistas} videoSubido onClose={vi.fn()} />);
    expect(screen.getByText(/2 lo abrieron · 1 lo vieron completo · 1 persona no lo ha visto/)).toBeInTheDocument();
    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("Completo")).toBeInTheDocument();
    expect(screen.getByText("Sin terminar")).toBeInTheDocument();
    expect(screen.getByText(/3 veces/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /No lo han visto/ }));
    expect(screen.getByText("Beto Díaz")).toBeInTheDocument();
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();
  });

  it("filters by department and name", () => {
    render(<VistasTutorialDialog titulo="X" vistas={vistas} videoSubido={false} onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Departamento" }), { target: { value: "Tecnología" } });
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();
    expect(screen.getByText("Luis Gómez")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar persona" }), { target: { value: "ana" } });
    expect(screen.getByText("Nadie coincide con la búsqueda.")).toBeInTheDocument();
    expect(screen.getByText(/no avisan cuando terminan/)).toBeInTheDocument();
  });
});
