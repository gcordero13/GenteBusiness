import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFRawStream, PDFStream, decodePDFRawStream } from "pdf-lib";
import { formatoRD } from "@/lib/inventario/valor";
import { SELLOS_VENTA, firmasVenta, formaDePago, textoCuotaNomina } from "./acuseVentaTexto";
import { generarAcuseVentaPdf } from "./ventaPdf";
import type { EstadoVenta, VentaDetalle } from "./tipos";

// A valid 1x1 RGBA PNG, enough to exercise image embedding.
const PNG_1X1 = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

const VENTA: VentaDetalle = {
  id: "v1",
  numero: "VTA-2026-0003",
  publicacionId: "p1",
  publicacionNumero: "PUB-2026-0007",
  origen: "inventario",
  activoId: "a1",
  etiqueta: "GSB-0042",
  nombre: "Laptop Dell Latitude",
  modelo: "Latitude 5440",
  contactoId: "c1",
  comprador: "José Peña Núñez",
  departamento: "Finanzas",
  precio: 6100,
  cuotas: 6,
  forma: "adjudicacion",
  estado: "aprobada",
  creadaAt: "2026-11-28T15:00:00Z",
  aprobadaAt: "2026-11-30T15:00:00Z",
  entregadaAt: null,
  condicion: "bueno",
  nota: "Tiene un rayón en la tapa.",
  categoria: "Computadoras portátiles",
  identificacion: "SN-ABC123",
  fotoUrl: null,
  fotos: [],
  ubicacion: null,
  empresa: "Gente Sánchez Business",
  puesto: "Analista contable",
  checklist: {},
  certificado: null,
  aprobadaPor: "Gerencia",
  motivoRechazo: null,
  tecnicoNombre: "Ana Técnica",
  firmaUrl: null,
  rrhhNombre: null,
  rrhhRegistradoAt: null,
  sorteo: null,
  eventos: [],
  puede: { aprobar: false, preparar: false, entregar: false, registrarDescuento: false },
};

/** Every string drawn on the PDF's pages (Helvetica's WinAnsi matches Latin-1 for Spanish letters). */
function textos(doc: PDFDocument): string {
  const partes: string[] = [];
  for (const page of doc.getPages()) {
    const contenidos = page.node.Contents();
    const streams = contenidos instanceof PDFStream ? [contenidos] : (contenidos?.asArray() ?? []).map((r) => doc.context.lookup(r));
    for (const st of streams) {
      if (!(st instanceof PDFRawStream)) continue;
      const raw = Buffer.from(decodePDFRawStream(st).decode()).toString("latin1");
      for (const m of raw.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)) partes.push(Buffer.from(m[1], "hex").toString("latin1"));
    }
  }
  return partes.join("\n");
}

const imagenes = (d: PDFDocument) =>
  d.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFStream && o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")).length;

async function cargar(v: VentaDetalle, opts?: Parameters<typeof generarAcuseVentaPdf>[1]) {
  return PDFDocument.load(await generarAcuseVentaPdf(v, opts));
}

describe("generarAcuseVentaPdf", () => {
  it("makes a one-page Letter acuse titled with its number", async () => {
    const doc = await cargar(VENTA);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(doc.getTitle()).toBe("VTA-2026-0003 - Acuse de venta de equipo a colaborador");
    const t = textos(doc);
    expect(t).toContain("Acuse de venta de equipo a colaborador");
    expect(t).not.toMatch(/Acta/);
    expect(t).toContain("José Peña Núñez");
    expect(t).toContain("Gente Sánchez Business");
    expect(t).toContain("Descuento por nómina · 6 cuotas");
    expect(t).toContain("RD$ 6,100");
    expect(t).toContain("Equipo vendido");
    expect(t).toContain("Condiciones de la venta");
    expect(t).toContain("Condición: Bueno");
    expect(t).toContain("Notas: ");
    expect(t).toContain("VTA-2026-0003 · Página 1 de 1");
    expect(t).toContain("Gente Sánchez Business · Departamento de Tecnología · Documento generado desde Inventario TI");
    // Fecha: approval, since it isn't delivered yet.
    expect(t).toContain("30 de noviembre de 2026");
  });

  it.each<[EstadoVenta, string | null]>([
    ["por_aprobar", "PENDIENTE DE APROBACIÓN"],
    ["aprobada", "APROBADA"],
    ["rechazada", "RECHAZADA"],
    ["entregada", "ENTREGADA"],
    ["en_descuento", null],
  ])("loads for estado %s with its stamp", async (estado, sello) => {
    const entregada = estado === "entregada" || estado === "en_descuento";
    const doc = await cargar({ ...VENTA, estado, entregadaAt: entregada ? "2026-12-01T16:00:00Z" : null });
    expect(doc.getPageCount()).toBe(1);
    const t = textos(doc);
    if (sello) expect(t).toContain(sello);
    else for (const s of Object.values(SELLOS_VENTA)) if (s) expect(t.split("\n")).not.toContain(s.texto);
    if (entregada) {
      expect(t).toContain("Firmado el 01/12/2026");
      expect(t).toContain("1 de diciembre de 2026");
    } else expect(t).not.toContain("Firmado el");
  });

  it("writes the payroll installment, with a different last one when the price doesn't divide", async () => {
    const t = textos(await cargar(VENTA));
    // 6,100 / 6 = 1,016.67 → five of 1,017 and a last of 1,015.
    expect(t).toContain("Cuota por nómina");
    expect(t).toContain("5 × RD$ 1,017 + 1 × RD$ 1,015");
    expect(t).toContain("Autorizo el descuento por nómina de RD$ 6,100 en 6 cuotas de RD$ 1,017 (la última de RD$ 1,015)");

    const exacta = textos(await cargar({ ...VENTA, precio: 6000, cuotas: 1 }));
    expect(exacta).toContain("1 × RD$ 6,000");
    expect(exacta).toContain("Descuento por nómina · 1 cuota");
  });

  it("shows the three signature blocks with the names it has", async () => {
    const t = textos(await cargar({ ...VENTA, rrhhNombre: "Laura RRHH" }));
    expect(t).toContain("Autorizado por · Recursos Humanos");
    expect(t).toContain("Entregado por · Tecnología");
    expect(t).toContain("Colaborador comprador");
    expect(t).toContain("Laura RRHH");
    expect(t).toContain("Ana Técnica");
  });

  it("draws the photo and the signature, a placeholder without photo, and ignores unreadable images", async () => {
    const sin = await cargar(VENTA);
    const conFoto = await cargar(VENTA, { foto: PNG_1X1 });
    const conAmbas = await cargar(VENTA, { foto: PNG_1X1, firma: PNG_1X1, logo: PNG_1X1 });
    expect(imagenes(sin)).toBe(0);
    expect(imagenes(conFoto)).toBeGreaterThan(0);
    expect(imagenes(conAmbas)).toBe(imagenes(conFoto) * 3);
    // Without photo the category's initial stands in.
    expect(textos(sin).split("\n")).toContain("C");
    const rotas = await cargar(VENTA, { foto: new Uint8Array([1, 2, 3, 4]), firma: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0]) });
    expect(imagenes(rotas)).toBe(0);
  });

  it("survives characters outside WinAnsi, missing data and very long values", async () => {
    const doc = await cargar({
      ...VENTA,
      comprador: "María José 😀 de los Ángeles Rodríguez Fernández de la Altagracia Pérez",
      puesto: null,
      departamento: null,
      modelo: null,
      identificacion: null,
      categoria: null,
      nota: "Detalle → ✓ " + "muy largo ".repeat(80),
      tecnicoNombre: null,
      estado: "por_aprobar",
    });
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    const t = textos(doc);
    expect(t).toContain("Serial no registrado");
    expect(t).toContain("Detalle -> v");
    expect(t).not.toContain("😀");
  });
});

describe("generarAcuseVentaPdf · artículo (Fase C)", () => {
  it("prints a free article with its title and category, its photo and no serial or erasure clause", async () => {
    const articulo: VentaDetalle = {
      ...VENTA,
      origen: "articulo",
      activoId: null,
      etiqueta: null,
      nombre: "Escritorio ejecutivo en L",
      modelo: null,
      categoria: "Mobiliario",
      identificacion: null,
      fotoUrl: "https://x/1.jpg",
      fotos: ["https://x/1.jpg"],
      ubicacion: "Almacén central",
    };
    const doc = await cargar(articulo, { foto: PNG_1X1 });
    const t = textos(doc);
    expect(t).toContain("Artículo vendido");
    expect(t).toContain("Escritorio ejecutivo en L");
    expect(t).toContain("Mobiliario");
    expect(t).not.toContain("Serial no registrado");
    expect(t).not.toContain("GSB-0042");
    expect(t).not.toMatch(/borrado seguro/);
    expect(t).toMatch(/El artículo se vende en el estado/);
    expect(imagenes(doc)).toBeGreaterThan(0);
  });
});

describe("acuse de venta texts", () => {
  it("formats the payment and the signatures", () => {
    expect(formaDePago(1)).toBe("Descuento por nómina · 1 cuota");
    expect(textoCuotaNomina(3000, 3, formatoRD)).toBe("3 × RD$ 1,000");
    expect(firmasVenta({ ...VENTA, entregadaAt: "2026-12-01T16:00:00Z" }).map((f) => f.detalle)).toEqual([null, null, "Firmado el 01/12/2026"]);
  });
});
