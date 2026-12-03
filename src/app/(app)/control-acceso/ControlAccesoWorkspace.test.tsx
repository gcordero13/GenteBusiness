import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ControlAccesoWorkspace } from "./ControlAccesoWorkspace";
import { crearTarjeta, reintentarCambio, retirarAccesos } from "./actions";
import { datosPrueba, personaPrueba } from "./datosPrueba";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({
  crearTarjeta: vi.fn(async () => ({})),
  guardarPuertas: vi.fn(async () => ({})),
  retirarAccesos: vi.fn(async () => ({})),
  vincularContacto: vi.fn(async () => ({})),
  reintentarCambio: vi.fn(async () => ({})),
}));

beforeEach(() => vi.clearAllMocks());

const filas = () => within(screen.getByRole("list", { name: "Tarjetas" })).getAllByRole("listitem");

// Cold first renders (dialogs, Testing Library) can pass 5 s when the whole suite runs in parallel.
describe("ControlAccesoWorkspace", { timeout: 15_000 }, () => {
  it("opens on what needs attention only; the whole list is one click away", () => {
    const datos = datosPrueba({
      historial: [
        { id: "h1", tipo: "puertas", estado: "aplicado", error: null, intentos: 1, motivo: null, creadoPor: "Laura", createdAt: "2026-12-02T14:00:00Z", aplicadoAt: "2026-12-02T14:01:00Z", tarjeta: 9001, personaId: 102, nombre: "CONTRATISTA LIMPIEZA", agregar: [], quitar: [23] },
      ],
    });
    datos.personas[1] = personaPrueba({ id: 101, nombre: "PEDRO GOMEZ", tarjeta: 5512345, cambioPendiente: { id: "x", tipo: "puertas", estado: "pendiente", error: null, createdAt: "2026-12-02T15:00:00Z", agregar: [], quitar: [24] } });
    render(<ControlAccesoWorkspace datos={datos} tabInicial="tarjetas" personaInicial={null} />);
    const atencion = screen.getByRole("region", { name: /Requieren atención/ });
    expect(within(atencion).getByText("PEDRO GOMEZ")).toBeInTheDocument();
    const recientes = screen.getByRole("region", { name: /Cambios recientes/ });
    expect(within(recientes).getByText("CONTRATISTA LIMPIEZA")).toBeInTheDocument();
    // ANA DIAZ is neither pending nor recent: not on the first screen.
    expect(screen.queryByText("ANA DIAZ")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ver las \d+ tarjetas/ }));
    expect(filas()).toHaveLength(3);
  });

  it("says everything is up to date when nothing waits", () => {
    render(<ControlAccesoWorkspace datos={datosPrueba()} tabInicial="tarjetas" personaInicial={null} />);
    expect(screen.getByText(/Todo al día/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Requieren atención/ })).not.toBeInTheDocument();
  });

  it("lists the cards and searches by card number or name (accents aside)", () => {
    render(<ControlAccesoWorkspace datos={datosPrueba()} tabInicial="tarjetas" personaInicial={null} />);
    expect(screen.getByRole("heading", { name: "Control de acceso" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Filtro" }), { target: { value: "todas" } });
    expect(filas()).toHaveLength(3);

    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar tarjetas" }), { target: { value: "5512" } });
    expect(filas()).toHaveLength(1);
    // Linked people show their Agenda name (the N3000 one only when it differs).
    expect(within(filas()[0]).getByText("Pedro Gómez")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar tarjetas" }), { target: { value: "ana díaz" } });
    expect(filas()).toHaveLength(1);
    expect(within(filas()[0]).getByText("Tecnologia")).toBeInTheDocument();
  });

  it("filters people not linked to the Agenda and people with pending changes", () => {
    const datos = datosPrueba();
    datos.personas[0] = personaPrueba({ cambioPendiente: { id: "x", tipo: "puertas", estado: "pendiente", error: null, createdAt: "2026-12-02T15:00:00Z", agregar: [], quitar: [24] } });
    render(<ControlAccesoWorkspace datos={datos} tabInicial="tarjetas" personaInicial={null} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Filtro" }), { target: { value: "sin_vincular" } });
    expect(filas()).toHaveLength(1);
    expect(within(filas()[0]).getByText("CONTRATISTA LIMPIEZA")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Filtro" }), { target: { value: "pendientes" } });
    expect(filas()).toHaveLength(1);
    expect(within(filas()[0]).getByText("Pendiente")).toBeInTheDocument();
  });

  it("filters the cards from the KPI cards and toggles back to the first screen", () => {
    render(<ControlAccesoWorkspace datos={datosPrueba()} tabInicial="tarjetas" personaInicial={null} />);
    const kpi = screen.getByRole("button", { name: /^Sin vincular a la Agenda:/ });
    fireEvent.click(kpi);
    expect(kpi).toHaveAttribute("aria-pressed", "true");
    expect(filas()).toHaveLength(1);
    expect(within(filas()[0]).getByText("CONTRATISTA LIMPIEZA")).toBeInTheDocument();
    fireEvent.click(kpi);
    expect(screen.getByText(/Todo al día/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Tarjetas:/ }));
    expect(filas()).toHaveLength(3);
  });

  it("warns when the agent isn't answering", () => {
    const { unmount } = render(<ControlAccesoWorkspace datos={datosPrueba()} tabInicial="tarjetas" personaInicial={null} />);
    expect(screen.queryByText(/El agente no responde/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Agente conectado/ })).toBeInTheDocument();
    unmount();
    render(
      <ControlAccesoWorkspace datos={datosPrueba({ agente: { estado: "sin_respuesta", ultimaConexionAt: "2026-12-02T14:00:00Z", version: "1.0.0", ultimoSnapshotAt: null } })} tabInicial="tarjetas" personaInicial={null} />,
    );
    expect(screen.getByText(/El agente no responde/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sin respuesta/ })).toBeInTheDocument();
  });

  it("lists deactivated Agenda people who still have access and withdraws it with a reason", async () => {
    render(<ControlAccesoWorkspace datos={datosPrueba()} tabInicial="tarjetas" personaInicial={null} />);
    const aviso = screen.getByRole("region", { name: "Desactivados con acceso" });
    expect(within(aviso).getByText("Pedro Gómez")).toBeInTheDocument();
    fireEvent.click(within(aviso).getByRole("button", { name: "Retirar acceso" }));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText(/Tecnologia/)).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Retirar accesos" }));
    await waitFor(() => expect(retirarAccesos).toHaveBeenCalledWith(101, "Persona desactivada en la Agenda"));
    expect(refresh).toHaveBeenCalled();
  });

  it("hides the actions without Agregar / Editar", () => {
    render(<ControlAccesoWorkspace datos={datosPrueba({ permisos: { ver: true, agregar: false, editar: false } })} tabInicial="tarjetas" personaInicial={100} />);
    expect(screen.queryByRole("button", { name: /Nueva tarjeta/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retirar acceso" })).not.toBeInTheDocument();
    const panel = screen.getByRole("dialog", { name: "Accesos de ANA DIAZ" });
    expect(within(panel).queryByRole("button", { name: "Guardar cambios" })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "Retirar todos los accesos" })).not.toBeInTheDocument();
    expect(within(panel).getByRole("checkbox", { name: /Tecnologia/ })).toBeDisabled();
  });

  it("creates a new card for an Agenda person", async () => {
    render(<ControlAccesoWorkspace datos={datosPrueba()} tabInicial="tarjetas" personaInicial={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Nueva tarjeta/ }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByPlaceholderText("Ej. 7711598"), { target: { value: "7711598" } });
    expect(within(dialogo).getByText(/Ya está asignada a ANA DIAZ/)).toBeInTheDocument();
    fireEvent.change(within(dialogo).getByPlaceholderText("Ej. 7711598"), { target: { value: "9900" } });
    fireEvent.change(within(dialogo).getByRole("searchbox", { name: "Buscar persona en la Agenda" }), { target: { value: "luis" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: /Luis Mora/ }));
    expect(within(dialogo).getByDisplayValue("LUIS MORA")).toBeInTheDocument();
    fireEvent.change(within(dialogo).getByRole("combobox", { name: /Grupo de N3000/ }), { target: { value: "21" } });
    fireEvent.click(within(dialogo).getByRole("checkbox", { name: /Contabilidad/ }));
    fireEvent.click(within(dialogo).getByRole("button", { name: "Crear tarjeta" }));
    await waitFor(() =>
      expect(crearTarjeta).toHaveBeenCalledWith({ tarjeta: 9900, contacto_id: "c-luis", nombre: "LUIS MORA", grupo_id: 21, puertas: [{ puerta_id: 11, franja_id: 1 }] }),
    );
  });

  it("shows the history with states and retries a failed change", async () => {
    render(
      <ControlAccesoWorkspace
        datos={datosPrueba({
          historial: [
            { id: "h1", tipo: "puertas", estado: "error", error: "guardado en N3000, no se pudo subir a RRHH", intentos: 1, motivo: null, creadoPor: "Laura Martínez", createdAt: "2026-12-02T14:00:00Z", aplicadoAt: null, tarjeta: 7711598, personaId: 100, nombre: "ANA DIAZ", agregar: [{ puerta_id: 11, franja_id: 1 }], quitar: [24] },
            { id: "h2", tipo: "retirar", estado: "aplicado", error: null, intentos: 1, motivo: "Salió", creadoPor: "Laura Martínez", createdAt: "2026-12-01T14:00:00Z", aplicadoAt: "2026-12-01T14:01:00Z", tarjeta: 5, personaId: null, nombre: "X", agregar: [], quitar: [23] },
          ],
        })}
        tabInicial="historial"
        personaInicial={null}
      />,
    );
    expect(screen.getByText("+ Contabilidad, − RRHH")).toBeInTheDocument();
    expect(screen.getByText(/no se pudo subir a RRHH/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Historial de cambios" })).getByText("Aplicado")).toBeInTheDocument();
    expect(screen.getByText("Motivo: Salió")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(reintentarCambio).toHaveBeenCalledWith("h1"));
  });
});
