import { describe, expect, it } from "vitest";
import type { CambioToner, Impresora, TonerStock } from "./impresoras";
import {
  CAMBIO_ANTES_MAX,
  CAMBIO_DESPUES_MIN,
  HORAS_VENTANA_CAMBIO,
  agruparPorZona,
  cambioReciente,
  detalleCambioToner,
  detectarCambios,
  esCambioDeCartucho,
  impresorasParaConsumible,
  opcionesStock,
  paginasRendidas,
  salidasSinExistencia,
  stockCompatible,
  suministroConStock,
  textoDisponibles,
  vinculoSuministro,
  type ImpresoraParaStock,
} from "./impresorasStock";

describe("cartridge change rule", () => {
  it("uses ≤ 70 % before and ≥ 95 % after", () => {
    expect(CAMBIO_ANTES_MAX).toBe(70);
    expect(CAMBIO_DESPUES_MIN).toBe(95);
    expect(HORAS_VENTANA_CAMBIO).toBe(6);
  });

  it("is a change only LOW → FULL on toner, ink and drums", () => {
    expect(esCambioDeCartucho({ porcentaje: 70 }, { tipo: "toner", porcentaje: 95 })).toBe(true);
    expect(esCambioDeCartucho({ porcentaje: 3 }, { tipo: "tinta", porcentaje: 100 })).toBe(true);
    expect(esCambioDeCartucho({ porcentaje: 0 }, { tipo: "tambor", porcentaje: 95 })).toBe(true);
    // Thresholds are inclusive on both sides, nothing beyond them.
    expect(esCambioDeCartucho({ porcentaje: 71 }, { tipo: "toner", porcentaje: 100 })).toBe(false);
    expect(esCambioDeCartucho({ porcentaje: 10 }, { tipo: "toner", porcentaje: 94 })).toBe(false);
    // Waste boxes and others are never taken from the warehouse.
    expect(esCambioDeCartucho({ porcentaje: 5 }, { tipo: "residuos", porcentaje: 100 })).toBe(false);
    expect(esCambioDeCartucho({ porcentaje: 5 }, { tipo: "otro", porcentaje: 100 })).toBe(false);
    // Unknown levels or no previous reading: no change.
    expect(esCambioDeCartucho({ porcentaje: null }, { tipo: "toner", porcentaje: 100 })).toBe(false);
    expect(esCambioDeCartucho({ porcentaje: 10 }, { tipo: "toner", porcentaje: null })).toBe(false);
    expect(esCambioDeCartucho(undefined, { tipo: "toner", porcentaje: 100 })).toBe(false);
  });

  it("detects the replaced supplies of a reading by indice", () => {
    const antes = [
      { indice: 1, porcentaje: 8 },
      { indice: 2, porcentaje: 35 },
      { indice: 3, porcentaje: 80 },
      { indice: 4, porcentaje: 2 },
    ];
    const ahora = [
      { indice: 1, nombre: "Black Toner", tipo: "toner" as const, porcentaje: 100 },
      { indice: 2, nombre: "Cyan Toner", tipo: "toner" as const, porcentaje: 30 },
      { indice: 3, nombre: "Magenta Toner", tipo: "toner" as const, porcentaje: 100 },
      { indice: 4, nombre: "Waste Toner Box", tipo: "residuos" as const, porcentaje: 100 },
      { indice: 5, nombre: "Nuevo", tipo: "toner" as const, porcentaje: 100 },
    ];
    expect(detectarCambios(antes, ahora)).toEqual([{ indice: 1, nombre: "Black Toner", tipo: "toner", antes: 8, despues: 100 }]);
    expect(detectarCambios([], ahora)).toEqual([]);
  });

  it("treats a change of the same supply within ±6 h as the same one", () => {
    const cambios = [{ indice: 1, detectadoAt: "2026-12-03T10:00:00Z" }];
    expect(cambioReciente(cambios, 1, "2026-12-03T15:59:00Z")).toBe(true);
    expect(cambioReciente(cambios, 1, "2026-12-03T04:01:00Z")).toBe(true);
    expect(cambioReciente(cambios, 1, "2026-12-03T16:00:00Z")).toBe(false);
    expect(cambioReciente(cambios, 2, "2026-12-03T10:00:00Z")).toBe(false);
    expect(cambioReciente(cambios, 1, Date.parse("2026-12-03T11:00:00Z"))).toBe(true);
    expect(cambioReciente(cambios, 1, "no es fecha")).toBe(false);
  });

  it("counts the pages yielded since the previous change", () => {
    expect(paginasRendidas(45210, 36790)).toBe(8420);
    expect(paginasRendidas(45210, null)).toBeNull();
    expect(paginasRendidas(null, 36790)).toBeNull();
    // A counter that went back (board replaced) says nothing.
    expect(paginasRendidas(100, 36790)).toBeNull();
  });

  it("writes the movement's text", () => {
    expect(detalleCambioToner("RICOH IM C300", "Black Toner", 8, 100)).toBe("Cambio de tóner detectado en RICOH IM C300 (Black Toner): de 8 % a 100 %");
    expect(detalleCambioToner("EPSON EM-C8100", "Cyan Ink", 5, 98, "tinta")).toBe("Cambio de tinta detectado en EPSON EM-C8100 (Cyan Ink): de 5 % a 98 %");
  });

  it("links only cartridges to the warehouse", () => {
    expect(suministroConStock({ tipo: "toner" })).toBe(true);
    expect(suministroConStock({ tipo: "tambor" })).toBe(true);
    expect(suministroConStock({ tipo: "residuos" })).toBe(false);
  });
});

const item = (o: Partial<TonerStock>): TonerStock => ({ id: "x", nombre: "Tóner", modelo: null, compatibleCon: null, total: 1, minimo: 1, activo: true, ...o });

describe("warehouse items for a supply", () => {
  it("matches the printer model against compatible-with, model and name", () => {
    expect(stockCompatible(item({ compatibleCon: "RICOH IM C300, RICOH IM C400" }), "Ricoh IM C400")).toBe(true);
    expect(stockCompatible(item({ compatibleCon: "HP LaserJet M404 / M428" }), "M428")).toBe(true);
    expect(stockCompatible(item({ nombre: "Tóner Samsung Xpress M2020" }), "Samsung Xpress M2020")).toBe(true);
    expect(stockCompatible(item({ compatibleCon: "RICOH IM 430" }), "EPSON EM-C8100")).toBe(false);
    expect(stockCompatible(item({ compatibleCon: "RICOH IM 430" }), null)).toBe(false);
  });

  it("offers the compatible items first, only active ones plus the linked one", () => {
    const stock = [
      item({ id: "a", nombre: "Papel", compatibleCon: null }),
      item({ id: "b", nombre: "Tóner IM 430", compatibleCon: "RICOH IM 430" }),
      item({ id: "c", nombre: "Viejo IM 430", compatibleCon: "RICOH IM 430", activo: false }),
      item({ id: "d", nombre: "Otro viejo", activo: false }),
    ];
    const r = opcionesStock(stock, "RICOH IM 430", "c");
    expect(r.compatibles.map((i) => i.id)).toEqual(["b", "c"]);
    expect(r.otros.map((i) => i.id)).toEqual(["a"]);
  });

  it("says how many are available", () => {
    expect(textoDisponibles(0)).toBe("Sin existencia");
    expect(textoDisponibles(1)).toBe("1 disponible");
    expect(textoDisponibles(4)).toBe("4 disponibles");
  });

  it("lists the exits without stock still waiting for their entry", () => {
    const base = { activoId: "a", indice: 1, suministro: "Black", stockItemId: null, porcentajeAntes: 5, porcentajeDespues: 100, contadorPaginas: null, paginasRendidas: null, detectadoAt: "2026-12-03T10:00:00Z", movimientoId: null };
    const cambios: CambioToner[] = [
      { ...base, id: "1", sinExistencia: true, regularizadoAt: null },
      { ...base, id: "2", sinExistencia: true, regularizadoAt: "2026-12-03T12:00:00Z" },
      { ...base, id: "3", sinExistencia: false, regularizadoAt: null },
    ];
    expect(salidasSinExistencia(cambios).map((c) => c.id)).toEqual(["1"]);
  });
});

describe("zones", () => {
  const imp = (activoId: string, ubicacionId: string | null, contactoId: string | null = null) => ({ activoId, ubicacionId, contactoId }) as Impresora;
  const zonas = [
    { id: "z2", nombre: "Recursos Humanos" },
    { id: "z1", nombre: "Contabilidad" },
    { id: "z3", nombre: "Almacén" },
  ];

  it("groups printers by zone (by name), with 'Sin zona' last and the people-assigned count", () => {
    const g = agruparPorZona([imp("a", "z2"), imp("b", null, "c1"), imp("c", "z1", "c2"), imp("d", "z2"), imp("e", "borrada")], zonas);
    expect(g.map((x) => [x.zona?.nombre ?? null, x.impresoras.map((i) => i.activoId), x.conPersona])).toEqual([
      ["Contabilidad", ["c"], 1],
      ["Recursos Humanos", ["a", "d"], 0],
      [null, ["b", "e"], 1],
    ]);
  });

  it("lists empty zones too for the Zonas view", () => {
    expect(agruparPorZona([], zonas, { vacias: true }).map((x) => x.zona?.nombre)).toEqual(["Almacén", "Contabilidad", "Recursos Humanos"]);
  });
});

describe("assigning a consumable to a printer", () => {
  const imp = (activoId: string, nombre: string, modelo: string | null, modeloReportado: string | null = null): ImpresoraParaStock => ({
    activoId,
    nombre,
    modelo,
    modeloReportado,
    ip: "192.168.30.1",
    ubicacion: null,
    suministros: [],
  });
  const impresoras = [
    imp("i1", "RICOH RRHH", "RICOH IM 430"),
    imp("i2", "EPSON EM-C8100", "EPSON WorkForce Enterprise EM-C8100"),
    imp("i3", "Kexford", null, "RICOH IM 430"),
    imp("i4", "Almacén", "Samsung Xpress M2020", "RICOH IM 430"),
  ];

  it("offers the printers the item is compatible with first (the reported model only without an inventory one), each group by name", () => {
    const r = impresorasParaConsumible(impresoras, { nombre: "Print Cartridge IM 430", modelo: "418127", compatibleCon: "RICOH IM 430" });
    expect(r.compatibles.map((i) => i.activoId)).toEqual(["i3", "i1"]);
    expect(r.otras.map((i) => i.activoId)).toEqual(["i4", "i2"]);
  });

  it("puts everything under 'otras' when nothing matches", () => {
    const r = impresorasParaConsumible(impresoras, { nombre: "Papel térmico", modelo: null, compatibleCon: null });
    expect(r.compatibles).toEqual([]);
    expect(r.otras).toHaveLength(4);
  });

  it("tells whether a supply already uses the item, another one or none", () => {
    expect(vinculoSuministro({ stockItemId: "stk-1" }, "stk-1")).toBe("este");
    expect(vinculoSuministro({ stockItemId: "stk-2" }, "stk-1")).toBe("otro");
    expect(vinculoSuministro({ stockItemId: null }, "stk-1")).toBe("libre");
    expect(vinculoSuministro({}, "stk-1")).toBe("libre");
  });
});
