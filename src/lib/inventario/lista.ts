// The Activos and Personas tabs: search, filters, KPI cards and the people
// list. Pure: the page loads the rows and keeps the filters in state.
import type { Activo, Contacto, EstadoActivo } from "./tipos";

export const sinAcentos = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * IP phones belong to the seat, not the person: when someone leaves, TI keeps
 * the phone on the desk for whoever comes next, so they are counted apart.
 */
export function esTelefonoIp(a: Pick<Activo, "categoria">): boolean {
  return sinAcentos(a.categoria ?? "").trim() === "telefonos ip";
}

export type KpiClave = "asignados" | "disponibles" | "porRetirar" | "acusesPendientes";

export interface FiltrosActivos {
  q: string;
  /** "" = every company (same for ubicación and categoría). */
  empresaId: string;
  ubicacionId: string;
  categoriaId: string;
  estado: "" | EstadoActivo;
  /** The KPI card clicked, if any. */
  kpi: KpiClave | null;
}

export const FILTROS_ACTIVOS_INICIALES: FiltrosActivos = {
  q: "",
  empresaId: "",
  ubicacionId: "",
  categoriaId: "",
  estado: "",
  kpi: null,
};

/** Ids of the people who are no longer active, to spot equipment that must be collected. */
const idsInactivos = (contactos: Contacto[]) => new Set(contactos.filter((c) => !c.activo).map((c) => c.id));

const enManosDeInactivo = (a: Activo, inactivos: Set<string>) => a.contactoId !== null && inactivos.has(a.contactoId);

function cumpleKpi(a: Activo, kpi: KpiClave, inactivos: Set<string>): boolean {
  switch (kpi) {
    case "asignados":
      return a.estado === "asignado";
    case "disponibles":
      return a.estado === "disponible";
    case "porRetirar":
      return enManosDeInactivo(a, inactivos);
    case "acusesPendientes":
      return a.acuse === "pendiente";
  }
}

function textoBusqueda(a: Activo): string {
  const campos = [a.nombre, a.modelo, a.etiqueta, a.serie, a.mac, a.imei, a.imei2, a.persona, a.puesto];
  // MACs get typed with or without separators (and copied from labels both ways).
  const macPlana = a.mac?.replace(/[:\-.\s]/g, "") ?? null;
  return sinAcentos([...campos, macPlana].filter(Boolean).join(" "));
}

export function filtrarActivos(activos: Activo[], contactos: Contacto[], f: FiltrosActivos): Activo[] {
  const q = sinAcentos(f.q.trim());
  const inactivos = idsInactivos(contactos);
  return activos.filter(
    (a) =>
      (!f.empresaId || a.empresaId === f.empresaId) &&
      (!f.ubicacionId || a.ubicacionId === f.ubicacionId) &&
      (!f.categoriaId || a.categoriaId === f.categoriaId) &&
      (!f.estado || a.estado === f.estado) &&
      (!f.kpi || cumpleKpi(a, f.kpi, inactivos)) &&
      (!q || textoBusqueda(a).includes(q)),
  );
}

export interface KpisActivos {
  totales: number;
  /** RD$ of everything not archived: what the company still has on hand. */
  costoTotal: number;
  asignados: number;
  disponibles: number;
  porRetirar: number;
  acusesPendientes: number;
}

export function kpis(activos: Activo[], contactos: Contacto[]): KpisActivos {
  const inactivos = idsInactivos(contactos);
  const cuenta = (kpi: KpiClave) => activos.filter((a) => cumpleKpi(a, kpi, inactivos)).length;
  return {
    totales: activos.length,
    costoTotal: activos.reduce((s, a) => (a.estado === "archivado" ? s : s + (a.costo ?? 0)), 0),
    asignados: cuenta("asignados"),
    disponibles: cuenta("disponibles"),
    porRetirar: cuenta("porRetirar"),
    acusesPendientes: cuenta("acusesPendientes"),
  };
}

export interface FilaPersona {
  contacto: Contacto;
  equipos: Activo[];
  /** Some of their equipment was delivered with an act they haven't signed yet. */
  acusePendiente: boolean;
}

/**
 * Active people plus inactive ones still holding equipment (the rest of the
 * inactive contacts are irrelevant to TI). Those to collect from go first.
 */
export function filasPersonas(contactos: Contacto[], activos: Activo[]): FilaPersona[] {
  const porContacto = new Map<string, Activo[]>();
  for (const a of activos) {
    if (a.contactoId) porContacto.set(a.contactoId, [...(porContacto.get(a.contactoId) ?? []), a]);
  }
  const porRetirar = (r: FilaPersona) => !r.contacto.activo && r.equipos.length > 0;
  return contactos
    .map((contacto) => {
      const equipos = porContacto.get(contacto.id) ?? [];
      return { contacto, equipos, acusePendiente: equipos.some((a) => a.acuse === "pendiente") };
    })
    .filter((r) => r.contacto.activo || r.equipos.length > 0)
    .sort((a, b) => Number(porRetirar(b)) - Number(porRetirar(a)) || a.contacto.nombre.localeCompare(b.contacto.nombre, "es"));
}
