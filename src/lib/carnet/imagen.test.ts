import { describe, expect, it } from "vitest";
import { analizarLogo, decodificarPng, dimensionesJpeg, formatoImagen, orientacionJpeg, pngBlanco } from "./imagen";
import { jpegFalso, pngDe } from "./imagenesPrueba";

describe("formato y dimensiones", () => {
  it("tells PNG, JPEG and WebP apart by their bytes, not their name", () => {
    expect(formatoImagen(pngDe(2, 2, 3, () => [0, 0, 0]))).toBe("png");
    expect(formatoImagen(jpegFalso(10, 20))).toBe("jpg");
    expect(formatoImagen(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8X"))).toBe("webp");
    expect(formatoImagen(null)).toBe("otro");
  });

  it("reads a JPEG's size and EXIF rotation", () => {
    expect(dimensionesJpeg(jpegFalso(640, 480))).toEqual({ ancho: 640, alto: 480 });
    expect(orientacionJpeg(jpegFalso(640, 480, 6))).toBe(6);
    expect(orientacionJpeg(jpegFalso(640, 480))).toBe(1);
  });
});

describe("analizarLogo", () => {
  it("trims the transparent margins of a PNG logo and allows the white version", async () => {
    // 20×10, opaque ink only in x 5..14, y 2..7.
    const bytes = pngDe(20, 10, 4, (x, y) => (x >= 5 && x < 15 && y >= 2 && y < 8 ? [200, 30, 30, 255] : [0, 0, 0, 0]));
    const a = (await analizarLogo(bytes))!;
    expect(a.info).toMatchObject({ usable: true, admiteBlanco: true, ancho: 20, alto: 10, recorte: { x: 5, y: 2, w: 10, h: 6 } });
    expect(a.info.aspecto).toBeCloseTo(10 / 6);
  });

  it("keys out a plain white background of an opaque logo", async () => {
    const bytes = pngDe(12, 6, 3, (x, y) => (x >= 4 && x < 8 && y >= 1 && y < 5 ? [110, 110, 113] : [255, 255, 255]));
    const a = (await analizarLogo(bytes))!;
    expect(a.info.admiteBlanco).toBe(true);
    expect(a.alfaBlanco![0]).toBe(0); // white → transparent
    expect(a.alfaBlanco![12 + 5]).toBe(255); // grey ink → solid white
    expect(a.info.recorte).toEqual({ x: 4, y: 1, w: 4, h: 4 });
  });

  it("doesn't recolor an opaque logo on a colored background, and can't use WebP", async () => {
    const azul = (await analizarLogo(pngDe(8, 8, 3, () => [20, 90, 200])))!;
    expect(azul.info.admiteBlanco).toBe(false);
    const webp = (await analizarLogo(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8X")))!;
    expect(webp.info.usable).toBe(false);
    expect(await analizarLogo(null)).toBeNull();
  });

  it("encodes the white silhouette as a valid PNG with the same alpha", async () => {
    const bytes = pngDe(6, 3, 4, (x) => [10, 20, 30, x * 40]);
    const a = (await analizarLogo(bytes))!;
    const blanco = (await decodificarPng(pngBlanco(a)!))!;
    expect(blanco.ancho).toBe(6);
    expect([...blanco.rgb.slice(0, 3)]).toEqual([255, 255, 255]);
    expect([...blanco.alfa!.slice(0, 6)]).toEqual([0, 40, 80, 120, 160, 200]);
  });
});
