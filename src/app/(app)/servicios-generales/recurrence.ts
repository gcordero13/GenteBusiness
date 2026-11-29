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

export interface CompletedRecord {
  category: string;
  department_id: string | null;
  description: string;
  scheduled_date: string;
  scheduled_time: string | null;
  asset_id: string | null;
  vehicle_service_type: string | null;
  vendor_id: string | null;
}

/**
 * The row to insert for the plan's next occurrence. It keeps what describes
 * the job (type of vehicle check, usual vendor, time of day) - before, the
 * next oil change came out as a generic maintenance - but not what belongs
 * to one visit (mileage, cost, the next due mileage/date).
 */
export function nextRecordFromCompleted(
  record: CompletedRecord,
  series: { id: string; frequency_interval: number; frequency_unit: FrequencyUnit },
  createdBy: string,
) {
  return {
    series_id: series.id,
    category: record.category,
    department_id: record.department_id,
    description: record.description,
    scheduled_date: nextOccurrenceDate(record.scheduled_date, series.frequency_interval, series.frequency_unit),
    scheduled_time: record.scheduled_time,
    asset_id: record.asset_id,
    vehicle_service_type: record.vehicle_service_type,
    vendor_id: record.vendor_id,
    created_by: createdBy,
  };
}
