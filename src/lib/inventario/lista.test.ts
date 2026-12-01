import { describe, expect, it } from "vitest";
import {
  FILTROS_ACTIVOS_INICIALES,
  esTelefonoIp,
  filasPersonas,
  filtrarActivos,
  kpis,
  sinAcentos,
  type FiltrosActivos,
} from "./lista";
import type { Activo, Contacto } from "./tipos";

function activo(o: Partial<Activo> = {}): Activo {
  return {
    id: "a",
    etiqueta: `GB-000${o.id ?? "a"}`,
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
    estado: "disponible",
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
    activo: true,
    inactivoDesde: null,
    ...o,
  };
}

const f = (o: Partial<FiltrosActivos> = {}): FiltrosActivos => ({ ...FILTROS_ACTIVOS_INICIALES, ...o });
const ids = (as: Activo[]) => as.map((a) => a.id);

const contactos = [
  contacto({ id: "ana", nombre: "Ana Pérez" }),
  contacto({ id: "luis", nombre: "Luis Gómez", activo: false, inactivoDesde: "2026-11-20T00:00:00Z" }),
  contacto({ id: "zoe", nombre: "Zoe Díaz", activo: false, inactivoDesde: "2026-11-01T00:00:00Z" }),
];

const activos = [
  activo({
    id: "1",
    nombre: "Laptop Dell",
    modelo: "Latitude 5440",
    etiqueta: "GB-0001",
    serie: "SN123",
    estado: "asignado",
    contactoId: "ana",
    persona: "Ana Pérez",
    acuse: "firmado",
    costo: 50000,
    empresaId: "e1",
    ubicacionId: "u1",
    categoriaId: "k1",
  }),
  activo({
    id: "2",
    nombre: "Teléfono Yealink",
    categoria: "Teléfonos IP",
    mac: "00:15:65:AB:CD:EF",
    estado: "asignado",
    contactoId: "luis",
    persona: "Luis Gómez",
    acuse: "pendiente",
    costo: 5000,
    empresaId: "e2",
  }),
  activo({ id: "3", nombre: "Celular", imei: "356789012345678", imei2: "356789012345679", estado: "disponible", costo: 20000 }),
  activo({ id: "4", nombre: "Monitor viejo", estado: "archivado", costo: 9000 }),
  activo({ id: "5", nombre: "Teléfono recepción", puesto: "Puesto · Ext. 128", estado: "asignado", costo: 4000 }),
];

describe("sinAcentos", () => {
  it("drops accents and case", () => {
    expect(sinAcentos("Teléfonos IP Ñandú")).toBe("telefonos ip nandu");
  });
});

describe("esTelefonoIp", () => {
  it("matches the IP phone category regardless of accents and case", () => {
    expect(esTelefonoIp({ categoria: "Teléfonos IP" })).toBe(true);
    expect(esTelefonoIp({ categoria: "telefonos ip" })).toBe(true);
    expect(esTelefonoIp({ categoria: "Celulares" })).toBe(false);
    expect(esTelefonoIp({ categoria: null })).toBe(false);
  });
});

describe("filtrarActivos", () => {
  it("returns everything with the initial filters", () => {
    expect(ids(filtrarActivos(activos, contactos, f()))).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("searches name, model, tag, serial, person and seat without accents", () => {
    expect(ids(filtrarActivos(activos, contactos, f({ q: "telefono" })))).toEqual(["2", "5"]);
    expect(ids(filtrarActivos(activos, contactos, f({ q: "latitude" })))).toEqual(["1"]);
    expect(ids(filtrarActivos(activos, contactos, f({ q: "gb-0001" })))).toEqual(["1"]);
    expect(ids(filtrarActivos(activos, contactos, f({ q: "sn123" })))).toEqual(["1"]);
    expect(ids(filtrarActivos(activos, contactos, f({ q: "perez" })))).toEqual(["1"]);
    expect(ids(filtrarActivos(activos, contactos, f({ q: "ext. 128" })))).toEqual(["5"]);
  });

  it("searches MAC with or without colons and both IMEIs", () => {
    expect(ids(filtrarActivos(activos, contactos, f({ q: "ab:cd:ef" })))).toEqual(["2"]);
    expect(ids(filtrarActivos(activos, contactos, f({ q: "abcdef" })))).toEqual(["2"]);
    expect(ids(filtrarActivos(activos, contactos, f({ q: "345679" })))).toEqual(["3"]);
  });

  it("filters by empresa, ubicación, categoría and estado", () => {
    expect(ids(filtrarActivos(activos, contactos, f({ empresaId: "e2" })))).toEqual(["2"]);
    expect(ids(filtrarActivos(activos, contactos, f({ ubicacionId: "u1" })))).toEqual(["1"]);
    expect(ids(filtrarActivos(activos, contactos, f({ categoriaId: "k1" })))).toEqual(["1"]);
    expect(ids(filtrarActivos(activos, contactos, f({ estado: "archivado" })))).toEqual(["4"]);
  });

  it("filters by the clicked KPI", () => {
    expect(ids(filtrarActivos(activos, contactos, f({ kpi: "asignados" })))).toEqual(["1", "2", "5"]);
    expect(ids(filtrarActivos(activos, contactos, f({ kpi: "disponibles" })))).toEqual(["3"]);
    expect(ids(filtrarActivos(activos, contactos, f({ kpi: "porRetirar" })))).toEqual(["2"]);
    expect(ids(filtrarActivos(activos, contactos, f({ kpi: "acusesPendientes" })))).toEqual(["2"]);
  });
});

describe("kpis", () => {
  it("counts the cards and sums the cost of what is not archived", () => {
    expect(kpis(activos, contactos)).toEqual({
      totales: 5,
      costoTotal: 79000,
      asignados: 3,
      disponibles: 1,
      porRetirar: 1,
      acusesPendientes: 1,
    });
  });
});

describe("filasPersonas", () => {
  it("lists active people and inactive ones still holding equipment, those first", () => {
    const filas = filasPersonas(contactos, activos);
    expect(filas.map((r) => r.contacto.id)).toEqual(["luis", "ana"]);
    expect(filas[0]).toMatchObject({ acusePendiente: true });
    expect(ids(filas[0].equipos)).toEqual(["2"]);
    expect(filas[1]).toMatchObject({ acusePendiente: false });
    expect(ids(filas[1].equipos)).toEqual(["1"]);
  });

  it("sorts by name with the Spanish collation", () => {
    const cs = [contacto({ id: "o", nombre: "Óscar" }), contacto({ id: "n", nombre: "Nadia" }), contacto({ id: "p", nombre: "Pedro" })];
    expect(filasPersonas(cs, []).map((r) => r.contacto.id)).toEqual(["n", "o", "p"]);
  });
});
