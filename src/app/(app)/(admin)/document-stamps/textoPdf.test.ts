import { describe, expect, it } from "vitest";
import { ESTILO_INICIAL, fuenteCss, limitarTamano, lineasDe, tamanoAlRedimensionar } from "./textoPdf";

describe("textoPdf", () => {
  it("builds the CSS font with style, weight and a fallback family", () => {
    expect(fuenteCss({ fuente: "Arial", negrita: true, cursiva: true }, 24)).toBe('italic bold 24px "Arial", sans-serif');
    expect(fuenteCss({ fuente: "Times New Roman", negrita: false, cursiva: false }, 12)).toBe(
      '12px "Times New Roman", serif',
    );
  });

  it("keeps the font size within limits", () => {
    expect(limitarTamano(2)).toBe(6);
    expect(limitarTamano(500)).toBe(200);
    expect(limitarTamano(17.6)).toBe(18);
    expect(limitarTamano(Number.NaN)).toBe(ESTILO_INICIAL.tamano);
  });

  it("scales the font with the box when its corner is dragged", () => {
    expect(tamanoAlRedimensionar(18, 100, 200)).toBe(36);
    expect(tamanoAlRedimensionar(18, 100, 50)).toBe(9);
    expect(tamanoAlRedimensionar(18, 100, 1)).toBe(6);
  });

  it("shows a placeholder line while empty and splits lines", () => {
    expect(lineasDe({ contenido: "" })).toEqual(["Escribe aquí"]);
    expect(lineasDe({ contenido: "Santo Domingo\n29 nov 2026" })).toEqual(["Santo Domingo", "29 nov 2026"]);
  });
});
