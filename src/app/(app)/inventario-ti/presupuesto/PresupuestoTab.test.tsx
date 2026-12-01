import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activo, Contacto, Empresa, PermisosInventario } from "@/lib/inventario/tipos";
import type { DatosPresupuesto } from "./actions";

const { cargarPresupuesto, guardarAjustesCostos, ajustarReposicion, guardarCapexItem, borrarCapexItem } = vi.hoisted(() => ({
  cargarPresupuesto: vi.fn(),
  guardarAjustesCostos: vi.fn(),
  ajustarReposicion: vi.fn(),
  guardarCapexItem: vi.fn(),
  borrarCapexItem: vi.fn(),
}));

vi.mock("./actions", () => ({ cargarPresupuesto, ajustarReposicion, guardarCapexItem, borrarCapexItem }));
vi.mock("../costos/actions", () => ({ guardarAjustesCostos }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));

const { PresupuestoTab } = await import("./PresupuestoTab");

const ADMIN: PermisosInventario = { ver: true, crear: true, editar: true, borrar: true, administrar: true, autorizar: false };
const SOLO_VER: PermisosInventario = { ver: true, crear: false, editar: false, borrar: false, administrar: false, autorizar: false };

const EMPRESAS: Empresa[] = [
  { id: "e1", nombre: "GSB", logoUrl: null },
  { id: "e2", nombre: "Sánchez Corp", logoUrl: null },
];

function contacto(id: string, nombre: string, departamento: string, empresa: string): Contacto {
  return { id, nombre, email: null, puesto: null, extension: null, departamento, empresaId: null, empresa, activo: true, inactivoDesde: null };
}
const CONTACTOS = [contacto("c1", "Ana Pérez", "Ventas", "GSB"), contacto("c2", "Luis Gómez", "Finanzas", "Sánchez Corp")];

// Only the fields the budget reads.
const ACTIVOS = [
  // Life ended Jan 2026: overdue, replaced in January 2027.
  {
    id: "a1",
    etiqueta: "GSB-0001",
    nombre: "Laptop Luis",
    categoria: "Laptop",
    modelo: "Latitude 5440",
    contactoId: "c2",
    persona: "Luis Gómez",
    puesto: null,
    ubicacion: null,
    empresa: "Sánchez Corp",
    costo: 50000,
    fechaCompra: "2023-01-01",
    vidaUtilMeses: 36,
    estado: "asignado",
  },
  {
    id: "a2",
    etiqueta: "GSB-0002",
    nombre: "Laptop Ana",
    categoria: "Laptop",
    modelo: null,
    contactoId: "c1",
    persona: "Ana Pérez",
    puesto: null,
    ubicacion: null,
    empresa: "GSB",
    costo: 80000,
    fechaCompra: "2026-06-01",
    vidaUtilMeses: 36,
    estado: "asignado",
  },
] as Activo[];

const DATOS: DatosPresupuesto = {
  permisos: ADMIN,
  ajustes: { tasaUsd: 60, ajustePct: 5 },
  anio: 2026,
  lineas: [{ estado: "activa", precio: 1000, moneda: "DOP", contactoId: "c1", puesto: null, empresaId: "e1" }],
  licencias: [
    {
      costo: 10,
      costoBase: "por_puesto",
      puestos: 3,
      moneda: "USD",
      frecuencia: "mensual",
      activa: true,
      empresaId: null,
      asignaciones: [
        { contactoId: "c1", activoId: null },
        { contactoId: "c2", activoId: null },
      ],
    },
  ],
  servicios: [{ costo: 2000, moneda: "DOP", frecuencia: "mensual", activo: true, departamento: "TI", empresaId: "e1" }],
  capexDisponible: true,
  ajustesReposicion: [],
  compras: [
    {
      id: "p1",
      descripcion: "Monitores nuevos",
      categoriaId: "cat1",
      modeloId: null,
      cantidad: 2,
      costoUnitario: 500,
      moneda: "USD",
      empresaId: null,
      departamentoId: "d1",
      mes: 3,
      incluir: true,
      notas: null,
    },
  ],
  departamentos: [{ id: "d1", nombre: "Ventas", empresaId: "e1" }],
  categorias: [
    { id: "cat1", nombre: "Monitor" },
    { id: "cat2", nombre: "Laptop" },
  ],
  modelos: [{ id: "m1", nombre: "Latitude 5440", fabricante: "Dell", categoriaId: "cat2" }],
};

function montar(permisos = ADMIN) {
  return render(<PresupuestoTab permisos={permisos} contactos={CONTACTOS} activos={ACTIVOS} empresas={EMPRESAS} />);
}

const kpi = (titulo: string) => screen.getByText(titulo, { selector: "span" }).parentElement as HTMLElement;
const grupos = (tabla: HTMLElement) =>
  within(tabla)
    .getAllByRole("row")
    .slice(1)
    .map((r) => r.querySelector("td")?.textContent);
const tablas = () => screen.getAllByRole("table");

async function abrirCapex() {
  await screen.findByText("OPEX mensual");
  fireEvent.click(screen.getByRole("button", { name: "CAPEX · compra de equipos 2027" }));
}

function capturarCsv() {
  const csv: { blob: Blob | null } = { blob: null };
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: vi.fn((b: Blob) => {
        csv.blob = b;
        return "blob:presupuesto";
      }),
      revokeObjectURL: vi.fn(),
    }),
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  return {
    click,
    lineas: async () => ((await (csv.blob as Blob).text()).replace(/^﻿/, "") as string).split("\r\n"),
  };
}

describe("PresupuestoTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cargarPresupuesto.mockResolvedValue(DATOS);
    guardarAjustesCostos.mockResolvedValue({});
    ajustarReposicion.mockResolvedValue({});
    guardarCapexItem.mockResolvedValue({ id: "p2" });
    borrarCapexItem.mockResolvedValue({});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows OPEX, CAPEX and a budget that adds both up", async () => {
    montar();
    await screen.findByText("OPEX mensual");
    // Line 1,000 + 3 seats × US$ 10 × 60 = 1,800 + service 2,000.
    expect(within(kpi("OPEX mensual")).getByText("RD$ 4,800")).toBeTruthy();
    // 4,800 × 12 × 1.05
    expect(within(kpi("OPEX 2027")).getByText("RD$ 60,480")).toBeTruthy();
    // Luis's laptop 50,000 + 2 monitors × US$ 500 × 60 = 60,000.
    expect(within(kpi("CAPEX 2027")).getByText("RD$ 110,000")).toBeTruthy();
    expect(within(kpi("CAPEX 2027")).getByText("3 equipos por comprar")).toBeTruthy();
    expect(within(kpi("Presupuesto 2027")).getByText("RD$ 170,480")).toBeTruthy();
  });

  it("opens on OPEX grouped by department, sorted, with a total row", async () => {
    montar();
    await screen.findByText("OPEX mensual");
    expect(screen.getByRole("button", { name: "OPEX · gastos recurrentes" }).getAttribute("aria-pressed")).toBe("true");
    const [tabla] = tablas();
    expect(grupos(tabla)).toEqual(["TI", "Ventas", "Finanzas", "Sin asignar", "Total"]);
    const total = within(tabla).getAllByRole("row").at(-1) as HTMLElement;
    expect(within(total).getByText("60,480")).toBeTruthy();
  });

  it("switches OPEX to company and person grouping", async () => {
    montar();
    await screen.findByText("OPEX mensual");
    fireEvent.click(screen.getByRole("button", { name: "Por empresa" }));
    expect(screen.getByRole("button", { name: "Por empresa" }).getAttribute("aria-pressed")).toBe("true");
    expect(grupos(tablas()[0])).toEqual(["GSB", "Sánchez Corp", "Sin empresa", "Total"]);
    fireEvent.click(screen.getByRole("button", { name: "Por persona" }));
    expect(grupos(tablas()[0])).toEqual(["Compartido / ubicación", "Ana Pérez", "Luis Gómez", "Sin asignar", "Total"]);
  });

  it("lets anyone try another adjustment without saving it", async () => {
    cargarPresupuesto.mockResolvedValue({ ...DATOS, permisos: SOLO_VER });
    montar(SOLO_VER);
    await screen.findByText("OPEX mensual");
    fireEvent.change(screen.getByLabelText("Ajuste %"), { target: { value: "10" } });
    // 57,600 × 1.10 = 63,360 + 110,000
    expect(within(kpi("Presupuesto 2027")).getByText("RD$ 173,360")).toBeTruthy();
    expect(screen.getByText("Solo para esta vista; no se guarda.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Guardar tasa y ajuste/ })).toBeNull();
  });

  it("converts dollars at the rate typed, in OPEX and in the planned purchases", async () => {
    montar();
    await screen.findByText("OPEX mensual");
    fireEvent.change(screen.getByLabelText("Tasa US$"), { target: { value: "50" } });
    // 1,000 + 1,500 + 2,000
    expect(within(kpi("OPEX mensual")).getByText("RD$ 4,500")).toBeTruthy();
    // 50,000 + 2 × 500 × 50
    expect(within(kpi("CAPEX 2027")).getByText("RD$ 100,000")).toBeTruthy();
  });

  it("lets an administrator save the rate and adjustment", async () => {
    montar();
    await screen.findByText("OPEX mensual");
    const guardar = screen.getByRole("button", { name: /Guardar tasa y ajuste/ });
    expect((guardar as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Ajuste %"), { target: { value: "7.5" } });
    fireEvent.click(guardar);
    await waitFor(() => expect(guardarAjustesCostos).toHaveBeenCalledWith({ tasaUsd: 60, ajustePct: 7.5 }));
  });

  it("exports the OPEX table as CSV with next year's column", async () => {
    const csv = capturarCsv();
    montar();
    await screen.findByText("OPEX mensual");
    fireEvent.click(screen.getByRole("button", { name: /Exportar CSV/ }));
    expect(csv.click).toHaveBeenCalled();
    const lineas = await csv.lineas();
    expect(lineas[0]).toBe("Grupo,Lineas_mes,Licencias_mes,Servicios_mes,Total_mes,Anual_actual,OPEX_2027");
    expect(lineas[1]).toBe("TI,0,0,2000,2000,24000,25200");
    expect(lineas.at(-1)).toBe("Total,1000,1800,2000,4800,57600,60480");
  });

  it("shows the CAPEX by group, by month and the replacement and planned lists", async () => {
    montar();
    await abrirCapex();
    expect(screen.getByRole("button", { name: "CAPEX · compra de equipos 2027" }).getAttribute("aria-pressed")).toBe("true");
    const [resumen, reposicion, compras] = tablas();
    expect(grupos(resumen)).toEqual(["Ventas", "Finanzas", "Total"]);
    expect(within(within(resumen).getAllByRole("row").at(-1) as HTMLElement).getByText("110,000")).toBeTruthy();
    // Overdue laptop in January, monitors in March.
    const meses = within(screen.getByRole("region", { name: "CAPEX por mes 2027" })).getAllByRole("listitem");
    expect(meses).toHaveLength(12);
    expect(meses[0].textContent).toContain("50K");
    expect(meses[2].textContent).toContain("60K");
    expect(meses[1].textContent).toContain("—");
    expect(within(reposicion).getByText("Laptop Luis")).toBeTruthy();
    expect(within(reposicion).getByText("Luis Gómez")).toBeTruthy();
    expect(within(reposicion).getByText("Vencido · enero")).toBeTruthy();
    expect(within(reposicion).queryByText("Laptop Ana")).toBeNull();
    expect(within(compras).getByText("Monitores nuevos")).toBeTruthy();
    expect(within(compras).getByText("US$ 500")).toBeTruthy();
    expect(within(compras).getByText("60,000")).toBeTruthy();
  });

  it("excluding a replacement saves it and takes it out of the CAPEX", async () => {
    montar();
    await abrirCapex();
    fireEvent.click(screen.getByRole("checkbox", { name: "Incluir GSB-0001" }));
    await waitFor(() => expect(ajustarReposicion).toHaveBeenCalledWith({ anio: 2027, activoId: "a1", incluir: false, costoUnitario: null, notas: null }));
    expect(within(kpi("CAPEX 2027")).getByText("RD$ 60,000")).toBeTruthy();
    expect(within(kpi("Presupuesto 2027")).getByText("RD$ 120,480")).toBeTruthy();
  });

  it("puts a replacement back if the server refuses", async () => {
    ajustarReposicion.mockResolvedValue({ error: "No se pudo guardar el ajuste de la reposición." });
    montar();
    await abrirCapex();
    fireEvent.click(screen.getByRole("checkbox", { name: "Incluir GSB-0001" }));
    expect(await screen.findByText("No se pudo guardar el ajuste de la reposición.")).toBeTruthy();
    expect(within(kpi("CAPEX 2027")).getByText("RD$ 110,000")).toBeTruthy();
  });

  it("an estimated cost replaces the purchase cost", async () => {
    montar();
    await abrirCapex();
    const costo = screen.getByLabelText("Costo estimado GSB-0001");
    fireEvent.change(costo, { target: { value: "65,000" } });
    fireEvent.blur(costo);
    await waitFor(() => expect(ajustarReposicion).toHaveBeenCalledWith({ anio: 2027, activoId: "a1", incluir: true, costoUnitario: 65000, notas: null }));
    expect(within(kpi("CAPEX 2027")).getByText("RD$ 125,000")).toBeTruthy();
  });

  it("adds a planned purchase from the dialog", async () => {
    montar();
    await abrirCapex();
    fireEvent.click(screen.getByRole("button", { name: /Agregar compra/ }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByPlaceholderText("Laptops para nuevos ingresos"), { target: { value: "Laptops nuevos ingresos" } });
    const [modelo] = within(dialogo).getAllByRole("combobox");
    fireEvent.change(modelo, { target: { value: "m1" } });
    fireEvent.change(within(dialogo).getByLabelText("Cantidad"), { target: { value: "4" } });
    fireEvent.change(within(dialogo).getByLabelText("Costo unitario"), { target: { value: "1,200" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Guardar compra" }));
    await waitFor(() =>
      expect(guardarCapexItem).toHaveBeenCalledWith({
        id: undefined,
        anio: 2027,
        origen: "planificada",
        descripcion: "Laptops nuevos ingresos",
        categoriaId: "cat2",
        modeloId: "m1",
        cantidad: 4,
        costoUnitario: 1200,
        moneda: "DOP",
        companyId: null,
        departmentId: null,
        mes: null,
        notas: "",
      }),
    );
    // Reloads the rows after saving.
    await waitFor(() => expect(cargarPresupuesto).toHaveBeenCalledTimes(2));
  });

  it("deletes a planned purchase after confirming", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    montar();
    await abrirCapex();
    fireEvent.click(screen.getByRole("button", { name: "Borrar Monitores nuevos" }));
    await waitFor(() => expect(borrarCapexItem).toHaveBeenCalledWith("p1"));
    await waitFor(() => expect(within(kpi("CAPEX 2027")).getByText("RD$ 50,000")).toBeTruthy());
  });

  it("is read-only without Editar", async () => {
    cargarPresupuesto.mockResolvedValue({ ...DATOS, permisos: SOLO_VER });
    montar(SOLO_VER);
    await abrirCapex();
    expect((screen.getByRole("checkbox", { name: "Incluir GSB-0001" }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByLabelText("Costo estimado GSB-0001")).toBeNull();
    expect(screen.queryByRole("button", { name: /Agregar compra/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Borrar Monitores/ })).toBeNull();
  });

  it("before the CAPEX migration shows only the computed replacements, read-only, with a note", async () => {
    cargarPresupuesto.mockResolvedValue({ ...DATOS, capexDisponible: false, compras: [] });
    montar();
    await abrirCapex();
    expect(screen.getByText(/Falta aplicar la migración del CAPEX/)).toBeTruthy();
    expect(within(kpi("CAPEX 2027")).getByText("RD$ 50,000")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Incluir GSB-0001" }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Agregar compra/ })).toBeNull();
  });

  it("exports the CAPEX items as CSV", async () => {
    const csv = capturarCsv();
    montar();
    await abrirCapex();
    fireEvent.click(screen.getByRole("button", { name: /Exportar CSV/ }));
    const lineas = await csv.lineas();
    expect(lineas[0]).toBe("Grupo,Origen,Descripcion,Etiqueta,Categoria,Cantidad,Costo_unitario_RD,Total_RD,Mes");
    expect(lineas[1]).toBe("Finanzas,Reposición,Laptop Luis,GSB-0001,Laptop,1,50000,50000,1");
    expect(lineas[2]).toBe("Ventas,Planificada,Monitores nuevos,,Monitor,2,30000,60000,3");
    expect(lineas.at(-1)).toBe("Total,,,,,3,,110000,");
  });
});
