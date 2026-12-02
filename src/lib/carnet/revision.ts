// The pre-print review of each badge (Carnetización › Vista previa de impresión):
// the data warnings plus what the layout had to do to fit the text, graded so
// Gestión Humana can tell at a glance which cards are ready. Nothing here blocks
// printing: a card without photo is flagged as "bloqueo" but they decide.

import { avisosDatos, FOTO_MINIMA, type AvisoCarnet, type DatosCarnet } from "./datos";
import type { AvisoEscena, RevisionEscena } from "./geometria";

/** bloqueo = the card prints visibly wrong; aviso = worth fixing; info = prints fine, just so they know. */
export type NivelRevision = "bloqueo" | "aviso" | "info";

export type ClaveRevision = AvisoCarnet | "foto_baja" | "nombre_minimo" | "puesto_dos_lineas";

export interface PuntoRevision {
  clave: ClaveRevision;
  nivel: NivelRevision;
  texto: string;
}

const TEXTO: Record<Exclude<ClaveRevision, "foto_baja">, string> = {
  sin_foto: "Sin foto: saldrá con una silueta",
  foto_formato: "La foto no es JPG ni PNG: saldrá con una silueta",
  sin_puesto: "Sin puesto",
  sin_departamento: "Sin departamento",
  nombre_largo: "Nombre o apellidos recortados con «...»",
  puesto_largo: "Puesto recortado con «...»",
  nombre_minimo: "Nombre o apellidos con la letra al mínimo",
  puesto_dos_lineas: "Puesto en dos líneas",
};

const NIVEL: Record<ClaveRevision, NivelRevision> = {
  sin_foto: "bloqueo",
  foto_formato: "bloqueo",
  foto_baja: "aviso",
  nombre_largo: "aviso",
  puesto_largo: "aviso",
  sin_puesto: "aviso",
  sin_departamento: "aviso",
  nombre_minimo: "info",
  puesto_dos_lineas: "info",
};

const ORDEN: NivelRevision[] = ["bloqueo", "aviso", "info"];

export function revisarCarnet(entrada: {
  datos: DatosCarnet;
  escena: { avisos: AvisoEscena[]; revision: RevisionEscena };
  /** Pixel size of the photo when it's known to be too small (measured in the browser); null = fine or unknown. */
  fotoChica?: { ancho: number; alto: number } | null;
}): PuntoRevision[] {
  const { datos, escena, fotoChica } = entrada;
  const puntos: PuntoRevision[] = [];
  const poner = (clave: ClaveRevision, texto = TEXTO[clave as Exclude<ClaveRevision, "foto_baja">]) => puntos.push({ clave, nivel: NIVEL[clave], texto });

  for (const a of avisosDatos(datos)) poner(a);
  if (fotoChica && datos.fotoUrl) poner("foto_baja", `Foto de baja resolución (${fotoChica.ancho} × ${fotoChica.alto} px; mínimo ${FOTO_MINIMA.ancho} × ${FOTO_MINIMA.alto})`);
  for (const a of escena.avisos) poner(a);
  // Cut text already warns; "at the minimum" only matters when nothing was cut.
  if (escena.revision.nombreAlMinimo && !escena.avisos.includes("nombre_largo")) poner("nombre_minimo");
  if (escena.revision.puestoLineas === 2) poner("puesto_dos_lineas");
  return puntos.sort((a, b) => ORDEN.indexOf(a.nivel) - ORDEN.indexOf(b.nivel));
}

/** The worst level in a card's review (null = nothing to say). */
export function nivelMaximo(puntos: PuntoRevision[]): NivelRevision | null {
  return ORDEN.find((n) => puntos.some((p) => p.nivel === n)) ?? null;
}

/** "Listo" = nothing above info. */
export function estaListo(puntos: PuntoRevision[]): boolean {
  return puntos.every((p) => p.nivel === "info");
}

export function resumenRevision(revisiones: PuntoRevision[][]): { listos: number; conAvisos: number; bloqueos: number } {
  const listos = revisiones.filter(estaListo).length;
  return { listos, conAvisos: revisiones.length - listos, bloqueos: revisiones.filter((r) => nivelMaximo(r) === "bloqueo").length };
}
