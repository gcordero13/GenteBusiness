import { describe, expect, it } from "vitest";
import { avisosDatos, capitalizarNombre, datosAgenda, datosCarnet, estadoCarnet, fotoImprimible, limpiarTexto, type ContactoCarnet, type EmisionCarnet } from "./datos";

const CONTACTO: ContactoCarnet = {
  id: "c1",
  nombres: "CARMEN RAFELINA",
  apellidos: "PÉREZ DE LA CRUZ",
  puesto: "Analista de Compras",
  departamento: "Compras",
  empresaId: "e1",
  empresa: "Sánchez Business & Corp",
  fotoUrl: "https://x.supabase.co/storage/v1/object/public/contact-photos/a.jpg",
};

describe("limpiarTexto", () => {
  it("keeps Spanish accents and ñ, replaces typographic marks and drops what the card can't print", () => {
    expect(limpiarTexto("José  Ángel Muñoz")).toBe("José Ángel Muñoz");
    // "é" typed as e + combining accent becomes the single letter the font has.
    expect(limpiarTexto("José")).toBe("José");
    expect(limpiarTexto("O’Neil – “TI” …")).toBe(`O'Neil - "TI" ...`);
    expect(limpiarTexto("Ana 😀 Díaz")).toBe("Ana Díaz");
    expect(limpiarTexto(null)).toBe("");
  });
});

describe("capitalizarNombre", () => {
  it("title-cases names typed all upper or lower case, keeping accents and particles", () => {
    expect(capitalizarNombre("CARMEN RAFELINA")).toBe("Carmen Rafelina");
    expect(capitalizarNombre("pérez de la cruz")).toBe("Pérez de la Cruz");
    expect(capitalizarNombre("MARÍA-JOSÉ ÑÚÑEZ")).toBe("María-José Ñúñez");
  });

  it("leaves mixed-case names exactly as typed", () => {
    expect(capitalizarNombre("De Los Santos McKenzie")).toBe("De Los Santos McKenzie");
  });
});

describe("datosCarnet", () => {
  it("takes the Agenda's data, with each non-blank override in its place", () => {
    const d = datosCarnet(CONTACTO, { nombre: "Carmen", apellidos: "  ", puesto: null, departamento: "Compras Locales" });
    expect(d).toEqual({
      nombre: "Carmen",
      apellidos: "Pérez de la Cruz",
      puesto: "Analista de Compras",
      departamento: "Compras Locales",
      fotoUrl: CONTACTO.fotoUrl,
      empresaId: "e1",
    });
    expect(datosAgenda(CONTACTO).nombre).toBe("Carmen Rafelina");
  });
});

describe("estadoCarnet", () => {
  const actual = datosCarnet(CONTACTO, null);
  const emision: EmisionCarnet = { ...actual, emitidoAt: "2026-11-01T12:00:00Z" };

  it("is sin_carnet without any issued badge, emitido when nothing changed", () => {
    expect(estadoCarnet(actual, null)).toBe("sin_carnet");
    expect(estadoCarnet(actual, emision)).toBe("emitido");
  });

  it("is desactualizado when the name, position, department, photo or company changed", () => {
    expect(estadoCarnet({ ...actual, puesto: "Gerente de Compras" }, emision)).toBe("desactualizado");
    expect(estadoCarnet({ ...actual, fotoUrl: "https://x/b.jpg" }, emision)).toBe("desactualizado");
    expect(estadoCarnet({ ...actual, empresaId: "e2" }, emision)).toBe("desactualizado");
    expect(estadoCarnet({ ...actual, apellidos: "Pérez" }, emision)).toBe("desactualizado");
  });
});

describe("avisos", () => {
  it("flags a missing photo, an unprintable photo format, and missing position / department", () => {
    expect(avisosDatos({ ...datosCarnet(CONTACTO, null), fotoUrl: null, puesto: "", departamento: "" })).toEqual(["sin_foto", "sin_puesto", "sin_departamento"]);
    expect(avisosDatos({ ...datosCarnet(CONTACTO, null), fotoUrl: "https://x/a.webp" })).toEqual(["foto_formato"]);
    expect(fotoImprimible("https://x/a.PNG?t=1")).toBe(true);
    expect(fotoImprimible("https://x/a.heic")).toBe(false);
  });
});
