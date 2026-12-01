import { describe, expect, it } from "vitest";
import { aPesos, costoLicencia, diasParaRenovar, mensual, mensualPesos, textoCosto } from "./costos";

describe("costos fijos", () => {
  it("converts dollars at the configured rate", () => {
    expect(aPesos(12.5, "USD", 63.5)).toBe(794);
    expect(aPesos(1150, "DOP", 63.5)).toBe(1150);
  });

  it("brings annual costs to a month and leaves one-time payments out", () => {
    expect(mensual(1200, "anual")).toBe(100);
    expect(mensual(9000, "unico")).toBe(0);
    expect(mensualPesos(120, "USD", "anual", 63.5)).toBe(635);
  });

  it("charges a license per seat bought, per seat assigned, or as a total", () => {
    expect(costoLicencia({ costo: 12.5, costoBase: "por_puesto", puestos: 10 }, 7)).toBe(125);
    expect(costoLicencia({ costo: 12.5, costoBase: "por_puesto", puestos: null }, 7)).toBe(87.5);
    expect(costoLicencia({ costo: 99, costoBase: "total", puestos: 5 }, 3)).toBe(99);
  });

  it("describes a cost and counts the days to its renewal", () => {
    expect(textoCosto(1150, "DOP", "mensual")).toBe("RD$ 1,150 / mes");
    expect(textoCosto(12.5, "USD", "mensual")).toBe("US$ 12.50 / mes");
    expect(textoCosto(1200, "DOP", "anual")).toBe("RD$ 1,200 / año");
    expect(diasParaRenovar("2026-12-16", "2026-12-01")).toBe(15);
    expect(diasParaRenovar(null, "2026-12-01")).toBeNull();
  });
});
