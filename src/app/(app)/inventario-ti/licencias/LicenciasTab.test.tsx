import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Contacto, PermisosInventario } from "@/lib/inventario/tipos";
import type { AsignacionLicencia, DatosLicencias, Licencia } from "./modelo";
import { LicenciasTab } from "./LicenciasTab";
import { asignarLicencia, cargarLicencias, liberarAsignacion } from "./actions";

vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({
  cargarLicencias: vi.fn(),
  guardarLicencia: vi.fn(async () => ({ id: "nueva" })),
  borrarLicencia: vi.fn(async () => ({})),
  asignarLicencia: vi.fn(async () => ({ id: "as-nueva" })),
  liberarAsignacion: vi.fn(async () => ({})),
  reactivarAsignacion: vi.fn(async () => ({})),
  editarCuenta: vi.fn(async () => ({})),
  licenciasDePersona: vi.fn(async () => []),
}));

const PERMISOS: PermisosInventario = { ver: true, crear: true, editar: true, borrar: true, administrar: false, autorizar: false };

function licencia(o: Partial<Licencia>): Licencia {
  return {
    id: "l1",
    nombre: "Microsoft 365 Business Standard",
    fabricante: "Microsoft",
    familia: "office365",
    tipo: "por_usuario",
    puestos: 11,
    costo: 12.5,
    costoBase: "por_puesto",
    moneda: "USD",
    frecuencia: "mensual",
    renovacion: null,
    proveedor: null,
    companyId: null,
    empresa: null,
    notas: null,
    activa: true,
    asignadas: { activa: 9, porLiberar: 1, liberada: 0 },
    ...o,
  };
}

function asignacion(o: Partial<AsignacionLicencia>): AsignacionLicencia {
  return {
    id: "as1",
    licenciaId: "l1",
    contactoId: "c2",
    persona: "Juan Gómez",
    departamento: "Ventas",
    email: "juan@empresa.com",
    personaActiva: false,
    activoId: null,
    activo: null,
    cuenta: "juan@empresa.com",
    estado: "por_liberar",
    asignadaAt: "2026-01-10T12:00:00Z",
    liberadaAt: null,
    ...o,
  };
}

function contacto(o: Partial<Contacto>): Contacto {
  return {
    id: "c1",
    nombre: "Ana Pérez",
    email: "ana@empresa.com",
    puesto: "Analista",
    extension: null,
    departamento: "Tesorería",
    empresaId: null,
    empresa: null,
    activo: true,
    inactivoDesde: null,
    ...o,
  };
}

const DATOS: DatosLicencias = {
  tasaUsd: 63.5,
  licencias: [
    // 12.50 US$ × 11 seats = 137.50 US$ → RD$ 8,731 / mes; 10 of 11 in use = 91 % (amber)
    licencia({}),
    // RD$ 24,000 a year for the whole license → RD$ 2,000 / mes; 18 of 18 = Agotada
    licencia({ id: "l2", nombre: "AutoCAD", fabricante: "Autodesk", familia: "otra", puestos: 18, costo: 24000, costoBase: "total", moneda: "DOP", frecuencia: "anual", asignadas: { activa: 18, porLiberar: 0, liberada: 0 } }),
    // 600 US$ a year total → 38,100 / 12 = RD$ 3,175 / mes (50 US$ / mes)
    licencia({ id: "l3", nombre: "Antivirus ESET", fabricante: "ESET", familia: "otra", tipo: "por_equipo", puestos: null, costo: 600, costoBase: "total", frecuencia: "anual", asignadas: { activa: 3, porLiberar: 0, liberada: 0 } }),
    // Inactive: doesn't add to the cost.
    licencia({ id: "l4", nombre: "Typeform", familia: "otra", puestos: 2, costo: 50, activa: false, asignadas: { activa: 0, porLiberar: 0, liberada: 2 } }),
    licencia({ id: "l5", nombre: "Microsoft 365 E1", puestos: 5, costo: 0, asignadas: { activa: 1, porLiberar: 0, liberada: 0 } }),
  ],
  asignaciones: [
    asignacion({}),
    asignacion({ id: "as2", contactoId: "c1", persona: "Ana Pérez", departamento: "Tesorería", personaActiva: true, cuenta: "ana@empresa.com", estado: "activa" }),
  ],
};

const contactos = [
  contacto({}),
  contacto({ id: "c2", nombre: "Juan Gómez", email: "juan@empresa.com", activo: false, inactivoDesde: "2026-11-01T00:00:00Z" }),
  contacto({ id: "c3", nombre: "Pedro Ruiz", email: "pedro@empresa.com", departamento: "Legal" }),
];

function montar() {
  return render(<LicenciasTab permisos={PERMISOS} contactos={contactos} activos={[]} empresas={[]} />);
}

describe("LicenciasTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(cargarLicencias).mockResolvedValue(DATOS);
  });

  it("adds up the monthly cost in RD$ with USD and annual licenses, skipping inactive ones", async () => {
    montar();
    // 8,731 + 2,000 + 3,175 + 0
    expect(await screen.findByTestId("kpi-costo-mensual")).toHaveTextContent("RD$ 13,906");
    expect(screen.getByText("US$ 187.5 · tasa 63.5")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-licencias")).toHaveTextContent("4");
    // 10 + 18 + 3 + 1 in use of 11 + 18 + 5 bought
    expect(screen.getByTestId("kpi-puestos-en-uso")).toHaveTextContent("32 / 34");
    expect(within(screen.getByTestId("licencia-l1")).getByText("≈ RD$ 8,731 / mes")).toBeInTheDocument();
  });

  it("shows the seats bar amber above 85 % and Agotada when none are left", async () => {
    montar();
    const office = await screen.findByTestId("licencia-l1");
    expect(within(office).getByTestId("barra-puestos")).toHaveAttribute("data-tono", "warn");
    expect(within(office).queryByText("Agotada")).toBeNull();
    const autocad = screen.getByTestId("licencia-l2");
    expect(within(autocad).getByTestId("barra-puestos")).toHaveAttribute("data-tono", "bad");
    expect(within(autocad).getByText("Agotada")).toBeInTheDocument();
  });

  it("warns about seats to release and filters to them", async () => {
    montar();
    expect(await screen.findByText(/1 licencia de usuario inactivo por liberar/)).toBeInTheDocument();
    // 12.50 US$ × 63.5 = 793.75 → RD$ 794 / mes saved
    expect(screen.getByText(/ahorro RD\$ 794 \/ mes/)).toBeInTheDocument();
    expect(screen.getByTestId("kpi-por-liberar")).toHaveClass("text-red-600");
    expect(screen.getByTestId("licencia-l2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ver por liberar" }));
    expect(screen.getByTestId("licencia-l1")).toBeInTheDocument();
    expect(screen.queryByTestId("licencia-l2")).toBeNull();
    expect(screen.queryByTestId("licencia-l3")).toBeNull();
    expect(screen.getByLabelText("Solo por liberar")).toBeChecked();
  });

  it("assigns a seat to an active person, suggesting the Office 365 account", async () => {
    montar();
    fireEvent.click(await screen.findByTestId("licencia-l5"));
    fireEvent.click(await screen.findByRole("button", { name: /Asignar/ }));
    fireEvent.change(screen.getByLabelText("Buscar persona"), { target: { value: "ruiz" } });
    // The inactive person never shows up as a candidate.
    fireEvent.change(screen.getByLabelText("Buscar persona"), { target: { value: "e" } });
    expect(screen.queryByRole("button", { name: /Juan Gómez/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Buscar persona"), { target: { value: "ruiz" } });
    fireEvent.click(screen.getByRole("button", { name: /Pedro Ruiz/ }));
    expect(screen.getAllByLabelText("Cuenta").at(-1)).toHaveValue("pedro@empresa.com");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar asignación" }));
    await waitFor(() => expect(asignarLicencia).toHaveBeenCalledWith("l5", { contactoId: "c3", cuenta: "pedro@empresa.com" }));
    // Reloads after the change.
    await waitFor(() => expect(cargarLicencias).toHaveBeenCalledTimes(2));
  });

  it("releases the seat of a person who left", async () => {
    montar();
    fireEvent.click(await screen.findByTestId("licencia-l1"));
    const fila = await screen.findByTestId("asignacion-as1");
    expect(within(fila).getByText("Usuario inactivo · liberar")).toBeInTheDocument();
    // A person who left can't get the seat back.
    expect(within(fila).queryByRole("button", { name: "Reactivar" })).toBeNull();
    fireEvent.click(within(fila).getByRole("button", { name: "Liberar" }));
    await waitFor(() => expect(liberarAsignacion).toHaveBeenCalledWith("as1"));
  });

  it("disables Asignar on a full license", async () => {
    montar();
    fireEvent.click(await screen.findByTestId("licencia-l2"));
    expect(await screen.findByRole("button", { name: /Asignar/ })).toBeDisabled();
  });
});
