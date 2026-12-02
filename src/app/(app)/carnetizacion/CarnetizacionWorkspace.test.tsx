import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { datosAgenda, datosCarnet, type ContactoCarnet, type EstadoCarnet } from "@/lib/carnet/datos";
import type { DatosCarnetizacion, PersonaCarnetizacion } from "./actions";
import { CarnetizacionWorkspace } from "./CarnetizacionWorkspace";
import { guardarAjustesPersona, guardarPlantilla } from "./actions";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({
  guardarAjustesPersona: vi.fn(async () => ({})),
  guardarPlantilla: vi.fn(async () => ({})),
  historialCarnets: vi.fn(async () => [
    {
      id: "h1",
      contactoId: "c2",
      persona: "Ana Díaz",
      puesto: "Cajera",
      departamento: "Tienda",
      empresaId: "e1",
      empresa: "Sánchez Business & Corp",
      opcion: 1,
      motivo: "nuevo",
      notas: null,
      emitidoPor: "Laura Martínez",
      emitidoAt: "2026-11-20T15:00:00Z",
    },
  ]),
}));

function persona(id: string, nombres: string, apellidos: string, estado: EstadoCarnet, puesto = "Analista de Compras"): PersonaCarnetizacion {
  const contacto: ContactoCarnet & { departamentoId: string | null } = {
    id,
    nombres,
    apellidos,
    puesto,
    departamento: "Compras",
    departamentoId: "d1",
    empresaId: "e1",
    empresa: "Sánchez Business & Corp",
    fotoUrl: null,
  };
  return {
    id,
    contacto,
    ajuste: null,
    agenda: datosAgenda(contacto),
    datos: datosCarnet(contacto, null),
    estado,
    marca: "sbc",
    opcion: 1,
    ultimaEmision: estado === "sin_carnet" ? null : "2026-11-20T15:00:00Z",
    totalEmitidos: estado === "sin_carnet" ? 0 : 1,
  };
}

function datos(over: Partial<DatosCarnetizacion> = {}): DatosCarnetizacion {
  return {
    permisos: { ver: true, editar: true, administrar: true },
    emitidosEsteMes: 4,
    empresas: [{ id: "e1", nombre: "Sánchez Business & Corp", marca: "sbc", opcion: 1, logo: null, avisoLogo: "Esta empresa no tiene logo." }],
    departamentos: [{ id: "d1", nombre: "Compras", empresaId: "e1" }],
    personas: [persona("c1", "JOSÉ ÁNGEL", "NÚÑEZ", "sin_carnet"), persona("c2", "Ana", "Díaz", "emitido"), persona("c3", "María", "Pérez", "desactualizado")],
    ...over,
  };
}

beforeEach(() => vi.clearAllMocks());

describe("CarnetizacionWorkspace", () => {
  it("shows the KPIs and filters by state from a KPI card", () => {
    render(<CarnetizacionWorkspace datos={datos()} tabInicial="colaboradores" personaInicial={null} />);
    expect(screen.getByRole("heading", { name: "Carnetización" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Sin carnet/ }));
    const filas = screen.getAllByRole("row").slice(1);
    expect(filas).toHaveLength(1);
    // Agenda names in capitals print in title case, accents kept.
    expect(within(filas[0]).getByText("José Ángel Núñez")).toBeInTheDocument();
  });

  it("searches without accents", () => {
    render(<CarnetizacionWorkspace datos={datos()} tabInicial="colaboradores" personaInicial={null} />);
    fireEvent.change(screen.getByLabelText("Buscar colaboradores"), { target: { value: "perez" } });
    expect(screen.getAllByRole("row").slice(1)).toHaveLength(1);
    expect(screen.getByText("María Pérez")).toBeInTheDocument();
  });

  it("selecting people shows the sticky print bar, which asks for the reason", () => {
    render(<CarnetizacionWorkspace datos={datos()} tabInicial="colaboradores" personaInicial={null} />);
    fireEvent.click(screen.getByLabelText("Seleccionar a Ana Díaz"));
    fireEvent.click(screen.getByLabelText("Seleccionar a María Pérez"));
    fireEvent.click(screen.getByRole("button", { name: "Imprimir 2 carnets" }));
    const dialogo = screen.getByRole("dialog");
    expect(within(dialogo).getByText("Imprimir 2 carnets")).toBeInTheDocument();
    // Mixed states: no reason is preselected.
    fireEvent.click(within(dialogo).getByRole("button", { name: "Imprimir y registrar 2" }));
    expect(within(dialogo).getByRole("alert")).toHaveTextContent("Elige el motivo");
  });

  it("hides printing without Editar", () => {
    render(<CarnetizacionWorkspace datos={datos({ permisos: { ver: true, editar: false, administrar: false } })} tabInicial="colaboradores" personaInicial={null} />);
    fireEvent.click(screen.getByLabelText("Seleccionar a Ana Díaz"));
    expect(screen.queryByRole("button", { name: /Imprimir/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Vista previa PDF" }).getAttribute("href")).toBe("/api/carnetizacion/pdf?ids=c2");
  });

  it("opens a person's panel with the live preview and saves adjusted text", async () => {
    render(<CarnetizacionWorkspace datos={datos()} tabInicial="colaboradores" personaInicial={null} />);
    fireEvent.click(screen.getByRole("button", { name: "María Pérez" }));
    const panel = screen.getByRole("dialog");
    expect(within(panel).getByRole("img", { name: "Carnet de María Pérez" })).toBeInTheDocument();
    expect(within(panel).getByText(/no tiene logo/)).toBeInTheDocument();
    fireEvent.change(within(panel).getByLabelText(/Nombre\(s\)/), { target: { value: "Mari" } });
    expect(within(panel).getByRole("img", { name: "Carnet de Mari Pérez" })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(guardarAjustesPersona).toHaveBeenCalledWith("c3", { nombre: "Mari", apellidos: "Pérez", puesto: "Analista de Compras", departamento: "Compras" }));
    expect(refresh).toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: /Restaurar desde la Agenda/ }));
    expect(within(panel).getByLabelText(/Nombre\(s\)/)).toHaveValue("María");
  });

  it("lists the history and picks a company's design", async () => {
    const { unmount } = render(<CarnetizacionWorkspace datos={datos()} tabInicial="historial" personaInicial={null} />);
    expect(await screen.findByText("Laura Martínez")).toBeInTheDocument();
    expect(within(screen.getAllByRole("row")[1]).getByText("Nuevo ingreso")).toBeInTheDocument();
    unmount();

    render(<CarnetizacionWorkspace datos={datos()} tabInicial="disenos" personaInicial={null} />);
    const opciones = screen.getAllByRole("radio");
    expect(opciones).toHaveLength(4);
    expect(opciones[0]).toHaveAttribute("aria-checked", "true");
    fireEvent.click(opciones[2]);
    await waitFor(() => expect(guardarPlantilla).toHaveBeenCalledWith("e1", 3));
    expect(opciones[2]).toHaveAttribute("aria-checked", "true");
  });
});
