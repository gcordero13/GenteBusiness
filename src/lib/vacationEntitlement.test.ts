import { describe, expect, it } from "vitest";
import {
  diasLaborables,
  diasQueCorresponden,
  fechaRegreso,
  periodoVacaciones,
  saldoVacaciones,
} from "./vacationEntitlement";

describe("diasQueCorresponden", () => {
  it("is 0 before a year, 14 from 1 to 4 years, 18 from 5", () => {
    expect([0, 1, 2, 4, 5, 6, 20].map(diasQueCorresponden)).toEqual([0, 14, 14, 14, 18, 18, 18]);
  });
});

describe("periodoVacaciones", () => {
  it("runs from the last hire anniversary to the next one", () => {
    expect(periodoVacaciones("2022-09-15", "2026-11-29")).toEqual({
      aniosServicio: 4,
      desde: "2026-09-15",
      hasta: "2027-09-15",
      corresponden: 14,
      etiqueta: "2026-2027",
    });
    // Before this year's anniversary, still the previous period.
    expect(periodoVacaciones("2021-12-10", "2026-11-29")).toMatchObject({
      aniosServicio: 4,
      desde: "2025-12-10",
      hasta: "2026-12-10",
      corresponden: 14,
    });
  });

  it("gives 18 days once the 5th anniversary arrives, on that very day", () => {
    expect(periodoVacaciones("2021-11-29", "2026-11-29")).toMatchObject({ aniosServicio: 5, corresponden: 18 });
    expect(periodoVacaciones("2021-11-30", "2026-11-29")).toMatchObject({ aniosServicio: 4, corresponden: 14 });
  });

  it("has no days before the first anniversary", () => {
    expect(periodoVacaciones("2026-03-01", "2026-11-29")).toEqual({
      aniosServicio: 0,
      desde: null,
      hasta: "2027-03-01",
      corresponden: 0,
      etiqueta: null,
    });
  });
});

describe("saldoVacaciones", () => {
  it("subtracts approved and in-progress vacation days of this period only", () => {
    const saldo = saldoVacaciones("2022-09-15", "2026-11-29", [
      { tipo: "vacaciones", status: "aprobado", date_from: "2026-10-05", days_requested: 5 },
      { tipo: "vacaciones", status: "pendiente_rrhh", date_from: "2026-12-15", days_requested: 3 },
      { tipo: "vacaciones", status: "rechazado", date_from: "2026-11-02", days_requested: 4 },
      { tipo: "vacaciones", status: "aprobado", date_from: "2026-08-01", days_requested: 10 }, // previous period
      { tipo: "medico", status: "aprobado", date_from: "2026-10-20", days_requested: 1 },
    ]);
    expect(saldo).toMatchObject({ corresponden: 14, tomados: 5, enTramite: 3, disponibles: 6 });
  });

  it("never goes below zero", () => {
    expect(
      saldoVacaciones("2022-09-15", "2026-11-29", [
        { tipo: "vacaciones", status: "aprobado", date_from: "2026-10-05", days_requested: 20 },
      ]).disponibles,
    ).toBe(0);
  });
});

describe("diasLaborables / fechaRegreso", () => {
  it("counts Monday to Friday and comes back on the next working day", () => {
    expect(diasLaborables("2026-12-15", "2026-12-19")).toBe(4); // Tue-Sat
    expect(diasLaborables("2026-12-14", "2026-12-18")).toBe(5); // Mon-Fri
    expect(diasLaborables("2026-12-19", "2026-12-20")).toBe(0); // weekend
    expect(diasLaborables("2026-12-20", "2026-12-14")).toBe(0);
    expect(fechaRegreso("2026-12-18")).toBe("2026-12-21"); // Fri -> Mon
    expect(fechaRegreso("2026-12-16")).toBe("2026-12-17");
  });
});
