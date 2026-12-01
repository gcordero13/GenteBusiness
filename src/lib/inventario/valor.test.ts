import { describe, expect, it } from "vitest";
import { formatoRD, garantia, valorEnLibros } from "./valor";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("valorEnLibros", () => {
  it("is null without cost or purchase date", () => {
    expect(valorEnLibros({ costo: null, fechaCompra: "2025-01-01", vidaUtilMeses: 36 })).toBeNull();
    expect(valorEnLibros({ costo: 1000, fechaCompra: null, vidaUtilMeses: 36 })).toBeNull();
  });

  it("depreciates in a straight line, rounded to hundreds", () => {
    // 365 days = 11.99 months of 36 -> 66.7 % left of 58,900 = 39,281.7 -> 39,300
    const v = valorEnLibros({ costo: 58900, fechaCompra: "2025-12-01", vidaUtilMeses: 36 }, dia("2026-12-01"));
    expect(v).toEqual({ valor: 39300, meses: 12, pctDelCosto: 67, depreciado: false });
  });

  it("uses 36 months when the useful life is missing or 0", () => {
    const base = { costo: 36000, fechaCompra: "2025-12-01" };
    const hoy = dia("2026-12-01");
    const con36 = valorEnLibros({ ...base, vidaUtilMeses: 36 }, hoy);
    expect(valorEnLibros({ ...base, vidaUtilMeses: null }, hoy)).toEqual(con36);
    expect(valorEnLibros({ ...base, vidaUtilMeses: 0 }, hoy)).toEqual(con36);
  });

  it("never goes below 0 and flags it as depreciated", () => {
    const v = valorEnLibros({ costo: 50000, fechaCompra: "2020-01-01", vidaUtilMeses: 36 }, dia("2026-12-01"));
    expect(v).toEqual({ valor: 0, meses: 83, pctDelCosto: 0, depreciado: true });
  });

  it("flags as depreciated under 15 % of the cost", () => {
    // 32 of 36 months -> 11 % left
    const v = valorEnLibros({ costo: 100000, fechaCompra: "2024-04-01", vidaUtilMeses: 36 }, dia("2026-12-01"));
    expect(v?.depreciado).toBe(true);
    expect(v?.pctDelCosto).toBeLessThan(15);
  });

  it("keeps the full cost for a future purchase date", () => {
    const v = valorEnLibros({ costo: 1234, fechaCompra: "2027-01-01", vidaUtilMeses: 36 }, dia("2026-12-01"));
    expect(v).toEqual({ valor: 1200, meses: 0, pctDelCosto: 97, depreciado: false });
  });

  it("handles a zero cost without dividing by zero", () => {
    const v = valorEnLibros({ costo: 0, fechaCompra: "2025-12-01", vidaUtilMeses: 36 }, dia("2026-12-01"));
    expect(v).toEqual({ valor: 0, meses: 12, pctDelCosto: 0, depreciado: false });
  });
});

describe("garantia", () => {
  it("is null without date or months", () => {
    expect(garantia(null, 12)).toBeNull();
    expect(garantia("2025-12-01", null)).toBeNull();
    expect(garantia("2025-12-01", 0)).toBeNull();
  });

  it("shows months left while far from the end", () => {
    // ends 2026-12-01; 183 days left of 12 months
    expect(garantia("2025-12-01", 12, dia("2026-06-01"))).toEqual({
      diasRestantes: 183,
      pct: 50,
      texto: "6 meses",
      tono: "ok",
    });
  });

  it("warns in days under 90 days", () => {
    expect(garantia("2025-12-01", 12, dia("2026-11-30"))).toEqual({
      diasRestantes: 1,
      pct: 0,
      texto: "1 día",
      tono: "warn",
    });
    expect(garantia("2025-12-01", 12, dia("2026-10-01"))?.texto).toBe("61 días");
  });

  it("is Vencida once past the end", () => {
    expect(garantia("2025-12-01", 12, dia("2027-01-01"))).toEqual({
      diasRestantes: -31,
      pct: 0,
      texto: "Vencida",
      tono: "bad",
    });
  });

  it("caps the percentage at 100", () => {
    expect(garantia("2026-12-01", 12, dia("2026-11-01"))?.pct).toBe(100);
  });

  it("adds calendar months, clamping to the last day of the month", () => {
    // Jan 31 + 1 month = Feb 28 (2026 is not a leap year)
    expect(garantia("2026-01-31", 1, dia("2026-02-27"))?.diasRestantes).toBe(1);
  });
});

describe("formatoRD", () => {
  it("groups thousands with commas and no decimals for whole amounts", () => {
    expect(formatoRD(58900)).toBe("RD$ 58,900");
    expect(formatoRD(0)).toBe("RD$ 0");
    expect(formatoRD(1234567)).toBe("RD$ 1,234,567");
  });

  it("shows 2 decimals when there are cents", () => {
    expect(formatoRD(1250.5)).toBe("RD$ 1,250.50");
  });
});
