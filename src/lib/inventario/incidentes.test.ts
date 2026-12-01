import { describe, expect, it } from "vitest";
import { calcularCobro, estaDepreciado, faltaParaEnviar, textoFormaCobro, type BorradorIncidente } from "./incidentes";

const rd = (n: number) => `RD$ ${n.toLocaleString("en-US")}`;

describe("calcularCobro", () => {
  it("charges the percentage of the book value in installments that add up", () => {
    const c = calcularCobro({ base: "libros", valorLibros: 4300, montoEstimado: null, porcentaje: 100, cuotas: 3 });
    expect(c.total).toBe(4300);
    expect(c.montosCuotas).toEqual([1433, 1433, 1434]);
    expect(c.montosCuotas.reduce((s, n) => s + n, 0)).toBe(4300);
  });

  it("uses TI's estimate and the 50 %", () => {
    expect(calcularCobro({ base: "estimado", valorLibros: 0, montoEstimado: 6500, porcentaje: 50, cuotas: 2 })).toEqual({
      monto: 6500,
      total: 3250,
      montosCuotas: [1625, 1625],
    });
  });

  it("has no installments when nothing is charged", () => {
    expect(calcularCobro({ base: "libros", valorLibros: 9000, montoEstimado: null, porcentaje: 0, cuotas: 3 }).montosCuotas).toEqual([]);
  });

  it("describes the payroll deduction", () => {
    expect(textoFormaCobro(calcularCobro({ base: "libros", valorLibros: 4300, montoEstimado: null, porcentaje: 100, cuotas: 3 }), rd)).toBe(
      "3 cuotas de RD$ 1,433 por nómina (la última de RD$ 1,434)",
    );
    expect(textoFormaCobro(calcularCobro({ base: "libros", valorLibros: 900, montoEstimado: null, porcentaje: 100, cuotas: 1 }), rd)).toBe(
      "Un descuento por nómina",
    );
    expect(textoFormaCobro(calcularCobro({ base: "libros", valorLibros: 900, montoEstimado: null, porcentaje: 0, cuotas: 1 }), rd)).toBe(
      "Sin cobro: solo el reporte",
    );
  });
});

describe("faltaParaEnviar", () => {
  const ok: BorradorIncidente = {
    tipo: "dano",
    fechaIncidente: "2026-11-24",
    descripcion: "Pantalla rota al caer",
    tieneResponsable: true,
    base: "libros",
    valorLibros: 20000,
    costo: 44900,
    montoEstimado: null,
    justificacion: null,
    porcentaje: 100,
    cuotas: 2,
    evidencias: 1,
    tieneDenuncia: false,
  };

  it("accepts a complete report", () => {
    expect(faltaParaEnviar(ok, "2026-12-01")).toBeNull();
  });

  it("requires the police report for a theft", () => {
    expect(faltaParaEnviar({ ...ok, tipo: "robo" }, "2026-12-01")).toBe("Adjunta la denuncia policial");
    expect(faltaParaEnviar({ ...ok, tipo: "robo", tieneDenuncia: true }, "2026-12-01")).toBeNull();
  });

  it("requires an estimate with its reason when the asset is depreciated", () => {
    expect(estaDepreciado(5000, 44900)).toBe(true);
    expect(faltaParaEnviar({ ...ok, valorLibros: 5000 }, "2026-12-01")).toBe("El equipo ya está depreciado: indica el monto estimado");
    expect(faltaParaEnviar({ ...ok, valorLibros: 5000, base: "estimado", montoEstimado: 6500 }, "2026-12-01")).toBe(
      "Indica de dónde sale el monto estimado",
    );
    expect(
      faltaParaEnviar({ ...ok, valorLibros: 5000, base: "estimado", montoEstimado: 6500, justificacion: "Costo de reparación cotizado" }, "2026-12-01"),
    ).toBeNull();
  });

  it("can't charge someone when nobody had the asset, and rejects future dates", () => {
    expect(faltaParaEnviar({ ...ok, tieneResponsable: false }, "2026-12-01")).toBe("El equipo no tiene responsable asignado");
    expect(faltaParaEnviar({ ...ok, tieneResponsable: false, porcentaje: 0 }, "2026-12-01")).toBeNull();
    expect(faltaParaEnviar({ ...ok, fechaIncidente: "2026-12-05" }, "2026-12-01")).toBe("La fecha del incidente no puede ser futura");
  });
});
