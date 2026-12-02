import type { PermisoPuerta } from "./tipos";

// Pure rules of Control de acceso (user, 2026-12-02). The key safety rule
// (spec "Hard rules" #2): nothing is taken off a door unless the user
// unchecked it or withdrew it on purpose - a change never infers a removal.

/** Accent-, case- and spacing-insensitive form of a name. */
export function normalizarNombre(nombre: string | null | undefined): string {
  return (nombre ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export interface PersonaParaVincular {
  n3k_id: number;
  nombre: string;
  contacto_id: string | null;
  /** 'manual' with no contact = a user decided "no Agenda person": never auto-link it. */
  vinculo?: "auto" | "manual" | null;
}

export interface ContactoParaVincular {
  id: string;
  /** Full name as in the Agenda (first + last names). */
  nombre: string;
  /** Only active contacts are matched; missing = active. */
  activo?: boolean;
}

/**
 * Automatic links to the Agenda: an unlinked N3000 person is linked to the
 * ACTIVE contact whose full name matches exactly (accents, case and spaces
 * aside), only when that is unambiguous - one contact with that name and one
 * unlinked person with it. Everything else is left for a manual link.
 */
export function vincularPorNombre(personas: PersonaParaVincular[], contactos: ContactoParaVincular[]): { persona_id: number; contacto_id: string }[] {
  const contactosPorNombre = new Map<string, string[]>();
  for (const c of contactos) {
    if (c.activo === false) continue;
    const n = normalizarNombre(c.nombre);
    if (!n) continue;
    contactosPorNombre.set(n, [...(contactosPorNombre.get(n) ?? []), c.id]);
  }
  const sinVincular = personas.filter((p) => !p.contacto_id && p.vinculo !== "manual");
  const personasPorNombre = new Map<string, number>();
  for (const p of sinVincular) {
    const n = normalizarNombre(p.nombre);
    personasPorNombre.set(n, (personasPorNombre.get(n) ?? 0) + 1);
  }
  const vinculos: { persona_id: number; contacto_id: string }[] = [];
  for (const p of sinVincular) {
    const n = normalizarNombre(p.nombre);
    if (!n) continue;
    const ids = contactosPorNombre.get(n);
    if (ids?.length === 1 && personasPorNombre.get(n) === 1) vinculos.push({ persona_id: p.n3k_id, contacto_id: ids[0] });
  }
  return vinculos;
}

/**
 * What to send when a person's doors are saved: `agregar` = doors newly
 * checked, or still checked with another time profile (sent with the new
 * one); `quitar` = ONLY doors the person held and the user unchecked.
 */
export function construirCambioPuertas(actuales: PermisoPuerta[], marcadas: PermisoPuerta[]): { agregar: PermisoPuerta[]; quitar: number[] } {
  const antes = new Map(actuales.map((p) => [p.puerta_id, p.franja_id]));
  const ahora = new Map<number, number>();
  for (const m of marcadas) if (!ahora.has(m.puerta_id)) ahora.set(m.puerta_id, m.franja_id);
  const agregar: PermisoPuerta[] = [];
  for (const [puerta_id, franja_id] of ahora) if (antes.get(puerta_id) !== franja_id) agregar.push({ puerta_id, franja_id });
  const quitar = [...antes.keys()].filter((id) => !ahora.has(id));
  return { agregar, quitar };
}

export const TARJETA_MAXIMA = 4294967295;

/** A card number as typed: digits only, 1-10 digits, fits the controllers' 32 bits. */
export function validarTarjeta(texto: string | number | null | undefined): { ok: true; tarjeta: number } | { ok: false; error: string } {
  const t = String(texto ?? "").trim();
  if (!t) return { ok: false, error: "Escribe el número de la tarjeta." };
  if (!/^\d+$/.test(t)) return { ok: false, error: "La tarjeta solo puede tener números." };
  if (t.length > 10) return { ok: false, error: "La tarjeta tiene como máximo 10 dígitos." };
  const n = Number(t);
  if (n > TARJETA_MAXIMA) return { ok: false, error: `La tarjeta no puede ser mayor que ${TARJETA_MAXIMA}.` };
  if (n === 0) return { ok: false, error: "La tarjeta no puede ser 0." };
  return { ok: true, tarjeta: n };
}

export type EstadoAgente = "conectado" | "sin_respuesta" | "nunca";

/** The agent polls every 10 s; more than 2 minutes without news = not answering. */
export const AGENTE_SIN_RESPUESTA_MS = 2 * 60_000;

export function estadoAgente(ultimaConexionAt: string | null | undefined, ahora: Date | number = Date.now()): EstadoAgente {
  if (!ultimaConexionAt) return "nunca";
  const t = Date.parse(ultimaConexionAt);
  if (Number.isNaN(t)) return "nunca";
  const now = typeof ahora === "number" ? ahora : ahora.getTime();
  return now - t > AGENTE_SIN_RESPUESTA_MS ? "sin_respuesta" : "conectado";
}

/** "+ Tecnologia, − RRHH, Contabilidad → Oficina" - what a change does, in words. */
export function resumenCambio(
  cambio: { agregar?: PermisoPuerta[]; quitar?: number[] },
  nombres: { puerta: (id: number) => string; franja: (id: number) => string },
  actuales: PermisoPuerta[] = [],
): string {
  const antes = new Map(actuales.map((p) => [p.puerta_id, p.franja_id]));
  const partes: string[] = [];
  for (const a of cambio.agregar ?? []) {
    if (antes.has(a.puerta_id)) partes.push(`${nombres.puerta(a.puerta_id)} → ${nombres.franja(a.franja_id)}`);
    else partes.push(`+ ${nombres.puerta(a.puerta_id)}${a.franja_id !== 1 ? ` (${nombres.franja(a.franja_id)})` : ""}`);
  }
  for (const q of cambio.quitar ?? []) partes.push(`− ${nombres.puerta(q)}`);
  return partes.join(", ");
}
