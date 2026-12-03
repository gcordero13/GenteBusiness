import { describe, expect, it } from "vitest";
import {
  agruparPorProveedor,
  claveSuministro,
  clavesEnCotizacion,
  conexionImpresora,
  enCotizacionAbierta,
  enlaceWhatsApp,
  esIPv4,
  estadoSuministro,
  haceTexto,
  impresoraSinRespuesta,
  leerYa,
  mensajeCotizacion,
  normalizarWhatsApp,
  resumenImpresoras,
  suministrosBajos,
  transicionCotizacion,
  whatsappValido,
  type Cotizacion,
  type Impresora,
} from "./impresoras";

const AHORA = Date.parse("2026-12-03T14:00:00Z");
const hace = (h: number) => new Date(AHORA - h * 3_600_000).toISOString();

function impresora(o: Partial<Impresora>): Impresora {
  return {
    activoId: "a1",
    etiqueta: "GSB-01001",
    nombre: "RICOH IM 430 RRHH",
    modelo: "RICOH IM 430",
    fabricante: "Ricoh",
    serie: null,
    empresa: null,
    ip: "192.168.30.75",
    comunidad: "public",
    ubicacionId: null,
    ubicacion: "Recursos Humanos",
    contactoId: null,
    persona: null,
    proveedorId: "p1",
    proveedor: "Suplidora Tóner RD",
    umbral: 15,
    activa: true,
    ultimaLecturaAt: hace(0.2),
    ultimaRespuestaAt: hace(0.2),
    enLinea: true,
    estado: "lista",
    alertas: [],
    modeloReportado: null,
    serieReportada: null,
    contadorPaginas: 1000,
    error: null,
    createdAt: hace(500),
    suministros: [{ indice: 1, nombre: "Black Toner", tipo: "toner", color: "negro", porcentaje: 8, nivel: 8, capacidad: 100 }],
    ...o,
  };
}

function cotizacion(o: Partial<Cotizacion>): Cotizacion {
  return {
    id: "q1",
    proveedorId: "p1",
    proveedor: "Suplidora",
    canal: "whatsapp",
    estado: "enviada",
    items: [{ activo_id: "a1", impresora: "RICOH", modelo: null, suministro_indice: 1, suministro: "Black Toner", porcentaje: 8, cantidad: 1 }],
    mensaje: "",
    monto: null,
    moneda: null,
    notas: null,
    creadoPor: null,
    createdAt: hace(1),
    actualizadoAt: hace(1),
    ...o,
  };
}

describe("esIPv4", () => {
  it("accepts dotted IPv4 addresses", () => {
    expect(esIPv4("192.168.30.136")).toBe(true);
    expect(esIPv4(" 10.0.0.1 ")).toBe(true);
    expect(esIPv4("0.0.0.0")).toBe(true);
    expect(esIPv4("255.255.255.255")).toBe(true);
  });
  it("refuses anything else", () => {
    for (const ip of ["", "192.168.30", "192.168.30.256", "192.168.030.1", "a.b.c.d", "1.2.3.4.5", "192.168.30.1/24", null, undefined]) expect(esIPv4(ip)).toBe(false);
  });
});

describe("normalizarWhatsApp", () => {
  it("keeps only digits and adds the 1 to 10-digit Dominican numbers", () => {
    expect(normalizarWhatsApp("(809) 555-1234")).toBe("18095551234");
    expect(normalizarWhatsApp("829.555.1234")).toBe("18295551234");
    expect(normalizarWhatsApp("849 555 1234")).toBe("18495551234");
    expect(normalizarWhatsApp("+1 809 555 1234")).toBe("18095551234");
    expect(normalizarWhatsApp("+34 612 345 678")).toBe("34612345678");
    // 10 digits but not a Dominican area code: left alone.
    expect(normalizarWhatsApp("3055551234")).toBe("3055551234");
  });
  it("returns null when empty", () => {
    expect(normalizarWhatsApp("")).toBeNull();
    expect(normalizarWhatsApp(" - ")).toBeNull();
    expect(normalizarWhatsApp(null)).toBeNull();
  });
  it("validates the length wa.me accepts", () => {
    expect(whatsappValido("18095551234")).toBe(true);
    expect(whatsappValido("1234567")).toBe(false);
    expect(whatsappValido("1234567890123456")).toBe(false);
  });
});

describe("estadoSuministro", () => {
  it("is low at or under the threshold, unknown without a percentage", () => {
    expect(estadoSuministro(8, 15)).toBe("bajo");
    expect(estadoSuministro(15, 15)).toBe("bajo");
    expect(estadoSuministro(16, 15)).toBe("ok");
    expect(estadoSuministro(0, 15)).toBe("bajo");
    expect(estadoSuministro(null, 15)).toBe("desconocido");
    expect(estadoSuministro(undefined, 15)).toBe("desconocido");
  });
});

describe("impresoraSinRespuesta", () => {
  it("is true after more than 24 h without a successful reading", () => {
    expect(impresoraSinRespuesta(hace(23), AHORA)).toBe(false);
    expect(impresoraSinRespuesta(hace(24.1), AHORA)).toBe(true);
    expect(impresoraSinRespuesta(hace(1), new Date(AHORA))).toBe(false);
  });
  it("counts a never-read printer from when it was added", () => {
    expect(impresoraSinRespuesta(null, AHORA)).toBe(true);
    expect(impresoraSinRespuesta(null, AHORA, hace(2))).toBe(false);
    expect(impresoraSinRespuesta(null, AHORA, hace(30))).toBe(true);
  });
});

describe("leerYa", () => {
  it("asks to read never-read printers and the ones edited after the last reading", () => {
    expect(leerYa(null, hace(1))).toBe(true);
    expect(leerYa(hace(2), hace(1))).toBe(true);
    expect(leerYa(hace(1), hace(2))).toBe(false);
    expect(leerYa(hace(1), null)).toBe(false);
  });
});

describe("conexionImpresora and haceTexto", () => {
  it("tells online, offline, no answer and not read yet apart", () => {
    expect(conexionImpresora(impresora({}), AHORA)).toBe("en_linea");
    expect(conexionImpresora(impresora({ enLinea: false, ultimaLecturaAt: hace(0.1), ultimaRespuestaAt: hace(2) }), AHORA)).toBe("fuera_de_linea");
    expect(conexionImpresora(impresora({ enLinea: false, ultimaRespuestaAt: hace(30) }), AHORA)).toBe("sin_respuesta");
    expect(conexionImpresora(impresora({ ultimaLecturaAt: null, ultimaRespuestaAt: null, createdAt: hace(1) }), AHORA)).toBe("sin_leer");
  });
  it("writes how long ago", () => {
    expect(haceTexto(hace(0), AHORA)).toBe("hace un momento");
    expect(haceTexto(hace(0.2), AHORA)).toBe("hace 12 min");
    expect(haceTexto(hace(3), AHORA)).toBe("hace 3 h");
    expect(haceTexto(hace(24), AHORA)).toBe("hace 1 día");
    expect(haceTexto(hace(72), AHORA)).toBe("hace 3 días");
    expect(haceTexto(null, AHORA)).toBeNull();
  });
});

describe("open quotes", () => {
  it("collects the supplies of open quotes only", () => {
    const claves = clavesEnCotizacion([
      cotizacion({}),
      cotizacion({ id: "q2", estado: "cotizada", items: [{ activo_id: "a2", impresora: "x", modelo: null, suministro_indice: 3, suministro: "Cyan", porcentaje: 5, cantidad: 2 }] }),
      cotizacion({ id: "q3", estado: "comprada", items: [{ activo_id: "a3", impresora: "x", modelo: null, suministro_indice: 1, suministro: "K", porcentaje: 5, cantidad: 1 }] }),
      cotizacion({ id: "q4", estado: "cancelada", items: [{ activo_id: "a4", impresora: "x", modelo: null, suministro_indice: 1, suministro: "K", porcentaje: 5, cantidad: 1 }] }),
    ]);
    expect([...claves].sort()).toEqual(["a1:1", "a2:3"]);
    expect(enCotizacionAbierta([cotizacion({})], "a1", 1)).toBe(true);
    expect(enCotizacionAbierta([cotizacion({})], "a1", 2)).toBe(false);
  });
});

describe("suministrosBajos and resumenImpresoras", () => {
  const lista = [
    impresora({}),
    impresora({
      activoId: "a2",
      nombre: "RICOH IM C300",
      proveedorId: null,
      suministros: [
        { indice: 1, nombre: "Black", tipo: "toner", color: "negro", porcentaje: 60, nivel: null, capacidad: null },
        { indice: 2, nombre: "Cyan", tipo: "toner", color: "cian", porcentaje: 4, nivel: null, capacidad: null },
        { indice: 3, nombre: "Waste", tipo: "residuos", color: null, porcentaje: null, nivel: -3, capacidad: null },
      ],
    }),
    impresora({ activoId: "a3", activa: false }),
    impresora({ activoId: "a4", nombre: "Samsung M2020", enLinea: false, ultimaRespuestaAt: hace(50), suministros: [] }),
  ];

  it("lists low supplies of active printers, lowest first, marking the ones in a quote", () => {
    const bajos = suministrosBajos(lista, new Set([claveSuministro("a1", 1)]));
    expect(bajos.map((b) => [b.clave, b.porcentaje, b.enCotizacion])).toEqual([
      ["a2:2", 4, false],
      ["a1:1", 8, true],
    ]);
    expect(bajos[1]).toMatchObject({ impresora: "RICOH IM 430 RRHH", zona: "Recursos Humanos", proveedorId: "p1" });
  });

  it("sums the KPIs", () => {
    expect(resumenImpresoras(lista, [cotizacion({}), cotizacion({ id: "q9", estado: "comprada" })], AHORA)).toEqual({
      monitoreadas: 3,
      enLinea: 2,
      sinRespuesta: 1,
      tonerBajo: 2,
      porCotizar: 1,
      cotizacionesAbiertas: 1,
    });
  });
});

describe("agruparPorProveedor", () => {
  it("groups by supplier and leaves the ones without supplier last", () => {
    const grupos = agruparPorProveedor([
      { proveedorId: null, n: 1 },
      { proveedorId: "p2", n: 2 },
      { proveedorId: "p1", n: 3 },
      { proveedorId: "p2", n: 4 },
    ]);
    expect(grupos.map((g) => [g.proveedorId, g.items.map((i) => i.n)])).toEqual([
      ["p2", [2, 4]],
      ["p1", [3]],
      [null, [1]],
    ]);
  });
});

describe("mensajeCotizacion and enlaceWhatsApp", () => {
  const mensaje = mensajeCotizacion({
    proveedor: { nombre: "Suplidora Tóner RD", contacto: "Carlos" },
    solicitante: "Gerónimo Cordero",
    items: [
      { impresora: "RICOH IM 430 RRHH", modelo: "RICOH IM 430", zona: "Recursos Humanos", empresa: "Sánchez Business", suministro: "Black Toner CF226A", porcentaje: 8, cantidad: 2 },
      { impresora: "EPSON EM-C8100", modelo: "EPSON EM-C8100", zona: null, suministro: "Cyan Ink", porcentaje: null, cantidad: 0 },
    ],
  });

  it("writes the request in Spanish with every item and the requester", () => {
    expect(mensaje).toContain("Hola, Carlos. Buen día.");
    expect(mensaje).toContain("solicitar cotización de los siguientes suministros:");
    expect(mensaje).toContain("1. Black Toner CF226A — cantidad: 2");
    expect(mensaje).toContain("   Impresora: RICOH IM 430 RRHH (RICOH IM 430)");
    expect(mensaje).toContain("   Ubicación: Sánchez Business · Recursos Humanos");
    expect(mensaje).toContain("   Nivel actual: 8 %");
    // Same model as the name: not repeated; no zone: no line; quantity at least 1.
    expect(mensaje).toContain("2. Cyan Ink — cantidad: 1");
    expect(mensaje).toContain("   Impresora: EPSON EM-C8100\n");
    expect(mensaje).toContain("   Nivel actual: desconocido");
    expect(mensaje.trim().endsWith("Solicitado por: Gerónimo Cordero")).toBe(true);
  });

  it("greets the supplier by name without a contact person, and uses the singular for one item", () => {
    const uno = mensajeCotizacion({ proveedor: { nombre: "Toner Express" }, solicitante: "", items: [{ impresora: "X", modelo: null, zona: null, suministro: "K", porcentaje: 3, cantidad: 1 }] });
    expect(uno).toContain("Hola, Toner Express. Buen día.");
    expect(uno).toContain("cotización del siguiente suministro:");
    expect(uno).toContain("Solicitado por: Departamento de Tecnología");
  });

  it("builds the wa.me link with the encoded message", () => {
    expect(enlaceWhatsApp("809-555-1234", "Hola & adiós\n1 %")).toBe("https://wa.me/18095551234?text=Hola%20%26%20adi%C3%B3s%0A1%20%25");
  });
});

describe("transicionCotizacion", () => {
  it("moves forward and keeps closed quotes closed", () => {
    expect(transicionCotizacion("enviada", "cotizada")).toBe(true);
    expect(transicionCotizacion("enviada", "cancelada")).toBe(true);
    expect(transicionCotizacion("cotizada", "comprada")).toBe(true);
    expect(transicionCotizacion("cotizada", "cotizada")).toBe(true);
    expect(transicionCotizacion("cotizada", "enviada")).toBe(false);
    expect(transicionCotizacion("comprada", "cancelada")).toBe(false);
    expect(transicionCotizacion("cancelada", "enviada")).toBe(false);
  });
});
