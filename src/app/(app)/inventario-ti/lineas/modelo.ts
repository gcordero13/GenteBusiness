// Shapes and pure rules of the Líneas (SIM) tab, shared by the server actions
// and the screen. No server or React imports so both sides can use it.
import { aPesos, type Moneda } from "@/lib/inventario/costos";
import { sinAcentos } from "@/lib/inventario/lista";
import type { Tono } from "@/lib/inventario/estados";
import type { Activo } from "@/lib/inventario/tipos";

export type EstadoLinea = "activa" | "disponible" | "suspendida" | "cancelada";

export const ESTADOS_LINEA: Record<EstadoLinea, { label: string; tono: Tono }> = {
  activa: { label: "Activa", tono: "ok" },
  disponible: { label: "Disponible", tono: "info" },
  suspendida: { label: "Suspendida", tono: "warn" },
  cancelada: { label: "Cancelada", tono: "grey" },
};

export interface PlanLinea {
  id: string;
  operador: string;
  nombre: string;
  datosGb: number | null;
  /** null = unknown, -1 = unlimited, 0 = data only (no voice) */
  minutos: number | null;
  /** Fixed monthly price: the line's cost. */
  precio: number;
  moneda: Moneda;
  /** Still offered (inactive plans stay on the lines that have them). */
  activo: boolean;
  /** Lines using it, cancelled ones left out. */
  lineas: number;
}

export interface Linea {
  id: string;
  numero: string;
  iccid: string | null;
  operador: string;
  planId: string | null;
  plan: PlanLinea | null;
  estado: EstadoLinea;
  contactoId: string | null;
  /** The holder's name when it's a person. */
  persona: string | null;
  /** Held by a seat instead of a person. */
  puesto: string | null;
  empresaId: string | null;
  /** The phone / tablet / GPS it's in. */
  activo: { id: string; nombre: string; etiqueta: string; imei: string | null } | null;
  notas: string | null;
  actualizadaAt: string;
}

export interface EventoLinea {
  id: string;
  tipo: string;
  detalle: string | null;
  quien: string | null;
  fecha: string;
}

/** "809-555-1234" for Dominican numbers (a leading 1 is dropped); other lengths as plain digits; null when it isn't a number. */
export function normalizarNumero(texto: string): string | null {
  let d = texto.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d.length >= 7 && d.length <= 15 ? d : null;
}

/** The SIM's ICCID as printed digits (18 to 22), or null when it isn't one. */
export function normalizarIccid(texto: string): string | null {
  const d = texto.replace(/[\s-]/g, "");
  return /^\d{18,22}$/.test(d) ? d : null;
}

export const nombrePlan = (p: { operador: string; nombre: string }) => `${p.operador} · ${p.nombre}`;

const NUM = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** "10 GB · 300 min", "Minutos ilimitados", "Sin voz"… */
export function textoDatos(p: Pick<PlanLinea, "datosGb" | "minutos"> | null): string {
  if (!p) return "—";
  const voz = p.minutos == null ? null : p.minutos === -1 ? "Minutos ilimitados" : p.minutos === 0 ? "Sin voz" : `${NUM.format(p.minutos)} min`;
  return [p.datosGb != null && `${NUM.format(p.datosGb)} GB`, voz].filter(Boolean).join(" · ") || "—";
}

export const formatoGb = (gb: number) => `${NUM.format(gb)} GB`;

export interface ResumenLineas {
  activas: number;
  disponibles: number;
  /** RD$ per month of the active lines' plans (USD converted). */
  costoMensual: number;
  /** GB per month contracted on the active lines. */
  datosGb: number;
  /** Distinct devices with a (not cancelled) line installed. */
  equipos: number;
}

/** The KPI cards: the fixed monthly cost of a line is its plan's price. */
export function resumenLineas(lineas: Linea[], tasaUsd: number): ResumenLineas {
  const r: ResumenLineas = { activas: 0, disponibles: 0, costoMensual: 0, datosGb: 0, equipos: 0 };
  const equipos = new Set<string>();
  for (const l of lineas) {
    if (l.estado === "disponible") r.disponibles++;
    if (l.estado !== "cancelada" && l.activo) equipos.add(l.activo.id);
    if (l.estado !== "activa") continue;
    r.activas++;
    if (l.plan) {
      r.costoMensual += aPesos(l.plan.precio, l.plan.moneda, tasaUsd);
      r.datosGb += l.plan.datosGb ?? 0;
    }
  }
  r.equipos = equipos.size;
  return r;
}

export interface FiltrosLineas {
  q: string;
  estado: "" | EstadoLinea;
  operador: string;
  planId: string;
}

export const FILTROS_LINEAS_INICIALES: FiltrosLineas = { q: "", estado: "", operador: "", planId: "" };

/** Search by number (with or without dashes), ICCID, holder, seat or the device it's in. */
export function filtrarLineas(lineas: Linea[], f: FiltrosLineas): Linea[] {
  const q = sinAcentos(f.q.trim());
  const qDigitos = f.q.replace(/\D/g, "");
  return lineas.filter((l) => {
    if (f.estado && l.estado !== f.estado) return false;
    if (f.operador && l.operador !== f.operador) return false;
    if (f.planId && l.planId !== f.planId) return false;
    if (!q) return true;
    if (qDigitos.length >= 3 && (l.numero.replace(/\D/g, "").includes(qDigitos) || (l.iccid ?? "").includes(qDigitos))) return true;
    const texto = [l.numero, l.iccid, l.persona, l.puesto, l.operador, l.plan?.nombre, l.activo?.nombre, l.activo?.etiqueta, l.activo?.imei].filter(Boolean).join(" ");
    return sinAcentos(texto).includes(q);
  });
}

/** Phones, tablets and GPS units are where SIMs go, so they're offered first. */
export const esEquipoMovil = (a: Pick<Activo, "icono">) => a.icono === "celular" || a.icono === "tablet" || a.icono === "gps";
