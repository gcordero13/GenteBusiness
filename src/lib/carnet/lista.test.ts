import { describe, expect, it } from "vitest";
import { marcaDeEmpresa } from "./diseno";
import { FILTROS_INICIALES, filtrarPersonas, kpisCarnet, motivoSugerido, type PersonaLista } from "./lista";

function persona(nombre: string, apellidos: string, estado: PersonaLista["estado"], empresaId = "e1", departamentoId = "d1"): PersonaLista {
  return {
    datos: { nombre, apellidos, puesto: "Analista", departamento: "Compras", fotoUrl: null, empresaId },
    estado,
    contacto: { empresaId, departamentoId, empresa: "Sánchez Business & Corp", nombres: nombre, apellidos },
  };
}

const PERSONAS = [persona("José", "Núñez", "sin_carnet"), persona("Ana", "Díaz", "emitido", "e2", "d2"), persona("María", "Pérez", "desactualizado")];

describe("filtrarPersonas", () => {
  it("searches without accents and combines filters", () => {
    expect(filtrarPersonas(PERSONAS, { ...FILTROS_INICIALES, q: "jose nunez" }).map((p) => p.datos.nombre)).toEqual(["José"]);
    expect(filtrarPersonas(PERSONAS, { ...FILTROS_INICIALES, empresaId: "e1" })).toHaveLength(2);
    expect(filtrarPersonas(PERSONAS, { ...FILTROS_INICIALES, departamentoId: "d2" }).map((p) => p.datos.nombre)).toEqual(["Ana"]);
    expect(filtrarPersonas(PERSONAS, { ...FILTROS_INICIALES, estado: "desactualizado" }).map((p) => p.datos.nombre)).toEqual(["María"]);
  });
});

describe("kpisCarnet / motivoSugerido", () => {
  it("counts by state", () => {
    expect(kpisCarnet(PERSONAS, 7)).toEqual({ activos: 3, sinCarnet: 1, desactualizados: 1, emitidosEsteMes: 7 });
  });

  it("preselects the reason only when it's obvious", () => {
    expect(motivoSugerido(["sin_carnet", "sin_carnet"])).toBe("nuevo");
    expect(motivoSugerido(["desactualizado"])).toBe("cambio_datos");
    expect(motivoSugerido(["emitido"])).toBe("");
    expect(motivoSugerido(["sin_carnet", "emitido"])).toBe("");
  });
});

describe("marcaDeEmpresa", () => {
  it("detects each brand family by the company name", () => {
    expect(marcaDeEmpresa("Kexford")).toBe("kexford");
    expect(marcaDeEmpresa("KEXFORD COMPANY SRL")).toBe("kexford");
    expect(marcaDeEmpresa("José Sánchez Comercial")).toBe("jsc");
    expect(marcaDeEmpresa("Jose Sanchez")).toBe("jsc");
    expect(marcaDeEmpresa("Sánchez Business & Corp")).toBe("sbc");
    expect(marcaDeEmpresa(null)).toBe("sbc");
  });
});
