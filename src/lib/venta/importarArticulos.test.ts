import { describe, expect, it } from "vitest";
import {
  buscarEmpresa,
  construirPlantillaXlsx,
  decodificarCsv,
  filaVacia,
  filasDesdeTabla,
  leerCondicion,
  leerFecha,
  leerNumero,
  mapearEncabezados,
  tablaDesdeCsv,
  tablaDesdeXlsx,
  textoCelda,
  validarFila,
  valorCelda,
  type ValoresFila,
} from "./importarArticulos";

const EMPRESAS = [
  { id: "e1", nombre: "Gente Sánchez Business" },
  { id: "e2", nombre: "Kexford Dominicana" },
];
const CTX = { hoy: "2026-12-01", empresas: EMPRESAS };
const ENCABEZADOS = ["Título*", "Categoría*", "Descripción", "Condición*", "Año", "Empresa", "Ubicación / retiro", "Precio (RD$)*", "Cuotas máximas (1-12)", "Cierre (fecha)*"];

const fila = (cambios: Partial<ValoresFila> = {}): ValoresFila => ({
  ...filaVacia(),
  titulo: "Escritorio ejecutivo",
  categoria: "Mobiliario",
  condicion: "Bueno",
  precio: "7400",
  cierre: "2026-12-15",
  ...cambios,
});

describe("mapearEncabezados", () => {
  it("maps the template's headers, whatever their accents, case or marks", () => {
    expect(mapearEncabezados(ENCABEZADOS)).toEqual({
      titulo: 0,
      categoria: 1,
      descripcion: 2,
      condicion: 3,
      anio: 4,
      empresa: 5,
      ubicacion: 6,
      precio: 7,
      cuotas: 8,
      cierre: 9,
    });
    expect(mapearEncabezados(["PRECIO", "titulo", "CATEGORIA", "condicion", "año", "fecha de cierre", "cuotas"])).toEqual({
      precio: 0,
      titulo: 1,
      categoria: 2,
      condicion: 3,
      anio: 4,
      cierre: 5,
      cuotas: 6,
    });
  });

  it("accepts common alternative names and ignores unknown columns", () => {
    expect(mapearEncabezados(["Nombre del artículo", "Notas internas", "Lugar de retiro", "Precio de venta", "Cierre de solicitudes", 42, null])).toEqual({
      titulo: 0,
      ubicacion: 2,
      precio: 3,
      cierre: 4,
    });
  });
});

describe("leerCondicion", () => {
  it("normalizes the three conditions", () => {
    expect(leerCondicion("muy bueno")).toBe("muy_bueno");
    expect(leerCondicion("MUY BUENO")).toBe("muy_bueno");
    expect(leerCondicion("  Muy_bueno ")).toBe("muy_bueno");
    expect(leerCondicion("Bueno")).toBe("bueno");
    expect(leerCondicion("Con detalles")).toBe("con_detalles");
    expect(leerCondicion("con DETALLES")).toBe("con_detalles");
  });

  it("refuses anything else", () => {
    expect(leerCondicion("Excelente")).toBeNull();
    expect(leerCondicion("")).toBeNull();
    expect(leerCondicion(3)).toBeNull();
  });
});

describe("leerFecha", () => {
  it("reads a Date as exceljs gives it (UTC midnight)", () => {
    expect(leerFecha(new Date(Date.UTC(2026, 11, 15)))).toBe("2026-12-15");
  });

  it("reads an Excel serial", () => {
    expect(leerFecha(46371)).toBe("2026-12-15");
    expect(leerFecha(46371.75)).toBe("2026-12-15");
    expect(leerFecha("46371")).toBe("2026-12-15");
  });

  it("reads dates written day first or ISO", () => {
    expect(leerFecha("15/12/2026")).toBe("2026-12-15");
    expect(leerFecha("5/1/2027")).toBe("2027-01-05");
    expect(leerFecha("15-12-26")).toBe("2026-12-15");
    expect(leerFecha("2026-12-15")).toBe("2026-12-15");
    expect(leerFecha("2026-12-15T00:00:00.000Z")).toBe("2026-12-15");
  });

  it("refuses impossible or unreadable dates", () => {
    expect(leerFecha("31/02/2027")).toBeNull();
    expect(leerFecha("12/31/2026")).toBeNull();
    expect(leerFecha("mañana")).toBeNull();
    expect(leerFecha(null)).toBeNull();
    expect(leerFecha(new Date("x"))).toBeNull();
  });
});

describe("leerNumero", () => {
  it("reads prices as people write them", () => {
    expect(leerNumero(7400)).toBe(7400);
    expect(leerNumero("7400")).toBe(7400);
    expect(leerNumero("7,400")).toBe(7400);
    expect(leerNumero("RD$ 7,400")).toBe(7400);
    expect(leerNumero("RD$7,400.50")).toBe(7400.5);
    expect(leerNumero("$ 1,250,000")).toBe(1250000);
    expect(leerNumero("RD 900")).toBe(900);
    expect(leerNumero("7.400")).toBe(7400);
    expect(leerNumero("7.400,50")).toBe(7400.5);
  });

  it("returns null for what isn't a number", () => {
    expect(leerNumero("siete mil")).toBeNull();
    expect(leerNumero("")).toBeNull();
    expect(leerNumero(null)).toBeNull();
    expect(leerNumero("74,00,0")).toBeNull();
  });
});

describe("valorCelda and textoCelda", () => {
  it("flattens exceljs values", () => {
    expect(valorCelda({ richText: [{ text: "Silla " }, { text: "ergonómica" }] })).toBe("Silla ergonómica");
    expect(valorCelda({ formula: "A1*2", result: 14800 })).toBe(14800);
    expect(valorCelda({ text: "Sitio", hyperlink: "https://x" })).toBe("Sitio");
    expect(valorCelda({ error: "#N/A" })).toBeNull();
    expect(valorCelda(undefined)).toBeNull();
  });

  it("turns dates and conditions into what the preview edits", () => {
    expect(textoCelda("cierre", new Date(Date.UTC(2026, 11, 15)))).toBe("2026-12-15");
    expect(textoCelda("cierre", "15/12/2026")).toBe("2026-12-15");
    expect(textoCelda("cierre", "pronto")).toBe("pronto");
    expect(textoCelda("condicion", "MUY BUENO")).toBe("Muy bueno");
    expect(textoCelda("precio", 7400)).toBe("7400");
    expect(textoCelda("titulo", "  Silla  ")).toBe("Silla");
  });
});

describe("buscarEmpresa", () => {
  it("matches by name ignoring accents and case, or by a unique part", () => {
    expect(buscarEmpresa("gente sanchez business", EMPRESAS)?.id).toBe("e1");
    expect(buscarEmpresa("Kexford", EMPRESAS)?.id).toBe("e2");
    expect(buscarEmpresa("Otra SRL", EMPRESAS)).toBeNull();
    // "e" is in both names: ambiguous.
    expect(buscarEmpresa("e", EMPRESAS)).toBeNull();
  });
});

describe("validarFila", () => {
  it("builds publicarArticulo's input from a valid row", () => {
    const r = validarFila(
      fila({ descripcion: "Madera", anio: "2019", empresa: "gente sánchez business", ubicacion: "Almacén", precio: "RD$ 7,400", cuotas: "4", cierre: "15/12/2026" }),
      CTX,
    );
    expect(r.errores).toEqual({});
    expect(r.articulo).toEqual({
      titulo: "Escritorio ejecutivo",
      categoria: "Mobiliario",
      descripcion: "Madera",
      condicion: "bueno",
      anio: 2019,
      companyId: "e1",
      ubicacion: "Almacén",
      precio: 7400,
      cuotasMax: 4,
      cierraEl: "2026-12-15",
    });
  });

  it("suggests the installments by price when Cuotas is empty", () => {
    expect(validarFila(fila({ precio: "1500" }), CTX).articulo?.cuotasMax).toBe(1);
    expect(validarFila(fila({ precio: "4300" }), CTX).articulo?.cuotasMax).toBe(3);
    expect(validarFila(fila({ precio: "7400" }), CTX).articulo?.cuotasMax).toBe(6);
  });

  it("says what is missing", () => {
    const r = validarFila(filaVacia(), CTX);
    expect(r.articulo).toBeNull();
    expect(r.errores).toEqual({
      titulo: "Falta el título",
      categoria: "Falta la categoría",
      condicion: "Falta la condición",
      precio: "Falta el precio",
      cierre: "Falta la fecha de cierre",
    });
  });

  it("explains each wrong value in Spanish", () => {
    const r = validarFila(
      fila({ condicion: "Excelente", anio: "1850", empresa: "Otra SRL", precio: "0", cuotas: "13", cierre: "30/11/2026", titulo: "x".repeat(121) }),
      CTX,
    );
    expect(r.articulo).toBeNull();
    expect(r.errores).toEqual({
      titulo: "El título no puede pasar de 120 caracteres",
      condicion: "«Excelente» no es una condición: usa Muy bueno, Bueno o Con detalles",
      anio: "El año debe estar entre 1900 y 2027",
      empresa: "No encontramos la empresa «Otra SRL»",
      precio: "El precio debe ser mayor que cero",
      cuotas: "Las cuotas deben ser un número entero de 1 a 12",
      cierre: "La fecha de cierre ya pasó",
    });
    expect(validarFila(fila({ precio: "mucho", anio: "2019.5", cierre: "pronto", cuotas: "2.5" }), CTX).errores).toEqual({
      precio: "«mucho» no es un precio válido",
      anio: "El año debe ser un número entero",
      cuotas: "Las cuotas deben ser un número entero de 1 a 12",
      cierre: "No entendemos la fecha «pronto»: usa dd/mm/aaaa",
    });
  });

  it("accepts today as the closing date", () => {
    expect(validarFila(fila({ cierre: "2026-12-01" }), CTX).articulo?.cierraEl).toBe("2026-12-01");
  });
});

describe("filasDesdeTabla", () => {
  it("finds the header (even under a title), skips blank rows and the template's sample", () => {
    const r = filasDesdeTabla([
      ["Artículos para vender"],
      ENCABEZADOS,
      ["Ejemplo: Escritorio ejecutivo en L", "Mobiliario", "", "Bueno", 2019, "", "", 7400, 6, new Date(Date.UTC(2026, 11, 11))],
      ["Silla ergonómica", "Mobiliario", null, "muy bueno", null, null, "Almacén", 2500, null, new Date(Date.UTC(2026, 11, 15))],
      [null, "", "  "],
      ["Camioneta", "Vehículos", "Diésel", "CON DETALLES", 2015, "Kexford", "", "RD$ 650,000", 12, 46371],
    ]);
    expect(r.error).toBeUndefined();
    expect(r.omitidas).toBe(1);
    expect(r.faltantes).toEqual([]);
    expect(r.filas).toEqual([
      {
        numero: 4,
        valores: {
          titulo: "Silla ergonómica",
          categoria: "Mobiliario",
          descripcion: "",
          condicion: "Muy bueno",
          anio: "",
          empresa: "",
          ubicacion: "Almacén",
          precio: "2500",
          cuotas: "",
          cierre: "2026-12-15",
        },
      },
      expect.objectContaining({ numero: 6, valores: expect.objectContaining({ condicion: "Con detalles", precio: "RD$ 650,000", cierre: "2026-12-15", anio: "2015" }) }),
    ]);
  });

  it("reports missing required columns, and files without the template's headers", () => {
    const sinCondicion = filasDesdeTabla([["Título", "Precio"], ["Silla", 900]]);
    expect(sinCondicion.faltantes).toEqual(["Categoría", "Condición", "Cierre"]);
    expect(sinCondicion.filas).toHaveLength(1);
    expect(filasDesdeTabla([["a", "b"], ["c", "d"]]).error).toMatch(/No encontramos los encabezados/);
    expect(filasDesdeTabla([ENCABEZADOS]).error).toBe("El archivo no tiene artículos debajo de los encabezados.");
  });

  it("refuses files that are too long", () => {
    const filas = Array.from({ length: 201 }, (_, i) => [`Silla ${i}`, 900]);
    expect(filasDesdeTabla([["Título", "Precio"], ...filas]).error).toBe("El archivo tiene 201 artículos; importa hasta 200 por vez.");
  });
});

describe("decodificarCsv", () => {
  it("reads UTF-8, and Excel's Windows-1252 CSV with its accents intact", () => {
    expect(decodificarCsv(new TextEncoder().encode("Condición;Año"))).toBe("Condición;Año");
    // "Condición;Año" in Windows-1252: ó = 0xF3, ñ = 0xF1.
    const ansi = Uint8Array.from([...Array.from("Condici", (c) => c.charCodeAt(0)), 0xf3, ...Array.from("n;A", (c) => c.charCodeAt(0)), 0xf1, 0x6f]);
    expect(decodificarCsv(ansi)).toBe("Condición;Año");
  });
});

describe("tablaDesdeCsv", () => {
  it("reads a comma CSV with quoted values and a BOM", () => {
    expect(tablaDesdeCsv('﻿Título,Precio\r\n"Silla, negra","RD$ 7,400"\r\n')).toEqual([
      ["Título", "Precio"],
      ["Silla, negra", "RD$ 7,400"],
    ]);
  });

  it("reads the semicolon CSV that Excel in Spanish saves", () => {
    expect(tablaDesdeCsv('Título;Precio;Cierre\nSilla, negra;7,400;15/12/2026\n"Mesa; redonda";900;16/12/2026')).toEqual([
      ["Título", "Precio", "Cierre"],
      ["Silla, negra", "7,400", "15/12/2026"],
      ["Mesa; redonda", "900", "16/12/2026"],
    ]);
  });
});

describe("plantilla", () => {
  it("writes the Artículos sheet with styled headers, a sample row and drop-downs, plus Instrucciones", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await construirPlantillaXlsx({ empresas: ["Gente Sánchez Business", "Kexford, S.R.L."], hoy: "2026-12-01" }));

    expect(wb.worksheets.map((w) => w.name)).toEqual(["Artículos", "Instrucciones"]);
    const hoja = wb.getWorksheet("Artículos")!;
    expect((hoja.getRow(1).values as unknown[]).slice(1)).toEqual(ENCABEZADOS);
    expect(hoja.getCell("A1").font?.bold).toBe(true);
    expect(hoja.getCell("A2").value).toBe("Ejemplo: Escritorio ejecutivo en L");
    expect(hoja.getCell("J2").value).toEqual(new Date(Date.UTC(2026, 11, 11)));
    expect(hoja.getCell("D3").dataValidation).toMatchObject({ type: "list", formulae: ["Instrucciones!$E$2:$E$4"] });
    expect(hoja.getCell("F3").dataValidation).toMatchObject({ type: "list", formulae: ["Instrucciones!$F$2:$F$3"] });
    expect(hoja.getCell("I3").dataValidation).toMatchObject({ type: "whole", formulae: [1, 12] });

    const instr = wb.getWorksheet("Instrucciones")!;
    expect([2, 3, 4].map((r) => instr.getCell(`E${r}`).value)).toEqual(["Muy bueno", "Bueno", "Con detalles"]);
    expect(instr.getCell("F3").value).toBe("Kexford, S.R.L.");
    expect(instr.getCell("A4").value).toBe("Título");
  });

  it("round-trips: a filled template reads back as articles, without the sample", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await construirPlantillaXlsx({ empresas: ["Gente Sánchez Business"], hoy: "2026-12-01" }));
    const hoja = wb.getWorksheet("Artículos")!;
    hoja.getRow(3).values = ["Nevera", "Electrodomésticos", "Dos puertas", "Muy bueno", 2021, "Gente Sánchez Business", "Cocina", 12000, null, new Date(Date.UTC(2026, 11, 20))];
    const r = filasDesdeTabla(await tablaDesdeXlsx((await wb.xlsx.writeBuffer()) as ArrayBuffer));
    expect(r.omitidas).toBe(1);
    expect(r.filas).toHaveLength(1);
    expect(validarFila(r.filas[0].valores, CTX).articulo).toEqual({
      titulo: "Nevera",
      categoria: "Electrodomésticos",
      descripcion: "Dos puertas",
      condicion: "muy_bueno",
      anio: 2021,
      companyId: "e1",
      ubicacion: "Cocina",
      precio: 12000,
      cuotasMax: 6,
      cierraEl: "2026-12-20",
    });
  });
});
