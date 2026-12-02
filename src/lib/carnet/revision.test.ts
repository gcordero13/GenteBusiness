import { describe, expect, it } from "vitest";
import type { DatosCarnet } from "./datos";
import { construirEscena } from "./geometria";
import { estaListo, nivelMaximo, resumenRevision, revisarCarnet } from "./revision";

const DATOS: DatosCarnet = { nombre: "Raúl", apellidos: "Rodríguez", puesto: "Gerente", departamento: "Ferretería", fotoUrl: "https://cdn.example.com/f.jpg", empresaId: "e1" };

function revisar(datos: Partial<DatosCarnet>, fotoChica: { ancho: number; alto: number } | null = null) {
  const d = { ...DATOS, ...datos };
  const escena = construirEscena({ texto: d, tieneFoto: Boolean(d.fotoUrl), empresa: "E", marca: "sbc", opcion: 1, logo: null });
  return revisarCarnet({ datos: d, escena, fotoChica });
}

describe("revisarCarnet", () => {
  it("a complete card is ready", () => {
    const r = revisar({});
    expect(r).toEqual([]);
    expect(estaListo(r)).toBe(true);
    expect(nivelMaximo(r)).toBeNull();
  });

  it("no photo blocks (flagged first), missing department and a soft photo warn", () => {
    expect(revisar({ fotoUrl: null, departamento: "" }).map((p) => [p.clave, p.nivel])).toEqual([
      ["sin_foto", "bloqueo"],
      ["sin_departamento", "aviso"],
    ]);
    const blanda = revisar({}, { ancho: 120, alto: 160 });
    expect(blanda[0]).toMatchObject({ clave: "foto_baja", nivel: "aviso" });
    expect(blanda[0].texto).toContain("120 × 160 px");
  });

  it("grades how the text had to fit: cut (aviso), at the minimum or a two-line position (info)", () => {
    expect(revisar({ apellidos: "Fernández de la Altagracia Núñez Rodríguez" }).map((p) => p.clave)).toEqual(["nombre_largo"]);
    expect(revisar({ apellidos: "Hernández Altagracia Núñez" }).map((p) => p.clave)).toEqual(["nombre_minimo"]);
    const dos = revisar({ puesto: "Encargada de Cuentas por Pagar y Conciliaciones" });
    expect(dos.map((p) => [p.clave, p.nivel])).toEqual([["puesto_dos_lineas", "info"]]);
    expect(estaListo(dos)).toBe(true);
  });

  it("summarizes a batch", () => {
    expect(resumenRevision([revisar({}), revisar({ fotoUrl: null }), revisar({ departamento: "" })])).toEqual({ listos: 1, conAvisos: 2, bloqueos: 1 });
  });
});
