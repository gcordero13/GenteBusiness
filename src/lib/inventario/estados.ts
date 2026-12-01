// Labels and badge colors of the asset states, shared by the table, the
// drawers and the dialogs so they all read the same.
import type { EstadoActivo } from "./tipos";

export type Tono = "ok" | "info" | "warn" | "bad" | "grey";

export const ESTADOS: Record<EstadoActivo, { label: string; tono: Tono }> = {
  disponible: { label: "Disponible", tono: "ok" },
  asignado: { label: "Asignado", tono: "info" },
  pendiente: { label: "Pendiente", tono: "warn" },
  en_reparacion: { label: "En reparación", tono: "bad" },
  danado: { label: "Dañado", tono: "bad" },
  robado: { label: "Robado / Perdido", tono: "bad" },
  archivado: { label: "Archivado", tono: "grey" },
  publicado: { label: "Publicado en venta", tono: "warn" },
  vendido: { label: "Vendido", tono: "grey" },
};

/** Where returned equipment can go (Retirar equipos / Recibir); the warehouse is the usual one, so it's first. */
export const DESTINOS_RETIRO: { estado: EstadoActivo; label: string }[] = [
  { estado: "disponible", label: "Disponible · Almacén TI" },
  { estado: "en_reparacion", label: "En reparación" },
  { estado: "archivado", label: "Archivado" },
];

export const TONO_CLASES: Record<Tono, string> = {
  ok: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  info: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  bad: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  grey: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
};
