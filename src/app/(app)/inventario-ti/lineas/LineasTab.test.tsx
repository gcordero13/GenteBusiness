import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Activo, Contacto, PermisosInventario } from "@/lib/inventario/tipos";
import { LineasTab } from "./LineasTab";
import { asignarLinea, cambiarPlan, cargarLineas, instalarLinea } from "./actions";
import type { Linea, PlanLinea } from "./modelo";

vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({
  cargarLineas: vi.fn(),
  historialLinea: vi.fn(async () => []),
  lineasDeActivo: vi.fn(async () => []),
  guardarPlan: vi.fn(async () => ({ id: "p9" })),
  borrarPlan: vi.fn(async () => ({})),
  guardarLinea: vi.fn(async () => ({ id: "l9" })),
  asignarLinea: vi.fn(async () => ({})),
  instalarLinea: vi.fn(async () => ({})),
  cambiarPlan: vi.fn(async () => ({})),
  cambiarEstadoLinea: vi.fn(async () => ({})),
}));

const plan = (o: Partial<PlanLinea> & Pick<PlanLinea, "id" | "operador" | "nombre">): PlanLinea => ({
  datosGb: null,
  minutos: null,
  precio: 0,
  moneda: "DOP",
  activo: true,
  lineas: 0,
  ...o,
});

const p1 = plan({ id: "p1", operador: "Claro", nombre: "Flota 10 GB", datosGb: 10, minutos: 300, precio: 1150, lineas: 1 });
const p2 = plan({ id: "p2", operador: "Claro", nombre: "Datos 5 GB", datosGb: 5, minutos: 0, precio: 600, lineas: 1 });
const p3 = plan({ id: "p3", operador: "Altice", nombre: "Corporativo", datosGb: 20, minutos: -1, precio: 20, moneda: "USD", lineas: 1 });

const linea = (o: Partial<Linea> & Pick<Linea, "id" | "numero">): Linea => ({
  iccid: null,
  operador: "Claro",
  planId: null,
  plan: null,
  estado: "disponible",
  contactoId: null,
  persona: null,
  puesto: null,
  empresaId: null,
  activo: null,
  notas: null,
  actualizadaAt: "2026-12-01T12:00:00Z",
  ...o,
});

const lineas: Linea[] = [
  linea({
    id: "l1",
    numero: "809-555-0001",
    iccid: "8918000000000000011",
    planId: "p1",
    plan: p1,
    estado: "activa",
    contactoId: "c1",
    persona: "Ana Pérez",
    activo: { id: "a1", nombre: "Celular Ventas 01", etiqueta: "GSB-01028", imei: "356789012345678" },
  }),
  linea({
    id: "l2",
    numero: "809-555-0002",
    operador: "Altice",
    planId: "p3",
    plan: p3,
    estado: "activa",
    puesto: "Recepción",
    activo: { id: "a2", nombre: "GPS Camión 01", etiqueta: "GSB-02001", imei: null },
  }),
  linea({ id: "l3", numero: "829-555-0003", planId: "p2", plan: p2 }),
  linea({ id: "l4", numero: "849-555-0004", planId: "p1", plan: p1, estado: "cancelada" }),
];

function activo(o: Partial<Activo> & Pick<Activo, "id" | "nombre" | "icono">): Activo {
  return {
    etiqueta: `GSB-${o.id}`,
    modeloId: null,
    modelo: null,
    fabricante: null,
    categoriaId: null,
    categoria: null,
    vidaUtilMeses: null,
    serie: null,
    mac: null,
    imei: null,
    imei2: null,
    empresaId: null,
    empresa: null,
    ubicacionId: null,
    ubicacion: null,
    estado: "disponible",
    contactoId: null,
    persona: null,
    puesto: null,
    asignadoAt: null,
    prestamoHasta: null,
    actaEntregaId: null,
    acuse: null,
    fechaCompra: null,
    costo: null,
    garantiaMeses: null,
    ordenCompra: null,
    proveedor: null,
    notas: null,
    ...o,
  };
}

const activos: Activo[] = [
  activo({ id: "a3", nombre: "Laptop Tesorería 01", icono: "laptop" }),
  activo({ id: "a1", nombre: "Celular Ventas 01", icono: "celular", imei: "356789012345678" }),
  activo({ id: "a2", nombre: "GPS Camión 01", icono: "gps" }),
  activo({ id: "a4", nombre: "Celular viejo", icono: "celular", estado: "archivado" }),
];

const contacto = (id: string, nombre: string, activo = true): Contacto => ({
  id,
  nombre,
  email: null,
  puesto: null,
  extension: null,
  departamento: "Ventas",
  empresaId: null,
  empresa: null,
  activo,
  inactivoDesde: activo ? null : "2026-11-01T00:00:00Z",
});
const contactos = [contacto("c1", "Ana Pérez"), contacto("c2", "Luis Gómez"), contacto("c3", "Luisa Inactiva", false)];

const permisos: PermisosInventario = { ver: true, crear: true, editar: true, borrar: false, administrar: true, autorizar: false };

async function montar() {
  render(<LineasTab permisos={permisos} contactos={contactos} activos={activos} empresas={[]} />);
  await screen.findByText("809-555-0001");
}

function abrir(numero: string) {
  fireEvent.click(screen.getByText(numero));
  return screen.getByRole("dialog");
}

describe("LineasTab", () => {
  beforeEach(() => {
    vi.mocked(cargarLineas).mockResolvedValue({ lineas, planes: [p1, p2, p3], tasaUsd: 60 });
    vi.mocked(asignarLinea).mockClear();
    vi.mocked(cambiarPlan).mockClear();
    vi.mocked(instalarLinea).mockClear();
  });

  it("adds up the KPIs from the active lines (USD plans at the configured rate)", async () => {
    await montar();
    expect(screen.getByTestId("kpi-Líneas activas")).toHaveTextContent("2");
    expect(screen.getByText("1 disponible")).toBeInTheDocument();
    // 1,150 (Claro) + 20 US$ × 60 = 2,350; the cancelled line doesn't count.
    expect(screen.getByTestId("kpi-Costo mensual")).toHaveTextContent("RD$ 2,350");
    expect(screen.getByTestId("kpi-Datos contratados")).toHaveTextContent("30 GB");
    expect(screen.getByTestId("kpi-Equipos con línea")).toHaveTextContent("2");
  });

  it("shows the plan cards with their data, price and lines", async () => {
    await montar();
    const tarjeta = screen.getByRole("button", { name: /Flota 10 GB/ });
    expect(tarjeta).toHaveTextContent("10 GB · 300 min");
    expect(tarjeta).toHaveTextContent("RD$ 1,150 / mes");
    expect(tarjeta).toHaveTextContent("1 línea");
    expect(screen.getByRole("button", { name: /Corporativo/ })).toHaveTextContent("Minutos ilimitados");
    expect(screen.getByRole("button", { name: /Datos 5 GB/ })).toHaveTextContent("Sin voz");
  });

  it("searches by holder seat, number digits and installed device", async () => {
    await montar();
    const buscar = screen.getByLabelText("Buscar líneas");
    fireEvent.change(buscar, { target: { value: "recepcion" } });
    expect(screen.getByText("809-555-0002")).toBeInTheDocument();
    expect(screen.queryByText("809-555-0001")).not.toBeInTheDocument();

    fireEvent.change(buscar, { target: { value: "8095550001" } });
    expect(screen.getByText("809-555-0001")).toBeInTheDocument();
    expect(screen.queryByText("809-555-0002")).not.toBeInTheDocument();

    fireEvent.change(buscar, { target: { value: "camión" } });
    expect(screen.getByText("809-555-0002")).toBeInTheDocument();
    expect(screen.getByText("1 resultado")).toBeInTheDocument();
  });

  it("assigns a line to an active person", async () => {
    await montar();
    const panel = abrir("829-555-0003");
    fireEvent.click(within(panel).getByRole("button", { name: "Asignar" }));
    fireEvent.change(within(panel).getByLabelText("Buscar persona"), { target: { value: "lui" } });
    // Inactive people are never offered.
    expect(within(panel).queryByText("Luisa Inactiva")).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: /Luis Gómez/ }));
    fireEvent.click(within(panel).getByRole("button", { name: "Guardar asignación" }));
    await waitFor(() => expect(asignarLinea).toHaveBeenCalledWith("l3", { tipo: "persona", contactoId: "c2" }));
  });

  it("offers only plans of the line's operator when changing plan", async () => {
    await montar();
    const panel = abrir("809-555-0001");
    fireEvent.click(within(panel).getByRole("button", { name: "Cambiar plan" }));
    const select = within(panel).getByLabelText("Plan nuevo");
    const opciones = within(select).getAllByRole("option").map((o) => o.textContent);
    expect(opciones.some((t) => t?.startsWith("Flota 10 GB"))).toBe(true);
    expect(opciones.some((t) => t?.startsWith("Datos 5 GB"))).toBe(true);
    expect(opciones.some((t) => t?.includes("Corporativo"))).toBe(false);
    fireEvent.change(select, { target: { value: "p2" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Guardar plan" }));
    await waitFor(() => expect(cambiarPlan).toHaveBeenCalledWith("l1", "p2"));
  });

  it("installs a line in a phone, offering phones first and leaving archived devices out", async () => {
    await montar();
    const panel = abrir("829-555-0003");
    fireEvent.click(within(panel).getByRole("button", { name: "Instalar en…" }));
    const select = within(panel).getByLabelText("Equipo");
    const grupos = select.querySelectorAll("optgroup");
    expect(grupos[0].getAttribute("label")).toBe("Celulares, tablets y GPS");
    expect(grupos[0].textContent).toContain("Celular Ventas 01");
    expect(grupos[0].textContent).toContain("IMEI 356789012345678");
    expect(grupos[1].textContent).toContain("Laptop Tesorería 01");
    expect(select.textContent).not.toContain("Celular viejo");
    fireEvent.change(select, { target: { value: "a1" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Instalar" }));
    await waitFor(() => expect(instalarLinea).toHaveBeenCalledWith("l3", "a1"));
  });

  it("shows an error when the lines can't be loaded", async () => {
    vi.mocked(cargarLineas).mockRejectedValueOnce(new Error("boom"));
    render(<LineasTab permisos={permisos} contactos={contactos} activos={activos} empresas={[]} />);
    expect(await screen.findByText(/No se pudieron cargar las líneas/)).toBeInTheDocument();
  });
});
