import { describe, expect, it } from "vitest";
import {
  agruparAgenda,
  fechaCorta,
  frecuenciaTexto,
  horaCorta,
  pendientesVehiculo,
  pesos,
  resumenAgenda,
  vehiculosConAtencion,
  type RegistroAgenda,
} from "./agenda";

const HOY = "2026-11-29"; // domingo

const reg = (over: Partial<RegistroAgenda>): RegistroAgenda => ({
  id: "r",
  category: "aires_acondicionados",
  scheduledDate: HOY,
  scheduledTime: null,
  status: "programado",
  assetId: null,
  vehicleServiceType: null,
  mileageAtService: null,
  nextDueMileage: null,
  nextDueDate: null,
  cost: null,
  serviceDate: null,
  ...over,
});

describe("agruparAgenda", () => {
  it("splits open jobs into overdue, this week and the next weeks, in date order", () => {
    const lunes = "2026-11-30";
    const records = [
      reg({ id: "fum", scheduledDate: "2026-11-27", status: "vencido" }),
      reg({ id: "hoy", scheduledDate: HOY }),
      reg({ id: "dic3", scheduledDate: "2026-12-03" }),
      reg({ id: "dic1", scheduledDate: "2026-12-01" }),
      reg({ id: "lejos", scheduledDate: "2027-02-01" }),
      reg({ id: "hecho", scheduledDate: "2026-11-20", status: "completado" }),
      reg({ id: "cancelado", scheduledDate: "2026-12-02", status: "cancelado" }),
    ];
    // Sunday: the week ends today, so Monday onward is "next weeks".
    expect(agruparAgenda(records, HOY).map((g) => [g.clave, g.filas.map((r) => r.id)])).toEqual([
      ["vencidos", ["fum"]],
      ["semana", ["hoy"]],
      ["proximas", ["dic1", "dic3"]],
    ]);
    expect(agruparAgenda(records, lunes).map((g) => [g.clave, g.filas.map((r) => r.id)])).toEqual([
      ["vencidos", ["fum", "hoy"]],
      ["semana", ["dic1", "dic3"]],
    ]);
  });
});

describe("resumenAgenda", () => {
  it("counts and adds up what was spent this month", () => {
    const records = [
      reg({ status: "vencido", scheduledDate: "2026-11-27" }),
      reg({ scheduledDate: "2026-12-05" }),
      reg({ status: "completado", cost: 6800, serviceDate: "2026-11-28" }),
      reg({ status: "completado", cost: 1200.5, scheduledDate: "2026-11-02" }),
      reg({ status: "completado", cost: 999, serviceDate: "2026-10-30" }),
    ];
    expect(resumenAgenda(records, HOY)).toEqual({
      vencidos: 1,
      semana: 0,
      proximos30: 1,
      gastoMes: 8000.5,
      completadosMes: 2,
    });
  });
});

describe("text helpers", () => {
  it("formats frequency, dates, hours and money", () => {
    expect(frecuenciaTexto(null)).toBe("Una vez");
    expect(frecuenciaTexto({ interval: 1, unit: "meses", everyMileage: null })).toBe("Cada mes");
    expect(frecuenciaTexto({ interval: 3, unit: "meses", everyMileage: null })).toBe("Cada 3 meses");
    expect(frecuenciaTexto({ interval: 6, unit: "meses", everyMileage: 5000 }, "mi")).toBe("Cada 5,000 mi o 6 meses");
    expect(fechaCorta("2026-12-01")).toBe("Mar 1 dic");
    expect(horaCorta("09:00:00")).toBe("9:00 a. m.");
    expect(horaCorta("13:30")).toBe("1:30 p. m.");
    expect(pesos(48500)).toBe("RD$ 48,500");
  });
});

describe("pendientesVehiculo", () => {
  const hilux = { id: "hilux", currentMileage: 84350, odometerUnit: "km" as const };

  it("works out what's next from the last service, by mileage or by date, most urgent first", () => {
    const records = [
      reg({
        id: "aceite",
        assetId: "hilux",
        vehicleServiceType: "aceite",
        status: "completado",
        serviceDate: "2026-09-12",
        mileageAtService: 80000,
        nextDueMileage: 85000,
        nextDueDate: "2027-03-12",
      }),
      reg({
        id: "seguro",
        assetId: "hilux",
        vehicleServiceType: "seguro",
        status: "completado",
        serviceDate: "2026-03-15",
        nextDueDate: "2027-03-15",
      }),
      reg({ id: "otro-carro", assetId: "crv", vehicleServiceType: "aceite", status: "completado", nextDueMileage: 1 }),
    ];
    const pendientes = pendientesVehiculo(hilux, records, HOY);
    expect(pendientes.map((p) => [p.nombre, p.falta, p.alerta, p.avance])).toEqual([
      ["Cambio de aceite", "Faltan 650 km", true, 87],
      ["Seguro", "En 4 meses", false, 71],
    ]);
    expect(pendientes[0].detalle).toBe("Toca a los 85,000 km o el 12 mar 2027");
    expect(pendientes[1].detalle).toBe("Vence el 15 mar 2027");
  });

  it("uses the vehicle's own unit and flags what's past due", () => {
    const frontier = { id: "frontier", currentMileage: 61000, odometerUnit: "mi" as const };
    const [gomas] = pendientesVehiculo(
      frontier,
      [reg({ assetId: "frontier", vehicleServiceType: "gomas", status: "completado", mileageAtService: 20000, nextDueMileage: 60000 })],
      HOY,
    );
    expect(gomas.falta).toBe("Pasado por 1,000 mi");
    expect(gomas.alerta).toBe(true);
    expect(gomas.avance).toBe(100);
  });

  it("uses an open job when the check was never done here", () => {
    const [marbete] = pendientesVehiculo(
      hilux,
      [reg({ assetId: "hilux", vehicleServiceType: "marbete", scheduledDate: "2026-12-12" })],
      HOY,
    );
    expect(marbete.falta).toBe("En 13 días");
    expect(marbete.alerta).toBe(true);
  });
});

describe("vehiculosConAtencion", () => {
  it("lists only vehicles with something close, most urgent first", () => {
    const vehiculos = [
      { id: "a", currentMileage: 10000, odometerUnit: "km" as const },
      { id: "b", currentMileage: 50000, odometerUnit: "km" as const },
    ];
    const records = [
      reg({ assetId: "a", vehicleServiceType: "aceite", status: "completado", mileageAtService: 5000, nextDueMileage: 15000 }),
      reg({ assetId: "b", vehicleServiceType: "aceite", status: "completado", mileageAtService: 45000, nextDueMileage: 50200 }),
    ];
    expect(vehiculosConAtencion(vehiculos, records, HOY).map((v) => [v.vehiculo.id, v.pendiente.falta])).toEqual([
      ["b", "Faltan 200 km"],
    ]);
  });
});
