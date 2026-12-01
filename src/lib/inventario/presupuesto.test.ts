import { describe, expect, it } from "vitest";
import {
  calcularCapex,
  calcularOpex,
  calcularPresupuesto,
  cumpleVidaUtil,
  filasCsvCapex,
  filasCsvOpex,
  finVidaUtil,
  grupoDe,
  repartoLicencia,
  titularDe,
  type ActivoPresupuesto,
  type Capex,
  type CompraPlanificada,
  type EntradaPresupuesto,
  type FilaCapex,
  type FilaOpex,
  type ItemCapex,
  type Titular,
} from "./presupuesto";

const ANA: Titular = { tipo: "persona", nombre: "Ana Pérez", departamento: "Ventas", empresa: "GSB" };
const LUIS: Titular = { tipo: "persona", nombre: "Luis Gómez", departamento: "Finanzas", empresa: "Sánchez Corp" };
const SIN_DEPTO: Titular = { tipo: "persona", nombre: "Eva Ruiz", departamento: null, empresa: "GSB" };
const RECEPCION: Titular = { tipo: "compartido", empresa: "GSB" };
const ALMACEN: Titular = { tipo: "sin_asignar", empresa: "GSB" };

function entrada(cambios: Partial<EntradaPresupuesto>): EntradaPresupuesto {
  return { lineas: [], licencias: [], servicios: [], activos: [], ajustesReposicion: [], planificadas: [], tasaUsd: 60, ajustePct: 0, anio: 2026, ...cambios };
}

function activo(c: Partial<ActivoPresupuesto>): ActivoPresupuesto {
  const id = c.id ?? "a";
  return {
    id,
    etiqueta: `GSB-${id}`,
    nombre: `Equipo ${id}`,
    categoria: null,
    modelo: null,
    costo: 20000,
    fechaCompra: null,
    vidaUtilMeses: 36,
    estado: "asignado",
    titular: ANA,
    ...c,
  };
}

function compra(c: Partial<CompraPlanificada>): CompraPlanificada {
  return {
    id: "p",
    descripcion: "Compra",
    categoria: null,
    modelo: null,
    cantidad: 1,
    costoUnitario: 0,
    moneda: "DOP",
    departamento: null,
    empresa: null,
    mes: 1,
    incluir: true,
    notas: null,
    ...c,
  };
}

function fila(p: { filas: FilaOpex[] }, grupo: string): FilaOpex {
  const f = p.filas.find((x) => x.grupo === grupo);
  if (!f) throw new Error(`No hay fila ${grupo}: ${p.filas.map((x) => x.grupo).join(", ")}`);
  return f;
}

function filaCapex(c: Capex, grupo: string): FilaCapex {
  const f = c.filas.find((x) => x.grupo === grupo);
  if (!f) throw new Error(`No hay fila ${grupo}: ${c.filas.map((x) => x.grupo).join(", ")}`);
  return f;
}

function item(c: Capex, clave: string): ItemCapex {
  const i = c.items.find((x) => x.clave === clave);
  if (!i) throw new Error(`No hay ${clave}: ${c.items.map((x) => x.clave).join(", ")}`);
  return i;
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

describe("finVidaUtil", () => {
  it("adds the useful life to the purchase month", () => {
    expect(finVidaUtil("2024-06-15", 36)).toEqual({ anio: 2027, mes: 6 });
    expect(finVidaUtil("2024-12-01", 36)).toEqual({ anio: 2027, mes: 12 });
    expect(finVidaUtil("2025-01-31", 12)).toEqual({ anio: 2026, mes: 1 });
    expect(finVidaUtil("2024-03-01", null)).toEqual({ anio: 2027, mes: 3 });
  });
});

describe("calcularOpex", () => {
  it("converts dollars, brings annual costs to a month and leaves one-time payments out", () => {
    const p = calcularOpex(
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
    const p = calcularOpex(
      entrada({ servicios: [{ costo: 1000, moneda: "DOP", frecuencia: "anual", activo: true, departamento: null, empresa: null }] }),
      "departamento",
    );
    expect(fila(p, "General")).toMatchObject({ serviciosMes: 83, anualActual: 1000 });
  });

  it("adds line plans (in dollars too) and skips cancelled lines and lines without a plan", () => {
    const p = calcularOpex(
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
    const p = calcularOpex(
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
    const p = calcularOpex(
      entrada({
        licencias: [{ costo: 10, costoBase: "por_puesto", puestos: 3, moneda: "DOP", frecuencia: "mensual", activa: true, empresa: "Sánchez Corp", asignaciones: [ANA] }],
      }),
      "empresa",
    );
    expect(fila(p, "GSB").licenciasMes).toBe(10);
    expect(fila(p, "Sánchez Corp").licenciasMes).toBe(20);
  });

  it("projects next year with the adjustment, sorts by it and totals", () => {
    const p = calcularOpex(
      entrada({
        ajustePct: 5,
        lineas: [{ estado: "activa", precio: 1000, moneda: "DOP", titular: LUIS }],
        servicios: [{ costo: 2000, moneda: "DOP", frecuencia: "mensual", activo: true, departamento: "Ventas", empresa: "GSB" }],
      }),
      "departamento",
    );
    expect(p.anioPresupuesto).toBe(2027);
    expect(p.filas.map((f) => f.grupo)).toEqual(["Ventas", "Finanzas"]);
    expect(fila(p, "Ventas")).toMatchObject({ totalMes: 2000, anualActual: 24000, opexProximo: 25200 });
    expect(fila(p, "Finanzas")).toMatchObject({ totalMes: 1000, anualActual: 12000, opexProximo: 12600 });
    expect(p.total).toEqual({ grupo: "Total", lineasMes: 1000, licenciasMes: 0, serviciosMes: 2000, totalMes: 3000, anualActual: 36000, opexProximo: 37800 });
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
    const porEmpresa = calcularOpex(base, "empresa");
    expect(fila(porEmpresa, "GSB").totalMes).toBe(400);
    expect(fila(porEmpresa, "Sánchez Corp").totalMes).toBe(600);
    const porPersona = calcularOpex(base, "persona");
    expect(fila(porPersona, "Ana Pérez").totalMes).toBe(100);
    expect(fila(porPersona, "Luis Gómez").totalMes).toBe(200);
    expect(fila(porPersona, "Compartido / ubicación").totalMes).toBe(700);
    expect(porPersona.total.totalMes).toBe(1000);
  });

  it("leaves out groups that cost nothing", () => {
    const p = calcularOpex(
      entrada({ licencias: [{ costo: 0, costoBase: "total", puestos: null, moneda: "DOP", frecuencia: "mensual", activa: true, empresa: null, asignaciones: [ANA] }] }),
      "departamento",
    );
    expect(p.filas).toEqual([]);
    expect(p.total.opexProximo).toBe(0);
  });

  it("ignores equipment: replacing it is CAPEX", () => {
    const p = calcularOpex(entrada({ activos: [activo({ costo: 50000, fechaCompra: "2020-01-01" })] }), "departamento");
    expect(p.filas).toEqual([]);
  });
});

describe("calcularCapex · reposición", () => {
  it("budgets the equipment that reaches its useful life by the end of next year", () => {
    const c = calcularCapex(
      entrada({
        activos: [
          activo({ id: "a1", costo: 50000, fechaCompra: "2024-06-01", titular: ANA }), // Jun 2027 → yes
          activo({ id: "a2", costo: 40000, fechaCompra: "2025-02-01", titular: ANA }), // Feb 2028 → no
          activo({ id: "a3", costo: 30000, fechaCompra: "2020-01-01", vidaUtilMeses: null, estado: "disponible", titular: ALMACEN }), // past → yes
          activo({ id: "a4", fechaCompra: "2020-01-01", estado: "archivado" }),
          activo({ id: "a5", fechaCompra: "2020-01-01", estado: "vendido" }),
          activo({ id: "a6", fechaCompra: "2020-01-01", estado: "publicado" }),
          activo({ id: "a7", fechaCompra: "2020-01-01", estado: "robado" }),
          activo({ id: "a8", fechaCompra: "2020-01-01", estado: "danado" }),
          activo({ id: "a9", fechaCompra: null }),
          activo({ id: "a10", costo: 15000, fechaCompra: "2023-01-01", estado: "en_reparacion", titular: RECEPCION }), // Jan 2026 → yes
        ],
      }),
      "departamento",
    );
    expect(c.anioPresupuesto).toBe(2027);
    expect(c.items.map((i) => i.id).sort()).toEqual(["a1", "a10", "a3"]);
    expect(item(c, "r:a1")).toMatchObject({
      origen: "reposicion",
      grupo: "Ventas",
      finVidaUtil: "2027-06",
      mes: 6,
      total: 50000,
      costoUnitario: 50000,
      cantidad: 1,
      incluir: true,
      etiqueta: "GSB-a1",
    });
    expect(filaCapex(c, "Sin asignar")).toMatchObject({ reposicion: 30000, nReposicion: 1, planificadas: 0, unidades: 1, total: 30000 });
    expect(filaCapex(c, "Compartido / ubicación")).toMatchObject({ reposicion: 15000, nReposicion: 1 });
    expect(c.total).toMatchObject({ reposicion: 95000, nReposicion: 3, unidades: 3, total: 95000 });
  });

  it("puts already-overdue equipment in January and the rest in the month its life ends", () => {
    const c = calcularCapex(
      entrada({
        activos: [activo({ id: "fin", costo: 2000, fechaCompra: "2024-09-10" }), activo({ id: "tarde", costo: 1000, fechaCompra: "2019-08-01" })],
      }),
      "departamento",
    );
    expect(item(c, "r:tarde")).toMatchObject({ finVidaUtil: "2022-08", mes: 1 });
    expect(item(c, "r:fin")).toMatchObject({ finVidaUtil: "2027-09", mes: 9 });
    expect(c.items.map((i) => i.id)).toEqual(["tarde", "fin"]);
  });

  it("lists equipment without a recorded cost at 0 so TI can estimate it", () => {
    const c = calcularCapex(entrada({ activos: [activo({ id: "x", costo: null, fechaCompra: "2020-01-01" })] }), "departamento");
    expect(item(c, "r:x")).toMatchObject({ total: 0, costoCompra: null, incluir: true });
    expect(c.total.unidades).toBe(1);
  });

  it("uses TI's estimated cost (in dollars too) and leaves out what TI excluded, still listing it", () => {
    const c = calcularCapex(
      entrada({
        activos: [
          activo({ id: "a1", costo: 50000, fechaCompra: "2020-01-01" }),
          activo({ id: "a2", costo: 50000, fechaCompra: "2020-01-01" }),
          activo({ id: "a3", costo: 50000, fechaCompra: "2020-01-01" }),
          activo({ id: "a4", costo: 50000, fechaCompra: "2020-01-01" }),
          activo({ id: "nuevo", costo: 50000, fechaCompra: "2026-06-01" }),
        ],
        ajustesReposicion: [
          { activoId: "a1", incluir: true, costoUnitario: 70000, moneda: "DOP", notas: "Precio actual" },
          { activoId: "a2", incluir: true, costoUnitario: 1000, moneda: "USD", notas: null },
          { activoId: "a3", incluir: false, costoUnitario: null, moneda: "DOP", notas: "Se pospone" },
          // Only an adjustment, not a replacement: an asset that doesn't reach its life stays out.
          { activoId: "nuevo", incluir: true, costoUnitario: 1, moneda: "DOP", notas: null },
        ],
      }),
      "departamento",
    );
    expect(item(c, "r:a1")).toMatchObject({ total: 70000, costoAjustado: true, costoCompra: 50000, notas: "Precio actual" });
    expect(item(c, "r:a2")).toMatchObject({ total: 60000, costoUnitario: 60000, costoAjustado: true });
    expect(item(c, "r:a3")).toMatchObject({ total: 50000, incluir: false, costoAjustado: false, notas: "Se pospone" });
    expect(item(c, "r:a4")).toMatchObject({ total: 50000, costoAjustado: false });
    expect(c.items.some((i) => i.id === "nuevo")).toBe(false);
    expect(c.total).toMatchObject({ reposicion: 70000 + 60000 + 50000, nReposicion: 3, total: 180000 });
  });

  it("groups replacements by the holder's company or name", () => {
    const base = entrada({
      activos: [
        activo({ id: "a1", costo: 100, fechaCompra: "2020-01-01", titular: ANA }),
        activo({ id: "a2", costo: 200, fechaCompra: "2020-01-01", titular: LUIS }),
        activo({ id: "a3", costo: 300, fechaCompra: "2020-01-01", titular: RECEPCION }),
      ],
    });
    expect(calcularCapex(base, "empresa").filas.map((f) => [f.grupo, f.total])).toEqual([
      ["GSB", 400],
      ["Sánchez Corp", 200],
    ]);
    expect(calcularCapex(base, "persona").filas.map((f) => f.grupo)).toEqual(["Compartido / ubicación", "Luis Gómez", "Ana Pérez"]);
  });
});

describe("calcularCapex · compras planificadas", () => {
  const LAPTOPS = compra({ id: "p1", descripcion: "Laptops nuevos ingresos", cantidad: 3, costoUnitario: 800, moneda: "USD", departamento: "Ventas", empresa: "GSB", mes: 3 });
  const SERVIDOR = compra({ id: "p2", descripcion: "Servidor", cantidad: 1, costoUnitario: 250000, moneda: "DOP", departamento: null, empresa: null, mes: null });
  const POSPUESTA = compra({ id: "p3", descripcion: "Tablets", cantidad: 5, costoUnitario: 10000, incluir: false, mes: 2 });

  it("adds quantity × unit cost, converting dollars at the rate", () => {
    const c = calcularCapex(entrada({ planificadas: [LAPTOPS, SERVIDOR, POSPUESTA] }), "departamento");
    expect(item(c, "p:p1")).toMatchObject({ origen: "planificada", cantidad: 3, costoUnitario: 48000, total: 144000, mes: 3, grupo: "Ventas" });
    expect(item(c, "p:p3")).toMatchObject({ incluir: false, total: 50000 });
    expect(c.total).toMatchObject({ planificadas: 144000 + 250000, nPlanificadas: 4, reposicion: 0, unidades: 4, total: 394000 });
  });

  it("counts a purchase without a month in January", () => {
    const c = calcularCapex(entrada({ planificadas: [SERVIDOR] }), "departamento");
    expect(item(c, "p:p2").mes).toBe(1);
    expect(c.porMes[0]).toBe(250000);
  });

  it("groups by department or company (General when none) and puts them together by person", () => {
    const e = entrada({ planificadas: [LAPTOPS, SERVIDOR] });
    expect(calcularCapex(e, "departamento").filas.map((f) => f.grupo)).toEqual(["General", "Ventas"]);
    expect(calcularCapex(e, "empresa").filas.map((f) => f.grupo)).toEqual(["General", "GSB"]);
    expect(calcularCapex(e, "persona").filas).toEqual([
      { grupo: "Compras planificadas", reposicion: 0, nReposicion: 0, planificadas: 394000, nPlanificadas: 4, unidades: 4, total: 394000 },
    ]);
  });
});

describe("calcularCapex · totales", () => {
  it("adds replacements and planned purchases per group, per month and overall", () => {
    const c = calcularCapex(
      entrada({
        activos: [
          activo({ id: "a1", costo: 50000, fechaCompra: "2024-06-01", titular: ANA }), // Jun
          activo({ id: "a2", costo: 30000, fechaCompra: "2019-01-01", titular: LUIS }), // overdue → Jan
          activo({ id: "a3", costo: 99999, fechaCompra: "2019-01-01", titular: LUIS }), // excluded
        ],
        ajustesReposicion: [{ activoId: "a3", incluir: false, costoUnitario: null, moneda: "DOP", notas: null }],
        planificadas: [
          compra({ id: "p1", descripcion: "Monitores", cantidad: 2, costoUnitario: 10000, departamento: "Ventas", mes: 6 }),
          compra({ id: "p2", descripcion: "Impresora", cantidad: 1, costoUnitario: 100, moneda: "USD", departamento: "Finanzas", mes: 12 }),
        ],
      }),
      "departamento",
    );
    expect(c.filas).toEqual([
      { grupo: "Ventas", reposicion: 50000, nReposicion: 1, planificadas: 20000, nPlanificadas: 2, unidades: 3, total: 70000 },
      { grupo: "Finanzas", reposicion: 30000, nReposicion: 1, planificadas: 6000, nPlanificadas: 1, unidades: 2, total: 36000 },
    ]);
    expect(c.total).toEqual({ grupo: "Total", reposicion: 80000, nReposicion: 2, planificadas: 26000, nPlanificadas: 3, unidades: 5, total: 106000 });
    expect(c.porMes).toEqual([30000, 0, 0, 0, 0, 70000, 0, 0, 0, 0, 0, 6000]);
    expect(c.porMes.reduce((a, b) => a + b, 0)).toBe(c.total.total);
  });

  it("is empty with nothing to buy", () => {
    const c = calcularCapex(entrada({}), "departamento");
    expect(c.filas).toEqual([]);
    expect(c.total.total).toBe(0);
    expect(c.porMes).toEqual(Array(12).fill(0));
  });
});

describe("calcularPresupuesto", () => {
  it("is next year's OPEX plus the CAPEX", () => {
    const p = calcularPresupuesto(
      entrada({
        ajustePct: 5,
        lineas: [{ estado: "activa", precio: 1000, moneda: "DOP", titular: LUIS }],
        activos: [activo({ id: "a1", costo: 10000, fechaCompra: "2020-01-01", titular: LUIS })],
        planificadas: [compra({ id: "p1", cantidad: 2, costoUnitario: 5000 })],
      }),
      "departamento",
    );
    expect(p.anioPresupuesto).toBe(2027);
    expect(p.opex.total.opexProximo).toBe(12600);
    expect(p.capex.total.total).toBe(20000);
    expect(p.total).toBe(32600);
  });
});

describe("CSV", () => {
  it("writes the OPEX header with the budget year, the rows and the total", () => {
    const csv = filasCsvOpex(calcularOpex(entrada({ lineas: [{ estado: "activa", precio: 100, moneda: "DOP", titular: ANA }] }), "departamento"));
    expect(csv[0]).toEqual(["Grupo", "Lineas_mes", "Licencias_mes", "Servicios_mes", "Total_mes", "Anual_actual", "OPEX_2027"]);
    expect(csv[1]).toEqual(["Ventas", 100, 0, 0, 100, 1200, 1200]);
    expect(csv[2][0]).toBe("Total");
  });

  it("writes one CAPEX row per included item and the total", () => {
    const c = calcularCapex(
      entrada({
        activos: [
          activo({ id: "a1", costo: 50000, fechaCompra: "2024-06-01", titular: ANA, nombre: "Laptop Ana", categoria: "Laptop" }),
          activo({ id: "a2", costo: 1, fechaCompra: "2020-01-01" }),
        ],
        ajustesReposicion: [{ activoId: "a2", incluir: false, costoUnitario: null, moneda: "DOP", notas: null }],
        planificadas: [compra({ id: "p1", descripcion: "Monitores", categoria: "Monitor", cantidad: 2, costoUnitario: 12.5, moneda: "USD", departamento: "TI", mes: 8 })],
      }),
      "departamento",
    );
    expect(filasCsvCapex(c)).toEqual([
      ["Grupo", "Origen", "Descripcion", "Etiqueta", "Categoria", "Cantidad", "Costo_unitario_RD", "Total_RD", "Mes"],
      ["Ventas", "Reposición", "Laptop Ana", "GSB-a1", "Laptop", 1, 50000, 50000, 6],
      ["TI", "Planificada", "Monitores", "", "Monitor", 2, 750, 1500, 8],
      ["Total", "", "", "", "", 3, "", 51500, ""],
    ]);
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
