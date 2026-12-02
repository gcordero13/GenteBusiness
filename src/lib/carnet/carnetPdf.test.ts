import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFRawStream, PDFArray } from "pdf-lib";
import { generarCarnetsPdf, type CarnetRender } from "./carnetPdf";
import { OPCIONES_CARNET, type MarcaCarnet } from "./diseno";
import { jpegFalso, pngDe } from "./imagenesPrueba";

const CR80 = { width: (53.98 * 72) / 25.4, height: (85.6 * 72) / 25.4 };
const LOGO = pngDe(40, 16, 4, (x, y) => (x > 2 && x < 37 && y > 2 && y < 13 ? [14, 177, 174, 255] : [0, 0, 0, 0]));
const FOTO = pngDe(30, 36, 3, (x, y) => [120 + x, 110 + y, 100]);

function card(over: Partial<CarnetRender> = {}): CarnetRender {
  return {
    texto: { nombre: "Raúl Bartolo", apellidos: "Rodríguez Núñez", puesto: "Gerente de Ferretería", departamento: "Ferretería" },
    empresa: "José Sánchez Comercial",
    marca: "jsc",
    opcion: 1,
    foto: FOTO,
    logo: LOGO,
    ...over,
  };
}

/** All the page's content streams, inflated, as Latin-1 text. */
async function contenido(bytes: Uint8Array, pagina = 0): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const node = doc.getPage(pagina).node;
  const c = node.get(PDFName.of("Contents"));
  const refs = c instanceof PDFArray ? c.asArray() : [c];
  return refs
    .map((r) => {
      const s = doc.context.lookup(r) as PDFRawStream;
      const raw = s.getContents();
      const filtro = s.dict.get(PDFName.of("Filter"));
      return Buffer.from(filtro ? inflateSync(raw) : raw).toString("latin1");
    })
    .join("\n");
}

describe("generarCarnetsPdf", () => {
  it("makes one exact CR80 portrait page per card", async () => {
    const bytes = await generarCarnetsPdf([card(), card({ opcion: 2 }), card({ opcion: 4 })]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    for (const p of doc.getPages()) {
      expect(p.getWidth()).toBeCloseTo(CR80.width, 6);
      expect(p.getHeight()).toBeCloseTo(CR80.height, 6);
    }
  });

  it("renders every option of every brand, with and without photo or logo", async () => {
    const cards: CarnetRender[] = [];
    for (const marca of ["sbc", "jsc", "kexford"] as MarcaCarnet[]) {
      for (const opcion of OPCIONES_CARNET) {
        cards.push(card({ marca, opcion }));
        cards.push(card({ marca, opcion, foto: null, logo: null }));
      }
    }
    const doc = await PDFDocument.load(await generarCarnetsPdf(cards));
    expect(doc.getPageCount()).toBe(24);
  });

  it("keeps accents in the printed text", async () => {
    const texto = await contenido(await generarCarnetsPdf([card()]));
    // pdf-lib writes WinAnsi hex strings: "Raúl" = 52 61 FA 6C, "Núñez" = 4E FA F1 65 7A.
    expect(texto).toContain("5261FA6C");
    expect(texto).toContain("4EFAF1657A");
    // The header gradient is a real vector shading.
    expect(texto).toMatch(/\/Sh\d+ sh/);
  });

  it("survives broken images, WebP logos, rotated phone photos, emoji and huge text", async () => {
    const bytes = await generarCarnetsPdf([
      card({ foto: new Uint8Array([1, 2, 3]), logo: new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8X") }),
      card({ foto: jpegFalso(48, 36, 6) }),
      card({ foto: jpegFalso(48, 36, 3) }),
      card({ texto: { nombre: "Ana 😀", apellidos: "Fernández de la Altagracia Núñez Rodríguez Peña", puesto: "x ".repeat(80), departamento: "Contabilidad y Finanzas Corporativas Regionales" } }),
    ]);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(4);
  });

  it("embeds a company logo once for the whole batch", async () => {
    const uno = (await generarCarnetsPdf([card()])).length;
    const cinco = (await generarCarnetsPdf(Array.from({ length: 5 }, () => card({ foto: null })))).length;
    // Five pages of vectors and text, but not five copies of the logo images.
    expect(cinco).toBeLessThan(uno * 3);
  });
});
