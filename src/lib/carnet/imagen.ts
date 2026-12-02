import { deflateSync } from "node:zlib";
import { PngEmbedder } from "pdf-lib";
import type { InfoLogo } from "./geometria";

// Reading the images that go on a badge (server side): which format a file
// really is (a logo named .png may be a WebP), its pixel size, the visible
// part of a logo, and a JPEG's EXIF rotation.

export type FormatoImagen = "png" | "jpg" | "webp" | "otro";

export function formatoImagen(bytes: Uint8Array | null | undefined): FormatoImagen {
  if (!bytes || bytes.length < 12) return "otro";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpg";
  const ascii = (i: number, n: number) => String.fromCharCode(...bytes.slice(i, i + n));
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "webp";
  return "otro";
}

/** Walks the JPEG markers up to the frame header (SOFn) for the pixel size. */
export function dimensionesJpeg(bytes: Uint8Array): { ancho: number; alto: number } | null {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marcador = bytes[i + 1];
    const largo = (bytes[i + 2] << 8) | bytes[i + 3];
    const esSof = marcador >= 0xc0 && marcador <= 0xcf && marcador !== 0xc4 && marcador !== 0xc8 && marcador !== 0xcc;
    if (esSof) return { alto: (bytes[i + 5] << 8) | bytes[i + 6], ancho: (bytes[i + 7] << 8) | bytes[i + 8] };
    i += 2 + largo;
  }
  return null;
}

/**
 * EXIF orientation (1 = as stored, 3 = upside down, 6 = rotate 90° clockwise,
 * 8 = 90° counter-clockwise; others are mirrors). Phone photos rely on it,
 * browsers honor it and PDF viewers don't, so the PDF rotates them itself.
 */
export function orientacionJpeg(bytes: Uint8Array): number {
  let i = 2;
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marcador = bytes[i + 1];
    const largo = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marcador === 0xda) break; // image data: no EXIF after this
    if (marcador === 0xe1 && String.fromCharCode(...bytes.slice(i + 4, i + 8)) === "Exif") {
      const tiff = i + 10;
      const le = bytes[tiff] === 0x49; // "II" = little endian
      const u16 = (p: number) => (le ? bytes[p] | (bytes[p + 1] << 8) : (bytes[p] << 8) | bytes[p + 1]);
      const u32 = (p: number) => (le ? (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0 : ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0);
      const ifd = tiff + u32(tiff + 4);
      if (ifd + 2 > bytes.length) return 1;
      const entradas = u16(ifd);
      for (let e = 0; e < entradas; e++) {
        const p = ifd + 2 + e * 12;
        if (p + 10 > bytes.length) break;
        if (u16(p) === 0x0112) {
          const o = u16(p + 8);
          return o >= 1 && o <= 8 ? o : 1;
        }
      }
      return 1;
    }
    i += 2 + largo;
  }
  return 1;
}

export interface PngDecodificado {
  ancho: number;
  alto: number;
  rgb: Uint8Array;
  /** Present only when some pixel is not fully opaque. */
  alfa?: Uint8Array;
}

/**
 * Decodes a PNG with pdf-lib's own decoder (no extra dependency). Its pixel
 * buffers are private API, but pdf-lib is pinned (1.17.1) and they're only
 * read here.
 */
export async function decodificarPng(bytes: Uint8Array): Promise<PngDecodificado | null> {
  try {
    const embedder = await PngEmbedder.for(bytes);
    const img = (embedder as unknown as { image: { rgbChannel: Uint8Array; alphaChannel?: Uint8Array; width: number; height: number } }).image;
    return { ancho: img.width, alto: img.height, rgb: img.rgbChannel, alfa: img.alphaChannel };
  } catch {
    return null;
  }
}

/** Bounding box of the "ink": opaque pixels, or (without transparency) pixels that aren't near-white. */
function recorteVisible(png: PngDecodificado): { x: number; y: number; w: number; h: number } {
  const { ancho, alto, rgb, alfa } = png;
  let x0 = ancho;
  let y0 = alto;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const p = y * ancho + x;
      const tinta = alfa ? alfa[p] > 24 : Math.min(rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]) < 236;
      if (!tinta) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0 || y1 < y0) return { x: 0, y: 0, w: ancho, h: alto };
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** True when (nearly) every pixel on the border of an opaque image is near-white: a logo "on white paper". */
function fondoBlanco(png: PngDecodificado): boolean {
  const { ancho, alto, rgb } = png;
  let total = 0;
  let blancos = 0;
  const mirar = (x: number, y: number) => {
    const p = (y * ancho + x) * 3;
    total++;
    if (Math.min(rgb[p], rgb[p + 1], rgb[p + 2]) >= 235) blancos++;
  };
  for (let x = 0; x < ancho; x++) {
    mirar(x, 0);
    mirar(x, alto - 1);
  }
  for (let y = 0; y < alto; y++) {
    mirar(0, y);
    mirar(ancho - 1, y);
  }
  return total > 0 && blancos / total >= 0.95;
}

/**
 * Alpha for the white version of an opaque logo on white: how far each pixel
 * is from white, amplified so colored and grey strokes become solid and only
 * the anti-aliased edges stay soft. (Keying a logo's white background out.)
 */
function alfaPorBlanco(png: PngDecodificado): Uint8Array {
  const { rgb } = png;
  const alfa = new Uint8Array(png.ancho * png.alto);
  for (let i = 0; i < alfa.length; i++) {
    const m = Math.min(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    alfa[i] = Math.max(0, Math.min(255, Math.round((255 - m) * 2.6 - 8)));
  }
  return alfa;
}

export interface LogoAnalizado {
  formato: FormatoImagen;
  info: InfoLogo;
  png: PngDecodificado | null;
  /** Alpha of the white silhouette (the PNG's own transparency, or the keyed white background). */
  alfaBlanco: Uint8Array | null;
}

/** What the layout needs about a company logo, from its bytes (null bytes = no logo). */
export async function analizarLogo(bytes: Uint8Array | null): Promise<LogoAnalizado | null> {
  if (!bytes) return null;
  const formato = formatoImagen(bytes);
  if (formato === "jpg") {
    const d = dimensionesJpeg(bytes);
    if (!d || !d.ancho || !d.alto) return null;
    return {
      formato,
      png: null,
      alfaBlanco: null,
      info: { usable: true, admiteBlanco: false, aspecto: d.ancho / d.alto, ancho: d.ancho, alto: d.alto, recorte: { x: 0, y: 0, w: d.ancho, h: d.alto } },
    };
  }
  if (formato === "png") {
    const png = await decodificarPng(bytes);
    if (!png) return null;
    const recorte = recorteVisible(png);
    const alfaBlanco = png.alfa ?? (fondoBlanco(png) ? alfaPorBlanco(png) : null);
    return {
      formato,
      png,
      alfaBlanco,
      info: { usable: true, admiteBlanco: Boolean(alfaBlanco), aspecto: recorte.w / recorte.h, ancho: png.ancho, alto: png.alto, recorte },
    };
  }
  return { formato, png: null, alfaBlanco: null, info: { usable: false, admiteBlanco: false, aspecto: 0, ancho: 0, alto: 0, recorte: { x: 0, y: 0, w: 0, h: 0 } } };
}

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(datos: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < datos.length; i++) c = TABLA_CRC[(c ^ datos[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function bloquePng(tipo: string, datos: Uint8Array): Uint8Array {
  const salida = new Uint8Array(12 + datos.length);
  const vista = new DataView(salida.buffer);
  vista.setUint32(0, datos.length);
  for (let i = 0; i < 4; i++) salida[4 + i] = tipo.charCodeAt(i);
  salida.set(datos, 8);
  vista.setUint32(8 + datos.length, crc32(salida.subarray(4, 8 + datos.length)));
  return salida;
}

/**
 * A minimal PNG encoder (8-bit; 2 = gray+alpha, 3 = RGB, 4 = RGBA channels,
 * filter 0, zlib from Node): enough for the white logo of the preview, with
 * no image library.
 */
export function codificarPng(ancho: number, alto: number, canales: 2 | 3 | 4, pixeles: Uint8Array): Uint8Array {
  const fila = ancho * canales;
  const crudo = new Uint8Array(alto * (1 + fila));
  for (let y = 0; y < alto; y++) crudo.set(pixeles.subarray(y * fila, (y + 1) * fila), y * (1 + fila) + 1);
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, ancho);
  v.setUint32(4, alto);
  ihdr[8] = 8; // bit depth
  ihdr[9] = canales === 2 ? 4 : canales === 3 ? 2 : 6; // color type
  const partes = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloquePng("IHDR", ihdr),
    bloquePng("IDAT", new Uint8Array(deflateSync(crudo))),
    bloquePng("IEND", new Uint8Array(0)),
  ];
  const total = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of partes) {
    total.set(p, o);
    o += p.length;
  }
  return total;
}

/**
 * The white silhouette as a PNG (white + the silhouette alpha), for the
 * on-screen preview, so it shows exactly what the PDF prints.
 */
export function pngBlanco(analizado: LogoAnalizado): Uint8Array | null {
  const { png, alfaBlanco } = analizado;
  if (!png || !alfaBlanco) return null;
  const pixeles = new Uint8Array(png.ancho * png.alto * 2);
  for (let i = 0; i < alfaBlanco.length; i++) {
    pixeles[i * 2] = 255;
    pixeles[i * 2 + 1] = alfaBlanco[i];
  }
  return codificarPng(png.ancho, png.alto, 2, pixeles);
}

/** Downloads an image for the badge; slow or broken URLs just give null (the card still prints). */
export async function bajarImagen(url: string | null | undefined, ms = 8000): Promise<Uint8Array | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms), cache: "no-store" });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length > 0 && bytes.length <= 15 * 1024 * 1024 ? bytes : null;
  } catch {
    return null;
  }
}
