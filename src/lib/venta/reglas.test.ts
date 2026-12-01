import { describe, expect, it } from "vitest";
import {
  ajustarCuotas,
  cuotasSugeridas,
  montosCuotas,
  motivosNoElegible,
  precioSugerido,
  textoHastaCuotas,
} from "./reglas";
import { ganadorSorteo, type Participante } from "./sorteo";

const rd = (n: number) => `RD$ ${n.toLocaleString("en-US")}`;

describe("precioSugerido", () => {
  it("uses the book value while it's above the floor", () => {
    expect(precioSugerido(44900, 22640, 10)).toBe(22600);
  });

  it("never goes below the % of the cost once depreciated", () => {
    expect(precioSugerido(42800, 0, 10)).toBe(4300);
    expect(precioSugerido(8900, 0, 10)).toBe(900);
    expect(precioSugerido(42800, 0, 15)).toBe(6400);
  });

  it("has nothing to suggest without a cost or value", () => {
    expect(precioSugerido(null, null, 10)).toBeNull();
    expect(precioSugerido(null, 3150, 10)).toBe(3200);
  });
});

describe("cuotas", () => {
  it("suggests the maximum by price", () => {
    expect(cuotasSugeridas(1500)).toBe(1);
    expect(cuotasSugeridas(4300)).toBe(3);
    expect(cuotasSugeridas(6100)).toBe(6);
  });

  it("splits the price in installments that add up", () => {
    expect(montosCuotas(4300, 3)).toEqual([1433, 1433, 1434]);
    expect(montosCuotas(6500, 2)).toEqual([3250, 3250]);
    expect(montosCuotas(1000, 1)).toEqual([1000]);
    for (const n of [1, 2, 3, 6, 7, 12]) expect(montosCuotas(10_001, n).reduce((s, x) => s + x, 0)).toBe(10_001);
  });

  it("describes them on the card", () => {
    expect(textoHastaCuotas(6100, 6, rd)).toBe("hasta 6 cuotas de RD$ 1,017");
    expect(textoHastaCuotas(1000, 1, rd)).toBe("en un solo descuento");
  });

  it("brings requests down to a lowered maximum", () => {
    expect(
      ajustarCuotas(
        [
          { id: "a", cuotas: 4 },
          { id: "b", cuotas: 2 },
          { id: "c", cuotas: 3 },
        ],
        2,
      ),
    ).toEqual([
      { id: "a", antes: 4, ahora: 2 },
      { id: "c", antes: 3, ahora: 2 },
    ]);
  });
});

describe("ganadorSorteo", () => {
  const p: Participante[] = [
    { solicitudId: "s-2", nombre: "Erica", solicitadoAt: "2026-11-30T10:00:00Z" },
    { solicitudId: "s-1", nombre: "Catherine", solicitadoAt: "2026-11-29T10:00:00Z" },
    { solicitudId: "s-3", nombre: "Yasmin", solicitadoAt: "2026-12-01T10:00:00Z" },
  ];

  it("is reproducible from the stored seed and list, whatever order they come in", () => {
    const a = ganadorSorteo("semilla-de-prueba", p);
    const b = ganadorSorteo("semilla-de-prueba", [...p].reverse());
    expect(a).toEqual(b);
    expect(p.map((x) => x.solicitudId)).toContain(a.ganador.solicitudId);
  });

  it("depends on the seed and gives everyone a chance", () => {
    const ganadores = new Set(Array.from({ length: 60 }, (_, i) => ganadorSorteo(`semilla-${i}`, p).ganador.solicitudId));
    expect(ganadores.size).toBe(3);
  });

  it("refuses an empty raffle", () => {
    expect(() => ganadorSorteo("x", [])).toThrow();
  });
});

describe("motivosNoElegible", () => {
  it("has no policies yet", () => {
    expect(motivosNoElegible({ contactoId: "c", ingreso: "2026-11-01", comprasPrevias: ["2026-09-18"] })).toEqual([]);
  });
});
