import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activo, Contacto, Empresa, PermisosInventario } from "@/lib/inventario/tipos";
import type { DatosPresupuesto } from "./actions";

const { cargarPresupuesto, guardarAjustesCostos } = vi.hoisted(() => ({ cargarPresupuesto: vi.fn(), guardarAjustesCostos: vi.fn() }));

vi.mock("./actions", () => ({ cargarPresupuesto }));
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
  { id: "a1", contactoId: "c2", puesto: null, empresa: "Sánchez Corp", costo: 50000, fechaCompra: "2023-01-01", vidaUtilMeses: 36, estado: "asignado" },
  { id: "a2", contactoId: "c1", puesto: null, empresa: "GSB", costo: 80000, fechaCompra: "2026-06-01", vidaUtilMeses: 36, estado: "asignado" },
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
};

function montar(permisos = ADMIN) {
  return render(<PresupuestoTab permisos={permisos} contactos={CONTACTOS} activos={ACTIVOS} empresas={EMPRESAS} />);
}

const kpi = (titulo: string) => screen.getByText(titulo, { selector: "span" }).parentElement as HTMLElement;
const grupos = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((r) => r.querySelector("td")?.textContent);

describe("PresupuestoTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cargarPresupuesto.mockResolvedValue(DATOS);
    guardarAjustesCostos.mockResolvedValue({});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows today's recurring spending, the replacement and next year's budget", async () => {
    montar();
    await screen.findByText("Gasto mensual recurrente");
    // Line 1,000 + 3 seats × US$ 10 × 60 = 1,800 + service 2,000.
    expect(within(kpi("Gasto mensual recurrente")).getByText("RD$ 4,800")).toBeTruthy();
    expect(within(kpi("Gasto anual actual")).getByText("RD$ 57,600")).toBeTruthy();
    expect(within(kpi("Reposición 2027")).getByText("RD$ 50,000")).toBeTruthy();
    expect(within(kpi("Reposición 2027")).getByText("1 equipo cumple su vida útil")).toBeTruthy();
    // 57,600 × 1.05 + 50,000
    expect(within(kpi("Presupuesto 2027")).getByText("RD$ 110,480")).toBeTruthy();
  });

  it("groups by department by default, sorted by budget, with a total row", async () => {
    montar();
    await screen.findByText("Gasto mensual recurrente");
    expect(grupos()).toEqual(["Finanzas", "TI", "Ventas", "Sin asignar", "Total"]);
    const total = screen.getAllByRole("row").at(-1) as HTMLElement;
    expect(within(total).getByText("110,480")).toBeTruthy();
  });

  it("switches to company and person grouping", async () => {
    montar();
    await screen.findByText("Gasto mensual recurrente");
    fireEvent.click(screen.getByRole("button", { name: "Por empresa" }));
    expect(screen.getByRole("button", { name: "Por empresa" }).getAttribute("aria-pressed")).toBe("true");
    expect(grupos()).toEqual(["Sánchez Corp", "GSB", "Sin empresa", "Total"]);
    fireEvent.click(screen.getByRole("button", { name: "Por persona" }));
    expect(grupos()).toEqual(["Luis Gómez", "Compartido / ubicación", "Ana Pérez", "Sin asignar", "Total"]);
  });

  it("lets anyone try another adjustment without saving it", async () => {
    cargarPresupuesto.mockResolvedValue({ ...DATOS, permisos: SOLO_VER });
    montar(SOLO_VER);
    await screen.findByText("Gasto mensual recurrente");
    fireEvent.change(screen.getByLabelText("Ajuste %"), { target: { value: "10" } });
    expect(within(kpi("Presupuesto 2027")).getByText("RD$ 113,360")).toBeTruthy();
    expect(screen.getByText("Solo para esta vista; no se guarda.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Guardar tasa y ajuste/ })).toBeNull();
  });

  it("converts dollars at the rate typed", async () => {
    montar();
    await screen.findByText("Gasto mensual recurrente");
    fireEvent.change(screen.getByLabelText("Tasa US$"), { target: { value: "50" } });
    // 1,000 + 1,500 + 2,000
    expect(within(kpi("Gasto mensual recurrente")).getByText("RD$ 4,500")).toBeTruthy();
  });

  it("lets an administrator save the rate and adjustment", async () => {
    montar();
    await screen.findByText("Gasto mensual recurrente");
    const guardar = screen.getByRole("button", { name: /Guardar tasa y ajuste/ });
    expect((guardar as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Ajuste %"), { target: { value: "7.5" } });
    fireEvent.click(guardar);
    await waitFor(() => expect(guardarAjustesCostos).toHaveBeenCalledWith({ tasaUsd: 60, ajustePct: 7.5 }));
  });

  it("exports the table as CSV with next year's columns", async () => {
    let blob: Blob | null = null;
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: vi.fn((b: Blob) => {
          blob = b;
          return "blob:presupuesto";
        }),
        revokeObjectURL: vi.fn(),
      }),
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    montar();
    await screen.findByText("Gasto mensual recurrente");
    fireEvent.click(screen.getByRole("button", { name: /Exportar CSV/ }));
    expect(click).toHaveBeenCalled();
    expect(blob).not.toBeNull();
    const texto = (await (blob as unknown as Blob).text()).replace(/^﻿/, "");
    const lineas = texto.split("\r\n");
    expect(lineas[0]).toBe("Grupo,Lineas_mes,Licencias_mes,Servicios_mes,Total_mes,Anual_actual,Recurrente_2027,Reposicion_2027,Presupuesto_2027");
    expect(lineas[1]).toBe("Finanzas,0,600,0,600,7200,7560,50000,57560");
    expect(lineas.at(-1)).toBe("Total,1000,1800,2000,4800,57600,60480,50000,110480");
    click.mockRestore();
  });
});
