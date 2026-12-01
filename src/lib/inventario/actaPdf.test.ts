import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFStream } from "pdf-lib";
import { generarActaPdf } from "./actaPdf";
import type { ActaDocumento, ActaItem } from "./tipos";

// A valid 1x1 RGBA PNG, enough to exercise image embedding.
const PNG_1X1 = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

function item(i: number): ActaItem {
  return {
    etiqueta: `GSB-${String(i).padStart(4, "0")}`,
    nombre: `Laptop Dell Latitude ${i}`,
    modelo: "Latitude 5440 con un nombre de modelo bastante largo para forzar el ajuste de línea",
    categoria: "Computadoras portátiles",
    identificacion: i % 3 === 0 ? null : `SN-ABCDEFGHIJKLMNOPQRSTUVWXYZ-${i}`,
    asignadoAt: i % 2 === 0 ? "2026-11-30T15:00:00Z" : null,
  };
}

const ACTA: ActaDocumento = {
  id: "a1",
  numero: "ENT-2026-0001",
  tipo: "entrega",
  fecha: "2026-12-01T14:00:00Z",
  estado: "pendiente",
  firmadoAt: null,
  notas: null,
  persona: { nombre: "José Peña", puesto: "Analista", departamento: "Finanzas", extension: "128" },
  empresa: "Gente Sánchez Business",
  tecnicoNombre: "Ana Técnica",
  items: [item(1), item(2)],
};

describe("generarActaPdf", () => {
  it("makes a Letter portrait delivery act titled with its number", async () => {
    const bytes = await generarActaPdf(ACTA);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(doc.getTitle()).toBe("ENT-2026-0001 - Acuse de entrega de equipos");
  });

  it("makes a signed return act with notes", async () => {
    const bytes = await generarActaPdf({
      ...ACTA,
      numero: "DEV-2026-0003",
      tipo: "devolucion",
      estado: "firmado",
      firmadoAt: "2026-12-01T18:00:00Z",
      notas: "El cargador se entregó con el cable pelado.",
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(doc.getTitle()).toBe("DEV-2026-0003 - Acuse de devolución de equipos");
  });

  it("continues on more pages when there are many items", async () => {
    const items = Array.from({ length: 30 }, (_, i) => item(i + 1));
    const doc = await PDFDocument.load(await generarActaPdf({ ...ACTA, items }));
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it("embeds the logo and both signatures, and ignores unreadable images", async () => {
    const conFirmas = await generarActaPdf(
      { ...ACTA, estado: "firmado", firmadoAt: "2026-12-01T18:00:00Z" },
      { logo: PNG_1X1, firmaPersona: PNG_1X1, firmaTecnico: PNG_1X1 },
    );
    expect((await PDFDocument.load(conFirmas)).getPageCount()).toBe(1);

    const rotas = await generarActaPdf(ACTA, { logo: new Uint8Array([1, 2, 3]), firmaPersona: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) });
    expect((await PDFDocument.load(rotas)).getPageCount()).toBe(1);
  });

  it("survives accents, characters outside WinAnsi, empty items and very long values", async () => {
    const bytes = await generarActaPdf({
      ...ACTA,
      numero: "ENT-2026-0002",
      persona: {
        nombre: "Ñoño Martínez → Peña 😀 con un nombre larguísimo que no cabe en una sola línea de la caja",
        puesto: "Jefe ≥ de área",
        departamento: null,
        extension: null,
      },
      empresa: "Compañía Ñandú → SRL",
      tecnicoNombre: "Técnico ✓",
      notas: "Notas con → flechas y ≤ símbolos\ny un salto de línea, además de una palabra Supercalifragilisticoespialidosoextraordinariamentelarguísima.",
      items: [
        { etiqueta: "X→1", nombre: "Monitor 🖥️", modelo: null, categoria: null, identificacion: null, asignadoAt: "2026-12-01" },
      ],
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(1);

    const vacio = await generarActaPdf({ ...ACTA, items: [] });
    expect((await PDFDocument.load(vacio)).getPageCount()).toBe(1);
  });

  it("draws each line's model photo, a placeholder without one, and skips unreadable photos", async () => {
    const items = [item(1), item(2), item(3), item(4)];
    // Lines 1 and 3 share the same model photo; line 2 has none; line 4's is broken.
    const fotos = [PNG_1X1, null, PNG_1X1, new Uint8Array([1, 2, 3, 4])];
    const conFotos = await PDFDocument.load(await generarActaPdf({ ...ACTA, items }, { fotos }));
    const sinFotos = await PDFDocument.load(await generarActaPdf({ ...ACTA, items }));
    // Rows are as tall with a photo as with its placeholder: the layout doesn't move.
    expect(conFotos.getPageCount()).toBe(sinFotos.getPageCount());
    // The shared photo is embedded once: as many image objects as a single
    // photo adds (an RGBA PNG is an image plus its alpha mask).
    const imagenes = (d: PDFDocument) =>
      d.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFStream && o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")).length;
    const una = await PDFDocument.load(await generarActaPdf({ ...ACTA, items: [item(1)] }, { fotos: [PNG_1X1] }));
    const ninguna = await PDFDocument.load(await generarActaPdf({ ...ACTA, items: [item(1)] }));
    const porFoto = imagenes(una) - imagenes(ninguna);
    expect(porFoto).toBeGreaterThan(0);
    expect(imagenes(conFotos) - imagenes(sinFotos)).toBe(porFoto);
  });
});
