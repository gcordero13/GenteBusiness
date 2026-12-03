// Shapes and pure texts of the inventory's alerts panel, shared by the server
// action and the screen. No server or React imports so both sides can use it.
import type { Pestana } from "../InventarioWorkspace";

export type TipoAlerta = "retirar" | "acuse" | "licencia" | "renovacion" | "cobro" | "tarea" | "stock" | "toner" | "impresora" | "sin_existencia";

/** Where clicking the alert takes TI: a tab of this page or another page. */
export type DestinoAlerta = { tipo: "tab"; tab: Pestana } | { tipo: "url"; href: string };

export interface Alerta {
  /** Unique across sources (used as the React key). */
  id: string;
  tipo: TipoAlerta;
  titulo: string;
  detalle: string;
  destino: DestinoAlerta;
  /** Red dot: something is out of control (equipment or money leaking), not just a to-do. */
  urgente: boolean;
  /**
   * Low toner not in an open quote yet: the supply's key (activo:indice), so
   * it can be checked in the panel and sent to quote.
   */
  cotizar?: string;
  /** A short call to action shown as a pill on the right (e.g. "Registrar entrada"). */
  accion?: string;
}

const plural = (n: number, uno: string, varios: string) => (n === 1 ? `1 ${uno}` : `${n} ${varios}`);

/** "Usuario inactivo hace 4 días · 2 equipos pendientes" */
export function detalleRetiro(dias: number | null, equipos: number): string {
  const desde = dias === null ? "Usuario inactivo" : dias <= 0 ? "Usuario inactivo desde hoy" : `Usuario inactivo hace ${plural(dias, "día", "días")}`;
  return `${desde} · ${plural(equipos, "equipo pendiente", "equipos pendientes")}`;
}

/** "1 equipo entregado sin firmar" / "3 equipos entregados sin firmar" */
export const detalleAcuse = (n: number) => `${plural(n, "equipo entregado", "equipos entregados")} sin firmar`;

/** "vence en 5 días", "vence hoy", "vencida hace 3 días" */
export function textoVence(dias: number): string {
  if (dias === 0) return "vence hoy";
  if (dias > 0) return `vence en ${plural(dias, "día", "días")}`;
  return `vencida hace ${plural(-dias, "día", "días")}`;
}

/** Whole days between two YYYY-MM-DD dates (b - a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
