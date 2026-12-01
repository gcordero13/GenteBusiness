// Fixed recurring costs of lines, licenses and services (user, 2026-12-01):
// "tener el pago fijo de ese servicio contemplado". Everything is brought to
// RD$ per month so it can be added up and budgeted. Pure.

export type Moneda = "DOP" | "USD";
export type Frecuencia = "mensual" | "anual" | "unico";

export const MONEDAS: Record<Moneda, string> = { DOP: "RD$", USD: "US$" };
export const FRECUENCIAS: Record<Frecuencia, string> = { mensual: "Mensual", anual: "Anual", unico: "Pago único" };

/** An amount in RD$ (USD converted at the configured rate), rounded to the peso. */
export function aPesos(monto: number, moneda: Moneda, tasaUsd: number): number {
  return Math.round(moneda === "USD" ? monto * tasaUsd : monto);
}

/** What it costs per month: annual ÷ 12; a one-time payment isn't recurring (0). */
export function mensual(monto: number, frecuencia: Frecuencia): number {
  if (frecuencia === "anual") return monto / 12;
  if (frecuencia === "unico") return 0;
  return monto;
}

/** RD$ per month of an item with its own currency and frequency. */
export function mensualPesos(monto: number, moneda: Moneda, frecuencia: Frecuencia, tasaUsd: number): number {
  return Math.round(mensual(aPesos(monto, moneda, tasaUsd), frecuencia));
}

/**
 * What a license charges per period: per seat × seats bought, or one total.
 * Without a seat count a per-seat license is charged per assigned seat.
 */
export function costoLicencia(l: { costo: number; costoBase: "por_puesto" | "total"; puestos: number | null }, asignadas: number): number {
  if (l.costoBase === "total") return l.costo;
  return l.costo * (l.puestos ?? asignadas);
}

/** "RD$ 1,150 / mes", "US$ 12.50 / mes", "RD$ 1,200 / año", "RD$ 9,000 · pago único". */
export function textoCosto(monto: number, moneda: Moneda, frecuencia: Frecuencia): string {
  const n = monto.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(monto) ? 0 : 2, maximumFractionDigits: 2 });
  const base = `${MONEDAS[moneda]} ${n}`;
  return frecuencia === "mensual" ? `${base} / mes` : frecuencia === "anual" ? `${base} / año` : `${base} · pago único`;
}

/** Days until a renewal date (YYYY-MM-DD) from today (YYYY-MM-DD); negative when past. */
export function diasParaRenovar(renovacion: string | null, hoyIso: string): number | null {
  if (!renovacion) return null;
  return Math.round((Date.parse(`${renovacion}T00:00:00Z`) - Date.parse(`${hoyIso}T00:00:00Z`)) / 86_400_000);
}
