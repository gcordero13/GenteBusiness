import { describe, expect, it } from "vitest";
import { medirTexto, PT_EN_MM, ALTURA_MAYUSCULA } from "./ajusteTexto";
import { marcaDeEmpresa, OPCIONES_CARNET, type MarcaCarnet } from "./diseno";
import { ALTO, ANCHO, MARGEN_SEGURO, RANURA, construirEscena, type Elemento, type InfoLogo, type TextoCarnet } from "./geometria";

const TEXTO: TextoCarnet = { nombre: "Raúl Bartolo", apellidos: "Rodríguez Núñez", puesto: "Gerente de Ferretería", departamento: "Ferretería" };
const LOGO: InfoLogo = { usable: true, admiteBlanco: true, aspecto: 2.7, ancho: 2099, alto: 773, recorte: { x: 0, y: 0, w: 2099, h: 773 } };
const MARCAS: MarcaCarnet[] = ["sbc", "jsc", "kexford"];

type Texto = Extract<Elemento, { tipo: "texto" }>;
const textos = (els: Elemento[]) => els.filter((e): e is Texto => e.tipo === "texto");

function caja(t: Texto) {
  const w = medirTexto(t.texto, t.tam, t.negrita, t.espaciado);
  const alto = t.tam * PT_EN_MM;
  return { x0: t.x, x1: t.x + w - t.espaciado, y0: t.y - alto * ALTURA_MAYUSCULA, y1: t.y + alto * 0.21 };
}

describe("construirEscena", () => {
  for (const marca of MARCAS) {
    for (const opcion of OPCIONES_CARNET) {
      it(`${marca} · opción ${opcion}: every text stays ≥ 3 mm from the edges, accents intact`, () => {
        const { elementos, avisos } = construirEscena({ texto: TEXTO, tieneFoto: true, empresa: "Empresa", marca, opcion, logo: LOGO });
        expect(avisos).toEqual([]);
        const ts = textos(elementos);
        expect(ts.map((t) => t.texto)).toEqual(expect.arrayContaining(["Raúl Bartolo", "Rodríguez Núñez", "Gerente de Ferretería", "Ferretería", "COLABORADOR"]));
        for (const t of ts) {
          const b = caja(t);
          expect(b.x0).toBeGreaterThanOrEqual(MARGEN_SEGURO);
          expect(b.x1).toBeLessThanOrEqual(ANCHO - MARGEN_SEGURO);
          expect(b.y0).toBeGreaterThanOrEqual(MARGEN_SEGURO);
          expect(b.y1).toBeLessThanOrEqual(ALTO - MARGEN_SEGURO);
        }
        // User review: "COLABORADOR" must be readable.
        expect(ts.find((t) => t.texto === "COLABORADOR")!.tam).toBeGreaterThanOrEqual(6.5);
        expect(elementos.filter((e) => e.tipo === "foto")).toHaveLength(1);
        expect(elementos.some((e) => e.tipo === "logo" && e.variante === "blanco")).toBe(true);
      });
    }
  }

  it("Opción 2 keeps the lanyard slot clear (nothing but the header band on it)", () => {
    for (const marca of MARCAS) {
      const { elementos } = construirEscena({ texto: TEXTO, tieneFoto: true, empresa: "Empresa", marca, opcion: 2, logo: LOGO });
      for (const e of elementos) {
        if (e.tipo === "logo" || e.tipo === "foto") expect(e.y).toBeGreaterThanOrEqual(RANURA.y + RANURA.h);
        if (e.tipo === "texto") expect(caja(e).y0).toBeGreaterThanOrEqual(RANURA.y + RANURA.h);
      }
    }
  });

  it("shrinks long names to fit, and warns (with ...) when even the minimum doesn't", () => {
    const largo = construirEscena({ texto: { ...TEXTO, apellidos: "Fernández Altagracia" }, tieneFoto: false, empresa: "E", marca: "sbc", opcion: 1, logo: null });
    const apellidos = textos(largo.elementos).find((t) => t.texto === "Fernández Altagracia")!;
    expect(apellidos.tam).toBeLessThan(15);
    expect(largo.avisos).toEqual([]);

    const imposible = construirEscena({ texto: { ...TEXTO, apellidos: "Fernández de la Altagracia Núñez Rodríguez" }, tieneFoto: false, empresa: "E", marca: "sbc", opcion: 1, logo: null });
    expect(imposible.avisos).toContain("nombre_largo");
    expect(textos(imposible.elementos).some((t) => t.texto.endsWith("..."))).toBe(true);
  });

  it("wraps a long position to two lines before giving up", () => {
    const e = construirEscena({ texto: { ...TEXTO, puesto: "Encargada de Cuentas por Pagar y Conciliaciones Bancarias" }, tieneFoto: true, empresa: "E", marca: "jsc", opcion: 2, logo: LOGO });
    expect(e.avisos).toEqual([]);
    expect(textos(e.elementos).filter((t) => t.color === "#0b5a93")).toHaveLength(2);
  });

  it("draws a silhouette without a photo, a white plate for an opaque logo and the company name without a usable logo", () => {
    const sinFoto = construirEscena({ texto: TEXTO, tieneFoto: false, empresa: "E", marca: "kexford", opcion: 1, logo: { ...LOGO, admiteBlanco: false } });
    expect(sinFoto.elementos.some((e) => e.tipo === "foto")).toBe(false);
    expect(sinFoto.elementos.filter((e) => e.tipo === "logo").every((e) => e.tipo === "logo" && e.variante === "color")).toBe(true);

    const webp = construirEscena({ texto: TEXTO, tieneFoto: true, empresa: "José Sánchez Comercial", marca: marcaDeEmpresa("José Sánchez Comercial"), opcion: 1, logo: { ...LOGO, usable: false } });
    expect(webp.elementos.some((e) => e.tipo === "logo")).toBe(false);
    expect(textos(webp.elementos).map((t) => t.texto).join(" ")).toContain("JOSÉ SÁNCHEZ");
  });

  it("decorates the position as the mockups do (SBC's pill in Opción 3)", () => {
    const e = construirEscena({ texto: TEXTO, tieneFoto: true, empresa: "E", marca: "sbc", opcion: 3, logo: LOGO });
    expect(textos(e.elementos).find((t) => t.texto === "Gerente de Ferretería")!.color).toBe("#ffffff");
  });
});
