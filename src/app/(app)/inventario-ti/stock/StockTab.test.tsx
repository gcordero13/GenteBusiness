import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DatosStock, ItemStock } from "@/lib/inventario/stock";
import type { ImpresoraParaStock } from "@/lib/inventario/impresorasStock";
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

const impresoras = vi.hoisted(() => ({
  impresorasParaStock: vi.fn(),
  vincularStock: vi.fn(),
}));

vi.mock("./actions", () => acciones);
vi.mock("../impresoras/actions", () => impresoras);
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

  describe("toner por modelo de impresora", () => {
    const sum = (indice: number, nombre: string, color: "negro" | "cian" | null, porcentaje: number, stockItemId: string | null = null) => ({
      indice,
      nombre,
      tipo: "toner" as const,
      color,
      porcentaje,
      nivel: porcentaje,
      capacidad: 100,
      stockItemId,
    });
    // The real models: three IM C300 (one with its own exception) and the HP M127fn.
    function porModelo(permisos = TODO): DatosStock {
      return {
        permisos,
        items: [
          item({ id: "negro", tipo: "consumible", nombre: "Tóner negro RICOH IM C300", compatibleCon: "RICOH IM C300", total: 3, minimo: 1, modelosImpresora: ["RICOH IM C300"], colorToner: "negro", tipoSuministro: "toner" }),
          item({ id: "legado", tipo: "consumible", nombre: "Tóner negro genérico", categoria: "Tóner", compatibleCon: "RICO IM 300", total: 2, minimo: 1 }),
          item({ id: "hp", tipo: "consumible", nombre: "Tóner HP 83A", compatibleCon: "HP Laserjet Pro MFP M127fn", total: 1, minimo: 1, modelosImpresora: ["HP LASERJET PRO MFP M127FN"], tipoSuministro: "toner" }),
          item({ id: "p", tipo: "consumible", nombre: "Papel térmico", total: 40, minimo: 10 }),
        ],
        asignaciones: [],
        movimientos: [],
        ubicaciones: [],
        tasaUsd: 60,
        impresoras: [
          { activoId: "c300-a", nombre: "RICOH IM C300 Tecnología", modelo: "RICO IM 300", modeloReportado: "RICOH IM C300", suministros: [sum(1, "Black Toner", "negro", 62), sum(2, "Cyan Toner", "cian", 9)] },
          { activoId: "c300-b", nombre: "RICOH IM C300 Contabilidad", modelo: "RICOH IM300", modeloReportado: "RICOH IM C300", suministros: [sum(1, "Black Toner", "negro", 18, "legado")] },
          { activoId: "c300-c", nombre: "RICOH IM C300 Gerencia", modelo: null, modeloReportado: "RICOH IM C300", suministros: [sum(1, "Black Toner", "negro", 90)] },
          { activoId: "hp-1", nombre: "HP M127fn Recepción", modelo: "HP Laserjet Pro MFP M127fn", modeloReportado: "HP LaserJet Pro MFP M127fn", suministros: [sum(1, "Black Cartridge HP CF283A", null, 47)] },
        ],
        usos: [
          { itemId: "legado", activoId: "c300-b", impresora: "RICOH IM C300 Contabilidad", suministro: "Black Toner", indice: 1, color: "negro", porcentaje: 18, activa: true },
          { itemId: "negro", activoId: "viejo", impresora: "RICOH IM C300 Almacén", suministro: "Black Toner", indice: 1, color: "negro", porcentaje: 55, activa: false },
        ],
      };
    }

    it("lists the printers of its models and the exceptions, marking each", async () => {
      acciones.cargarStock.mockResolvedValue(porModelo());
      montar("consumible");
      await screen.findByText("Papel térmico");
      expect(within(fila("Tóner negro RICOH IM C300")).getByText("Lo usan: RICOH IM C300 Gerencia, RICOH IM C300 Tecnología y 1 más")).toBeTruthy();
      expect(within(fila("Tóner HP 83A")).getByText("Lo usa: HP M127fn Recepción")).toBeTruthy();
      // Searching a printer finds the toner its model uses.
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "gerencia" } });
      expect(screen.queryByText("Tóner HP 83A")).toBeNull();
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });

      const panel = await abrir("Tóner negro RICOH IM C300");
      expect(within(panel).getByText("Lo usan (3 impresoras)")).toBeTruthy();
      const filas = within(panel).getAllByRole("listitem").filter((li) => li.textContent?.includes("RICOH IM C300 "));
      expect(filas.map((li) => [li.querySelector("span.font-medium")?.textContent, within(li).queryByText("por modelo") ? "modelo" : "impresora"])).toEqual([
        ["RICOH IM C300 Gerencia", "modelo"],
        ["RICOH IM C300 Tecnología", "modelo"],
        ["RICOH IM C300 Almacén", "impresora"],
      ]);
      expect(within(filas[0]).getByText("90 %")).toBeTruthy();
      // Only the exception can be removed from here.
      expect(within(panel).getAllByRole("button", { name: /^Quitar de/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Quitar de RICOH IM C300 Almacén (Black Toner)"]);
      expect(within(panel).getByText("Modelos de impresora").nextElementSibling?.textContent).toBe("RICOH IM C300");
      expect(within(panel).getByText("Color · tipo").nextElementSibling?.textContent).toBe("Negro · Tóner");
    });

    it("flags an item that matches no printer model and fixes it from the suggestion", async () => {
      acciones.cargarStock.mockResolvedValue(porModelo());
      montar("consumible");
      await screen.findByText("Papel térmico");
      expect(within(fila("Papel térmico")).queryByText(/No coincide/)).toBeNull();
      expect(within(fila("Tóner negro RICOH IM C300")).queryByText(/No coincide/)).toBeNull();
      const chip = within(fila("Tóner negro genérico")).getByRole("button", { name: /No coincide con ninguna impresora — elige el modelo/ });
      expect(chip.getAttribute("title")).toBe("¿Es RICOH IM C300?");
      fireEvent.click(chip);
      const dialogo = await screen.findByRole("dialog", { name: "Editar Tóner negro genérico" });
      expect(within(dialogo).getByText(/Según “RICO IM 300”, parece ser:/)).toBeTruthy();
      const modelos = within(dialogo).getByRole("group", { name: "Modelos de impresora compatibles" });
      expect(within(modelos).getByRole("checkbox", { name: /RICOH IM C300/ })).not.toBeChecked();
      expect(within(modelos).getByRole("checkbox", { name: /RICOH IM C300/ }).closest("label")?.textContent).toContain("3 impresoras");
      fireEvent.click(within(dialogo).getByRole("button", { name: "Usar RICOH IM C300" }));
      expect(within(modelos).getByRole("checkbox", { name: /RICOH IM C300/ })).toBeChecked();
      expect(within(dialogo).queryByRole("button", { name: "Usar RICOH IM C300" })).toBeNull();
      // Color and type come from its name and category.
      expect(within(dialogo).getByRole("combobox", { name: "Color" })).toHaveValue("negro");
      expect(within(dialogo).getByRole("combobox", { name: "Tipo" })).toHaveValue("toner");
      fireEvent.click(within(dialogo).getByRole("button", { name: "Guardar" }));
      await waitFor(() =>
        expect(acciones.guardarItem).toHaveBeenCalledWith(expect.objectContaining({ id: "legado", modelosImpresora: ["RICOH IM C300"], colorToner: "negro", tipoSuministro: "toner", compatibleCon: "RICO IM 300" })),
      );
    });

    it("warns in the panel and about collisions for the same model and color", async () => {
      const d = porModelo();
      d.items[1] = { ...d.items[1], modelosImpresora: ["RICOH IM C300"], colorToner: "negro" };
      acciones.cargarStock.mockResolvedValue(d);
      montar("consumible");
      const panel = await abrir("Tóner negro genérico");
      // Now it fits the model: no warning, and it collides with the other black C300 toner.
      expect(within(panel).queryByText(/No coincide/)).toBeNull();
      const nota = within(panel).getByText("Choca con otro consumible del mismo modelo y color").closest("[role=note]") as HTMLElement;
      expect(within(nota).getByText("RICOH IM C300 Gerencia (Black Toner): también Tóner negro RICOH IM C300")).toBeTruthy();
      // Contabilidad keeps its own link: still listed as an exception.
      expect(within(panel).getByText("asignado a esta impresora")).toBeTruthy();
    });

    it("shows the warning box with 'Elegir el modelo', and only the chip without Editar", async () => {
      acciones.cargarStock.mockResolvedValue(porModelo());
      const { unmount } = montar("consumible");
      const panel = await abrir("Tóner negro genérico");
      expect(within(panel).getByText("No coincide con ninguna impresora — elige el modelo")).toBeTruthy();
      expect(within(panel).getByText("¿Es RICOH IM C300?")).toBeTruthy();
      fireEvent.click(within(panel).getByRole("button", { name: "Elegir el modelo" }));
      expect(await screen.findByRole("dialog", { name: "Editar Tóner negro genérico" })).toBeTruthy();
      unmount();

      acciones.cargarStock.mockResolvedValue(porModelo(SOLO_VER));
      montar("consumible", SOLO_VER);
      await screen.findByText("Papel térmico");
      expect(within(fila("Tóner negro genérico")).getByText("No coincide con ninguna impresora")).toBeTruthy();
      expect(within(fila("Tóner negro genérico")).queryByRole("button", { name: /No coincide/ })).toBeNull();
    });
  });

  describe("Asignar a impresora (consumables)", () => {
    const suministro = (indice: number, nombre: string, color: "negro" | "cian" | null, porcentaje: number | null, stockItemId: string | null = null, tipo: "toner" | "tambor" = "toner") => ({
      indice,
      nombre,
      tipo,
      color,
      porcentaje,
      nivel: porcentaje,
      capacidad: 100,
      stockItemId,
    });
    const IMPRESORAS: ImpresoraParaStock[] = [
      {
        activoId: "ricoh",
        nombre: "RICOH IM C300",
        modelo: "RICOH IM C300",
        modeloReportado: null,
        ip: "192.168.30.136",
        ubicacion: "Tecnología",
        suministros: [suministro(1, "Black Toner", "negro", 62), suministro(2, "Cyan Toner", "cian", 9)],
      },
      {
        activoId: "hp",
        nombre: "HP Contabilidad",
        modelo: "HP LaserJet M404",
        modeloReportado: null,
        ip: "192.168.30.88",
        ubicacion: "Contabilidad",
        suministros: [suministro(1, "Black Cartridge HP CF258A", "negro", 47), suministro(2, "Imaging Drum", null, 80, "p", "tambor")],
      },
    ];

    beforeEach(() => {
      impresoras.impresorasParaStock.mockResolvedValue(IMPRESORAS);
      impresoras.vincularStock.mockResolvedValue({});
    });

    it("links the item to a printer's cartridge, compatible printers first", async () => {
      acciones.cargarStock.mockResolvedValue(consumibles());
      montar("consumible");
      const panel = await abrir("Tóner HP 58A");
      fireEvent.click(within(panel).getByRole("button", { name: /Asignar a impresora/ }));
      const select = (await within(panel).findByLabelText("Impresora")) as HTMLSelectElement;
      // The compatible HP comes first, in its own group, and is preselected.
      const grupos = [...select.querySelectorAll("optgroup")].map((g) => [g.label, [...g.querySelectorAll("option")].map((o) => o.textContent)]);
      expect(grupos).toEqual([
        ["Compatibles con HP LaserJet M404", ["HP Contabilidad · Contabilidad"]],
        ["Otras impresoras", ["RICOH IM C300 · Tecnología"]],
      ]);
      expect(select.value).toBe("hp");
      expect(within(panel).getByText(/se descuenta 1 unidad de/)).toHaveTextContent(
        "Cuando el agente detecte que se cambió ese cartucho, se descuenta 1 unidad de Tóner HP 58A automáticamente.",
      );
      // The drum already uses another item: it says which.
      expect(within(panel).getByText("Ahora: Papel térmico")).toBeTruthy();
      const asignar = within(panel).getByRole("button", { name: "Asignar" }) as HTMLButtonElement;
      expect(asignar.disabled).toBe(true);
      fireEvent.click(within(panel).getByRole("radio", { name: "Black Cartridge HP CF258A (47 %)" }));
      fireEvent.click(asignar);
      await waitFor(() => expect(impresoras.vincularStock).toHaveBeenCalledWith("hp", 1, "t"));
      await waitFor(() => expect(acciones.cargarStock).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(within(panel).queryByLabelText("Impresora")).toBeNull());
    });

    it("a cartridge that already uses the item by model can't be picked; another model's item is named", async () => {
      const d = consumibles();
      d.items.push(item({ id: "c300", tipo: "consumible", nombre: "Tóner negro RICOH IM C300", total: 2, minimo: 1, modelosImpresora: ["RICOH IM C300"], colorToner: "negro" }));
      acciones.cargarStock.mockResolvedValue(d);
      montar("consumible");
      const panel = await abrir("Tóner negro RICOH IM C300");
      fireEvent.click(within(panel).getByRole("button", { name: /Asignar a impresora/ }));
      const negro = (await within(panel).findByRole("radio", { name: "Black Toner (62 %)" })) as HTMLInputElement;
      expect(negro.disabled).toBe(true);
      expect(within(negro.closest("label") as HTMLElement).getByText("Ya lo usa por modelo")).toBeTruthy();
      expect(within(panel).getByText(/Solo para excepciones: las impresoras de sus modelos ya lo usan/)).toBeTruthy();
      // The cyan cartridge is free: preselected as the only one.
      expect((within(panel).getByRole("radio", { name: "Cyan Toner (9 %)" }) as HTMLInputElement).checked).toBe(true);
    });

    it("switches printers and warns when it replaces another item's link", async () => {
      acciones.cargarStock.mockResolvedValue(consumibles());
      montar("consumible");
      const panel = await abrir("Tóner HP 58A");
      fireEvent.click(within(panel).getByRole("button", { name: /Asignar a impresora/ }));
      fireEvent.click(await within(panel).findByRole("radio", { name: "Imaging Drum (80 %)" }));
      expect(within(panel).getByText(/Reemplaza el vínculo con Papel térmico/)).toBeTruthy();
      fireEvent.change(within(panel).getByLabelText("Impresora"), { target: { value: "ricoh" } });
      expect(within(panel).getByRole("radio", { name: "Cyan Toner (9 %)" })).toBeTruthy();
      expect(within(panel).queryByRole("radio", { name: "Imaging Drum (80 %)" })).toBeNull();
      expect((within(panel).getByRole("button", { name: "Asignar" }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("shows the link error and keeps the form", async () => {
      impresoras.vincularStock.mockResolvedValue({ error: "Ese artículo del almacén está inactivo." });
      acciones.cargarStock.mockResolvedValue(consumibles());
      montar("consumible");
      const panel = await abrir("Tóner HP 58A");
      fireEvent.click(within(panel).getByRole("button", { name: /Asignar a impresora/ }));
      fireEvent.click(await within(panel).findByRole("radio", { name: "Black Cartridge HP CF258A (47 %)" }));
      fireEvent.click(within(panel).getByRole("button", { name: "Asignar" }));
      expect(await within(panel).findByRole("alert")).toHaveTextContent("Ese artículo del almacén está inactivo.");
      expect(acciones.cargarStock).toHaveBeenCalledTimes(1);
    });

    it("lists the printers that use it and unlinks one", async () => {
      const d = consumibles();
      d.usos = [
        { itemId: "t", activoId: "i1", impresora: "HP Contabilidad", suministro: "Black Cartridge HP CF258A", indice: 1, color: "negro", porcentaje: 47, activa: true },
        { itemId: "t", activoId: "i2", impresora: "HP Gerencia", suministro: "Black Cartridge HP CF258A", indice: 1, color: "negro", porcentaje: 5, activa: false },
      ];
      acciones.cargarStock.mockResolvedValue(d);
      montar("consumible");
      const panel = await abrir("Tóner HP 58A");
      expect(within(panel).getByText("Lo usan (2 impresoras)")).toBeTruthy();
      expect(within(panel).getByText("No monitoreada")).toBeTruthy();
      fireEvent.click(within(panel).getByRole("button", { name: "Quitar de HP Gerencia (Black Cartridge HP CF258A)" }));
      expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("¿Quitar Tóner HP 58A de Black Cartridge HP CF258A de HP Gerencia?"));
      await waitFor(() => expect(impresoras.vincularStock).toHaveBeenCalledWith("i2", 1, null));
      await waitFor(() => expect(acciones.cargarStock).toHaveBeenCalledTimes(2));
    });

    it("has neither 'Asignar a impresora' nor 'Quitar' without Editar", async () => {
      const d = { ...consumibles(), permisos: SOLO_VER };
      d.usos = [{ itemId: "t", activoId: "i1", impresora: "HP Contabilidad", suministro: "Black Cartridge HP CF258A", indice: 1, color: "negro", porcentaje: 47, activa: true }];
      acciones.cargarStock.mockResolvedValue(d);
      montar("consumible", SOLO_VER);
      const panel = await abrir("Tóner HP 58A");
      expect(within(panel).getByText("Lo usan (1 impresora)")).toBeTruthy();
      expect(within(panel).queryByRole("button", { name: /Asignar a impresora/ })).toBeNull();
      expect(within(panel).queryByRole("button", { name: /Quitar/ })).toBeNull();
    });

    it("isn't offered for accessories", async () => {
      acciones.cargarStock.mockResolvedValue(accesorios());
      montar("accesorio");
      const panel = await abrir("Dock USB-C");
      expect(within(panel).queryByRole("button", { name: /Asignar a impresora/ })).toBeNull();
    });
  });
});
