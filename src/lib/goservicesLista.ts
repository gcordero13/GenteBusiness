// Pure rules behind the GoServices ticket list (layout approved by the user,
// 2026-11-29): one row of status chips that both counts and filters, the
// type / "Sin asignar" / search filters, and how long a ticket has been open.

export const TODAS = "todas";

export type TipoFiltro = "todos" | "mantenimiento" | "mensajeria";

export interface FiltroSolicitudes {
  /** A status key, or TODAS. */
  estado: string;
  tipo: TipoFiltro;
  texto: string;
  sinAsignar: boolean;
}

export const FILTRO_INICIAL: FiltroSolicitudes = { estado: TODAS, tipo: "todos", texto: "", sinAsignar: false };

export interface SolicitudFiltrable {
  requestNumber: number;
  requesterName: string;
  departmentName: string | null;
  detalle: string;
  typeLabel: string;
  status: string;
  requestType: string;
  assignedAppUserId: string | null;
  assignedName: string | null;
}

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function coincideTexto(r: SolicitudFiltrable, texto: string): boolean {
  const buscado = texto.trim().replace(/^#/, "");
  if (!buscado) return true;
  if (/^\d+$/.test(buscado)) return String(r.requestNumber).includes(buscado);
  const palabras = normalizar(buscado).split(/\s+/);
  const dondeBuscar = normalizar(
    [r.requesterName, r.departmentName ?? "", r.detalle, r.typeLabel, r.assignedName ?? ""].join(" "),
  );
  return palabras.every((p) => dondeBuscar.includes(p));
}

/**
 * The tickets that pass every filter, except the ones named in `ignorar`
 * (the chips count against everything but their own dimension, and the
 * Tablero view ignores the status, since its columns already are statuses).
 */
export function filtrarSolicitudes<T extends SolicitudFiltrable>(
  rows: T[],
  filtro: FiltroSolicitudes,
  ignorar: ("estado" | "sinAsignar")[] = [],
): T[] {
  return rows.filter(
    (r) =>
      (ignorar.includes("estado") || filtro.estado === TODAS || r.status === filtro.estado) &&
      (filtro.tipo === "todos" || r.requestType === filtro.tipo) &&
      (ignorar.includes("sinAsignar") || !filtro.sinAsignar || r.assignedAppUserId === null) &&
      coincideTexto(r, filtro.texto),
  );
}

/** How many tickets each chip stands for: every status plus TODAS. */
export function contarPorEstado(rows: { status: string }[], estados: string[]): Record<string, number> {
  const conteo: Record<string, number> = { [TODAS]: rows.length };
  for (const e of estados) conteo[e] = 0;
  for (const r of rows) if (r.status in conteo && r.status !== TODAS) conteo[r.status]++;
  return conteo;
}

const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

/** "hace 25 min", "hace 3 h", "ayer", "hace 4 d", "hace 2 meses". */
export function edadTicket(createdAtIso: string, ahora: number): string {
  const ms = Math.max(0, ahora - new Date(createdAtIso).getTime());
  if (ms < MINUTO) return "ahora";
  if (ms < HORA) return `hace ${Math.floor(ms / MINUTO)} min`;
  if (ms < DIA) return `hace ${Math.floor(ms / HORA)} h`;
  const dias = Math.floor(ms / DIA);
  if (dias === 1) return "ayer";
  if (dias < 30) return `hace ${dias} d`;
  const meses = Math.floor(dias / 30);
  if (meses < 12) return `hace ${meses} ${meses === 1 ? "mes" : "meses"}`;
  const anios = Math.floor(dias / 365);
  return `hace ${anios} ${anios === 1 ? "año" : "años"}`;
}

/** A ticket still in "Recibido" after a full day: shown in orange so nobody forgets it. */
export function esperaDemasiado(r: { status: string; createdAtIso: string }, ahora: number): boolean {
  return r.status === "recibido" && ahora - new Date(r.createdAtIso).getTime() > DIA;
}

/** "Laura Santos" → "LS"; "Laura" → "LA". */
export function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

/** "Sáb 29 nov, 9:12 a. m." in Dominican time. */
export function fechaHoraTicket(createdAtIso: string): string {
  const fecha = new Date(createdAtIso);
  const zona = "America/Santo_Domingo";
  const dia = new Intl.DateTimeFormat("es-DO", { timeZone: zona, weekday: "short", day: "numeric", month: "short" })
    .format(fecha)
    .replace(/\./g, "")
    .replace(",", "");
  const hora = new Intl.DateTimeFormat("es-DO", { timeZone: zona, hour: "numeric", minute: "2-digit", hour12: true })
    .format(fecha)
    .replace(/\s+/g, " ");
  return `${dia.charAt(0).toUpperCase()}${dia.slice(1)}, ${hora}`;
}
