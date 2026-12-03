import { describe, expect, it } from "vitest";
import { fechaRD, leerLecturas, momentoLectura } from "./impresorasContrato";

const ID = "6f1c0a52-2a0b-4a51-9a3e-7f0c2b7f1d11";

const lecturaOk = {
  id: ID,
  ok: true,
  error: null,
  leida_at: "2026-12-03T14:00:00Z",
  modelo: "HP LaserJet Pro M402dn",
  serie: "PHB123",
  contador_paginas: 123456,
  estado: "lista",
  alertas: ["Poco tóner"],
  suministros: [{ indice: 1, nombre: "Black Cartridge HP CF226A", tipo: "toner", color: "negro", nivel: 1800, capacidad: 9000, porcentaje: 20 }],
};

describe("leerLecturas", () => {
  it("reads the contract's example", () => {
    expect(leerLecturas({ lecturas: [lecturaOk] })).toEqual([
      {
        id: ID,
        ok: true,
        error: null,
        leida_at: "2026-12-03T14:00:00Z",
        modelo: "HP LaserJet Pro M402dn",
        serie: "PHB123",
        contador_paginas: 123456,
        estado: "lista",
        alertas: ["Poco tóner"],
        suministros: [{ indice: 1, nombre: "Black Cartridge HP CF226A", tipo: "toner", color: "negro", nivel: 1800, capacidad: 9000, porcentaje: 20 }],
      },
    ]);
  });

  it("reads a failed reading with only id, ok and error", () => {
    expect(leerLecturas({ lecturas: [{ id: ID, ok: false, error: "Tiempo de espera agotado" }] })).toEqual([
      { id: ID, ok: false, error: "Tiempo de espera agotado", leida_at: null, modelo: null, serie: null, contador_paginas: null, estado: "desconocido", alertas: [], suministros: [] },
    ]);
  });

  it("tolerates unknown optional values", () => {
    const [l] = leerLecturas({
      lecturas: [
        {
          ...lecturaOk,
          estado: "durmiendo",
          alertas: ["Atasco", 3, ""],
          suministros: [
            { indice: 2, nombre: "Waste", tipo: "caja", color: "verde", nivel: -3, capacidad: -2, porcentaje: null },
            { indice: 3, nombre: "Cyan", tipo: "toner", color: "cian", porcentaje: 104.6 },
            { indice: 2, nombre: "Repetido", tipo: "toner" },
          ],
        },
      ],
    })!;
    expect(l.estado).toBe("desconocido");
    expect(l.alertas).toEqual(["Atasco"]);
    expect(l.suministros).toEqual([
      { indice: 2, nombre: "Waste", tipo: "otro", color: null, nivel: -3, capacidad: -2, porcentaje: null },
      { indice: 3, nombre: "Cyan", tipo: "toner", color: "cian", nivel: null, capacidad: null, porcentaje: 100 },
    ]);
  });

  it("reads an unreadable time as none and a negative counter as no counter", () => {
    const [l] = leerLecturas({ lecturas: [{ ...lecturaOk, leida_at: "ayer", contador_paginas: -1 }] })!;
    expect(l.leida_at).toBeNull();
    expect(l.contador_paginas).toBeNull();
  });

  it("refuses malformed bodies", () => {
    for (const malo of [
      null,
      [],
      {},
      { lecturas: "x" },
      { lecturas: [null] },
      { lecturas: [{ id: "no-uuid", ok: true }] },
      { lecturas: [{ id: ID }] },
      { lecturas: [{ id: ID, ok: "si" }] },
      { lecturas: [{ ...lecturaOk, suministros: "x" }] },
      { lecturas: [{ ...lecturaOk, suministros: [{ nombre: "sin indice" }] }] },
      { lecturas: [{ ...lecturaOk, suministros: [{ indice: 1.5 }] }] },
      { lecturas: [{ ...lecturaOk, suministros: [{ indice: 1, porcentaje: "20" }] }] },
      { lecturas: [{ ...lecturaOk, contador_paginas: "123" }] },
      { lecturas: [{ ...lecturaOk, leida_at: 5 }] },
      { lecturas: [{ ...lecturaOk, alertas: "Poco tóner" }] },
    ]) {
      expect(leerLecturas(malo)).toBeNull();
    }
  });
});

describe("momentoLectura and fechaRD", () => {
  const ahora = new Date("2026-12-03T14:00:00Z");
  it("uses the agent's time unless it is missing or in the future", () => {
    expect(momentoLectura("2026-12-03T13:55:00Z", ahora)).toBe("2026-12-03T13:55:00.000Z");
    expect(momentoLectura("2026-12-03T15:00:00Z", ahora)).toBe(ahora.toISOString());
    expect(momentoLectura(null, ahora)).toBe(ahora.toISOString());
  });
  it("gives the Dominican date", () => {
    expect(fechaRD("2026-12-03T03:30:00Z")).toBe("2026-12-02");
    expect(fechaRD("2026-12-03T04:30:00Z")).toBe("2026-12-03");
  });
});
