// Incidents (daño / robo / pérdida) and the payroll charge they propose to
// Recursos Humanos (Fase 3, user 2026-12-01, from the approved mockup). Pure.

import type { BaseCobro, EstadoIncidente, TipoIncidente } from "./tipos";
import type { Tono } from "./estados";

export const TIPOS_INCIDENTE: Record<TipoIncidente, { label: string; evidencia: string; estadoActivo: "danado" | "robado" }> = {
  dano: { label: "Daño", evidencia: "Fotos del daño y diagnóstico o cotización de reparación", estadoActivo: "danado" },
  robo: { label: "Robo", evidencia: "Denuncia policial (requerida) y fotos", estadoActivo: "robado" },
  perdida: { label: "Pérdida", evidencia: "Declaración del colaborador", estadoActivo: "robado" },
};

export const ESTADOS_INCIDENTE: Record<EstadoIncidente, { label: string; tono: Tono }> = {
  borrador: { label: "Borrador", tono: "grey" },
  rrhh: { label: "Enviado a RRHH", tono: "warn" },
  aprobado: { label: "Aprobado · en descuento", tono: "info" },
  rechazado: { label: "Rechazado por RRHH", tono: "grey" },
  cobrado: { label: "Cobrado", tono: "ok" },
};

export const JUSTIFICACIONES = [
  "Valor de mercado de un equipo similar usado",
  "Costo de reparación cotizado",
  "Costo de reposición",
  "Otro (explicar en la descripción)",
] as const;

export const PORCENTAJES = [100, 50, 0] as const;
export const CUOTAS = [1, 2, 3, 6] as const;

/** Below 15 % of its cost the book value is meaningless: TI must estimate. */
export const UMBRAL_DEPRECIADO = 0.15;

export interface CobroInput {
  base: BaseCobro;
  valorLibros: number;
  montoEstimado: number | null;
  porcentaje: number;
  cuotas: number;
}

export interface Cobro {
  /** The amount the charge is based on (book value or TI's estimate). */
  monto: number;
  total: number;
  /** Payroll installments; they add up to the total exactly (the last one absorbs the rounding). */
  montosCuotas: number[];
}

export function calcularCobro(input: CobroInput): Cobro {
  const monto = input.base === "libros" ? Math.max(0, input.valorLibros) : Math.max(0, input.montoEstimado ?? 0);
  const total = Math.round((monto * input.porcentaje) / 100);
  const n = Math.max(1, input.cuotas);
  if (total === 0) return { monto, total, montosCuotas: [] };
  const cuota = Math.round(total / n);
  const montosCuotas = Array.from({ length: n }, (_, i) => (i < n - 1 ? cuota : total - cuota * (n - 1)));
  return { monto, total, montosCuotas };
}

/** "Un descuento por nómina", "3 cuotas de RD$ 1,433 por nómina (la última de RD$ 1,434)". */
export function textoFormaCobro(cobro: Cobro, formato: (n: number) => string): string {
  if (cobro.total === 0) return "Sin cobro: solo el reporte";
  const [primera] = cobro.montosCuotas;
  const ultima = cobro.montosCuotas[cobro.montosCuotas.length - 1];
  if (cobro.montosCuotas.length === 1) return "Un descuento por nómina";
  const base = `${cobro.montosCuotas.length} cuotas de ${formato(primera)} por nómina`;
  return ultima === primera ? base : `${base} (la última de ${formato(ultima)})`;
}

export function estaDepreciado(valorLibros: number, costo: number | null): boolean {
  return costo != null && costo > 0 && valorLibros < UMBRAL_DEPRECIADO * costo;
}

export interface BorradorIncidente {
  tipo: TipoIncidente;
  fechaIncidente: string;
  descripcion: string;
  tieneResponsable: boolean;
  base: BaseCobro;
  valorLibros: number;
  costo: number | null;
  montoEstimado: number | null;
  justificacion: string | null;
  porcentaje: number;
  cuotas: number;
  evidencias: number;
  tieneDenuncia: boolean;
}

/**
 * Why it can't be sent to Recursos Humanos yet (null = it can). A draft only
 * needs a type and a date; sending needs everything HR will judge.
 */
export function faltaParaEnviar(b: BorradorIncidente, hoyIso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.fechaIncidente)) return "Indica la fecha del incidente";
  if (b.fechaIncidente > hoyIso) return "La fecha del incidente no puede ser futura";
  if (!b.descripcion.trim()) return "Describe qué pasó";
  if (!b.tieneResponsable && b.porcentaje > 0) return "El equipo no tiene responsable asignado";
  if (b.tipo === "robo" && !b.tieneDenuncia) return "Adjunta la denuncia policial";
  if (!(PORCENTAJES as readonly number[]).includes(b.porcentaje)) return "Elige el porcentaje a cargo";
  if (!(CUOTAS as readonly number[]).includes(b.cuotas)) return "Elige las cuotas";
  if (b.base === "estimado" || estaDepreciado(b.valorLibros, b.costo)) {
    if (b.base !== "estimado") return "El equipo ya está depreciado: indica el monto estimado";
    if (!b.montoEstimado || b.montoEstimado <= 0) return "Indica el monto estimado";
    if (!b.justificacion) return "Indica de dónde sale el monto estimado";
  }
  return null;
}
