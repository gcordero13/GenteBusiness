// What the next occurrence of a recurring maintenance plan looks like when
// one is completed. Kept pure (no Supabase) so it can be tested.

export type FrequencyUnit = "dias" | "semanas" | "meses";

export function nextOccurrenceDate(fromIso: string, interval: number, unit: FrequencyUnit): string {
  const [y, m, d] = fromIso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (unit === "dias") date.setUTCDate(date.getUTCDate() + interval);
  else if (unit === "semanas") date.setUTCDate(date.getUTCDate() + interval * 7);
  else date.setUTCMonth(date.getUTCMonth() + interval);
  return date.toISOString().slice(0, 10);
}

export interface PlanFrequency {
  frequency_interval: number;
  frequency_unit: FrequencyUnit;
  /** Also repeat every this many km/mi ("lo que llegue primero"); null = by time only. */
  every_mileage: number | null;
}

/**
 * When the job is due again after being done on `serviceDate`: by time,
 * from the plan's frequency, and - for a vehicle plan that also repeats by
 * mileage, when the odometer was read - at `mileage + every_mileage`.
 * Whichever comes first.
 */
export function nextDueAfterService(
  plan: PlanFrequency,
  serviceDate: string,
  mileage: number | null,
): { nextDueDate: string; nextDueMileage: number | null } {
  return {
    nextDueDate: nextOccurrenceDate(serviceDate, plan.frequency_interval, plan.frequency_unit),
    nextDueMileage: plan.every_mileage && mileage != null ? mileage + plan.every_mileage : null,
  };
}

export interface CompletedRecord {
  category: string;
  department_id: string | null;
  area_id?: string | null;
  description: string;
  scheduled_date: string;
  scheduled_time: string | null;
  asset_id: string | null;
  vehicle_service_type: string | null;
  vendor_id: string | null;
}

/**
 * The row to insert for the plan's next occurrence. It keeps what describes
 * the job (type of vehicle check, usual vendor, time of day), but not what
 * belongs to one visit (cost, notes). It's counted from the day the work
 * was actually done (`serviceDate`), so a job done late doesn't come back
 * early; and it carries the mileage it's due at, when the plan has one.
 */
export function nextRecordFromCompleted(
  record: CompletedRecord,
  series: { id: string } & PlanFrequency,
  createdBy: string,
  serviceDate: string = record.scheduled_date,
  mileage: number | null = null,
) {
  const { nextDueDate, nextDueMileage } = nextDueAfterService(series, serviceDate, mileage);
  return {
    series_id: series.id,
    category: record.category,
    department_id: record.department_id,
    area_id: record.area_id ?? null,
    description: record.description,
    scheduled_date: nextDueDate,
    scheduled_time: record.scheduled_time,
    asset_id: record.asset_id,
    vehicle_service_type: record.vehicle_service_type,
    vendor_id: record.vendor_id,
    next_due_mileage: nextDueMileage,
    created_by: createdBy,
  };
}
