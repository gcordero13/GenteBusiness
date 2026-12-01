import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Incidente, PermisosInventario } from "@/lib/inventario/tipos";
import { IncidentesWorkspace } from "./IncidentesWorkspace";
import { enviarIncidente, resolverIncidente } from "./actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({
  enviarIncidente: vi.fn(async () => ({})),
  resolverIncidente: vi.fn(async () => ({})),
  marcarCobrado: vi.fn(async () => ({})),
  borrarBorrador: vi.fn(async () => ({})),
  urlEvidencia: vi.fn(async () => ({ url: "https://x" })),
}));

function incidente(o: Partial<Incidente>): Incidente {
  return {
    id: "i1",
    numero: "INC-0001",
    tipo: "dano",
    estado: "rrhh",
    fechaIncidente: "2026-11-28",
    descripcion: "Pantalla rota.",
    activoId: "a1",
    activo: {
      etiqueta: "GSB-01021",
      nombre: "Laptop Tesorería 01",
      modelo: "ThinkPad E14",
      categoria: "Laptops",
      identificacion: "S/N PF1",
      costo: 52400,
      fechaCompra: "2025-01-10",
      vidaUtilMeses: 36,
    },
    contactoId: "c1",
    persona: { nombre: "Ana Pérez", puesto: "Analista", departamento: "Tesorería", empresa: "Sánchez Business & Corp" },
    empresa: "Sánchez Business & Corp",
    base: "libros",
    valorLibros: 18000,
    montoEstimado: null,
    justificacion: null,
    porcentaje: 100,
    cuotas: 3,
    total: 18000,
    evidencias: [{ id: "ev1", nombre: "denuncia.pdf", esDenuncia: true }],
    creadoPor: "Técnico TI",
    creadoAt: "2026-11-28T14:00:00Z",
    enviadoAt: "2026-11-28T14:00:00Z",
    resueltoPor: null,
    resueltoAt: null,
    motivoRechazo: null,
    cobradoAt: null,
    ...o,
  };
}

const incidentes = [
  incidente({}),
  incidente({ id: "i2", numero: "INC-0002", estado: "borrador", enviadoAt: null, activo: { ...incidente({}).activo, nombre: "Celular Ventas 01", etiqueta: "GSB-01028" } }),
  incidente({ id: "i3", numero: "INC-0003", estado: "cobrado", cobradoAt: "2026-11-30T12:00:00Z" }),
];

const permisos = (o: Partial<PermisosInventario>): PermisosInventario => ({
  ver: true,
  crear: false,
  editar: false,
  borrar: false,
  administrar: false,
  autorizar: false,
  ...o,
});

describe("IncidentesWorkspace", () => {
  beforeEach(() => {
    vi.mocked(resolverIncidente).mockClear();
    vi.mocked(enviarIncidente).mockClear();
  });

  it("filters by a KPI card", () => {
    render(<IncidentesWorkspace permisos={permisos({})} incidentes={incidentes} incidenteInicial={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Borradores/ }));
    expect(screen.getByText("INC-0002")).toBeInTheDocument();
    expect(screen.queryByText("INC-0001")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Borradores/ }));
    expect(screen.getByText("INC-0001")).toBeInTheDocument();
  });

  it("lets Recursos Humanos approve or reject, and rejecting needs a reason", async () => {
    render(<IncidentesWorkspace permisos={permisos({ ver: false, autorizar: true })} incidentes={incidentes} incidenteInicial={null} />);
    fireEvent.click(screen.getByText("INC-0001"));
    expect(screen.getByRole("button", { name: "Aprobar descuento" })).toBeInTheDocument();
    expect(screen.getByText("Denuncia policial")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    const confirmar = screen.getByRole("button", { name: "Confirmar rechazo" });
    expect(confirmar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Motivo del rechazo"), { target: { value: "El daño fue de fábrica" } });
    expect(confirmar).toBeEnabled();
    fireEvent.click(confirmar);
    await waitFor(() => expect(resolverIncidente).toHaveBeenCalledWith("i1", "rechazar", "El daño fue de fábrica"));
  });

  it("doesn't offer approval to who can't authorize", () => {
    render(<IncidentesWorkspace permisos={permisos({ editar: true })} incidentes={incidentes} incidenteInicial="i1" />);
    expect(screen.getByText("Pantalla rota.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aprobar descuento" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rechazar" })).not.toBeInTheDocument();
  });

  it("lets editors send a draft to Recursos Humanos", async () => {
    render(<IncidentesWorkspace permisos={permisos({ editar: true })} incidentes={incidentes} incidenteInicial="i2" />);
    expect(screen.getByRole("button", { name: "Borrar borrador" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enviar a Recursos Humanos" }));
    await waitFor(() => expect(enviarIncidente).toHaveBeenCalledWith("i2"));
  });
});
