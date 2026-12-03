import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DatosStock, ItemStock } from "@/lib/inventario/stock";
import type { Contacto, PermisosInventario } from "@/lib/inventario/tipos";

const acciones = vi.hoisted(() => ({
  cargarStock: vi.fn(),
  guardarItem: vi.fn(),
  registrarEntrada: vi.fn(),
  registrarSalida: vi.fn(),
  asignarAccesorio: vi.fn(),
  devolverAccesorio: vi.fn(),
  ajustarStock: vi.fn(),
  borrarItem: vi.fn(),
  accesoriosDePersona: vi.fn(),
}));

vi.mock("./actions", () => acciones);
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));

const { StockTab } = await import("./StockTab");

const TODO: PermisosInventario = { ver: true, crear: true, editar: true, borrar: true, administrar: true, autorizar: false };
const SOLO_VER: PermisosInventario = { ver: true, crear: false, editar: false, borrar: false, administrar: false, autorizar: false };

function contacto(id: string, nombre: string, activo = true): Contacto {
  return { id, nombre, email: null, puesto: null, extension: null, departamento: null, empresaId: null, empresa: null, activo, inactivoDesde: null };
}
const CONTACTOS = [contacto("c1", "Ana Pérez"), contacto("c2", "Andrés Gómez", false), contacto("c3", "Luis Díaz")];

function item(cambios: Partial<ItemStock> & Pick<ItemStock, "id" | "tipo" | "nombre">): ItemStock {
  return {
    categoria: null,
    modelo: null,
    compatibleCon: null,
    unidad: "unidad",
    total: 0,
    minimo: 0,
    costoUnitario: null,
    moneda: "DOP",
    ubicacionId: null,
    proveedor: null,
    notas: null,
    activo: true,
    ...cambios,
  };
}

function accesorios(permisos = TODO): DatosStock {
  return {
    permisos,
    items: [
      item({ id: "m", tipo: "accesorio", nombre: "Mouse inalámbrico", modelo: "Logitech M185", total: 30, minimo: 5, costoUnitario: 500 }),
      item({ id: "d", tipo: "accesorio", nombre: "Dock USB-C", modelo: "Dell WD19", total: 6, minimo: 2, costoUnitario: 100, moneda: "USD" }),
    ],
    asignaciones: [
      { id: "a1", itemId: "m", contactoId: "c1", persona: "Ana Pérez", cantidad: 20, entregadoAt: "2026-11-01T12:00:00Z", notas: null },
      { id: "a2", itemId: "d", contactoId: "c3", persona: "Luis Díaz", cantidad: 5, entregadoAt: "2026-11-02T12:00:00Z", notas: null },
    ],
    movimientos: [{ id: "mv1", itemId: "d", tipo: "entrada", cantidad: 6, detalle: "Existencia inicial", contactoId: null, persona: null, quien: "TI", createdAt: "2026-11-01T12:00:00Z" }],
    ubicaciones: [{ id: "u1", nombre: "Almacén TI" }],
    tasaUsd: 60,
  };
}

function consumibles(): DatosStock {
  return {
    permisos: TODO,
    items: [
      item({ id: "t", tipo: "consumible", nombre: "Tóner HP 58A", compatibleCon: "HP LaserJet M404", total: 2, minimo: 3, costoUnitario: 4000 }),
      item({ id: "p", tipo: "consumible", nombre: "Papel térmico", total: 40, minimo: 10 }),
    ],
    asignaciones: [],
    movimientos: [],
    ubicaciones: [],
    tasaUsd: 60,
  };
}

function montar(tipo: "accesorio" | "consumible", permisos = TODO) {
  return render(<StockTab tipo={tipo} permisos={permisos} contactos={CONTACTOS} activos={[]} empresas={[]} />);
}

const kpi = (titulo: string) => screen.getByText(titulo, { selector: "span.block" }).parentElement as HTMLElement;
const fila = (nombre: string) => screen.getByRole("button", { name: nombre }).closest("tr") as HTMLElement;

async function abrir(nombre: string) {
  fireEvent.click(await screen.findByRole("button", { name: nombre }));
  return screen.findByRole("dialog");
}

describe("StockTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    for (const f of ["guardarItem", "registrarEntrada", "registrarSalida", "asignarAccesorio", "devolverAccesorio", "ajustarStock", "borrarItem"] as const) acciones[f].mockResolvedValue({});
  });

  it("shows accessories with Total, Asignados, Disponibles and the mockup's Stock labels", async () => {
    acciones.cargarStock.mockResolvedValue(accesorios());
    montar("accesorio");
    await screen.findByText("Mouse inalámbrico");
    expect(acciones.cargarStock).toHaveBeenCalledWith("accesorio");
    const cabeceras = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(cabeceras).toEqual(["Accesorio", "Total", "Asignados", "Disponibles", "Stock"]);
    expect(within(fila("Mouse inalámbrico")).getByText("Suficiente")).toBeTruthy();
    expect(within(fila("Mouse inalámbrico")).getByText("Logitech M185")).toBeTruthy();
    expect(within(fila("Dock USB-C")).getByText("Reponer pronto")).toBeTruthy();
    expect(within(kpi("Artículos")).getByText("2")).toBeTruthy();
    expect(within(kpi("Disponibles")).getByText("11")).toBeTruthy();
    expect(within(kpi("Reponer pronto")).getByText("1")).toBeTruthy();
    // Dock: 1 available, minimum 2 → buy 3 × US$100 × 60.
    expect(within(kpi("Costo de reposición")).getByText("RD$ 18,000")).toBeTruthy();
  });

  it("shows consumables with Mínimo and Bajo mínimo", async () => {
    acciones.cargarStock.mockResolvedValue(consumibles());
    montar("consumible");
    await screen.findByText("Papel térmico");
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Consumible", "Mínimo", "Disponibles", "Stock"]);
    expect(within(fila("Tóner HP 58A")).getByText("Bajo mínimo")).toBeTruthy();
    expect(within(fila("Tóner HP 58A")).getByText("Compatible con HP LaserJet M404")).toBeTruthy();
    expect(within(fila("Papel térmico")).getByText("Suficiente")).toBeTruthy();
    expect(within(kpi("Bajo mínimo")).getByText("1")).toBeTruthy();
  });

  it("shows which printers use each toner and the exits recorded without stock", async () => {
    const d = consumibles();
    d.usos = [
      { itemId: "t", activoId: "i1", impresora: "HP Contabilidad", suministro: "Black Cartridge HP CF258A" },
      { itemId: "t", activoId: "i2", impresora: "HP Gerencia", suministro: "Black Cartridge HP CF258A" },
      { itemId: "t", activoId: "i3", impresora: "HP Recepción", suministro: "Black Cartridge HP CF258A" },
    ];
    d.movimientos = [
      { id: "mv9", itemId: "t", tipo: "salida", cantidad: -1, detalle: "Cambio de tóner detectado en HP Gerencia (Black Cartridge HP CF258A): de 6 % a 100 %", contactoId: null, persona: null, quien: null, createdAt: "2026-12-03T12:00:00Z", sinExistencia: true },
    ];
    acciones.cargarStock.mockResolvedValue(d);
    montar("consumible");
    await screen.findByText("Papel térmico");
    expect(within(fila("Tóner HP 58A")).getByText("Lo usan: HP Contabilidad, HP Gerencia y 1 más")).toBeTruthy();
    expect(within(fila("Papel térmico")).queryByText(/Lo usa/)).toBeNull();
    // Searching by printer finds its toner.
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "recepcion" } });
    expect(screen.queryByText("Papel térmico")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tóner HP 58A" }));
    const panel = await screen.findByRole("dialog");
    expect(within(panel).getByText("Lo usan (3 impresoras)")).toBeTruthy();
    expect(within(panel).getByText("HP Recepción")).toBeTruthy();
    expect(within(panel).getByText("Sin existencia")).toBeTruthy();
  });

  it("filters to low stock from the checkbox or the KPI, and searches", async () => {
    acciones.cargarStock.mockResolvedValue(consumibles());
    montar("consumible");
    await screen.findByText("Papel térmico");
    fireEvent.click(screen.getByLabelText("Solo bajo mínimo"));
    expect(screen.queryByText("Papel térmico")).toBeNull();
    expect(screen.getByText("Tóner HP 58A")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Solo bajo mínimo"));
    expect(screen.getByText("Papel térmico")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Bajo mínimo/ }));
    expect(screen.queryByText("Papel térmico")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Bajo mínimo/ }));
    fireEvent.change(screen.getByLabelText("Buscar consumibles"), { target: { value: "laserjet" } });
    expect(screen.queryByText("Papel térmico")).toBeNull();
    expect(screen.getByText("Tóner HP 58A")).toBeTruthy();
  });

  it("assigns an accessory only to active people and never more than available", async () => {
    acciones.cargarStock.mockResolvedValue(accesorios());
    montar("accesorio");
    const panel = await abrir("Dock USB-C");
    fireEvent.click(within(panel).getByRole("button", { name: /Asignar a persona/ }));
    fireEvent.change(within(panel).getByLabelText("Buscar persona"), { target: { value: "an" } });
    // Andrés is inactive: not offered.
    expect(within(panel).queryByRole("button", { name: /Andrés Gómez/ })).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: /Ana Pérez/ }));
    fireEvent.change(within(panel).getByLabelText("Cantidad"), { target: { value: "2" } });
    expect(within(panel).getByText("Solo hay 1 disponibles.")).toBeTruthy();
    const asignar = within(panel).getByRole("button", { name: "Asignar" }) as HTMLButtonElement;
    expect(asignar.disabled).toBe(true);
    fireEvent.click(asignar);
    expect(acciones.asignarAccesorio).not.toHaveBeenCalled();
    fireEvent.change(within(panel).getByLabelText("Cantidad"), { target: { value: "1" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Asignar" }));
    await waitFor(() => expect(acciones.asignarAccesorio).toHaveBeenCalledWith("d", "c1", 1, ""));
    await waitFor(() => expect(acciones.cargarStock).toHaveBeenCalledTimes(2));
  });

  it("lists who holds an accessory and registers a return", async () => {
    acciones.cargarStock.mockResolvedValue(accesorios());
    montar("accesorio");
    const panel = await abrir("Dock USB-C");
    expect(within(panel).getByText("Lo tienen (5)")).toBeTruthy();
    expect(within(panel).getByText("Existencia inicial", { exact: false })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Devolver Luis Díaz" }));
    await waitFor(() => expect(acciones.devolverAccesorio).toHaveBeenCalledWith("a2"));
  });

  it("registers an entrada and a salida of a consumable", async () => {
    acciones.cargarStock.mockResolvedValue(consumibles());
    montar("consumible");
    const panel = await abrir("Tóner HP 58A");
    fireEvent.click(within(panel).getByRole("button", { name: /Entrada/ }));
    fireEvent.change(within(panel).getByLabelText("Cantidad"), { target: { value: "5" } });
    fireEvent.change(within(panel).getByLabelText("Detalle"), { target: { value: "Factura 123" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Registrar entrada" }));
    await waitFor(() => expect(acciones.registrarEntrada).toHaveBeenCalledWith("t", 5, "Factura 123"));

    await waitFor(() => expect(within(panel).queryByRole("button", { name: "Registrar entrada" })).toBeNull());
    fireEvent.click(within(panel).getByRole("button", { name: /Salida/ }));
    fireEvent.change(within(panel).getByLabelText("Cantidad"), { target: { value: "3" } });
    expect(within(panel).getByText("Solo hay 2 disponibles.")).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText("Cantidad"), { target: { value: "2" } });
    fireEvent.change(within(panel).getByLabelText("Entregado a (opcional)"), { target: { value: "c3" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Registrar salida" }));
    await waitFor(() => expect(acciones.registrarSalida).toHaveBeenCalledWith("t", 2, "", "c3"));
  });

  it("creates a consumable from the form", async () => {
    acciones.cargarStock.mockResolvedValue(consumibles());
    montar("consumible");
    await screen.findByText("Papel térmico");
    fireEvent.click(screen.getByRole("button", { name: /Nuevo consumible/ }));
    fireEvent.change(screen.getByLabelText("Nombre *"), { target: { value: "Tinta Epson 664" } });
    fireEvent.change(screen.getByLabelText("Compatible con"), { target: { value: "Epson L380" } });
    fireEvent.change(screen.getByLabelText("Cantidad disponible"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Mínimo"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Costo unitario"), { target: { value: "650" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() =>
      expect(acciones.guardarItem).toHaveBeenCalledWith(
        expect.objectContaining({ id: undefined, tipo: "consumible", nombre: "Tinta Epson 664", compatibleCon: "Epson L380", total: 4, minimo: 2, costoUnitario: 650, moneda: "DOP" }),
      ),
    );
  });

  it("is read-only without Editar", async () => {
    acciones.cargarStock.mockResolvedValue(accesorios(SOLO_VER));
    montar("accesorio", SOLO_VER);
    const panel = await abrir("Dock USB-C");
    expect(screen.queryByRole("button", { name: /Nuevo accesorio/ })).toBeNull();
    expect(within(panel).queryByRole("button", { name: /Entrada/ })).toBeNull();
    expect(within(panel).queryByRole("button", { name: /Devolver/ })).toBeNull();
  });
});
