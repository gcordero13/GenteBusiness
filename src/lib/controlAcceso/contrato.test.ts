import { describe, expect, it } from "vitest";
import { leerResultado, leerSnapshot } from "./contrato";

const PERSONA = {
  n3k_id: 11218,
  consumer_no: "5000500050011151",
  nombre: "YIRAIDA FERMIN",
  tarjeta: 7711598,
  grupo_id: 21,
  vigente_desde: "2026-12-02",
  vigente_hasta: "2099-12-31T23:59:00",
  permisos: [{ puerta_id: 23, franja_id: 1 }],
};

describe("leerSnapshot", () => {
  it("reads the contract's example", () => {
    const s = leerSnapshot({
      version: "1.0.0",
      controladoras: [{ n3k_id: 10, numero: 8, sn: 225011114, ip: "192.168.30.215", zona: "OFICINAS CORPORATIVAS\\SBC", responde: true }],
      puertas: [{ n3k_id: 23, controladora_id: 10, numero: 1, nombre: "Tecnologia", habilitada: true }],
      franjas: [{ n3k_id: 1, nombre: "Cualquier hora" }],
      grupos: [{ n3k_id: 21, nombre: "COLABORADORES - TECNOLOGIA" }],
      personas: [PERSONA],
    });
    expect(s?.personas[0]).toEqual({ ...PERSONA, vigente_hasta: "2099-12-31" });
    expect(s?.controladoras[0].responde).toBe(true);
  });

  it("refuses a payload without the lists or with a bad door number", () => {
    expect(leerSnapshot({ version: "1" })).toBeNull();
    expect(leerSnapshot({ version: "1", controladoras: [], puertas: [{ n3k_id: 1, controladora_id: 1, numero: 9, nombre: "x" }], franjas: [], grupos: [], personas: [] })).toBeNull();
  });
});

describe("leerResultado", () => {
  it("reads ok and error results", () => {
    const id = "6f1c0a52-2a0b-4a51-9a3e-7f0c2b7f1d11";
    expect(leerResultado({ id, ok: true, error: null, persona: PERSONA })?.persona?.n3k_id).toBe(11218);
    expect(leerResultado({ id, ok: false, error: "La tarjeta ya existe en N3000 (X)" })).toEqual({ id, ok: false, error: "La tarjeta ya existe en N3000 (X)", persona: null });
  });

  it("refuses a bad id or a malformed person", () => {
    expect(leerResultado({ id: "x", ok: true })).toBeNull();
    expect(leerResultado({ id: "6f1c0a52-2a0b-4a51-9a3e-7f0c2b7f1d11", ok: true, persona: { nombre: "sin id" } })).toBeNull();
  });
});
