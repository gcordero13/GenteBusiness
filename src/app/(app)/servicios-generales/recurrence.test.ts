import { describe, expect, it } from "vitest";
import { nextDueAfterService, nextOccurrenceDate, nextRecordFromCompleted } from "./recurrence";

describe("nextOccurrenceDate", () => {
  it("adds days, weeks and months", () => {
    expect(nextOccurrenceDate("2026-11-29", 10, "dias")).toBe("2026-12-09");
    expect(nextOccurrenceDate("2026-11-29", 2, "semanas")).toBe("2026-12-13");
    expect(nextOccurrenceDate("2026-11-15", 3, "meses")).toBe("2027-02-15");
    // Feb 29 doesn't exist in 2027, so it rolls to Mar 1 (same as before).
    expect(nextOccurrenceDate("2026-11-29", 3, "meses")).toBe("2027-03-01");
  });
});

describe("nextDueAfterService", () => {
  it("is due by time, and by mileage when the plan has it and the odometer was read", () => {
    const plan = { frequency_interval: 6, frequency_unit: "meses" as const, every_mileage: 5000 };
    expect(nextDueAfterService(plan, "2026-11-29", 84410)).toEqual({ nextDueDate: "2027-05-29", nextDueMileage: 89410 });
    expect(nextDueAfterService(plan, "2026-11-29", null)).toEqual({ nextDueDate: "2027-05-29", nextDueMileage: null });
    expect(nextDueAfterService({ ...plan, every_mileage: null }, "2026-11-29", 84410).nextDueMileage).toBeNull();
  });
});

describe("nextRecordFromCompleted", () => {
  const record = {
    category: "vehiculos",
    department_id: "dep",
    area_id: "almacen",
    description: "Cambio de aceite de la Hilux",
    scheduled_date: "2026-11-15",
    scheduled_time: "09:00",
    asset_id: "hilux",
    vehicle_service_type: "aceite",
    vendor_id: "taller",
  };

  it("keeps the vehicle check, vendor and time, counting from the day it was done", () => {
    const next = nextRecordFromCompleted(
      record,
      { id: "serie", frequency_interval: 6, frequency_unit: "meses", every_mileage: 5000 },
      "user",
      "2026-11-29",
      84410,
    );
    expect(next).toEqual({
      series_id: "serie",
      category: "vehiculos",
      department_id: "dep",
      area_id: "almacen",
      description: "Cambio de aceite de la Hilux",
      scheduled_date: "2027-05-29",
      scheduled_time: "09:00",
      asset_id: "hilux",
      vehicle_service_type: "aceite",
      vendor_id: "taller",
      next_due_mileage: 89410,
      created_by: "user",
    });
  });

  it("falls back to the scheduled date when no service date is given", () => {
    const next = nextRecordFromCompleted(
      { ...record, category: "aires_acondicionados", vehicle_service_type: null },
      { id: "serie", frequency_interval: 3, frequency_unit: "meses", every_mileage: null },
      "user",
    );
    expect(next.scheduled_date).toBe("2027-02-15");
    expect(next.next_due_mileage).toBeNull();
  });
});
