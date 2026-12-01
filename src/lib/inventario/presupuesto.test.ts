import { describe, expect, it } from "vitest";
import {
  calcularPresupuesto,
  cumpleVidaUtil,
  filasCsvPresupuesto,
  grupoDe,
  repartoLicencia,
  titularDe,
  type EntradaPresupuesto,
  type FilaPresupuesto,
  type Titular,
} from "./presupuesto";

const ANA: Titular = { tipo: "persona", nombre: "Ana Pérez", departamento: "Ventas", empresa: "GSB" };
const LUIS: Titular = { tipo: "persona", nombre: "Luis Gómez", departamento: "Finanzas", empresa: "Sánchez Corp" };
const SIN_DEPTO: Titular = { tipo: "persona", nombre: "Eva Ruiz", departamento: null, empresa: "GSB" };
const RECEPCION: Titular = { tipo: "compartido", empresa: "GSB" };
const ALMACEN: Titular = { tipo: "sin_asignar", empresa: "GSB" };

function entrada(cambios: Partial<EntradaPresupuesto>): EntradaPresupuesto {
  return { lineas: [], licencias: [], servicios: [], activos: [], tasaUsd: 60, ajustePct: 0, anio: 2026, ...cambios };
}

function fila(p: { filas: FilaPresupuesto[] }, grupo: string): FilaPresupuesto {
  const f = p.filas.find((x) => x.grupo === grupo);
  if (!f) throw new Error(`No hay fila ${grupo}: ${p.filas.map((x) => x.grupo).join(", ")}`);
  return f;
}

describe("grupoDe", () => {
  it("groups a person by department, company or name", () => {
    expect(grupoDe(ANA, "departamento")).toBe("Ventas");
    expect(grupoDe(ANA, "empresa")).toBe("GSB");
    expect(grupoDe(ANA, "persona")).toBe("Ana Pérez");
    expect(grupoDe(SIN_DEPTO, "departamento")).toBe("Sin departamento");
  });

  it("puts seats and places apart, spare items in Sin asignar and services in their department or General", () => {
    expect(grupoDe(RECEPCION, "departamento")).toBe("Compartido / ubicación");
    expect(grupoDe(RECEPCION, "persona")).toBe("Compartido / ubicación");
    expect(grupoDe(RECEPCION, "empresa")).toBe("GSB");
    expect(grupoDe(ALMACEN, "departamento")).toBe("Sin asignar");
    expect(grupoDe(ALMACEN, "persona")).toBe("Sin asignar");
    expect(grupoDe(ALMACEN, "empresa")).toBe("GSB");
    expect(grupoDe({ tipo: "servicio", departamento: "TI", empresa: null }, "departamento")).toBe("TI");
    expect(grupoDe({ tipo: "servicio", departamento: null, empresa: null }, "departamento")).toBe("General");
    expect(grupoDe({ tipo: "servicio", departamento: "TI", empresa: null }, "persona")).toBe("Compartido / ubicación");
    expect(grupoDe({ tipo: "servicio", departamento: "TI", empresa: null }, "empresa")).toBe("Sin empresa");
  });
});

describe("repartoLicencia", () => {
  it("charges each assigned seat one seat and leaves the rest of the bought seats unassigned", () => {
    expect(repartoLicencia({ costo: 10, costoBase: "por_puesto", puestos: 5 }, 3)).toEqual({ porPuesto: 10, sinAsignar: 20 });
  });

  it("without a seat count charges only the assigned seats", () => {
    expect(repartoLicencia({ costo: 10, costoBase: "por_puesto", puestos: null }, 3)).toEqual({ porPuesto: 10, sinAsignar: 0 });
  });

  it("shares the bought seats when more are assigned than bought", () => {
    expect(repartoLicencia({ costo: 10, costoBase: "por_puesto", puestos: 2 }, 4)).toEqual({ porPuesto: 5, sinAsignar: 0 });
  });

  it("shares a total amount evenly, or leaves it all unassigned when nobody has it", () => {
    expect(repartoLicencia({ costo: 90, costoBase: "total", puestos: 10 }, 3)).toEqual({ porPuesto: 30, sinAsignar: 0 });
    expect(repartoLicencia({ costo: 90, costoBase: "total", puestos: null }, 0)).toEqual({ porPuesto: 0, sinAsignar: 90 });
    expect(repartoLicencia({ costo: 10, costoBase: "por_puesto", puestos: 4 }, 0)).toEqual({ porPuesto: 0, sinAsignar: 40 });
  });
});

describe("cumpleVidaUtil", () => {
  it("counts equipment whose life ends by Dec 31 of the budget year, including already past", () => {
    expect(cumpleVidaUtil("2024-12-15", 36, 2027)).toBe(true); // ends Dec 2027
    expect(cumpleVidaUtil("2025-01-01", 36, 2027)).toBe(false); // ends Jan 2028
    expect(cumpleVidaUtil("2018-03-10", 36, 2027)).toBe(true); // long past
    expect(cumpleVidaUtil("2023-06-01", 60, 2027)).toBe(false); // ends Jun 2028
  });

  it("uses three years when the category has no useful life", () => {
    expect(cumpleVidaUtil("2024-12-01", null, 2027)).toBe(true);
    expect(cumpleVidaUtil("2025-01-01", 0, 2027)).toBe(false);
  });
});

describe("calcularPresupuesto", () => {
  it("converts dollars, brings annual costs to a month and leaves one-time payments out", () => {
    const p = calcularPresupuesto(
      entrada({
        servicios: [
          { costo: 1200, moneda: "DOP", frecuencia: "anual", activo: true, departamento: "TI", empresa: "GSB" }, // 100 / mes
          { costo: 10, moneda: "USD", frecuencia: "mensual", activo: true, departamento: "TI", empresa: "GSB" }, // 600 / mes
          { costo: 9000, moneda: "DOP", frecuencia: "unico", activo: true, departamento: "TI", empresa: "GSB" }, // 0
          { costo: 5000, moneda: "DOP", frecuencia: "mensual", activo: false, departamento: "TI", empresa: "GSB" }, // inactive
        ],
      }),
      "departamento",
    );
    expect(fila(p, "TI")).toMatchObject({ serviciosMes: 700, totalMes: 700, anualActual: 8400 });
    expect(p.filas).toHaveLength(1);
  });

  it("keeps the exact year of annual items that don't divide by 12", () => {
    const p = calcularPresupuesto(
      entrada({ servicios: [{ costo: 1000, moneda: "DOP", frecuencia: "anual", activo: true, departamento: null, empresa: null }] }),
      "departamento",
    );
    expect(fila(p, "General")).toMatchObject({ serviciosMes: 83, anualActual: 1000 });
  });

  it("adds line plans (in dollars too) and skips cancelled lines and lines without a plan", () => {
    const p = calcularPresupuesto(
      entrada({
        lineas: [
          { estado: "activa", precio: 1150, moneda: "DOP", titular: ANA },
          { estado: "activa", precio: 5, moneda: "USD", titular: ANA },
          { estado: "suspendida", precio: 500, moneda: "DOP", titular: ANA },
          { estado: "cancelada", precio: 999, moneda: "DOP", titular: ANA },
          { estado: "activa", precio: null, moneda: "DOP", titular: ANA },
          { estado: "disponible", precio: 400, moneda: "DOP", titular: ALMACEN },
        ],
      }),
      "persona",
    );
    expect(fila(p, "Ana Pérez").lineasMes).toBe(1150 + 300 + 500);
    expect(fila(p, "Sin asignar").lineasMes).toBe(400);
  });

  it("splits licenses per seat and sends the unassigned seats to Sin asignar", () => {
    const p = calcularPresupuesto(
      entrada({
        licencias: [
          // 5 seats × US$ 10 = US$ 50 / mes: Ana and Luis US$ 10 each, 3 spare seats US$ 30.
          { costo: 10, costoBase: "por_puesto", puestos: 5, moneda: "USD", frecuencia: "mensual", activa: true, empresa: "GSB", asignaciones: [ANA, LUIS] },
          // RD$ 24,000 a year for everyone: 1,000 / mes each.
          { costo: 24000, costoBase: "total", puestos: null, moneda: "DOP", frecuencia: "anual", activa: true, empresa: null, asignaciones: [ANA, RECEPCION] },
          { costo: 999, costoBase: "total", puestos: null, moneda: "DOP", frecuencia: "mensual", activa: false, empresa: null, asignaciones: [ANA] },
        ],
      }),
      "departamento",
    );
    expect(fila(p, "Ventas").licenciasMes).toBe(600 + 1000);
    expect(fila(p, "Finanzas").licenciasMes).toBe(600);
    expect(fila(p, "Compartido / ubicación").licenciasMes).toBe(1000);
    expect(fila(p, "Sin asignar").licenciasMes).toBe(1800);
    expect(p.total.licenciasMes).toBe(50 * 60 + 2000);
  });

  it("puts a license's spare seats under its company when grouping by company", () => {
    const p = calcularPresupuesto(
      entrada({
        licencias: [{ costo: 10, costoBase: "por_puesto", puestos: 3, moneda: "DOP", frecuencia: "mensual", activa: true, empresa: "Sánchez Corp", asignaciones: [ANA] }],
      }),
      "empresa",
    );
    expect(fila(p, "GSB").licenciasMes).toBe(10);
    expect(fila(p, "Sánchez Corp").licenciasMes).toBe(20);
  });

  it("budgets replacing the equipment that reaches its useful life by the end of next year", () => {
    const p = calcularPresupuesto(
      entrada({
        activos: [
          { costo: 50000, fechaCompra: "2024-06-01", vidaUtilMeses: 36, estado: "asignado", titular: ANA }, // Jun 2027 → yes
          { costo: 40000, fechaCompra: "2025-02-01", vidaUtilMeses: 36, estado: "asignado", titular: ANA }, // Feb 2028 → no
          { costo: 30000, fechaCompra: "2020-01-01", vidaUtilMeses: null, estado: "disponible", titular: ALMACEN }, // past → yes
          { costo: 20000, fechaCompra: "2020-01-01", vidaUtilMeses: 36, estado: "archivado", titular: ANA },
          { costo: 20000, fechaCompra: "2020-01-01", vidaUtilMeses: 36, estado: "vendido", titular: ANA },
          { costo: 20000, fechaCompra: "2020-01-01", vidaUtilMeses: 36, estado: "publicado", titular: ANA },
          { costo: 20000, fechaCompra: "2020-01-01", vidaUtilMeses: 36, estado: "robado", titular: ANA },
          { costo: 20000, fechaCompra: "2020-01-01", vidaUtilMeses: 36, estado: "danado", titular: ANA },
          { costo: null, fechaCompra: "2020-01-01", vidaUtilMeses: 36, estado: "asignado", titular: ANA },
          { costo: 20000, fechaCompra: null, vidaUtilMeses: 36, estado: "asignado", titular: ANA },
          { costo: 15000, fechaCompra: "2023-01-01", vidaUtilMeses: 36, estado: "en_reparacion", titular: RECEPCION }, // yes
        ],
      }),
      "departamento",
    );
    expect(p.anioPresupuesto).toBe(2027);
    expect(fila(p, "Ventas")).toMatchObject({ reposicion: 50000, nReposicion: 1, totalMes: 0, presupuesto: 50000 });
    expect(fila(p, "Sin asignar")).toMatchObject({ reposicion: 30000, nReposicion: 1 });
    expect(fila(p, "Compartido / ubicación")).toMatchObject({ reposicion: 15000, nReposicion: 1 });
    expect(p.total).toMatchObject({ reposicion: 95000, nReposicion: 3 });
  });

  it("projects next year with the adjustment, adds the replacement, sorts by budget and totals", () => {
    const p = calcularPresupuesto(
      entrada({
        ajustePct: 5,
        lineas: [{ estado: "activa", precio: 1000, moneda: "DOP", titular: LUIS }],
        servicios: [{ costo: 2000, moneda: "DOP", frecuencia: "mensual", activo: true, departamento: "Ventas", empresa: "GSB" }],
        activos: [{ costo: 10000, fechaCompra: "2020-01-01", vidaUtilMeses: 36, estado: "asignado", titular: LUIS }],
      }),
      "departamento",
    );
    expect(p.filas.map((f) => f.grupo)).toEqual(["Ventas", "Finanzas"]);
    expect(fila(p, "Ventas")).toMatchObject({ totalMes: 2000, anualActual: 24000, recurrenteProximo: 25200, reposicion: 0, presupuesto: 25200 });
    expect(fila(p, "Finanzas")).toMatchObject({ totalMes: 1000, anualActual: 12000, recurrenteProximo: 12600, reposicion: 10000, presupuesto: 22600 });
    expect(p.total).toMatchObject({
      grupo: "Total",
      lineasMes: 1000,
      serviciosMes: 2000,
      totalMes: 3000,
      anualActual: 36000,
      recurrenteProximo: 37800,
      reposicion: 10000,
      nReposicion: 1,
      presupuesto: 47800,
    });
  });

  it("groups the same costs by company and by person", () => {
    const base = entrada({
      lineas: [
        { estado: "activa", precio: 100, moneda: "DOP", titular: ANA },
        { estado: "activa", precio: 200, moneda: "DOP", titular: LUIS },
        { estado: "activa", precio: 300, moneda: "DOP", titular: RECEPCION },
      ],
      servicios: [{ costo: 400, moneda: "DOP", frecuencia: "mensual", activo: true, departamento: "TI", empresa: "Sánchez Corp" }],
    });
    const porEmpresa = calcularPresupuesto(base, "empresa");
    expect(fila(porEmpresa, "GSB").totalMes).toBe(400);
    expect(fila(porEmpresa, "Sánchez Corp").totalMes).toBe(600);
    const porPersona = calcularPresupuesto(base, "persona");
    expect(fila(porPersona, "Ana Pérez").totalMes).toBe(100);
    expect(fila(porPersona, "Luis Gómez").totalMes).toBe(200);
    expect(fila(porPersona, "Compartido / ubicación").totalMes).toBe(700);
    expect(porPersona.total.totalMes).toBe(1000);
  });

  it("leaves out groups that cost nothing", () => {
    const p = calcularPresupuesto(
      entrada({ licencias: [{ costo: 0, costoBase: "total", puestos: null, moneda: "DOP", frecuencia: "mensual", activa: true, empresa: null, asignaciones: [ANA] }] }),
      "departamento",
    );
    expect(p.filas).toEqual([]);
    expect(p.total.presupuesto).toBe(0);
  });
});

describe("filasCsvPresupuesto", () => {
  it("writes the header with the budget year, the rows and the total", () => {
    const p = calcularPresupuesto(entrada({ lineas: [{ estado: "activa", precio: 100, moneda: "DOP", titular: ANA }] }), "departamento");
    const csv = filasCsvPresupuesto(p);
    expect(csv[0]).toEqual(["Grupo", "Lineas_mes", "Licencias_mes", "Servicios_mes", "Total_mes", "Anual_actual", "Recurrente_2027", "Reposicion_2027", "Presupuesto_2027"]);
    expect(csv[1]).toEqual(["Ventas", 100, 0, 0, 100, 1200, 1200, 0, 1200]);
    expect(csv[2][0]).toBe("Total");
  });
});

describe("titularDe", () => {
  const personas = new Map([["c1", { nombre: "Ana Pérez", departamento: "Ventas", empresa: null }]]);

  it("is the person when known, with the item's company as fallback", () => {
    expect(titularDe({ contactoId: "c1", empresa: "GSB" }, personas)).toEqual({ tipo: "persona", nombre: "Ana Pérez", departamento: "Ventas", empresa: "GSB" });
  });

  it("is a shared seat for a place or an unknown holder, and unassigned otherwise", () => {
    expect(titularDe({ contactoId: null, puesto: "Recepción", empresa: "GSB" }, personas)).toEqual({ tipo: "compartido", empresa: "GSB" });
    expect(titularDe({ contactoId: "borrado", empresa: null }, personas)).toEqual({ tipo: "compartido", empresa: null });
    expect(titularDe({ contactoId: null, empresa: "GSB" }, personas)).toEqual({ tipo: "sin_asignar", empresa: "GSB" });
  });
});
