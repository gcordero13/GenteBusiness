import { describe, expect, it } from "vitest";
import {
  CAMPOS_IMPORT,
  emparejarContacto,
  leerCsvSnipeIt,
  mapearEncabezados,
  mapearEstado,
  parsearFila,
  planImportacion,
  type CampoImport,
  type FilaImport,
} from "./snipeit";
import type { Categoria, Contacto, Empresa, Ubicacion } from "./tipos";

// A Snipe-IT "Assets" export as it comes out of the UI: English headers, a
// quoted name with a comma, doubled quotes in the notes, CRLF line endings,
// a trailing blank line, and dates/costs in the formats people actually type.
const CSV_SNIPEIT =
  "﻿" +
  [
    "Company,Asset Name,Asset Tag,Model,Model No.,Category,Manufacturer,Serial,Purchase Date,Purchase Cost,Order Number,Supplier,Checked Out To,Email,Location,Notes,Status,Warranty,MAC Address,IMEI,IMEI 2",
    'Gente Business,"Laptop Ana, Contabilidad",GB-0001,Latitude 5440,P137G,Laptops,Dell,5CD1234XYZ,2024-03-15 00:00:00,"RD$ 65,500.00",OC-881,CompuDom,Ana Pérez,ana.perez@gente.do,Oficina Principal,"Cargador ""original"", maletín",Deployed,36 months,AA:BB:CC:00:11:22,,',
    ",,GB-0002,iPhone 14,A2649,Teléfonos,Apple,F2LX99,25/08/2023,$1250.50,,,\"Gómez, Luis\",,Almacén TI,,Deployed,12,,356938035643809,356938035643817",
    "Gente Business,Monitor sala,GB-0003,P2422H,,Monitores,Dell,CN-0ABC,3/14/2022,\"1.250,50\",,,,,Sucursal Santiago,,Ready to Deploy,,,,",
    ",,,,,,,,,,,,,,,,,,,,",
    "",
    "Gente Logística,Switch core,GB-0004,CBS350,,Redes,Cisco,FOC123,2021-13-40,abc,,,Pedro Nadie,,Rack,,Out for Repair,tres años,,,",
    "",
  ].join("\r\n");

// The same kind of export from a Snipe-IT configured in Spanish.
const CSV_ESPANOL = [
  "Etiqueta de activo,Nombre del activo,Modelo,Fabricante,Categoría,Número de serie,Estado,Asignado a,Correo,Ubicación,Compañía,Fecha de compra,Costo de compra,Meses de garantía,Número de orden,Proveedor,Notas,Dirección MAC",
  "GB-0100,Laptop Recepción,ThinkPad E14,Lenovo,laptops,PF3XYZ,Listo para asignar,,,oficina principal,Gente Business,05/02/2024,\"US$ 899.99\",24 meses,OC-12,CompuDom,Nueva,00:1A:2B:3C:4D:5E",
].join("\n");

function contacto(id: string, nombre: string, extra: Partial<Contacto> = {}): Contacto {
  return {
    id,
    nombre,
    email: null,
    puesto: null,
    extension: null,
    departamento: null,
    empresaId: null,
    empresa: null,
    activo: true,
    inactivoDesde: null,
    ...extra,
  };
}

const CONTACTOS: Contacto[] = [
  contacto("c-ana", "Ana Pérez", { email: "Ana.Perez@gente.do" }),
  contacto("c-luis", "Luis Gómez"),
  contacto("c-jose-viejo", "José Martínez", { activo: false, inactivoDesde: "2025-01-01T00:00:00Z" }),
  contacto("c-jose", "José Martínez"),
  contacto("c-maria-1", "María Rodríguez"),
  contacto("c-maria-2", "Maria Rodriguez"),
];

const CATEGORIAS: Categoria[] = [
  { id: "cat-lap", nombre: "Laptops", vidaUtilMeses: 36, icono: "laptop" },
  { id: "cat-tel", nombre: "Telefonos", vidaUtilMeses: 24, icono: "phone" },
];
const UBICACIONES: Ubicacion[] = [
  { id: "u-ofi", nombre: "Oficina Principal", esAlmacen: false },
  { id: "u-alm", nombre: "Almacen TI", esAlmacen: true },
];
const EMPRESAS: Empresa[] = [{ id: "e-gb", nombre: "Gente Business", logoUrl: null }];

function fila(parcial: Partial<FilaImport>): FilaImport {
  return {
    etiqueta: null,
    nombre: null,
    modelo: null,
    fabricante: null,
    categoria: null,
    serie: null,
    mac: null,
    imei: null,
    imei2: null,
    estado: "disponible",
    asignadoA: null,
    emailAsignado: null,
    ubicacion: null,
    empresa: null,
    fechaCompra: null,
    costo: null,
    garantiaMeses: null,
    ordenCompra: null,
    proveedor: null,
    notas: null,
    avisos: [],
    ...parcial,
  };
}

function plan(filas: FilaImport[], existentes: { id: string; etiqueta: string }[] = []) {
  return planImportacion({
    filas,
    existentes,
    contactos: CONTACTOS,
    categorias: CATEGORIAS,
    ubicaciones: UBICACIONES,
    empresas: EMPRESAS,
  });
}

describe("CAMPOS_IMPORT", () => {
  it("lists every importable field once with a Spanish label", () => {
    const campos = CAMPOS_IMPORT.map((c) => c.campo);
    expect(new Set(campos).size).toBe(campos.length);
    expect(campos).toHaveLength(20);
    expect(CAMPOS_IMPORT.find((c) => c.campo === "etiqueta")?.label).toBe("Etiqueta");
    expect(CAMPOS_IMPORT.every((c) => c.label.length > 0)).toBe(true);
  });
});

describe("mapearEncabezados", () => {
  it("recognizes the English Snipe-IT export headers", () => {
    expect(
      mapearEncabezados([
        "Asset Tag",
        "Name",
        "Serial Number",
        "Model",
        "Manufacturer",
        "Category",
        "Status Label",
        "Assigned To",
        "Email",
        "Location",
        "Company",
        "Purchase Date",
        "Cost",
        "Warranty Months",
        "Order Number",
        "Supplier",
        "Notes",
        "MAC",
        "IMEI 1",
        "IMEI 2",
      ]),
    ).toEqual<(CampoImport | null)[]>([
      "etiqueta",
      "nombre",
      "serie",
      "modelo",
      "fabricante",
      "categoria",
      "estado",
      "asignadoA",
      "emailAsignado",
      "ubicacion",
      "empresa",
      "fechaCompra",
      "costo",
      "garantiaMeses",
      "ordenCompra",
      "proveedor",
      "notas",
      "mac",
      "imei",
      "imei2",
    ]);
  });

  it("recognizes Spanish headers ignoring case, accents and punctuation", () => {
    expect(
      mapearEncabezados([
        "ETIQUETA",
        "nombre",
        "Número de Serie",
        "modelo",
        "Fabricante",
        "CATEGORÍA",
        "Estado",
        "Asignado a",
        "Correo",
        "Ubicación",
        "Empresa",
        "Fecha de compra",
        "Costo",
        "Garantía",
        "Orden de compra",
        "Proveedor",
        "Notas",
        "Dirección MAC",
        "IMEI",
      ]),
    ).toEqual([
      "etiqueta",
      "nombre",
      "serie",
      "modelo",
      "fabricante",
      "categoria",
      "estado",
      "asignadoA",
      "emailAsignado",
      "ubicacion",
      "empresa",
      "fechaCompra",
      "costo",
      "garantiaMeses",
      "ordenCompra",
      "proveedor",
      "notas",
      "mac",
      "imei",
    ]);
  });

  it("ignores Model No. when there is a Model column, uses it otherwise", () => {
    expect(mapearEncabezados(["Model No.", "Model"])).toEqual([null, "modelo"]);
    expect(mapearEncabezados(["Model", "Model No."])).toEqual(["modelo", null]);
    expect(mapearEncabezados(["Asset Tag", "Model No."])).toEqual(["etiqueta", "modelo"]);
  });

  it("maps each field at most once and leaves unknown columns unmapped", () => {
    expect(mapearEncabezados(["Name", "Asset Name", "Checkout Type", "", "Purchase Cost", "Cost"])).toEqual([
      "nombre",
      null,
      null,
      null,
      "costo",
      null,
    ]);
  });
});

describe("mapearEstado", () => {
  it.each([
    ["Ready to Deploy", "disponible"],
    ["listo para asignar", "disponible"],
    ["Disponible", "disponible"],
    ["Available", "disponible"],
    ["Deployed", "asignado"],
    ["Asignado", "asignado"],
    ["Checked out", "asignado"],
    ["Pending", "pendiente"],
    ["Pendiente", "pendiente"],
    ["Archived", "archivado"],
    ["ARCHIVADO", "archivado"],
    ["Out for Repair", "en_reparacion"],
    ["Out for Diagnostics", "en_reparacion"],
    ["En reparación", "en_reparacion"],
    ["Broken", "danado"],
    ["Dañado", "danado"],
    ["Defective", "danado"],
    ["Lost", "robado"],
    ["Stolen", "robado"],
    ["Lost/Stolen", "robado"],
    ["Robado", "robado"],
    ["Perdido", "robado"],
  ] as const)("%s → %s", (texto, estado) => {
    expect(mapearEstado(texto)).toEqual({ estado, aviso: null });
  });

  it("treats empty as disponible without a warning", () => {
    expect(mapearEstado(null)).toEqual({ estado: "disponible", aviso: null });
    expect(mapearEstado("   ")).toEqual({ estado: "disponible", aviso: null });
  });

  it("imports an unknown status as pendiente with a warning", () => {
    expect(mapearEstado("En préstamo")).toEqual({
      estado: "pendiente",
      aviso: "Estado desconocido «En préstamo»: se importa como Pendiente",
    });
  });
});

describe("parsearFila", () => {
  const mapa: (CampoImport | null)[] = ["etiqueta", "nombre", "fechaCompra", "costo", "garantiaMeses", "estado", "asignadoA"];
  const parse = (valores: string[]) => parsearFila(valores, mapa);

  it("trims values and turns empty cells and missing trailing cells into null", () => {
    const f = parsearFila(["  GB-1 ", "   ", "x"], ["etiqueta", "nombre", null]);
    expect(f.etiqueta).toBe("GB-1");
    expect(f.nombre).toBeNull();
    expect(f.notas).toBeNull();
    expect(parsearFila(["GB-1"], ["etiqueta", "notas"]).notas).toBeNull();
  });

  it.each([
    ["2024-03-15", "2024-03-15"],
    ["2024-03-15 08:30:00", "2024-03-15"],
    ["25/08/2023", "2023-08-25"],
    ["3/14/2022", "2022-03-14"],
    ["05/02/2024", "2024-02-05"],
    ["1/2/2024", "2024-02-01"],
  ])("reads the purchase date %s as %s", (texto, esperado) => {
    const f = parse(["GB-1", "x", texto, "", "", "", ""]);
    expect(f.fechaCompra).toBe(esperado);
    expect(f.avisos).toEqual([]);
  });

  it.each(["2021-13-40", "31/02/2024", "13/13/2024", "ayer"])("rejects the date %s with a warning", (texto) => {
    const f = parse(["GB-1", "x", texto, "", "", "", ""]);
    expect(f.fechaCompra).toBeNull();
    expect(f.avisos).toEqual([`Fecha de compra no válida: ${texto}`]);
  });

  it.each([
    ["1250", 1250],
    ["$1250.50", 1250.5],
    ["1,250.50", 1250.5],
    ["1.250,50", 1250.5],
    ["RD$ 65,500.00", 65500],
    ["US$ 899.99", 899.99],
    ["1,250,000", 1250000],
    ["1.250.000", 1250000],
    ["899,99", 899.99],
  ])("reads the cost %s as %s", (texto, esperado) => {
    const f = parse(["GB-1", "x", "", texto, "", "", ""]);
    expect(f.costo).toBe(esperado);
    expect(f.avisos).toEqual([]);
  });

  it("rejects a cost that is not a number with a warning", () => {
    const f = parse(["GB-1", "x", "", "abc", "", "", ""]);
    expect(f.costo).toBeNull();
    expect(f.avisos).toEqual(["Costo no válido: abc"]);
  });

  it.each([
    ["36", 36],
    ["36 months", 36],
    ["36 meses", 36],
    ["12 Month", 12],
  ])("reads the warranty %s as %s months", (texto, esperado) => {
    expect(parse(["GB-1", "x", "", "", texto, "", ""]).garantiaMeses).toBe(esperado);
  });

  it("rejects a warranty that is not a number of months with a warning", () => {
    const f = parse(["GB-1", "x", "", "", "tres años", "", ""]);
    expect(f.garantiaMeses).toBeNull();
    expect(f.avisos).toEqual(["Garantía no válida: tres años"]);
  });

  it("maps the status and carries its warning", () => {
    expect(parse(["GB-1", "x", "", "", "", "Archived", ""]).estado).toBe("archivado");
    const f = parse(["GB-1", "x", "", "", "", "Prestado", ""]);
    expect(f.estado).toBe("pendiente");
    expect(f.avisos).toEqual(["Estado desconocido «Prestado»: se importa como Pendiente"]);
  });

  it("is asignado when there is an assignee and no status", () => {
    expect(parse(["GB-1", "x", "", "", "", "", "Ana Pérez"]).estado).toBe("asignado");
    expect(parse(["GB-1", "x", "", "", "", "", ""]).estado).toBe("disponible");
  });

  it("is asignado when there is an assignee and a deployable status, as Snipe-IT keeps Ready to Deploy on checked-out assets", () => {
    expect(parse(["GB-1", "x", "", "", "", "Ready to Deploy", "Ana Pérez"]).estado).toBe("asignado");
    expect(parse(["GB-1", "x", "", "", "", "Out for Repair", "Ana Pérez"]).estado).toBe("en_reparacion");
  });
});

describe("emparejarContacto", () => {
  it("matches by email first, ignoring case", () => {
    expect(emparejarContacto("Otro Nombre", " ana.perez@GENTE.do ", CONTACTOS)?.id).toBe("c-ana");
  });

  it("falls back to the full name, ignoring accents, case and extra spaces", () => {
    expect(emparejarContacto("  luis   gomez ", null, CONTACTOS)?.id).toBe("c-luis");
    expect(emparejarContacto("Ana Perez", "nadie@gente.do", CONTACTOS)?.id).toBe("c-ana");
  });

  it("accepts the 'Apellido, Nombre' order", () => {
    expect(emparejarContacto("Gómez, Luis", null, CONTACTOS)?.id).toBe("c-luis");
  });

  it("prefers the active contact when several share the name", () => {
    expect(emparejarContacto("Jose Martinez", null, CONTACTOS)?.id).toBe("c-jose");
  });

  it("returns null when the name is still ambiguous or unknown", () => {
    expect(emparejarContacto("María Rodríguez", null, CONTACTOS)).toBeNull();
    expect(emparejarContacto("Pedro Nadie", null, CONTACTOS)).toBeNull();
    expect(emparejarContacto(null, null, CONTACTOS)).toBeNull();
  });
});

describe("planImportacion", () => {
  it("creates new rows and updates the ones whose tag already exists, ignoring case", () => {
    const r = plan([fila({ etiqueta: "GB-1", nombre: "Laptop" }), fila({ etiqueta: "gb-2", nombre: "Monitor" })], [
      { id: "a-2", etiqueta: "GB-2" },
    ]);
    expect(r.filas.map((f) => [f.numero, f.accion, f.activoId])).toEqual([
      [1, "nueva", null],
      [2, "actualizar", "a-2"],
    ]);
    expect(r.resumen).toEqual({ nuevas: 1, actualizar: 1, omitidas: 0, conAvisos: 0 });
  });

  it("omits a row with neither tag nor name", () => {
    const r = plan([fila({ modelo: "Latitude" })]);
    expect(r.filas[0].accion).toBe("omitir");
    expect(r.filas[0].avisos).toEqual(["Fila sin etiqueta ni nombre"]);
    expect(r.resumen.omitidas).toBe(1);
  });

  it("falls back to the model and then the tag for the name", () => {
    const r = plan([fila({ etiqueta: "GB-1", modelo: "Latitude 5440" }), fila({ etiqueta: "GB-2" })]);
    expect(r.filas.map((f) => f.nombre)).toEqual(["Latitude 5440", "GB-2"]);
  });

  it("omits later rows that repeat a tag of the file", () => {
    const r = plan([fila({ etiqueta: "GB-1", nombre: "A" }), fila({ etiqueta: "gb-1", nombre: "B" })]);
    expect(r.filas.map((f) => f.accion)).toEqual(["nueva", "omitir"]);
    expect(r.filas[1].avisos).toEqual(["Etiqueta repetida en el archivo"]);
  });

  it("assigns to the matched contact only while the asset is asignado", () => {
    const r = plan([
      fila({ etiqueta: "GB-1", estado: "asignado", asignadoA: "Ana Pérez" }),
      fila({ etiqueta: "GB-2", estado: "en_reparacion", asignadoA: "Ana Pérez" }),
    ]);
    expect(r.filas.map((f) => [f.contactoId, f.estado])).toEqual([
      ["c-ana", "asignado"],
      [null, "en_reparacion"],
    ]);
    expect(r.resumen.conAvisos).toBe(0);
  });

  it("leaves an unknown assignee unassigned with a warning", () => {
    const r = plan([
      fila({ etiqueta: "GB-1", estado: "asignado", asignadoA: "Pedro Nadie" }),
      fila({ etiqueta: "GB-2", estado: "danado", emailAsignado: "x@y.do" }),
    ]);
    expect(r.filas.map((f) => [f.contactoId, f.estado])).toEqual([
      [null, "disponible"],
      [null, "danado"],
    ]);
    expect(r.filas[0].avisos).toEqual(["No se encontró a «Pedro Nadie» en la Agenda: queda sin asignar"]);
    expect(r.filas[1].avisos).toEqual(["No se encontró a «x@y.do» en la Agenda: queda sin asignar"]);
    expect(r.resumen.conAvisos).toBe(2);
  });

  it("matches the company ignoring accents and warns about an unknown one", () => {
    const r = plan([
      fila({ etiqueta: "GB-1", empresa: "GENTE business" }),
      fila({ etiqueta: "GB-2", empresa: "Gente Logística" }),
    ]);
    expect(r.filas.map((f) => f.empresaId)).toEqual(["e-gb", null]);
    expect(r.filas[1].avisos).toEqual(["Empresa «Gente Logística» no existe: queda sin empresa"]);
  });

  it("lists the categories and locations to create once, in first-seen order", () => {
    const r = plan([
      fila({ etiqueta: "GB-1", categoria: "Redes", ubicacion: "Rack" }),
      fila({ etiqueta: "GB-2", categoria: "Teléfonos", ubicacion: "Almacén TI" }),
      fila({ etiqueta: "GB-3", categoria: "redes", ubicacion: "Sucursal Santiago" }),
      fila({ etiqueta: "GB-4", categoria: "Impresoras", ubicacion: "rack" }),
      fila({ categoria: "Fantasma" }),
    ]);
    expect(r.categoriasNuevas).toEqual(["Redes", "Impresoras"]);
    expect(r.ubicacionesNuevas).toEqual(["Rack", "Sucursal Santiago"]);
  });

  it("does not mutate the warnings of the input rows", () => {
    const entrada = fila({ etiqueta: "GB-1", empresa: "Nadie" });
    plan([entrada]);
    expect(entrada.avisos).toEqual([]);
  });
});

describe("leerCsvSnipeIt", () => {
  it("reads an English Snipe-IT export end to end", () => {
    const { encabezados, mapa, filas } = leerCsvSnipeIt(CSV_SNIPEIT);
    expect(encabezados[0]).toBe("Company");
    expect(mapa).toEqual([
      "empresa",
      "nombre",
      "etiqueta",
      "modelo",
      null,
      "categoria",
      "fabricante",
      "serie",
      "fechaCompra",
      "costo",
      "ordenCompra",
      "proveedor",
      "asignadoA",
      "emailAsignado",
      "ubicacion",
      "notas",
      "estado",
      "garantiaMeses",
      "mac",
      "imei",
      "imei2",
    ]);
    expect(filas).toHaveLength(4);

    expect(filas[0]).toEqual(
      fila({
        empresa: "Gente Business",
        nombre: "Laptop Ana, Contabilidad",
        etiqueta: "GB-0001",
        modelo: "Latitude 5440",
        categoria: "Laptops",
        fabricante: "Dell",
        serie: "5CD1234XYZ",
        fechaCompra: "2024-03-15",
        costo: 65500,
        ordenCompra: "OC-881",
        proveedor: "CompuDom",
        asignadoA: "Ana Pérez",
        emailAsignado: "ana.perez@gente.do",
        ubicacion: "Oficina Principal",
        notas: 'Cargador "original", maletín',
        estado: "asignado",
        garantiaMeses: 36,
        mac: "AA:BB:CC:00:11:22",
      }),
    );
    expect(filas[1]).toMatchObject({
      etiqueta: "GB-0002",
      nombre: null,
      fechaCompra: "2023-08-25",
      costo: 1250.5,
      asignadoA: "Gómez, Luis",
      imei: "356938035643809",
      imei2: "356938035643817",
    });
    expect(filas[2]).toMatchObject({ fechaCompra: "2022-03-14", costo: 1250.5, estado: "disponible", avisos: [] });
    expect(filas[3]).toMatchObject({
      fechaCompra: null,
      costo: null,
      garantiaMeses: null,
      estado: "en_reparacion",
      avisos: ["Fecha de compra no válida: 2021-13-40", "Costo no válido: abc", "Garantía no válida: tres años"],
    });
  });

  it("plans the English export against the app's data", () => {
    const { filas } = leerCsvSnipeIt(CSV_SNIPEIT);
    const r = plan(filas, [{ id: "a-3", etiqueta: "gb-0003" }]);
    expect(r.filas.map((f) => [f.numero, f.accion, f.nombre, f.contactoId, f.estado, f.empresaId])).toEqual([
      [1, "nueva", "Laptop Ana, Contabilidad", "c-ana", "asignado", "e-gb"],
      [2, "nueva", "iPhone 14", "c-luis", "asignado", null],
      [3, "actualizar", "Monitor sala", null, "disponible", "e-gb"],
      [4, "nueva", "Switch core", null, "en_reparacion", null],
    ]);
    expect(r.filas[3].avisos).toEqual([
      "Fecha de compra no válida: 2021-13-40",
      "Costo no válido: abc",
      "Garantía no válida: tres años",
      "No se encontró a «Pedro Nadie» en la Agenda: queda sin asignar",
      "Empresa «Gente Logística» no existe: queda sin empresa",
    ]);
    expect(r.categoriasNuevas).toEqual(["Monitores", "Redes"]);
    expect(r.ubicacionesNuevas).toEqual(["Sucursal Santiago", "Rack"]);
    expect(r.resumen).toEqual({ nuevas: 3, actualizar: 1, omitidas: 0, conAvisos: 1 });
  });

  it("reads an export with Spanish headers", () => {
    const { mapa, filas } = leerCsvSnipeIt(CSV_ESPANOL);
    expect(mapa).toEqual([
      "etiqueta",
      "nombre",
      "modelo",
      "fabricante",
      "categoria",
      "serie",
      "estado",
      "asignadoA",
      "emailAsignado",
      "ubicacion",
      "empresa",
      "fechaCompra",
      "costo",
      "garantiaMeses",
      "ordenCompra",
      "proveedor",
      "notas",
      "mac",
    ]);
    expect(filas).toEqual([
      fila({
        etiqueta: "GB-0100",
        nombre: "Laptop Recepción",
        modelo: "ThinkPad E14",
        fabricante: "Lenovo",
        categoria: "laptops",
        serie: "PF3XYZ",
        estado: "disponible",
        ubicacion: "oficina principal",
        empresa: "Gente Business",
        fechaCompra: "2024-02-05",
        costo: 899.99,
        garantiaMeses: 24,
        ordenCompra: "OC-12",
        proveedor: "CompuDom",
        notas: "Nueva",
        mac: "00:1A:2B:3C:4D:5E",
      }),
    ]);
    const r = plan(filas);
    expect(r.categoriasNuevas).toEqual([]);
    expect(r.ubicacionesNuevas).toEqual([]);
  });

  it("returns nothing for an empty file", () => {
    expect(leerCsvSnipeIt("")).toEqual({ encabezados: [], mapa: [], filas: [] });
    expect(leerCsvSnipeIt("﻿\r\n\r\n")).toEqual({ encabezados: [], mapa: [], filas: [] });
  });
});
