import { describe, expect, it } from "vitest";
import { nextOccurrenceDate, nextRecordFromCompleted } from "./recurrence";

describe("nextOccurrenceDate", () => {
  it("adds days, weeks and months", () => {
    expect(nextOccurrenceDate("2026-11-29", 10, "dias")).toBe("2026-12-09");
    expect(nextOccurrenceDate("2026-11-29", 2, "semanas")).toBe("2026-12-13");
    expect(nextOccurrenceDate("2026-11-15", 3, "meses")).toBe("2027-02-15");
    // Same behavior as before the refactor: Feb 29 doesn't exist in 2027, so it rolls to Mar 1.
    expect(nextOccurrenceDate("2026-11-29", 3, "meses")).toBe("2027-03-01");
  });
});

describe("nextRecordFromCompleted", () => {
  it("keeps the vehicle check, vendor and time, and moves the date by the plan's frequency", () => {
    const next = nextRecordFromCompleted(
      {
        category: "vehiculos",
        department_id: "dep",
        description: "Cambio de aceite de la Hilux",
        scheduled_date: "2026-11-15",
        scheduled_time: "09:00",
        asset_id: "hilux",
        vehicle_service_type: "aceite",
        vendor_id: "taller",
      },
      { id: "serie", frequency_interval: 3, frequency_unit: "meses" },
      "user",
    );
    expect(next).toEqual({
      series_id: "serie",
      category: "vehiculos",
      department_id: "dep",
      description: "Cambio de aceite de la Hilux",
      scheduled_date: "2027-02-15",
      scheduled_time: "09:00",
      asset_id: "hilux",
      vehicle_service_type: "aceite",
      vendor_id: "taller",
      created_by: "user",
    });
  });
});
