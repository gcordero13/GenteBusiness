import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PermisosInventario } from "@/lib/inventario/tipos";
import type { DatosTareas, TareaOffboarding } from "@/lib/inventario/offboarding";
import { TareasTab } from "./TareasTab";
import { asignarTarea, cargarTareas, guardarAutomatizaciones, marcarPasoTarea } from "./actions";

vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({
  cargarTareas: vi.fn(),
  asignarTarea: vi.fn(async () => ({})),
  marcarPasoTarea: vi.fn(async () => ({})),
  guardarAutomatizaciones: vi.fn(async () => ({})),
}));

const TECNICO: PermisosInventario = { ver: true, crear: true, editar: true, borrar: false, administrar: false, autorizar: false };
const SUPERUSUARIO: PermisosInventario = { ...TECNICO, borrar: true, administrar: true };
const hecho = { hechoAt: "2026-12-01T13:00:00Z", por: "u1" };

function tarea(o: Partial<TareaOffboarding>): TareaOffboarding {
  return {
    id: "t1",
    titulo: "Respaldo PST · Juan Gómez",
    contactoId: "c1",
    persona: { nombre: "Juan Gómez", email: "juan@empresa.com", puesto: "Vendedor", departamento: "Ventas", inactivoDesde: "2026-11-30T12:00:00Z", activo: false },
    pasos: {},
    nombres: { u1: "Carlos Tejada" },
    rutaRespaldo: "\\\\srv-archivos\\Respaldos\\PST\\2026",
    asignadoId: null,
    asignado: null,
    vence: "2026-12-03",
    creadaAt: "2026-11-30T12:00:00Z",
    planTareaId: "pt1",
    proyectoId: "p1",
    ...o,
  };
}

function datos(tareas: TareaOffboarding[]): DatosTareas {
  return {
    tareas,
    automatizaciones: { crearTareaPst: true, alertaDiariaRetiro: true, liberarLicenciaAlCompletar: true, rutaRespaldo: "\\\\srv-archivos\\Respaldos\\PST" },
    tecnicos: [
      { id: "u1", nombre: "Carlos Tejada" },
      { id: "u2", nombre: "María Ruiz" },
    ],
    hoy: "2026-12-01",
  };
}

function montar(permisos: PermisosInventario) {
  return render(<TareasTab permisos={permisos} contactos={[]} activos={[]} empresas={[]} />);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("TareasTab", () => {
  it("a un técnico le muestra las automatizaciones bloqueadas con la nota", async () => {
    vi.mocked(cargarTareas).mockResolvedValue(datos([tarea({})]));
    montar(TECNICO);
    const interruptor = await screen.findByRole("switch", { name: "Crear respaldo PST del buzón" }, { timeout: 5000 });
    expect(interruptor).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Alertar retiro de equipos (diario)" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Liberar licencia de Office al completar el PST" })).toBeDisabled();
    expect(screen.getByText("Solo los superusuarios pueden cambiar automatizaciones y asignar tareas.")).toBeInTheDocument();
    // No assignment select for técnicos: the amber chip instead.
    expect(screen.queryByRole("combobox", { name: /Asignar/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("Sin asignar").length).toBeGreaterThan(0);
  });

  it("el superusuario cambia una automatización", async () => {
    vi.mocked(cargarTareas).mockResolvedValue(datos([]));
    montar(SUPERUSUARIO);
    const interruptor = await screen.findByRole("switch", { name: "Alertar retiro de equipos (diario)" }, { timeout: 5000 });
    expect(interruptor).toBeEnabled();
    expect(screen.queryByText("Solo los superusuarios pueden cambiar automatizaciones y asignar tareas.")).not.toBeInTheDocument();
    fireEvent.click(interruptor);
    await waitFor(() => expect(guardarAutomatizaciones).toHaveBeenCalledWith(expect.objectContaining({ alertaDiariaRetiro: false, crearTareaPst: true })));
  });

  it("el superusuario asigna la tarea a un técnico", async () => {
    vi.mocked(cargarTareas).mockResolvedValue(datos([tarea({})]));
    montar(SUPERUSUARIO);
    const select = await screen.findByRole("combobox", { name: "Asignar Respaldo PST · Juan Gómez" }, { timeout: 5000 });
    fireEvent.change(select, { target: { value: "u2" } });
    await waitFor(() => expect(asignarTarea).toHaveBeenCalledWith("t1", "u2"));
  });

  it("muestra KPIs, progreso y estado", async () => {
    vi.mocked(cargarTareas).mockResolvedValue(
      datos([
        tarea({ id: "t1" }),
        tarea({ id: "t2", asignadoId: "u1", asignado: "Carlos Tejada", pasos: { 1: hecho, 2: hecho } }),
        tarea({ id: "t3", asignadoId: "u1", asignado: "Carlos Tejada", pasos: { 1: hecho, 2: hecho, 3: hecho, 4: hecho, 5: hecho } }),
      ]),
    );
    montar(TECNICO);
    expect(await screen.findByTestId("kpi-pendientes", {}, { timeout: 5000 })).toHaveTextContent("1");
    expect(screen.getByTestId("kpi-en-progreso")).toHaveTextContent("1");
    expect(screen.getByTestId("kpi-completadas")).toHaveTextContent("1");
    expect(screen.getByTestId("kpi-sin-asignar")).toHaveTextContent("1");
    expect(screen.getByTestId("progreso-t2")).toHaveTextContent("2/5");
    expect(screen.getByText("Completada")).toBeInTheDocument();
  });

  it("los pasos quedan bloqueados hasta que se asigna la tarea", async () => {
    vi.mocked(cargarTareas).mockResolvedValue(datos([tarea({})]));
    montar(TECNICO);
    fireEvent.click(await screen.findByTestId("tarea-t1", {}, { timeout: 5000 }));
    const paso1 = await screen.findByRole("checkbox", { name: /Paso 1:/ });
    expect(paso1).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Paso 5:/ })).toBeDisabled();
    expect(screen.getByText("Asigna la tarea para poder marcar los pasos.")).toBeInTheDocument();
    expect(screen.getByText("Al marcarlo, la licencia deja de contar en el presupuesto.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver en Proyectos/ })).toHaveAttribute("href", "/planificacion/proyectos/p1");
  });

  it("marcar el paso 5 de una tarea asignada llama a marcarPasoTarea", async () => {
    vi.mocked(cargarTareas).mockResolvedValue(datos([tarea({ asignadoId: "u1", asignado: "Carlos Tejada", pasos: { 1: hecho, 2: hecho, 3: hecho, 4: hecho } })]));
    montar(TECNICO);
    fireEvent.click(await screen.findByTestId("tarea-t1", {}, { timeout: 5000 }));
    const paso5 = await screen.findByRole("checkbox", { name: /Paso 5: Liberar licencia de Microsoft 365/ });
    expect(paso5).toBeEnabled();
    expect(screen.queryByText("Asigna la tarea para poder marcar los pasos.")).not.toBeInTheDocument();
    fireEvent.click(paso5);
    await waitFor(() => expect(marcarPasoTarea).toHaveBeenCalledWith("t1", 5, true));
  });
});
