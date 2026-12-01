// Rules of "Venta de activos" (user, 2026-12-01). Pure, so they're tested
// and shared by the server actions and the screens.
// Requirements: docs/superpowers/specs/2026-12-01-venta-activos-requisitos.md

export type Condicion = "muy_bueno" | "bueno" | "con_detalles";

export const CONDICIONES: Record<Condicion, { label: string; tono: "ok" | "info" | "warn" }> = {
  muy_bueno: { label: "Muy bueno", tono: "ok" },
  bueno: { label: "Bueno", tono: "info" },
  con_detalles: { label: "Con detalles", tono: "warn" },
};

export const CUOTAS_MAX_LIMITE = 12;

const redondear100 = (n: number) => Math.round(n / 100) * 100;

/**
 * Suggested price: the book value, but never below `porcentajeMinimo` % of
 * the cost (a fully depreciated laptop still isn't free). Rounded to RD$100.
 * Null when the cost is unknown (TI types the price).
 */
export function precioSugerido(costo: number | null, valorLibros: number | null, porcentajeMinimo: number): number | null {
  if (costo == null || costo <= 0) return valorLibros && valorLibros > 0 ? redondear100(valorLibros) : null;
  const piso = redondear100((costo * porcentajeMinimo) / 100);
  return Math.max(redondear100(valorLibros ?? 0), piso) || null;
}

/** Suggested maximum installments by price (from the approved mockup). */
export function cuotasSugeridas(precio: number): number {
  if (precio < 2000) return 1;
  if (precio < 5000) return 3;
  return 6;
}

/** Payroll installments that add up to the price exactly (the last absorbs the rounding). */
export function montosCuotas(precio: number, cuotas: number): number[] {
  const total = Math.round(precio);
  const n = Math.max(1, Math.floor(cuotas));
  const cuota = Math.round(total / n);
  return Array.from({ length: n }, (_, i) => (i < n - 1 ? cuota : total - cuota * (n - 1)));
}

/** "hasta 6 cuotas de RD$ 1,017" / "en un solo descuento", for the catalog card. */
export function textoHastaCuotas(precio: number, cuotasMax: number, formato: (n: number) => string): string {
  if (cuotasMax <= 1) return "en un solo descuento";
  return `hasta ${cuotasMax} cuotas de ${formato(montosCuotas(precio, cuotasMax)[0])}`;
}

/** Requests above a lowered maximum come down to it; returns the ones that changed. */
export function ajustarCuotas<T extends { id: string; cuotas: number }>(solicitudes: T[], cuotasMax: number): { id: string; antes: number; ahora: number }[] {
  return solicitudes.filter((s) => s.cuotas > cuotasMax).map((s) => ({ id: s.id, antes: s.cuotas, ahora: cuotasMax }));
}

/**
 * Sales policies (seniority, one per person per year…) aren't enforced yet,
 * by the user's choice. They plug in here: return the reasons a person may
 * not ask for an item, and the server refuses the request when any applies.
 */
export interface ContextoPolitica {
  contactoId: string;
  /** contacts.hire_date */
  ingreso: string | null;
  /** Dates of this person's previous purchases (delivered sales). */
  comprasPrevias: string[];
}

export function motivosNoElegible(contexto: ContextoPolitica): string[] {
  void contexto;
  return [];
}

export const ESTADOS_VENTA: Record<"por_aprobar" | "aprobada" | "rechazada" | "entregada" | "en_descuento", { label: string; tono: "ok" | "info" | "warn" | "bad" | "grey" }> = {
  por_aprobar: { label: "Pendiente de aprobación", tono: "warn" },
  aprobada: { label: "Aprobada · preparando equipo", tono: "info" },
  rechazada: { label: "Rechazada", tono: "grey" },
  entregada: { label: "Entregada · descuento enviado a RRHH", tono: "info" },
  en_descuento: { label: "En descuento por nómina", tono: "ok" },
};

export const ESTADOS_SOLICITUD: Record<"activa" | "retirada" | "ganadora" | "no_adjudicada" | "rechazada", { label: string; tono: "ok" | "info" | "warn" | "bad" | "grey" }> = {
  activa: { label: "En espera", tono: "warn" },
  retirada: { label: "Retirada", tono: "grey" },
  ganadora: { label: "Ganador", tono: "ok" },
  no_adjudicada: { label: "No adjudicada", tono: "grey" },
  rechazada: { label: "Rechazada", tono: "grey" },
};

/** The conditions the employee accepts when asking to buy (requirements, verbatim). */
export const CONDICIONES_SOLICITUD =
  "El equipo se vende en el estado en que se encuentra, sin garantía. Autorizo el descuento por nómina si me lo adjudican.";
