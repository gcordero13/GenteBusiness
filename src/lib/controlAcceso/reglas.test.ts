import { describe, expect, it } from "vitest";
import { construirCambioPuertas, estadoAgente, normalizarNombre, resumenCambio, validarTarjeta, vincularPorNombre } from "./reglas";

describe("normalizarNombre", () => {
  it("ignores accents, case and extra spaces", () => {
    expect(normalizarNombre("  José   ÁNGEL Núñez ")).toBe("jose angel nunez");
    expect(normalizarNombre("YIRAIDA\tFERMIN")).toBe("yiraida fermin");
    expect(normalizarNombre(null)).toBe("");
  });
});

describe("vincularPorNombre", () => {
  const contactos = [
    { id: "c1", nombre: "Yiraida Fermín" },
    { id: "c2", nombre: "Ana Díaz" },
    { id: "c3", nombre: "Ana Diaz" },
    { id: "c4", nombre: "Pedro Gómez", activo: false },
  ];

  it("links an unlinked person to the only active contact with the same name", () => {
    expect(vincularPorNombre([{ n3k_id: 1, nombre: "YIRAIDA FERMIN", contacto_id: null }], contactos)).toEqual([{ persona_id: 1, contacto_id: "c1" }]);
  });

  it("leaves ambiguous names, deactivated contacts and already linked people alone", () => {
    expect(
      vincularPorNombre(
        [
          { n3k_id: 2, nombre: "ANA DIAZ", contacto_id: null },
          { n3k_id: 3, nombre: "PEDRO GOMEZ", contacto_id: null },
          { n3k_id: 4, nombre: "YIRAIDA FERMIN", contacto_id: "otro" },
          { n3k_id: 5, nombre: "NADIE", contacto_id: null },
        ],
        contactos,
      ),
    ).toEqual([]);
  });

  it("never links two unlinked people with the same name, nor someone a user decided to leave unlinked", () => {
    expect(
      vincularPorNombre(
        [
          { n3k_id: 6, nombre: "Yiraida Fermin", contacto_id: null },
          { n3k_id: 7, nombre: "YIRAIDA FERMÍN", contacto_id: null },
        ],
        contactos,
      ),
    ).toEqual([]);
    expect(vincularPorNombre([{ n3k_id: 8, nombre: "Yiraida Fermin", contacto_id: null, vinculo: "manual" }], contactos)).toEqual([]);
  });

  describe("by words, when the N3000 name is shorter or ordered differently", () => {
    const agenda = [
      { id: "k1", nombre: "Yiraida Altagracia Fermín Pérez", nombres: "Yiraida Altagracia", apellidos: "Fermín Pérez" },
      { id: "k2", nombre: "María Peñaló de la Cruz", nombres: "María", apellidos: "Peñaló de la Cruz" },
      { id: "k3", nombre: "Juan Pablo Mojica", nombres: "Juan Pablo", apellidos: "Mojica" },
      { id: "k4", nombre: "Juan Mojica Santos", nombres: "Juan", apellidos: "Mojica Santos" },
    ];

    it("links when every N3000 word is in the contact's name", () => {
      expect(vincularPorNombre([{ n3k_id: 1, nombre: "YIRAIDA FERMIN", contacto_id: null }], agenda)).toEqual([{ persona_id: 1, contacto_id: "k1" }]);
    });

    it("links when the contact's first name and first surname are in the N3000 name", () => {
      expect(vincularPorNombre([{ n3k_id: 2, nombre: "MARIA PENALO - CONTABILIDAD", contacto_id: null }], agenda)).toEqual([{ persona_id: 2, contacto_id: "k2" }]);
    });

    it("leaves it when two contacts fit", () => {
      expect(vincularPorNombre([{ n3k_id: 3, nombre: "JUAN MOJICA", contacto_id: null }], agenda)).toEqual([]);
    });

    it("never gives the same contact to two people, nor a contact already linked", () => {
      expect(
        vincularPorNombre(
          [
            { n3k_id: 4, nombre: "YIRAIDA FERMIN", contacto_id: null },
            { n3k_id: 5, nombre: "Y. FERMIN PEREZ", contacto_id: null },
          ],
          agenda,
        ),
      ).toEqual([]);
      expect(vincularPorNombre([{ n3k_id: 6, nombre: "YIRAIDA FERMIN", contacto_id: null }], agenda.map((c) => ({ ...c, ocupado: c.id === "k1" })))).toEqual([]);
    });

    it("does not match on a single word", () => {
      expect(vincularPorNombre([{ n3k_id: 7, nombre: "YIRAIDA", contacto_id: null }], agenda)).toEqual([]);
    });
  });
});

describe("construirCambioPuertas", () => {
  const actuales = [
    { puerta_id: 23, franja_id: 1 },
    { puerta_id: 24, franja_id: 1 },
    { puerta_id: 30, franja_id: 1 },
  ];

  it("removes only the doors that were held and are now unchecked", () => {
    const r = construirCambioPuertas(actuales, [
      { puerta_id: 23, franja_id: 1 },
      { puerta_id: 30, franja_id: 1 },
      { puerta_id: 40, franja_id: 1 },
    ]);
    expect(r).toEqual({ agregar: [{ puerta_id: 40, franja_id: 1 }], quitar: [24] });
  });

  it("never removes anything when nothing was unchecked, even if doors are added", () => {
    const r = construirCambioPuertas(actuales, [...actuales, { puerta_id: 41, franja_id: 2 }]);
    expect(r.quitar).toEqual([]);
    expect(r.agregar).toEqual([{ puerta_id: 41, franja_id: 2 }]);
  });

  it("sends a new time profile as an addition, not a removal", () => {
    const r = construirCambioPuertas(actuales, [
      { puerta_id: 23, franja_id: 2 },
      { puerta_id: 24, franja_id: 1 },
      { puerta_id: 30, franja_id: 1 },
    ]);
    expect(r).toEqual({ agregar: [{ puerta_id: 23, franja_id: 2 }], quitar: [] });
  });

  it("returns nothing when nothing changed (duplicates ignored)", () => {
    expect(construirCambioPuertas(actuales, [...actuales, { puerta_id: 23, franja_id: 1 }])).toEqual({ agregar: [], quitar: [] });
  });
});

describe("validarTarjeta", () => {
  it("accepts 1-10 digits up to 4294967295", () => {
    expect(validarTarjeta(" 7711598 ")).toEqual({ ok: true, tarjeta: 7711598 });
    expect(validarTarjeta("4294967295")).toEqual({ ok: true, tarjeta: 4294967295 });
    expect(validarTarjeta(5)).toEqual({ ok: true, tarjeta: 5 });
  });

  it("rejects letters, signs, more than 10 digits, values over 32 bits and empty", () => {
    for (const t of ["", "77a1", "-5", "12.5", "12345678901", "4294967296", "0"]) expect(validarTarjeta(t).ok).toBe(false);
  });
});

describe("estadoAgente", () => {
  const ahora = Date.parse("2026-12-02T15:00:00Z");
  it("is connected within 2 minutes, not answering after that, never without a connection", () => {
    expect(estadoAgente("2026-12-02T14:59:00Z", ahora)).toBe("conectado");
    expect(estadoAgente("2026-12-02T14:58:00Z", ahora)).toBe("conectado");
    expect(estadoAgente("2026-12-02T14:57:59Z", ahora)).toBe("sin_respuesta");
    expect(estadoAgente(null, ahora)).toBe("nunca");
  });
});

describe("resumenCambio", () => {
  const nombres = { puerta: (id: number) => ({ 23: "Tecnologia", 24: "RRHH", 25: "Contabilidad" })[id] ?? `#${id}`, franja: (id: number) => (id === 1 ? "Cualquier hora" : "Oficina") };
  it("describes additions, removals and time profile changes", () => {
    expect(
      resumenCambio(
        { agregar: [{ puerta_id: 23, franja_id: 1 }, { puerta_id: 25, franja_id: 2 }], quitar: [24] },
        nombres,
        [{ puerta_id: 25, franja_id: 1 }, { puerta_id: 24, franja_id: 1 }],
      ),
    ).toBe("+ Tecnologia, Contabilidad → Oficina, − RRHH");
  });
});
