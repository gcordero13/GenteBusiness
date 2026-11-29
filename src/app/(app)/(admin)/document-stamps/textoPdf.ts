// Live text on the PDF (asked by the user 2026-11-29): a text item keeps its
// words and style, is shown as real text over the page (editable in place
// and from the side panel) and only becomes an image when the PDF is
// downloaded. The same measurements drive both, so what you see is what
// gets drawn.

export type FuenteTexto = "Arial" | "Times New Roman" | "Courier New" | "Georgia";
export type AlineacionTexto = "left" | "center" | "right";

export interface EstiloTexto {
  contenido: string;
  fuente: FuenteTexto;
  /** Font size at 100% zoom, in px. */
  tamano: number;
  color: string;
  negrita: boolean;
  cursiva: boolean;
  subrayado: boolean;
  alineacion: AlineacionTexto;
}

export const FUENTES: { value: FuenteTexto; label: string; respaldo: string }[] = [
  { value: "Arial", label: "Arial", respaldo: "sans-serif" },
  { value: "Times New Roman", label: "Times New Roman", respaldo: "serif" },
  { value: "Georgia", label: "Georgia", respaldo: "serif" },
  { value: "Courier New", label: "Courier New", respaldo: "monospace" },
];

export const TAMANO_MIN = 6;
export const TAMANO_MAX = 200;
export const ALTO_LINEA = 1.3;
export const RELLENO = 0.3;
const MARCADOR = "Escribe aquí";

export const ESTILO_INICIAL: EstiloTexto = {
  contenido: "",
  fuente: "Arial",
  tamano: 18,
  color: "#000000",
  negrita: false,
  cursiva: false,
  subrayado: false,
  alineacion: "left",
};

/** CSS `font` shorthand for a size in px. */
export function fuenteCss(e: Pick<EstiloTexto, "fuente" | "negrita" | "cursiva">, px: number): string {
  const respaldo = FUENTES.find((f) => f.value === e.fuente)?.respaldo ?? "sans-serif";
  return `${e.cursiva ? "italic " : ""}${e.negrita ? "bold " : ""}${px}px "${e.fuente}", ${respaldo}`;
}

export function limitarTamano(tamano: number): number {
  if (!Number.isFinite(tamano)) return ESTILO_INICIAL.tamano;
  return Math.round(Math.min(TAMANO_MAX, Math.max(TAMANO_MIN, tamano)));
}

/** Font size after dragging the text's corner from `origW` to `nuevoW` px wide. */
export function tamanoAlRedimensionar(origTamano: number, origW: number, nuevoW: number): number {
  if (origW <= 0) return limitarTamano(origTamano);
  return limitarTamano(origTamano * (nuevoW / origW));
}

/** The lines to draw: the placeholder when empty, so the box never vanishes. */
export function lineasDe(e: Pick<EstiloTexto, "contenido">): string[] {
  return (e.contenido.length > 0 ? e.contenido : MARCADOR).split("\n");
}

let lienzoMedidas: HTMLCanvasElement | null = null;

function medirAnchos(e: EstiloTexto, px: number): number[] {
  if (typeof document === "undefined") return lineasDe(e).map((l) => l.length * px * 0.55);
  lienzoMedidas ??= document.createElement("canvas");
  const ctx = lienzoMedidas.getContext("2d");
  if (!ctx) return lineasDe(e).map((l) => l.length * px * 0.55);
  ctx.font = fuenteCss(e, px);
  return lineasDe(e).map((l) => ctx.measureText(l).width);
}

/** Size of the text box on screen, in px, at zoom `escala` (1 = 100%). */
export function medirTexto(e: EstiloTexto, escala: number): { w: number; h: number } {
  const px = e.tamano * escala;
  const anchos = medirAnchos(e, px);
  const relleno = px * RELLENO;
  return {
    w: Math.ceil(Math.max(...anchos, px) + relleno * 2),
    h: Math.ceil(anchos.length * px * ALTO_LINEA + relleno * 2),
  };
}

/** The text as a transparent PNG the same size as its box (×dpr), to draw into the PDF. */
export function textoAImagen(e: EstiloTexto, escala: number, dpr = 3): { dataUrl: string; w: number; h: number } {
  const { w, h } = medirTexto(e, escala);
  const px = e.tamano * escala;
  const relleno = px * RELLENO;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * dpr);
  canvas.height = Math.ceil(h * dpr);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.font = fuenteCss(e, px);
  ctx.fillStyle = e.color;
  ctx.textBaseline = "top";
  ctx.textAlign = e.alineacion;
  const lineas = e.contenido.split("\n");
  const anchoUtil = w - relleno * 2;
  const xLinea = e.alineacion === "left" ? relleno : e.alineacion === "center" ? w / 2 : w - relleno;
  lineas.forEach((linea, i) => {
    // Center the glyphs in each line box the way CSS line-height does.
    const y = relleno + i * px * ALTO_LINEA + (px * ALTO_LINEA - px) / 2;
    ctx.fillText(linea, xLinea, y);
    if (e.subrayado && linea.length > 0) {
      const ancho = Math.min(ctx.measureText(linea).width, anchoUtil);
      const inicio = e.alineacion === "left" ? relleno : e.alineacion === "center" ? w / 2 - ancho / 2 : w - relleno - ancho;
      ctx.fillRect(inicio, y + px * 1.02, ancho, Math.max(1, px * 0.07));
    }
  });
  return { dataUrl: canvas.toDataURL("image/png"), w, h };
}
