import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { PT_EN_MM, ajustarBloque, ajustarTamano, medidorHelvetica, medirTexto, partirEnLineas, recortarTexto } from "./ajusteTexto";

describe("medirTexto", () => {
  it("measures exactly like the PDF's Helvetica fonts, accents included", async () => {
    const doc = await PDFDocument.create();
    const normal = await doc.embedFont(StandardFonts.Helvetica);
    const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
    // drawText prints without kerning, so the real width is the plain sum of the glyphs
    // (pdf-lib's widthOfTextAtSize would add kerning the page never gets).
    const sinKerning = (f: typeof normal, t: string, tam: number) => [...t].reduce((s, ch) => s + f.widthOfTextAtSize(ch, tam), 0) * PT_EN_MM;
    for (const t of ["Carmen Rafelina", "Cruz González", "Ñúñez Ibáñez", "COLABORADOR"]) {
      expect(medirTexto(t, 10, false)).toBeCloseTo(sinKerning(normal, t, 10), 6);
      expect(medirTexto(t, 15, true)).toBeCloseTo(sinKerning(negrita, t, 15), 6);
    }
  });

  it("adds the letter spacing once per letter", () => {
    expect(medirTexto("ABC", 10, true, 0.5)).toBeCloseTo(medirTexto("ABC", 10, true) + 1.5, 6);
  });
});

describe("ajustarTamano", () => {
  const medir = medidorHelvetica(true);

  it("keeps the largest size when it fits and shrinks long text down to the minimum", () => {
    expect(ajustarTamano("Pérez", medir, 44, 15, 9)).toEqual({ tam: 15, cabe: true });
    const largo = ajustarTamano("Fernández Altagracia", medir, 44, 15, 9);
    expect(largo.cabe).toBe(true);
    expect(largo.tam).toBeLessThan(15);
    expect(medir("Fernández Altagracia", largo.tam)).toBeLessThanOrEqual(44);
  });

  it("reports when even the minimum size overflows", () => {
    expect(ajustarTamano("Fernández de la Altagracia Núñez Rodríguez", medir, 44, 15, 9)).toEqual({ tam: 9, cabe: false });
  });
});

describe("recortarTexto / partirEnLineas / ajustarBloque", () => {
  const medir = medidorHelvetica(false);

  it("cuts with ... to fit", () => {
    const t = recortarTexto("Contabilidad y Finanzas Corporativas Regionales", medir, 6.5, 20);
    expect(t.endsWith("...")).toBe(true);
    expect(medir(t, 6.5)).toBeLessThanOrEqual(20);
  });

  it("balances two lines", () => {
    expect(partirEnLineas("Encargada de Cuentas por Pagar", medir, 7, 30, 2)).toEqual(["Encargada de", "Cuentas por Pagar"]);
    expect(partirEnLineas("Supercalifragilisticoespialidoso", medir, 7, 10, 2)).toBeNull();
  });

  it("goes one line → two lines → ellipsis, and flags the overflow", () => {
    expect(ajustarBloque("Cajera", medir, 30, { max: 7.5, min: 6.25, maxLineas: 2 })).toEqual({ lineas: ["Cajera"], tam: 7.5, desborda: false });
    const dos = ajustarBloque("Encargada de Cuentas por Pagar y Conciliaciones Bancarias", medir, 34, { max: 7.5, min: 6.25, maxLineas: 2, min2: 5.75 });
    expect(dos.lineas).toHaveLength(2);
    expect(dos.desborda).toBe(false);
    const corto = ajustarBloque("Encargada de Cuentas por Pagar y Conciliaciones Bancarias Internacionales del Grupo", medir, 34, { max: 7.5, min: 6.25, maxLineas: 2, min2: 5.75 });
    expect(corto.desborda).toBe(true);
    expect(corto.lineas[0].endsWith("...")).toBe(true);
  });
});
