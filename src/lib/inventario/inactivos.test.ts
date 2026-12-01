import { describe, expect, it } from "vitest";
import { haceDias, inactivosConEquipos, textoAlerta } from "./inactivos";
import type { Activo, Contacto } from "./tipos";

function activo(o: Partial<Activo> = {}): Activo {
  return {
    id: "a",
    etiqueta: "GB-0001",
    nombre: "Laptop",
    modeloId: null,
    modelo: null,
    fabricante: null,
    categoriaId: null,
    categoria: null,
    icono: "laptop",
    vidaUtilMeses: null,
    serie: null,
    mac: null,
    imei: null,
    imei2: null,
    empresaId: null,
    empresa: null,
    ubicacionId: null,
    ubicacion: null,
    estado: "asignado",
    contactoId: null,
    persona: null,
    puesto: null,
    asignadoAt: null,
    prestamoHasta: null,
    actaEntregaId: null,
    acuse: null,
    fechaCompra: null,
    costo: null,
    garantiaMeses: null,
    ordenCompra: null,
    proveedor: null,
    notas: null,
    ...o,
  };
}

function contacto(o: Partial<Contacto> = {}): Contacto {
  return {
    id: "c",
    nombre: "Persona",
    email: null,
    puesto: null,
    extension: null,
    departamento: null,
    empresaId: null,
    empresa: null,
    activo: false,
    inactivoDesde: null,
    ...o,
  };
}

const hoy = new Date("2026-12-01T12:00:00Z");
const telefono = (o: Partial<Activo>) => activo({ categoria: "Teléfonos IP", nombre: "Yealink", ...o });

describe("haceDias", () => {
  it("speaks in days", () => {
    expect(haceDias(0)).toBe("hoy");
    expect(haceDias(1)).toBe("ayer");
    expect(haceDias(5)).toBe("hace 5 días");
  });
});

describe("inactivosConEquipos", () => {
  const contactos = [
    contacto({ id: "ana", nombre: "Ana", activo: true }),
    contacto({ id: "luis", nombre: "Luis", inactivoDesde: "2026-11-28T09:00:00Z" }),
    contacto({ id: "zoe", nombre: "Zoe", inactivoDesde: "2026-11-01T00:00:00Z" }),
    contacto({ id: "sin", nombre: "Sin equipos", inactivoDesde: "2026-10-01T00:00:00Z" }),
    contacto({ id: "nul", nombre: "Sin fecha", inactivoDesde: null }),
  ];
  const activos = [
    activo({ id: "1", contactoId: "ana" }),
    activo({ id: "2", contactoId: "luis" }),
    telefono({ id: "3", contactoId: "luis" }),
    activo({ id: "4", contactoId: "zoe" }),
    telefono({ id: "5", contactoId: "nul" }),
  ];

  it("lists inactive people holding equipment, longest inactive first", () => {
    const r = inactivosConEquipos(contactos, activos, hoy);
    expect(r.map((i) => [i.contacto.id, i.dias])).toEqual([
      ["zoe", 30],
      ["luis", 3],
      ["nul", 0],
    ]);
    const luis = r[1];
    expect(luis.equipos.map((a) => a.id)).toEqual(["2", "3"]);
    expect(luis.telefonosIp.map((a) => a.id)).toEqual(["3"]);
    expect(luis.otros.map((a) => a.id)).toEqual(["2"]);
  });
});

describe("textoAlerta", () => {
  const item = (equipos: Activo[], o: Partial<Contacto> = {}, dias = 3) => {
    const c = contacto({ id: "x", nombre: "Luis Gómez", inactivoDesde: "2026-11-28T00:00:00Z", ...o });
    const r = inactivosConEquipos([c], equipos.map((e) => ({ ...e, contactoId: "x" })), hoy)[0];
    return { ...r, dias };
  };

  it("counts the equipment", () => {
    expect(textoAlerta(item([activo({})]))).toBe(
      "El usuario de Luis Gómez se inactivó hace 3 días y aún tiene 1 equipo asignado",
    );
    expect(textoAlerta(item([activo({ id: "1" }), activo({ id: "2" })], {}, 1))).toBe(
      "El usuario de Luis Gómez se inactivó ayer y aún tiene 2 equipos asignados",
    );
  });

  it("adds the IP phones when there is other equipment too", () => {
    expect(textoAlerta(item([activo({ id: "1" }), telefono({ id: "2" })]))).toBe(
      "El usuario de Luis Gómez se inactivó hace 3 días y aún tiene 1 equipo asignado y 1 teléfono IP",
    );
    expect(textoAlerta(item([activo({ id: "1" }), telefono({ id: "2" }), telefono({ id: "3" })]))).toBe(
      "El usuario de Luis Gómez se inactivó hace 3 días y aún tiene 1 equipo asignado y 2 teléfonos IP",
    );
  });

  it("names the extension when only one IP phone is left", () => {
    expect(textoAlerta(item([telefono({})], { extension: "128" }, 0))).toBe(
      "El usuario de Luis Gómez se inactivó hoy: solo le queda el teléfono IP de la ext. 128",
    );
  });

  it("counts the phones when there are several or no extension", () => {
    expect(textoAlerta(item([telefono({ id: "1" }), telefono({ id: "2" })], { extension: "128" }))).toBe(
      "El usuario de Luis Gómez se inactivó hace 3 días: solo le quedan 2 teléfonos IP sin pasar al puesto",
    );
    expect(textoAlerta(item([telefono({})]))).toBe(
      "El usuario de Luis Gómez se inactivó hace 3 días: solo le queda 1 teléfono IP sin pasar al puesto",
    );
  });
});
