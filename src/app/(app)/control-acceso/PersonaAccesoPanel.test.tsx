import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PersonaAcceso } from "@/lib/controlAcceso/vista";
import { PersonaAccesoPanel } from "./PersonaAccesoPanel";
import { guardarPuertas, retirarAccesos, vincularContacto } from "./actions";
import { datosPrueba, personaPrueba } from "./datosPrueba";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({
  guardarPuertas: vi.fn(async () => ({})),
  retirarAccesos: vi.fn(async () => ({})),
  vincularContacto: vi.fn(async () => ({})),
  reintentarCambio: vi.fn(async () => ({})),
}));

beforeEach(() => vi.clearAllMocks());

function abrir(persona: PersonaAcceso = personaPrueba(), permisos = { ver: true, agregar: true, editar: true }) {
  const d = datosPrueba();
  render(<PersonaAccesoPanel persona={persona} controladoras={d.controladoras} franjas={d.franjas} contactos={d.contactos} permisos={permisos} onCerrar={vi.fn()} />);
  return screen.getByRole("dialog", { name: `Accesos de ${persona.nombre}` });
}

// Cold first renders (dialogs, Testing Library) can pass 5 s when the whole suite runs in parallel.
describe("PersonaAccesoPanel", { timeout: 15_000 }, () => {
  it("shows the doors by controller, checked as held", () => {
    const panel = abrir();
    expect(within(panel).getByRole("group", { name: "SBC · Controladora 8" })).toBeInTheDocument();
    expect(within(panel).getByRole("checkbox", { name: /Tecnologia/ })).toBeChecked();
    expect(within(panel).getByRole("checkbox", { name: /RRHH/ })).toBeChecked();
    expect(within(panel).getByRole("checkbox", { name: /Contabilidad/ })).not.toBeChecked();
    expect(within(panel).getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  });

  it("summarizes the change before confirming and sends the checked doors", async () => {
    const panel = abrir();
    fireEvent.click(within(panel).getByRole("checkbox", { name: /Contabilidad/ }));
    fireEvent.click(within(panel).getByRole("checkbox", { name: /RRHH/ }));
    fireEvent.change(within(panel).getByRole("combobox", { name: "Horario de Tecnologia" }), { target: { value: "2" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Guardar cambios" }));
    const confirmar = within(panel).getByRole("region", { name: "Confirmar cambios" });
    expect(within(confirmar).getByText("Tecnologia → 06:00 a 18:00, + Contabilidad, − RRHH")).toBeInTheDocument();
    expect(guardarPuertas).not.toHaveBeenCalled();
    fireEvent.click(within(confirmar).getByRole("button", { name: "Confirmar y enviar" }));
    await waitFor(() =>
      expect(guardarPuertas).toHaveBeenCalledWith(100, [
        { puerta_id: 23, franja_id: 2 },
        { puerta_id: 11, franja_id: 1 },
      ]),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("withdraws every door only after a confirmation with a typed reason", async () => {
    const panel = abrir();
    fireEvent.click(within(panel).getByRole("button", { name: "Retirar todos los accesos" }));
    const dialogo = await screen.findByRole("dialog", { name: "Retirar todos los accesos" });
    const boton = within(dialogo).getByRole("button", { name: "Retirar accesos" });
    expect(boton).toBeDisabled();
    fireEvent.change(within(dialogo).getByRole("textbox"), { target: { value: "Perdió la tarjeta" } });
    fireEvent.click(boton);
    await waitFor(() => expect(retirarAccesos).toHaveBeenCalledWith(100, "Perdió la tarjeta"));
  });

  it("blocks editing while a change is pending and shows it", () => {
    const panel = abrir(personaPrueba({ cambioPendiente: { id: "x", tipo: "puertas", estado: "aplicando", error: null, createdAt: "2026-12-02T15:00:00Z", agregar: [{ puerta_id: 11, franja_id: 1 }], quitar: [] } }));
    expect(within(panel).getByText("Aplicando")).toBeInTheDocument();
    expect(within(panel).getByRole("status")).toHaveTextContent("+ Contabilidad");
    expect(within(panel).getByRole("checkbox", { name: /Tecnologia/ })).toBeDisabled();
    expect(within(panel).queryByRole("button", { name: "Guardar cambios" })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Retirar todos los accesos" })).not.toBeInTheDocument();
  });

  it("links and unlinks the Agenda person", async () => {
    let panel = abrir(personaPrueba({ contacto: null, vinculo: null }));
    fireEvent.change(within(panel).getByRole("searchbox", { name: "Buscar persona en la Agenda" }), { target: { value: "mora" } });
    fireEvent.click(within(panel).getByRole("button", { name: /Luis Mora/ }));
    await waitFor(() => expect(vincularContacto).toHaveBeenCalledWith(100, "c-luis"));

    cleanup();
    panel = abrir();
    fireEvent.click(within(panel).getByRole("button", { name: /Desvincular/ }));
    await waitFor(() => expect(vincularContacto).toHaveBeenCalledWith(100, null));
  });
});
