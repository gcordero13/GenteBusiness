import type { CambioToner, DatosImpresoras, Impresora, Suministro, TonerStock } from "@/lib/inventario/impresoras";

// Shared sample data for the Impresoras component tests (real printer names
// and addresses, invented suppliers and people).

const hace = (min: number, desde = Date.now()) => new Date(desde - min * 60_000).toISOString();

const s = (indice: number, nombre: string, color: Suministro["color"], porcentaje: number | null, tipo: Suministro["tipo"] = "toner", stockItemId: string | null = null): Suministro => ({
  indice,
  nombre,
  tipo,
  color,
  porcentaje,
  nivel: porcentaje,
  capacidad: porcentaje === null ? null : 100,
  stockItemId,
});

export function impresoraPrueba(over: Partial<Impresora> = {}): Impresora {
  return {
    activoId: "imp-1",
    etiqueta: "GSB-01101",
    nombre: "RICOH IM C300",
    modelo: "RICOH IM C300",
    fabricante: "Ricoh",
    serie: null,
    empresa: "Sánchez Business & Corp",
    ip: "192.168.30.136",
    comunidad: "public",
    ubicacionId: "z-tec",
    ubicacion: "Tecnología",
    contactoId: null,
    persona: null,
    proveedorId: "prov-1",
    proveedor: "Suplidora de Tóner del Caribe",
    umbral: 15,
    activa: true,
    ultimaLecturaAt: hace(6),
    ultimaRespuestaAt: hace(6),
    enLinea: true,
    estado: "lista",
    alertas: [],
    modeloReportado: "RICOH IM C300",
    serieReportada: "3100R812345",
    contadorPaginas: 45210,
    error: null,
    createdAt: hace(60 * 24 * 30),
    // The C300 toners come from the warehouse by model (no link of their own).
    suministros: [
      s(1, "Black Toner", "negro", 62),
      s(2, "Cyan Toner", "cian", 9),
      s(3, "Magenta Toner", "magenta", 96),
      s(4, "Yellow Toner", "amarillo", 71),
      s(5, "Waste Toner Bottle", null, null, "residuos"),
    ],
    ...over,
  };
}

export function impresorasPrueba(): Impresora[] {
  return [
    impresoraPrueba({ alertas: ["Poco tóner"] }),
    impresoraPrueba({
      activoId: "imp-2",
      etiqueta: "GSB-01102",
      nombre: "RICOH IM 430 RRHH",
      modelo: "RICOH IM 430",
      modeloReportado: "RICOH IM 430",
      ip: "192.168.30.75",
      ubicacionId: "z-rrhh",
      ubicacion: "Recursos Humanos",
      contadorPaginas: 128904,
      ultimaLecturaAt: hace(14),
      ultimaRespuestaAt: hace(14),
      alertas: ["Poco tóner"],
      suministros: [s(1, "Print Cartridge Black IM 430", "negro", 8, "toner", "stk-3"), s(2, "Waste Toner Box", null, 80, "residuos")],
    }),
    impresoraPrueba({
      activoId: "imp-3",
      etiqueta: "GSB-01103",
      nombre: "KEXFORD RICOH IM 430",
      modelo: "RICO 430",
      modeloReportado: "RICOH IM 430",
      empresa: "Kexford",
      ip: "192.168.30.192",
      ubicacionId: null,
      ubicacion: null,
      contactoId: "c-maria",
      persona: "María Pérez",
      contadorPaginas: 87410,
      ultimaLecturaAt: hace(3),
      ultimaRespuestaAt: hace(3),
      suministros: [s(1, "Print Cartridge Black IM 430", "negro", 41, "toner", "stk-3"), s(2, "Waste Toner Box", null, null, "residuos")],
    }),
    impresoraPrueba({
      activoId: "imp-4",
      etiqueta: "GSB-01104",
      nombre: "EPSON EM-C8100",
      modelo: "EPSON WorkForce Enterprise EM-C8100",
      modeloReportado: "EPSON WF-C8190 Series",
      fabricante: "Epson",
      ip: "192.168.30.60",
      ubicacionId: "z-ofi",
      ubicacion: "Oficina principal",
      proveedorId: "prov-2",
      proveedor: "Tintas y Más SRL",
      contadorPaginas: 23077,
      ultimaLecturaAt: hace(21),
      ultimaRespuestaAt: hace(21),
      suministros: [s(1, "Black Ink T05A1", "negro", 34, "tinta"), s(2, "Cyan Ink T05A2", "cian", 5, "tinta"), s(3, "Magenta Ink T05A3", "magenta", 57, "tinta"), s(4, "Yellow Ink T05A4", "amarillo", 13, "tinta")],
    }),
    impresoraPrueba({
      activoId: "imp-5",
      etiqueta: "GSB-01105",
      nombre: "Samsung M2020",
      modelo: "Samsung Xpress M2020",
      modeloReportado: "Samsung M2020 Series",
      fabricante: "Samsung",
      ip: "192.168.31.66",
      ubicacionId: "z-alm",
      ubicacion: "Almacén TI",
      proveedorId: null,
      proveedor: null,
      enLinea: false,
      estado: null,
      contadorPaginas: 9120,
      ultimaLecturaAt: hace(4),
      ultimaRespuestaAt: hace(60 * 24 * 3 + 120),
      error: "Sin respuesta SNMP (2 s, 2 reintentos)",
      suministros: [s(1, "Black Toner MLT-D111S", "negro", 22, "toner", "stk-4")],
    }),
  ];
}

/** Printers taken out of monitoring ("No monitoreadas"). */
export function inactivasPrueba(): Impresora[] {
  return [
    impresoraPrueba({
      activoId: "imp-9",
      etiqueta: "GSB-01109",
      nombre: "HP LaserJet M404 Contabilidad",
      modelo: "HP LaserJet Pro M404dn",
      modeloReportado: "HP LaserJet Pro M404dn",
      fabricante: "HP",
      ip: "192.168.30.88",
      ubicacionId: "z-cont",
      ubicacion: "Contabilidad",
      activa: false,
      desactivadaAt: "2026-11-28T14:30:00Z",
      ultimaLecturaAt: hace(60 * 24 * 6),
      ultimaRespuestaAt: hace(60 * 24 * 6),
      alertas: [],
      suministros: [s(1, "Black Cartridge HP CF258A", "negro", 47)],
    }),
    impresoraPrueba({
      activoId: "imp-10",
      etiqueta: "GSB-01110",
      nombre: "Brother HL-L2350 Recepción",
      modelo: "Brother HL-L2350DW",
      modeloReportado: "Brother HL-L2350DW series",
      fabricante: "Brother",
      ip: "192.168.31.20",
      ubicacionId: null,
      ubicacion: null,
      contactoId: "c-juan",
      persona: "Juan Rodríguez",
      activa: false,
      desactivadaAt: null,
      alertas: [],
      suministros: [s(1, "Toner TN-760", "negro", 12)],
    }),
  ];
}

/** Warehouse consumables (Consumibles tab), with the printer models they fit. */
export function stockPrueba(): TonerStock[] {
  const t = (o: TonerStock): TonerStock => o;
  return [
    t({ id: "stk-1", nombre: "Tóner negro RICOH IM C300", modelo: "842381", compatibleCon: "RICOH IM C300", total: 3, minimo: 2, activo: true, modelosImpresora: ["RICOH IM C300"], colorToner: "negro", tipoSuministro: "toner" }),
    t({ id: "stk-2", nombre: "Tóner cian RICOH IM C300", modelo: "842384", compatibleCon: "RICOH IM C300", total: 2, minimo: 1, activo: true, modelosImpresora: ["RICOH IM C300"], colorToner: "cian", tipoSuministro: "toner" }),
    t({ id: "stk-7", nombre: "Tóner magenta RICOH IM C300", modelo: "842383", compatibleCon: "RICOH IM C300", total: 0, minimo: 1, activo: true, modelosImpresora: ["RICOH IM C300"], colorToner: "magenta", tipoSuministro: "toner" }),
    t({ id: "stk-3", nombre: "Print Cartridge IM 430", modelo: "418127", compatibleCon: "RICOH IM 430", total: 1, minimo: 2, activo: true, modelosImpresora: ["RICOH IM 430"], colorToner: "negro", tipoSuministro: "toner" }),
    t({ id: "stk-4", nombre: "Tóner Samsung MLT-D111S", modelo: "MLT-D111S", compatibleCon: "Samsung Xpress M2020", total: 2, minimo: 1, activo: true, modelosImpresora: [], colorToner: null, tipoSuministro: null }),
    t({ id: "stk-5", nombre: "Tinta cian Epson T05A2", modelo: "T05A2", compatibleCon: "EPSON WorkForce Enterprise EM-C8100", total: 2, minimo: 1, activo: true, modelosImpresora: ["EPSON WF C8190 SERIES"], colorToner: "cian", tipoSuministro: "tinta" }),
    t({ id: "stk-6", nombre: "Papel térmico 80 mm", modelo: null, compatibleCon: null, total: 20, minimo: 5, activo: true }),
  ];
}

/** Cartridge changes detected by the agent, newest first. */
export function cambiosPrueba(): CambioToner[] {
  const c = (o: Partial<CambioToner> & Pick<CambioToner, "id" | "activoId" | "indice" | "suministro" | "detectadoAt">): CambioToner => ({
    stockItemId: null,
    porcentajeAntes: 6,
    porcentajeDespues: 100,
    contadorPaginas: null,
    paginasRendidas: null,
    movimientoId: null,
    sinExistencia: false,
    regularizadoAt: null,
    ...o,
  });
  return [
    c({ id: "cam-1", activoId: "imp-1", indice: 3, suministro: "Magenta Toner", stockItemId: "stk-7", porcentajeAntes: 12, porcentajeDespues: 98, contadorPaginas: 45100, paginasRendidas: 6230, detectadoAt: hace(60 * 5), movimientoId: "mov-2", sinExistencia: true }),
    c({ id: "cam-2", activoId: "imp-4", indice: 2, suministro: "Cyan Ink T05A2", porcentajeAntes: 8, porcentajeDespues: 100, contadorPaginas: 22950, detectadoAt: hace(60 * 26), sinExistencia: true }),
    c({ id: "cam-3", activoId: "imp-1", indice: 1, suministro: "Black Toner", stockItemId: "stk-1", porcentajeAntes: 4, porcentajeDespues: 100, contadorPaginas: 41870, paginasRendidas: 8420, detectadoAt: hace(60 * 24 * 12), movimientoId: "mov-1" }),
    c({ id: "cam-4", activoId: "imp-1", indice: 2, suministro: "Cyan Toner", stockItemId: "stk-2", porcentajeAntes: 9, porcentajeDespues: 100, contadorPaginas: 38870, detectadoAt: hace(60 * 24 * 30), movimientoId: "mov-0", sinExistencia: true, regularizadoAt: hace(60 * 24 * 29) }),
    c({ id: "cam-5", activoId: "imp-1", indice: 1, suministro: "Black Toner", stockItemId: "stk-1", porcentajeAntes: 2, porcentajeDespues: 100, contadorPaginas: 33450, detectadoAt: hace(60 * 24 * 41), movimientoId: "mov-00" }),
  ];
}

export function datosPrueba(over: Partial<DatosImpresoras> = {}): DatosImpresoras {
  return {
    permisos: { ver: true, editar: true },
    impresoras: impresorasPrueba(),
    proveedores: [
      { id: "prov-1", nombre: "Suplidora de Tóner del Caribe", contacto: "Carlos Méndez", whatsapp: "18095551234", correo: "ventas@tonercaribe.example", notas: "Entrega en 24 h en Santo Domingo.", activo: true },
      { id: "prov-2", nombre: "Tintas y Más SRL", contacto: "Laura", whatsapp: null, correo: "cotizaciones@tintasymas.example", notas: null, activo: true },
      { id: "prov-3", nombre: "Office Supply RD", contacto: null, whatsapp: "18295550000", correo: null, notas: null, activo: true },
    ],
    cotizaciones: [
      {
        id: "cot-1",
        proveedorId: "prov-1",
        proveedor: "Suplidora de Tóner del Caribe",
        canal: "whatsapp",
        estado: "enviada",
        items: [{ activo_id: "imp-1", impresora: "RICOH IM C300", modelo: "RICOH IM C300", suministro_indice: 2, suministro: "Cyan Toner", porcentaje: 9, cantidad: 2 }],
        mensaje: "Hola, Carlos Méndez. Buen día.\n\nLes escribimos del Departamento de Tecnología para solicitar cotización del siguiente suministro:\n\n1. Cyan Toner — cantidad: 2",
        monto: null,
        moneda: null,
        notas: null,
        creadoPor: "Gerónimo Cordero",
        createdAt: hace(60 * 26),
        actualizadoAt: hace(60 * 26),
      },
      {
        id: "cot-2",
        proveedorId: "prov-2",
        proveedor: "Tintas y Más SRL",
        canal: "correo",
        estado: "comprada",
        items: [{ activo_id: "imp-4", impresora: "EPSON EM-C8100", modelo: null, suministro_indice: 1, suministro: "Black Ink T05A1", porcentaje: 6, cantidad: 1 }],
        mensaje: "Hola, Laura. Buen día.",
        monto: 6850,
        moneda: "DOP",
        notas: "Llegó el 28 nov.",
        creadoPor: "Gerónimo Cordero",
        createdAt: hace(60 * 24 * 9),
        actualizadoAt: hace(60 * 24 * 5),
      },
    ],
    ubicaciones: [
      { id: "z-alm", nombre: "Almacén TI", descripcion: "Primer piso, cuarto de servidores" },
      { id: "z-ofi", nombre: "Oficina principal", descripcion: "Recepción y gerencia" },
      { id: "z-rrhh", nombre: "Recursos Humanos", descripcion: "Piso 2" },
      { id: "z-tec", nombre: "Tecnología", descripcion: null },
      { id: "z-cont", nombre: "Contabilidad", descripcion: "Piso 2, junto a RRHH" },
    ],
    stock: stockPrueba(),
    cambios: cambiosPrueba(),
    contactos: [
      { id: "c-maria", nombre: "María Pérez", departamento: "Kexford" },
      { id: "c-juan", nombre: "Juan Rodríguez", departamento: "Contabilidad" },
    ],
    activosSinMonitorear: [{ id: "a-hp", etiqueta: "GSB-01120", nombre: "HP LaserJet Pro M402dn", modelo: "HP LaserJet Pro M402dn" }],
    solicitante: { nombre: "Gerónimo Cordero", email: "geronimo@example.com" },
    ...over,
  };
}
