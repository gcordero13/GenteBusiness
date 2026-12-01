// Who is told about a new message in a GoServices ticket's conversation, and
// what the notice says (user, 2026-11-30): a push right away to everyone in
// the ticket except whoever wrote it, and an email about 5 minutes later to
// those who still haven't opened the conversation. Pure: the actions load
// the rows.

export type RolTicket = "solicitante" | "asignado" | "gestor";

export interface Destinatario {
  appUserId: string;
  /** Which page their link opens: their own requests, their assigned tasks or Gestión. */
  rol: RolTicket;
}

/**
 * The requester, the assignee, the GoServices supervisor (the Agenda
 * supervisor of the messenger / utility who does the work: user, 2026-12-01)
 * and anyone who already wrote in the ticket. Never the author.
 */
export function destinatariosMensaje(input: {
  autorId: string;
  solicitanteId: string;
  asignadoId: string | null;
  /** Everyone who has written in this ticket's conversation. */
  comentaristas: string[];
  /** Who supervises the ejecutores of this ticket (their Agenda supervisor). */
  supervisores: string[];
}): Destinatario[] {
  const roles = new Map<string, RolTicket>();
  const poner = (id: string | null, rol: RolTicket) => {
    if (id && id !== input.autorId && !roles.has(id)) roles.set(id, rol);
  };
  poner(input.solicitanteId, "solicitante");
  poner(input.asignadoId, "asignado");
  const supervisores = new Set(input.supervisores);
  input.supervisores.forEach((id) => poner(id, "gestor"));
  // A supervisor who joined the conversation keeps the Gestión link; any
  // other participant is an ejecutor who was looking at it from their tasks.
  input.comentaristas.forEach((id) => poner(id, supervisores.has(id) ? "gestor" : "asignado"));
  return [...roles].map(([appUserId, rol]) => ({ appUserId, rol }));
}

export function enlaceTicket(rol: RolTicket, siteUrl: string, requestId: string): string {
  const ruta = rol === "solicitante" ? "/solicitudes/goservices" : rol === "asignado" ? "/solicitudes/goservices/asignadas" : "/goservices";
  return `${siteUrl}${ruta}?ticket=${requestId}`;
}

export function textoFotos(n: number): string {
  return n === 1 ? "📷 1 foto" : `📷 ${n} fotos`;
}

/** The text of the message, shortened, or the photo count when it has no text. */
export function resumenMensaje(cuerpo: string, fotos: number, max = 120): string {
  const texto = cuerpo.trim().replace(/\s+/g, " ");
  if (!texto) return fotos > 0 ? textoFotos(fotos) : "";
  const corto = texto.length > max ? `${texto.slice(0, max - 1).trimEnd()}…` : texto;
  return fotos > 0 ? `${corto} · ${textoFotos(fotos)}` : corto;
}

/**
 * Whether the email for a message written at `escritoAt` is still due for
 * someone: they haven't opened the conversation since, and no earlier email
 * already covered it (one email per batch of messages).
 */
export function correoPendiente(escritoAt: string, lectura: { visto_at: string | null; correo_at: string | null } | undefined): boolean {
  const escrito = Date.parse(escritoAt);
  const despues = (t: string | null | undefined) => t != null && Date.parse(t) >= escrito;
  return !despues(lectura?.visto_at) && !despues(lectura?.correo_at);
}

/** The messages the email lists: from others, written after the person last opened it or was emailed. */
export function mensajesSinVer<T extends { author_app_user_id: string; created_at: string }>(
  mensajes: T[],
  appUserId: string,
  lectura: { visto_at: string | null; correo_at: string | null } | undefined,
): T[] {
  const marcas = [lectura?.visto_at, lectura?.correo_at].filter((t): t is string => t != null).map(Date.parse);
  const desde = marcas.length > 0 ? Math.max(...marcas) : -Infinity;
  return mensajes.filter((m) => m.author_app_user_id !== appUserId && Date.parse(m.created_at) > desde);
}

/** A distinctive subject so it reads at a glance as a GoServices ticket comment. */
export function asuntoCorreoMensajes(requestNumber: number, n: number): string {
  return n === 1
    ? `GoServices · Nuevo comentario en el ticket #${requestNumber}`
    : `GoServices · ${n} comentarios nuevos en el ticket #${requestNumber}`;
}
