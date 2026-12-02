// Text measuring and fitting for the ID badge (Carnetización).
//
// The on-screen preview (SVG) and the printed PDF must break and shrink names
// exactly the same way, so both measure with the same table: the Helvetica /
// Helvetica-Bold advance widths the PDF uses (Arial, which the browser falls
// back to, is metric-compatible). Widths are per 1000 units of font size, for
// the Latin-1 code points 32..255 (0 = not in the table).

const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584,
  584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667,
  611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500,
  722, 500, 500, 500, 334, 260, 334, 584, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 278,
  333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834,
  834, 611, 667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722,
  722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556, 556, 556, 556, 556, 556, 556, 584,
  611, 556, 556, 556, 556, 500, 556, 500,
];

const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584,
  584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667,
  611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556,
  778, 556, 556, 500, 389, 280, 389, 584, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 278,
  333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834,
  834, 611, 722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722,
  722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278, 611, 611, 611, 611, 611, 611, 611, 584,
  611, 611, 611, 611, 611, 556, 611, 556,
];

/** 1 pt in mm. The card is laid out in mm; font sizes are in pt, like any print job. */
export const PT_EN_MM = 25.4 / 72;
/** Helvetica cap height, per unit of font size (used to center text in a pill). */
export const ALTURA_MAYUSCULA = 0.718;

/** A measure function: width in mm of `texto` at `tam` pt. */
export type Medidor = (texto: string, tam: number) => number;

function ancho1000(texto: string, negrita: boolean): number {
  const tabla = negrita ? HELVETICA_BOLD : HELVETICA;
  let total = 0;
  for (const ch of texto) {
    const c = ch.codePointAt(0) ?? 32;
    const w = c >= 32 && c <= 255 ? tabla[c - 32] : 0;
    total += w || 556; // Unknown glyphs: an average width, never 0 (fitting must stay conservative).
  }
  return total;
}

/** Width in mm of a line of Helvetica (or Helvetica-Bold), with optional extra spacing after each letter. */
export function medirTexto(texto: string, tam: number, negrita: boolean, espaciadoMm = 0): number {
  return (ancho1000(texto, negrita) / 1000) * tam * PT_EN_MM + espaciadoMm * [...texto].length;
}

export const medidorHelvetica =
  (negrita: boolean, espaciadoMm = 0): Medidor =>
  (texto, tam) =>
    medirTexto(texto, tam, negrita, espaciadoMm);

export interface Ajuste {
  tam: number;
  /** False when even the minimum size overflows (the caller ellipsizes or wraps, and warns). */
  cabe: boolean;
}

/**
 * Largest size from `max` down to `min` (in 0.25 pt steps, fine enough to be
 * invisible) at which the text fits in `ancho` mm on a single line.
 */
export function ajustarTamano(texto: string, medir: Medidor, ancho: number, max: number, min: number): Ajuste {
  for (let tam = max; tam >= min - 1e-9; tam = Math.round((tam - 0.25) * 100) / 100) {
    if (medir(texto, tam) <= ancho + 1e-6) return { tam, cabe: true };
  }
  return { tam: min, cabe: medir(texto, min) <= ancho + 1e-6 };
}

/** Shortens a line with an ellipsis-like "..." so it never spills off the card. */
export function recortarTexto(texto: string, medir: Medidor, tam: number, ancho: number): string {
  if (medir(texto, tam) <= ancho) return texto;
  let t = texto;
  while (t.length > 1 && medir(`${t}...`, tam) > ancho) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

/**
 * Splits a text into at most `maxLineas` lines by words, each at most `ancho`
 * wide at `tam`. Returns null when it can't (a word alone too long, or more
 * lines needed) so the caller can shrink or ellipsize.
 */
export function partirEnLineas(texto: string, medir: Medidor, tam: number, ancho: number, maxLineas: number): string[] | null {
  const palabras = texto.split(/\s+/).filter(Boolean);
  const lineas: string[] = [];
  let actual = "";
  for (const p of palabras) {
    const prueba = actual ? `${actual} ${p}` : p;
    if (medir(prueba, tam) <= ancho + 1e-6) {
      actual = prueba;
      continue;
    }
    if (!actual) return null;
    lineas.push(actual);
    actual = p;
    if (medir(actual, tam) > ancho + 1e-6) return null;
  }
  if (actual) lineas.push(actual);
  if (lineas.length > maxLineas) return null;
  // Balance two lines ("Encargada de Cuentas / por Pagar") so the second isn't a lone word when avoidable.
  if (lineas.length === 2) {
    const todas = palabras;
    let mejor = lineas;
    let mejorDif = Infinity;
    for (let i = 1; i < todas.length; i++) {
      const a = todas.slice(0, i).join(" ");
      const b = todas.slice(i).join(" ");
      const wa = medir(a, tam);
      const wb = medir(b, tam);
      if (wa > ancho + 1e-6 || wb > ancho + 1e-6) continue;
      const dif = Math.abs(wa - wb);
      if (dif < mejorDif) {
        mejorDif = dif;
        mejor = [a, b];
      }
    }
    return mejor;
  }
  return lineas;
}

/**
 * Fits a text block: one line shrinking from `max` to `min`; else (when
 * allowed) two lines at the largest size that fits between `min2` and `min`;
 * else one ellipsized line at `min` (desborda = true, so the UI warns).
 */
export function ajustarBloque(
  texto: string,
  medir: Medidor,
  ancho: number,
  opciones: { max: number; min: number; maxLineas?: number; min2?: number },
): { lineas: string[]; tam: number; desborda: boolean } {
  const una = ajustarTamano(texto, medir, ancho, opciones.max, opciones.min);
  if (una.cabe) return { lineas: texto ? [texto] : [], tam: una.tam, desborda: false };
  if ((opciones.maxLineas ?? 1) >= 2) {
    const minDos = opciones.min2 ?? opciones.min;
    for (let tam = opciones.min; tam >= minDos - 1e-9; tam = Math.round((tam - 0.25) * 100) / 100) {
      const lineas = partirEnLineas(texto, medir, tam, ancho, 2);
      if (lineas) return { lineas, tam, desborda: false };
    }
  }
  return { lineas: [recortarTexto(texto, medir, opciones.min, ancho)], tam: opciones.min, desborda: true };
}
