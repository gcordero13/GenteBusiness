// IT services (dominio, hosting, internet, nube…) with their fixed cost
// (user, 2026-12-01): only what they cost is kept, not payments. Shapes,
// labels and the Servicios tab's KPIs; pure, with `hoy` passed in.

import { diasParaRenovar, mensualPesos, type Frecuencia, type Moneda } from "./costos";

export type TipoServicio = "dominio" | "hosting" | "correo" | "internet" | "nube" | "soporte" | "telefonia" | "seguridad" | "otro";

export const TIPOS_SERVICIO: Record<TipoServicio, string> = {
  dominio: "Dominio",
  hosting: "Hosting",
  correo: "Correo",
  internet: "Internet",
  nube: "Nube",
  soporte: "Soporte",
  telefonia: "Telefonía",
  seguridad: "Seguridad",
  otro: "Otro",
};

/** Renewals this close (or already past) are flagged in the tab, the bell and the daily email. */
export const DIAS_AVISO_RENOVACION = 15;

export interface Servicio {
  id: string;
  nombre: string;
  tipo: TipoServicio;
  proveedor: string | null;
  empresaId: string | null;
  departamentoId: string | null;
  responsableId: string | null;
  costo: number;
  moneda: Moneda;
  frecuencia: Frecuencia;
  /** YYYY-MM-DD */
  renovacion: string | null;
  renovacionAutomatica: boolean;
  /** Account, contract or domain name. */
  referencia: string | null;
  notas: string | null;
  activo: boolean;
}

export interface Departamento {
  id: string;
  nombre: string;
  empresaId: string | null;
}

export interface AjustesCostos {
  /** RD$ per US$ */
  tasaUsd: number;
  /** Next year's adjustment, in % (5 = +5 %). */
  ajustePct: number;
}

/** Used until the costs migration runs (same defaults as the table). */
export const AJUSTES_DEFECTO: AjustesCostos = { tasaUsd: 63.5, ajustePct: 5 };

/** Within the warning window or already past: TI should look at it. */
export function porRenovar(renovacion: string | null, hoyIso: string): boolean {
  const dias = diasParaRenovar(renovacion, hoyIso);
  return dias !== null && dias <= DIAS_AVISO_RENOVACION;
}

export interface KpisServicios {
  activos: number;
  /** RD$ per month of the active services. */
  mensual: number;
  /** The recurring cost over a year (monthly × 12); one-time payments aren't recurring. */
  anual: number;
  porRenovar: number;
}

export function kpisServicios(servicios: Servicio[], tasaUsd: number, hoyIso: string): KpisServicios {
  const activos = servicios.filter((s) => s.activo);
  const mensual = Math.round(activos.reduce((t, s) => t + mensualPesos(s.costo, s.moneda, s.frecuencia, tasaUsd), 0));
  return {
    activos: activos.length,
    mensual,
    anual: mensual * 12,
    porRenovar: activos.filter((s) => porRenovar(s.renovacion, hoyIso)).length,
  };
}
