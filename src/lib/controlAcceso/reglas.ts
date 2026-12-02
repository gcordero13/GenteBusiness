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
  /** Agenda first name(s) and surname(s), for the word rule (optional). */
  nombres?: string | null;
  apellidos?: string | null;
  /** Already linked to another N3000 person: never offered again. */
  ocupado?: boolean;
}

const PALABRAS_VACIAS = new Set(["de", "del", "la", "las", "los", "y"]);
function palabras(nombre: string | null | undefined): string[] {
  return normalizarNombre(nombre)
    .replace(/[^a-z0-9ñ ]/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !PALABRAS_VACIAS.has(w));
}

/**
 * Automatic links to the Agenda (an unlinked N3000 person → an ACTIVE contact
 * not linked to anyone else), only when unambiguous:
 * 1. the full name matches exactly (accents, case and spaces aside); else
 * 2. by words (user 2026-12-02: N3000 names are shorter, e.g. "YIRAIDA FERMIN"
 *    for "Yiraida Fermín Pérez"): every word of the N3000 name (2+ words) is in
 *    the contact's name, or the contact's first name and first surname are both
 *    in the N3000 name.
 * A link is made only when the person has exactly one candidate AND that
 * contact is the candidate of no other unlinked person. Everything else is
 * left for a manual link.
 */
export function vincularPorNombre(personas: PersonaParaVincular[], contactos: ContactoParaVincular[]): { persona_id: number; contacto_id: string }[] {
  const libres = contactos.filter((c) => c.activo !== false && !c.ocupado);
  const sinVincular = personas.filter((p) => !p.contacto_id && p.vinculo !== "manual");

  const candidatos = new Map<number, string[]>();
  for (const p of sinVincular) {
    const n = normalizarNombre(p.nombre);
    if (!n) continue;
    const exactos = libres.filter((c) => normalizarNombre(c.nombre) === n).map((c) => c.id);
    if (exactos.length > 0) {
      candidatos.set(p.n3k_id, exactos);
      continue;
    }
    const pw = palabras(p.nombre);
    const setP = new Set(pw);
    const ids = libres
      .filter((c) => {
        const cw = new Set(palabras(c.nombre));
        if (pw.length >= 2 && pw.every((w) => cw.has(w))) return true;
        const primerNombre = palabras(c.nombres)[0];
        const primerApellido = palabras(c.apellidos)[0];
        return !!primerNombre && !!primerApellido && setP.has(primerNombre) && setP.has(primerApellido);
      })
      .map((c) => c.id);
    if (ids.length > 0) candidatos.set(p.n3k_id, ids);
  }

  const vecesCandidato = new Map<string, number>();
  for (const ids of candidatos.values()) for (const id of ids) vecesCandidato.set(id, (vecesCandidato.get(id) ?? 0) + 1);

  const vinculos: { persona_id: number; contacto_id: string }[] = [];
  for (const [persona_id, ids] of candidatos) {
    if (ids.length === 1 && vecesCandidato.get(ids[0]) === 1) vinculos.push({ persona_id, contacto_id: ids[0] });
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
