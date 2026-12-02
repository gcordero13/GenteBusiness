import { describe, expect, it } from "vitest";
import { asignadosPorItem, costoReposicion, disponiblesDe, estadoStock, reposicionSugerida, resumenStock, type ItemStock } from "./stock";

function item(cambios: Partial<ItemStock> & Pick<ItemStock, "id" | "tipo">): ItemStock {
  return {
    nombre: cambios.id,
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

describe("stock de accesorios y consumibles", () => {
  it("discounts the units people hold only for accessories", () => {
    expect(disponiblesDe({ tipo: "accesorio", total: 10 }, 7)).toBe(3);
    expect(disponiblesDe({ tipo: "consumible", total: 10 }, 7)).toBe(10);
    expect(disponiblesDe({ tipo: "accesorio", total: 2 }, 5)).toBe(0);
  });

  it("labels accessories as in the mockup", () => {
    expect(estadoStock({ tipo: "accesorio", total: 20, minimo: 5 }, 10)).toEqual({ disponibles: 10, nivel: "ok", label: "Suficiente", tono: "ok" });
    expect(estadoStock({ tipo: "accesorio", total: 20, minimo: 5 }, 15)).toEqual({ disponibles: 5, nivel: "bajo", label: "Reponer pronto", tono: "warn" });
    expect(estadoStock({ tipo: "accesorio", total: 20, minimo: 5 }, 20)).toMatchObject({ disponibles: 0, nivel: "agotado", label: "Agotado", tono: "bad" });
  });

  it("labels consumables as in the mockup", () => {
    expect(estadoStock({ tipo: "consumible", total: 4, minimo: 3 })).toMatchObject({ nivel: "ok", label: "Suficiente" });
    expect(estadoStock({ tipo: "consumible", total: 3, minimo: 3 })).toEqual({ disponibles: 3, nivel: "bajo", label: "Bajo mínimo", tono: "bad" });
    expect(estadoStock({ tipo: "consumible", total: 0, minimo: 0 })).toMatchObject({ nivel: "agotado", label: "Agotado" });
  });

  it("suggests restocking up to twice the minimum, only when low", () => {
    expect(reposicionSugerida({ tipo: "consumible", total: 2, minimo: 5 })).toBe(8);
    expect(reposicionSugerida({ tipo: "consumible", total: 7, minimo: 5 })).toBe(0);
    expect(reposicionSugerida({ tipo: "accesorio", total: 10, minimo: 4 }, 8)).toBe(6);
  });

  it("prices the restock in RD$, converting dollars", () => {
    const toner = item({ id: "t", tipo: "consumible", total: 1, minimo: 2, costoUnitario: 50, moneda: "USD" });
    expect(costoReposicion(toner, 0, 60)).toBe(9000);
    expect(costoReposicion({ ...toner, costoUnitario: null }, 0, 60)).toBe(0);
  });

  it("adds up the KPIs of active items", () => {
    const items = [
      item({ id: "mouse", tipo: "accesorio", total: 30, minimo: 5, costoUnitario: 500 }),
      item({ id: "dock", tipo: "accesorio", total: 6, minimo: 2, costoUnitario: 100, moneda: "USD" }),
      item({ id: "headset", tipo: "accesorio", total: 4, minimo: 2 }),
      item({ id: "viejo", tipo: "accesorio", total: 0, minimo: 3, activo: false }),
    ];
    const asignados = asignadosPorItem([
      { itemId: "mouse", cantidad: 20 },
      { itemId: "dock", cantidad: 3 },
      { itemId: "dock", cantidad: 2 },
      { itemId: "headset", cantidad: 3 },
    ]);
    expect(asignados.get("dock")).toBe(5);
    // mouse 10 ok; dock 1 ≤ 2 → buy 3 × US$100 × 60; headset 1 ≤ 2 → buy 3, no cost.
    expect(resumenStock(items, asignados, 60)).toEqual({ articulos: 3, disponibles: 12, bajos: 2, costoReposicion: 18000, sinCosto: 1 });
  });
});
