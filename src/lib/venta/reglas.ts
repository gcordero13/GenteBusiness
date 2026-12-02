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

/** The same conditions, worded for what is being sold (a free article isn't "equipo"). */
export function condicionesSolicitud(origen: "inventario" | "articulo"): string {
  return origen === "articulo" ? CONDICIONES_SOLICITUD.replace("El equipo", "El artículo") : CONDICIONES_SOLICITUD;
}

// ── Fase B: preparation and the sale's acuse ─────────────────────────────

/** Where a publication comes from: an IT inventory asset, or a free article (Fase C). */
export type OrigenVenta = "inventario" | "articulo";

export type PasoPreparacion = "borrado" | "dominio" | "cuentas" | "sim" | "etiqueta" | "revisado";

export interface DefPaso {
  clave: PasoPreparacion;
  label: string;
  requiereCertificado: boolean;
}

/** Mandatory before delivering IT equipment (requirements, verbatim); the erasure needs its certificate attached. */
export const PASOS_PREPARACION: DefPaso[] = [
  { clave: "borrado", label: "Borrado seguro de datos (certificado generado)", requiereCertificado: true },
  { clave: "dominio", label: "Retirar del dominio, Intune y antivirus", requiereCertificado: false },
  { clave: "cuentas", label: "Quitar cuentas y licencias asignadas", requiereCertificado: false },
  { clave: "sim", label: "Retirar SIM y accesorios no incluidos", requiereCertificado: false },
  { clave: "etiqueta", label: "Remover etiqueta de activo GSB", requiereCertificado: false },
];

/**
 * A free article (a desk, a vehicle…) has no data, domain, accounts or asset
 * tag to remove: one confirmation that it was checked is enough (Fase C,
 * user 2026-12-01).
 */
export const PASOS_ARTICULO: DefPaso[] = [{ clave: "revisado", label: "Artículo revisado y listo para entregar", requiereCertificado: false }];

export function pasosPara(origen: OrigenVenta): DefPaso[] {
  return origen === "articulo" ? PASOS_ARTICULO : PASOS_PREPARACION;
}

export function preparacionCompleta(checklist: Partial<Record<PasoPreparacion, unknown>>, origen: OrigenVenta): boolean {
  return pasosPara(origen).every((p) => !!checklist[p.clave]);
}

// ── Fase C: free articles and their publishers ───────────────────────────

/** At most this many photos per publication (a gallery, not an album). */
export const MAX_FOTOS = 8;
/** Per photo, after the browser compressed it; also the bucket's limit. */
export const MAX_FOTO_BYTES = 2 * 1024 * 1024;
export const TIPOS_FOTO = ["image/jpeg", "image/png", "image/webp"];
export const TITULO_MAX = 120;
export const CATEGORIA_MAX = 60;
export const UBICACION_MAX = 160;
/** An article needs room to describe itself (size, defects, what is included). */
export const DESCRIPCION_MAX = 1000;
/** A typo guard (an extra zero or two), shared by the server and the bulk import's preview. */
export const PRECIO_MAX = 100_000_000;

/**
 * Who may manage a publication (and the sale that comes from it): TI
 * (gestionar) manages everything; a publisher ("Agregar") only what they
 * published themselves. Approving stays with the superuser either way.
 */
export function puedeGestionar(permisos: { gestionar: boolean; publicar: boolean }, publicadoPor: string | null | undefined, userId: string | null | undefined): boolean {
  if (permisos.gestionar) return true;
  return permisos.publicar && !!publicadoPor && !!userId && publicadoPor === userId;
}

/**
 * Conditions printed on the acuse (from the approved mockup). A free article
 * holds no company data, so the secure-erasure clause only applies to IT
 * equipment, and the wording follows what was sold.
 */
export function condicionesVenta(input: { empresa: string; precio: number; cuotas: number; formato: (n: number) => string; origen?: OrigenVenta }): string[] {
  const montos = montosCuotas(input.precio, input.cuotas);
  const cuota =
    montos.length > 1 && montos[montos.length - 1] !== montos[0]
      ? `${input.formato(montos[0])} (la última de ${input.formato(montos[montos.length - 1])})`
      : input.formato(montos[0]);
  const articulo = input.origen === "articulo";
  const cosa = articulo ? "artículo" : "equipo";
  return [
    `El ${cosa} se vende en el estado en que se encuentra, sin garantía ni soporte técnico posterior por parte de ${input.empresa}.`,
    ...(articulo ? [] : ["El Departamento de Tecnología certifica el borrado seguro de la información de la empresa antes de la entrega."]),
    `Autorizo el descuento por nómina de ${input.formato(input.precio)} en ${input.cuotas} ${input.cuotas === 1 ? "cuota" : "cuotas"} de ${cuota}, conforme a la legislación laboral vigente.`,
    "Si mi relación laboral termina antes de completar el pago, el saldo pendiente se descontará de mis prestaciones en la medida que la ley lo permita.",
    `La propiedad del ${cosa} se transfiere al aplicarse el primer descuento. Desde ese momento soy responsable de su uso y disposición final.`,
  ];
}
