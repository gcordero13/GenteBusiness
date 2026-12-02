import { codificarPng } from "./imagen";

// Tiny generated images for the Carnetización tests (never real photos).

/** A tiny JPEG header (SOI, EXIF orientation, SOF0 with the size, EOI): enough for the parsers and pdf-lib. */
export function jpegFalso(ancho: number, alto: number, orientacion = 1): Uint8Array {
  const exif = [
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 "Exif\0\0"
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // TIFF big-endian, IFD at 8
    0x00, 0x01, // 1 entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientacion, 0x00, 0x00, // Orientation
    0x00, 0x00, 0x00, 0x00, // next IFD
  ];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, alto >> 8, alto & 0xff, ancho >> 8, ancho & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01];
  return new Uint8Array([0xff, 0xd8, ...exif, ...sof, 0xff, 0xd9]);
}

/** An RGB(A) PNG painted by `pintar(x, y)`. */
export function pngDe(ancho: number, alto: number, canales: 3 | 4, pintar: (x: number, y: number) => number[]): Uint8Array {
  const px = new Uint8Array(ancho * alto * canales);
  for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) px.set(pintar(x, y), (y * ancho + x) * canales);
  return codificarPng(ancho, alto, canales, px);
}
