// Money and time of an asset: book value (for the drawer and, later, the
// Venta de Activos price), warranty left and the RD$ format. Pure, with `hoy`
// injectable so tests don't depend on the clock.

const DIA_MS = 86_400_000;
/** Average month length, so the book value moves a little every day instead of jumping monthly. */
const DIAS_POR_MES = 30.44;
/** When the category has no useful life, three years is what TI uses for most equipment. */
const VIDA_UTIL_DEFECTO = 36;
/** Under this share of the cost the asset is "depreciado": its price is set by the market, not the books. */
const UMBRAL_DEPRECIADO = 0.15;

/** `YYYY-MM-DD` as UTC midnight, so the result doesn't shift with the server's time zone. */
function fechaUTC(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export interface ValorEnLibros {
  /** Rounded to hundreds of pesos, never negative. */
  valor: number;
  /** Months of use, rounded. */
  meses: number;
  /** 0-100, rounded. */
  pctDelCosto: number;
  depreciado: boolean;
}

/** Straight-line depreciation; null when the cost or purchase date is unknown (e.g. imported without them). */
export function valorEnLibros(
  input: { costo: number | null; fechaCompra: string | null; vidaUtilMeses: number | null },
  hoy: Date = new Date(),
): ValorEnLibros | null {
  const { costo, fechaCompra } = input;
  if (costo === null || fechaCompra === null) return null;
  const meses = Math.max(0, (hoy.getTime() - fechaUTC(fechaCompra).getTime()) / DIA_MS / DIAS_POR_MES);
  const vida = input.vidaUtilMeses || VIDA_UTIL_DEFECTO;
  const valor = Math.max(0, Math.round((costo * (1 - meses / vida)) / 100) * 100);
  return {
    valor,
    meses: Math.round(meses),
    pctDelCosto: costo > 0 ? Math.round((valor / costo) * 100) : 0,
    depreciado: valor < UMBRAL_DEPRECIADO * costo,
  };
}

export type TonoGarantia = "ok" | "warn" | "bad";

export interface Garantia {
  /** Whole days to the end; negative once expired. */
  diasRestantes: number;
  /** Share of the warranty left, 0-100, for the bar. */
  pct: number;
  texto: string;
  tono: TonoGarantia;
}

/** Purchase date + N calendar months, clamped to the month's last day (Jan 31 + 1 = Feb 28, not Mar 3). */
function sumarMeses(fecha: Date, meses: number): Date {
  const y = fecha.getUTCFullYear();
  const m = fecha.getUTCMonth() + meses;
  const ultimoDia = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(fecha.getUTCDate(), ultimoDia)));
}

/** Warranty left; null when the asset has no purchase date or no warranty. */
export function garantia(fechaCompra: string | null, meses: number | null, hoy: Date = new Date()): Garantia | null {
  if (!fechaCompra || !meses) return null;
  const fin = sumarMeses(fechaUTC(fechaCompra), meses);
  const dias = Math.floor((fin.getTime() - hoy.getTime()) / DIA_MS);
  const pct = Math.min(100, Math.max(0, Math.round((dias / (meses * 30.4)) * 100)));
  if (dias < 0) return { diasRestantes: dias, pct, texto: "Vencida", tono: "bad" };
  // Under three months TI needs the exact count to act (renew, claim) before it runs out.
  if (dias < 90) return { diasRestantes: dias, pct, texto: dias === 1 ? "1 día" : `${dias} días`, tono: "warn" };
  return { diasRestantes: dias, pct, texto: `${Math.round(dias / 30)} meses`, tono: "ok" };
}

// en-US grouping on purpose: es-DO output differs between Node ICU builds and
// browsers, and the comma grouping is what people here read anyway.
const ENTERO = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "RD$ 58,900"; cents only when there are any ("RD$ 1,250.50"). */
export function formatoRD(n: number): string {
  return `RD$ ${(Number.isInteger(n) ? ENTERO : DECIMAL).format(n)}`;
}
