import { describe, expect, it } from "vitest";
import type { Suministro, TonerStock } from "./impresoras";
import {
  avisoConsumible,
  claveModelo,
  colorDeTexto,
  columnasToner,
  consumoDelAlmacen,
  encajaPorModelo,
  modeloImpresora,
  modelosConocidos,
  normalizarModelos,
  opcionesModelos,
  parecidoModelo,
  sugerirModelos,
  textoImpresoras,
  tipoDeTexto,
  tonerParaSuministro,
  usosDelAlmacen,
  type ImpresoraConSuministros,
} from "./tonerModelo";

// The real printers of 2026-12-03: the inventory model is hand-typed and
// inconsistent, the SNMP-reported one is reliable.
const s = (indice: number, nombre: string, color: Suministro["color"], porcentaje: number | null, tipo: Suministro["tipo"] = "toner", stockItemId: string | null = null): Suministro => ({
  indice,
  nombre,
  tipo,
  color,
  porcentaje,
  nivel: porcentaje,
  capacidad: 100,
  stockItemId,
});
const color = (black: number, link: string | null = null) => [
  s(1, "Black Toner", "negro", black, "toner", link),
  s(2, "Cyan Toner", "cian", 40),
  s(3, "Magenta Toner", "magenta", 55),
  s(4, "Yellow Toner", "amarillo", 61),
  s(5, "Waste Toner Bottle", null, null, "residuos"),
];
const imp = (activoId: string, nombre: string, modelo: string | null, modeloReportado: string | null, suministros: Suministro[]): ImpresoraConSuministros => ({
  activoId,
  nombre,
  modelo,
  modeloReportado,
  suministros,
});
const IMPRESORAS: ImpresoraConSuministros[] = [
  imp("c300-a", "RICOH IM C300 Tecnología", "RICO IM 300", "RICOH IM C300", color(62)),
  imp("c300-b", "RICOH IM C300 Contabilidad", "RICOH IM300", "RICOH IM C300", color(18)),
  imp("c300-c", "RICOH IM C300 Gerencia", null, "RICOH IM C300", color(90)),
  imp("c2010-a", "RICOH IM C2010 RRHH", "RICOH 2010", "RICOH IM C2010", color(33)),
  imp("c2010-b", "RICOH IM C2010 Kexford", "RICOH 2010", "RICOH IM C2010", color(71)),
  imp("430-a", "RICOH IM 430 Almacén", "RICOH IM 430", "RICOH IM 430", [s(1, "Print Cartridge Black IM 430", "negro", 41), s(2, "Waste Toner Box", null, 80, "residuos")]),
  imp("430-b", "RICOH IM 430 Ventas", "RICO 430", "RICOH IM 430", [s(1, "Print Cartridge Black IM 430", "negro", 8)]),
  imp("hp", "HP M127fn Recepción", "HP Laserjet Pro MFP M127fn", "HP LaserJet Pro MFP M127fn", [s(1, "Black Cartridge HP CF283A", null, 47)]),
];

const item = (o: Partial<TonerStock> & Pick<TonerStock, "id">): TonerStock => ({
  nombre: o.id,
  modelo: null,
  compatibleCon: null,
  total: 2,
  minimo: 1,
  activo: true,
  modelosImpresora: [],
  colorToner: null,
  tipoSuministro: null,
  ...o,
});
const NEGRO_C300 = item({ id: "negro-c300", nombre: "Tóner negro RICOH IM C300", modelosImpresora: ["RICOH IM C300"], colorToner: "negro", tipoSuministro: "toner" });
const CIAN_C300 = item({ id: "cian-c300", nombre: "Tóner cian RICOH IM C300", modelosImpresora: ["RICOH IM C300"], colorToner: "cian", tipoSuministro: "toner" });
const NEGRO_430 = item({ id: "negro-430", nombre: "Print Cartridge IM 430", modelosImpresora: ["RICOH IM 430"], colorToner: "negro" });
const HP = item({ id: "hp-83a", nombre: "Tóner HP 83A", compatibleCon: "HP Laserjet Pro MFP M127fn", modelosImpresora: ["HP LaserJet Pro MFP M127fn"], tipoSuministro: "toner" });
const STOCK = [NEGRO_C300, CIAN_C300, NEGRO_430, HP];
const de = (id: string) => IMPRESORAS.find((i) => i.activoId === id)!;

describe("model keys", () => {
  it("normalizes a model: uppercase, no accents, letters and digits, single spaces", () => {
    expect(claveModelo("  Ricoh  IM C300 ")).toBe("RICOH IM C300");
    expect(claveModelo("HP LaserJet Pro MFP M127fn")).toBe("HP LASERJET PRO MFP M127FN");
    expect(claveModelo("EPSON EM-C8100")).toBe("EPSON EM C8100");
    expect(claveModelo("Impresión térmica")).toBe("IMPRESION TERMICA");
    expect(claveModelo(null)).toBe("");
  });

  it("takes the printer's model from what it reports, else from the inventory", () => {
    expect(modeloImpresora({ modelo: "RICO IM 300", modeloReportado: "RICOH IM C300" })).toEqual({ clave: "RICOH IM C300", etiqueta: "RICOH IM C300" });
    expect(modeloImpresora({ modelo: "RICOH 2010", modeloReportado: "  " })).toEqual({ clave: "RICOH 2010", etiqueta: "RICOH 2010" });
    expect(modeloImpresora({ modelo: null, modeloReportado: null })).toBeNull();
  });

  it("stores models as unique keys", () => {
    expect(normalizarModelos(["RICOH IM C300", "ricoh im c300", "", null, "HP LaserJet Pro MFP M127fn"])).toEqual(["RICOH IM C300", "HP LASERJET PRO MFP M127FN"]);
    expect(normalizarModelos(Array.from({ length: 30 }, (_, n) => `M${n}`))).toHaveLength(20);
    expect(encajaPorModelo(HP, de("hp"))).toBe(true);
    expect(encajaPorModelo(HP, de("c300-a"))).toBe(false);
  });
});

describe("tonerParaSuministro", () => {
  it("the three IM C300 share the black item by model", () => {
    for (const id of ["c300-a", "c300-b", "c300-c"]) {
      const i = de(id);
      expect(tonerParaSuministro(i, i.suministros[0], STOCK)).toEqual({ itemId: "negro-c300", item: NEGRO_C300, origen: "modelo", ambiguo: [] });
      expect(tonerParaSuministro(i, i.suministros[1], STOCK).itemId).toBe("cian-c300");
    }
    // No magenta item yet, and the waste bottle is never resolved.
    expect(tonerParaSuministro(de("c300-a"), de("c300-a").suministros[2], STOCK)).toEqual({ itemId: null, item: null, origen: null, ambiguo: [] });
    expect(tonerParaSuministro(de("c300-a"), de("c300-a").suministros[4], [...STOCK, item({ id: "x", modelosImpresora: ["RICOH IM C300"], tipoSuministro: "toner" })]).itemId).toBeNull();
  });

  it("the printer's own link wins over the model", () => {
    const i = imp("c300-x", "RICOH IM C300 Excepción", null, "RICOH IM C300", color(20, "otro-item"));
    const otro = item({ id: "otro-item", nombre: "Tóner genérico" });
    expect(tonerParaSuministro(i, i.suministros[0], [...STOCK, otro])).toEqual({ itemId: "otro-item", item: otro, origen: "impresora", ambiguo: [] });
    // Even when the linked item isn't in the list given (the agent keeps the id).
    expect(tonerParaSuministro(i, i.suministros[0], STOCK)).toMatchObject({ itemId: "otro-item", item: null, origen: "impresora" });
  });

  it("two consumables for the same model and color: ambiguous, none used", () => {
    const generico = item({ id: "negro-generico", nombre: "Tóner negro genérico C300", modelosImpresora: ["ricoh im c300"], colorToner: "negro" });
    const r = tonerParaSuministro(de("c300-a"), de("c300-a").suministros[0], [...STOCK, generico]);
    expect(r.itemId).toBeNull();
    expect(r.origen).toBeNull();
    expect(r.ambiguo.map((i) => i.id)).toEqual(["negro-generico", "negro-c300"]);
    // An inactive one doesn't count.
    expect(tonerParaSuministro(de("c300-a"), de("c300-a").suministros[0], [...STOCK, { ...generico, activo: false }]).itemId).toBe("negro-c300");
  });

  it("needs the same color; the type when the item says one", () => {
    const i = de("c300-b");
    expect(tonerParaSuministro(i, i.suministros[3], STOCK).itemId).toBeNull(); // yellow: no item
    const tambor = item({ id: "tambor", modelosImpresora: ["RICOH IM C300"], colorToner: "negro", tipoSuministro: "tambor" });
    expect(tonerParaSuministro(i, i.suministros[0], [tambor]).itemId).toBeNull();
    const drum = s(6, "Photoconductor Unit Black", "negro", 80, "tambor");
    expect(tonerParaSuministro({ ...i, suministros: [...i.suministros, drum] }, drum, [NEGRO_C300, tambor]).itemId).toBe("tambor");
    // Another model's black toner doesn't fit.
    expect(tonerParaSuministro(de("c2010-a"), de("c2010-a").suministros[0], STOCK).itemId).toBeNull();
  });

  it("the HP mono toner without color matches by type", () => {
    const hp = de("hp");
    expect(tonerParaSuministro(hp, hp.suministros[0], STOCK)).toMatchObject({ itemId: "hp-83a", origen: "modelo" });
    expect(tonerParaSuministro(hp, hp.suministros[0], [{ ...HP, tipoSuministro: "tinta" }]).itemId).toBeNull();
    expect(tonerParaSuministro(hp, hp.suministros[0], [{ ...HP, tipoSuministro: null }]).itemId).toBeNull();
    // A mono printer that reports its toner as black still takes a colorless toner item.
    const negro = { ...hp, suministros: [s(1, "Black Cartridge", "negro", 47)] };
    expect(tonerParaSuministro(negro, negro.suministros[0], STOCK).itemId).toBe("hp-83a");
    // On a color printer a colorless item can't pick a color.
    const c300 = de("c300-a");
    expect(tonerParaSuministro(c300, c300.suministros[0], [item({ id: "sin-color", modelosImpresora: ["RICOH IM C300"], tipoSuministro: "toner" })]).itemId).toBeNull();
  });

  it("the IM 430 black item without a type fits by color", () => {
    expect(tonerParaSuministro(de("430-a"), de("430-a").suministros[0], STOCK).itemId).toBe("negro-430");
    expect(tonerParaSuministro(de("430-b"), de("430-b").suministros[0], STOCK).itemId).toBe("negro-430");
  });

  it("without a model nothing is resolved by model", () => {
    const sinModelo = imp("x", "Sin modelo", null, null, [s(1, "Black", "negro", 5)]);
    expect(tonerParaSuministro(sinModelo, sinModelo.suministros[0], STOCK).itemId).toBeNull();
  });
});

describe("known models and suggestions", () => {
  const conocidos = modelosConocidos(IMPRESORAS);

  it("lists the distinct reported models with their printers", () => {
    expect(conocidos.map((m) => [m.etiqueta, m.impresoras])).toEqual([
      ["HP LaserJet Pro MFP M127fn", 1],
      ["RICOH IM 430", 2],
      ["RICOH IM C2010", 2],
      ["RICOH IM C300", 3],
    ]);
    expect(modelosConocidos([{ modelo: "X", activa: false }])).toEqual([]);
    expect(textoImpresoras(0)).toBe("Ninguna impresora");
    expect(textoImpresoras(1)).toBe("1 impresora");
  });

  it("adds the saved models no printer has", () => {
    expect(opcionesModelos(conocidos, ["RICOH IM C300", "Samsung M2020"]).slice(-1)).toEqual([{ clave: "SAMSUNG M2020", etiqueta: "SAMSUNG M2020", impresoras: 0 }]);
    expect(opcionesModelos(conocidos, ["ricoh im c300"])).toHaveLength(4);
  });

  it("suggests the real model for hand-typed ones", () => {
    expect(sugerirModelos("RICO IM 300", conocidos)[0].etiqueta).toBe("RICOH IM C300");
    expect(sugerirModelos("RICOH 2010", conocidos)[0].etiqueta).toBe("RICOH IM C2010");
    expect(sugerirModelos("HP Laserjet Pro MFP M127fn", conocidos)[0].etiqueta).toBe("HP LaserJet Pro MFP M127fn");
    expect(sugerirModelos("RICO 430", conocidos)[0].etiqueta).toBe("RICOH IM 430");
    expect(sugerirModelos("RICOH IM C300 / RICOH 2010", conocidos).map((m) => m.etiqueta).slice(0, 2)).toEqual(["RICOH IM C300", "RICOH IM C2010"]);
    expect(sugerirModelos("Epson L380", conocidos)).toEqual([]);
    expect(sugerirModelos("", conocidos)).toEqual([]);
    expect(parecidoModelo("RICO IM 300", "RICOH IM C300")).toBeGreaterThan(parecidoModelo("RICO IM 300", "RICOH IM 430"));
  });

  it("reads color and type from a name", () => {
    expect(colorDeTexto("Tóner negro RICOH IM C300")).toBe("negro");
    expect(colorDeTexto("Cyan Toner")).toBe("cian");
    expect(colorDeTexto("Tinta amarilla")).toBeNull();
    expect(colorDeTexto("Kit negro y cian")).toBeNull();
    expect(tipoDeTexto("Tóner HP 83A")).toBe("toner");
    expect(tipoDeTexto("Tinta Epson T05A2")).toBe("tinta");
    expect(tipoDeTexto("Drum Unit DR-2400")).toBe("tambor");
    expect(tipoDeTexto("Papel térmico")).toBeNull();
  });
});

describe("usosDelAlmacen and avisos", () => {
  const conocidos = modelosConocidos(IMPRESORAS);

  it("resolves every cartridge of the monitored printers, with the collisions", () => {
    const generico = item({ id: "negro-gen-2010", nombre: "Genérico negro C2010", modelosImpresora: ["RICOH IM C2010"], colorToner: "negro" });
    const original = item({ id: "negro-2010", nombre: "Original negro C2010", modelosImpresora: ["RICOH IM C2010"], colorToner: "negro" });
    const conExcepcion = IMPRESORAS.map((i) => (i.activoId === "c300-c" ? { ...i, suministros: color(90, "hp-83a") } : i));
    const { usos, choques } = usosDelAlmacen(conExcepcion, [...STOCK, generico, original]);
    const de = (itemId: string) => usos.filter((u) => u.itemId === itemId).map((u) => [u.impresora, u.origen]);
    expect(de("negro-c300")).toEqual([
      ["RICOH IM C300 Contabilidad", "modelo"],
      ["RICOH IM C300 Tecnología", "modelo"],
    ]);
    expect(de("hp-83a")).toEqual([
      ["HP M127fn Recepción", "modelo"],
      ["RICOH IM C300 Gerencia", "impresora"],
    ]);
    expect(usos.find((u) => u.itemId === "negro-c300")).toMatchObject({ modelo: "RICOH IM C300", suministro: "Black Toner", indice: 1, color: "negro", porcentaje: 18, activa: true });
    expect(choques.map((c) => [c.impresora, c.items.map((i) => i.id)])).toEqual([
      ["RICOH IM C2010 Kexford", ["negro-gen-2010", "negro-2010"]],
      ["RICOH IM C2010 RRHH", ["negro-gen-2010", "negro-2010"]],
    ]);
  });

  it("flags printer consumables whose models match no monitored printer, with suggestions", () => {
    const legado = item({ id: "l", nombre: "Tóner negro", compatibleCon: "RICO IM 300" });
    expect(avisoConsumible(legado, conocidos)).toEqual({ tipo: "sin_modelo", sugerencias: [expect.objectContaining({ etiqueta: "RICOH IM C300" })] });
    // A model no printer has now.
    const viejo = item({ id: "v", nombre: "Tóner Samsung", modelosImpresora: ["SAMSUNG M2020"], tipoSuministro: "toner" });
    expect(avisoConsumible(viejo, conocidos)).toEqual({ tipo: "sin_modelo", sugerencias: [] });
    // Fits a model but says neither color nor type.
    expect(avisoConsumible(item({ id: "c", modelosImpresora: ["RICOH IM C300"] }), conocidos)).toEqual({ tipo: "sin_color" });
    expect(avisoConsumible(NEGRO_C300, conocidos)).toBeNull();
    expect(avisoConsumible(HP, conocidos)).toBeNull();
    // Paper, inactive items and no monitored printers: nothing to say.
    expect(avisoConsumible(item({ id: "p", nombre: "Papel térmico 80 mm" }), conocidos)).toBeNull();
    expect(avisoConsumible({ ...legado, activo: false }, conocidos)).toBeNull();
    expect(avisoConsumible(legado, [])).toBeNull();
  });
});

describe("consumoDelAlmacen", () => {
  it("adds the own links of printers no longer monitored and groups by item", () => {
    const r = consumoDelAlmacen({
      items: STOCK,
      impresoras: IMPRESORAS,
      usos: [
        // A monitored printer's link is already resolved from its supplies.
        { itemId: "negro-c300", activoId: "c300-a", impresora: "RICOH IM C300 Tecnología", suministro: "Black Toner", indice: 1 },
        { itemId: "negro-c300", activoId: "viejo", impresora: "RICOH IM C300 Almacén", suministro: "Black Toner", indice: 1, color: "negro", porcentaje: 55, activa: false },
      ],
    });
    expect(r.usos.get("negro-c300")?.map((u) => [u.impresora, u.origen, u.activa])).toEqual([
      ["RICOH IM C300 Contabilidad", "modelo", true],
      ["RICOH IM C300 Gerencia", "modelo", true],
      ["RICOH IM C300 Tecnología", "modelo", true],
      ["RICOH IM C300 Almacén", "impresora", false],
    ]);
    expect(r.usos.get("hp-83a")).toHaveLength(1);
    expect(r.conocidos).toHaveLength(4);
    expect(r.choques.size).toBe(0);
  });

  it("without the printers every link counts as its own", () => {
    const r = consumoDelAlmacen({ items: STOCK, usos: [{ itemId: "hp-83a", activoId: "x", impresora: "HP", suministro: "Black" }] });
    expect(r.usos.get("hp-83a")).toEqual([expect.objectContaining({ origen: "impresora", activa: true, indice: null })]);
    expect(r.conocidos).toEqual([]);
  });
});

describe("columnasToner", () => {
  it("writes only the fields given, normalized, and validates them", () => {
    expect(columnasToner({})).toEqual({ fila: {} });
    expect(columnasToner({ modelosImpresora: ["Ricoh IM C300", "RICOH IM C300"], colorToner: "", tipoSuministro: "tambor" })).toEqual({
      fila: { modelos_impresora: ["RICOH IM C300"], color_toner: null, tipo_suministro: "tambor" },
    });
    expect(columnasToner({ colorToner: "verde" as never })).toEqual({ error: "Color no válido." });
    expect(columnasToner({ tipoSuministro: "residuos" as never })).toEqual({ error: "Tipo de suministro no válido." });
    expect(columnasToner({ modelosImpresora: [1 as never] })).toEqual({ error: "Los modelos de impresora no son válidos." });
  });
});
