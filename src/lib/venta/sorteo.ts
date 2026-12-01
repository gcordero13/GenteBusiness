// Auditable raffle of "Venta de activos" (user, 2026-12-01). Server-side
// (node:crypto); the screens only show the stored seed and participants.

import { createHash } from "node:crypto";

export const ALGORITMO_SORTEO = "sha256(semilla:ids-ordenados) mod n · v1";

export interface Participante {
  solicitudId: string;
  nombre: string;
  /** ISO time of the request: participants are ordered by it, then by id. */
  solicitadoAt: string;
}

export function ordenarParticipantes(participantes: Participante[]): Participante[] {
  return [...participantes].sort((a, b) => a.solicitadoAt.localeCompare(b.solicitadoAt) || a.solicitudId.localeCompare(b.solicitudId));
}

/**
 * Deterministic: the same seed and participants always give the same winner,
 * so the stored seed + list lets anyone check the result. The seed itself
 * comes from a cryptographic random source when the raffle runs.
 */
export function ganadorSorteo(semilla: string, participantes: Participante[]): { indice: number; ganador: Participante } {
  if (participantes.length === 0) throw new Error("No hay participantes");
  const orden = ordenarParticipantes(participantes);
  const hash = createHash("sha256").update(`${semilla}:${orden.map((p) => p.solicitudId).join(",")}`).digest();
  const indice = Number(hash.readBigUInt64BE(0) % BigInt(orden.length));
  return { indice, ganador: orden[indice] };
}

