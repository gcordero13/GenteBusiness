import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearFakeSupabase, type FakeSupabase } from "@/test/fakeSupabase";

let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake }));

const { POST } = await import("./route");

const SECRETO = "secreto-de-prueba";
const A1 = "6f1c0a52-2a0b-4a51-9a3e-7f0c2b7f1d11";
const A2 = "7a2d1b63-3b1c-4b62-8b4f-8f1d3c8e2e22";
const DESCONOCIDA = "11111111-2222-4333-8444-555555555555";

const llamar = (body: unknown, auth: string | null = `Bearer ${SECRETO}`) =>
  POST(
    new Request("https://gente.example.com/api/inventario-ti/agente/impresoras/lecturas", {
      method: "POST",
      headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const lecturaOk = (o: Record<string, unknown> = {}) => ({
  id: A1,
  ok: true,
  error: null,
  leida_at: "2026-12-03T03:30:00Z",
  modelo: "RICOH IM C300",
  serie: "3100R812345",
  contador_paginas: 45210,
  estado: "lista",
  alertas: ["Poco tóner"],
  suministros: [
    { indice: 1, nombre: "Black Toner", tipo: "toner", color: "negro", nivel: 60, capacidad: 100, porcentaje: 60 },
    { indice: 2, nombre: "Cyan Toner", tipo: "toner", color: "cian", nivel: 8, capacidad: 100, porcentaje: 8 },
  ],
  ...o,
});

afterEach(() => vi.useRealTimers());

beforeEach(() => {
  // Readings later than "now" count from now (agent clock ahead): pin the clock.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T16:00:00Z"));
  vi.stubEnv("ACCESS_AGENT_SECRET", SECRETO);
  fake = crearFakeSupabase(
    {
      inv_impresoras: [
        { activo_id: A1, ip: "192.168.30.136", activa: true, ultima_lectura_at: null, ultima_respuesta_at: null, en_linea: null, estado: null, alertas: [], error: "viejo", contador_paginas: null },
        { activo_id: A2, ip: "192.168.31.66", activa: true, ultima_lectura_at: null, ultima_respuesta_at: "2026-12-01T10:00:00Z", en_linea: true, estado: "lista", alertas: [], error: null, contador_paginas: 900 },
      ],
      inv_impresora_suministros: [
        { activo_id: A1, indice: 1, nombre: "Viejo", tipo: "toner", color: "negro", porcentaje: 90 },
        { activo_id: A1, indice: 9, nombre: "Ya no existe", tipo: "otro", color: null, porcentaje: 50 },
        { activo_id: A2, indice: 1, nombre: "Toner Samsung", tipo: "toner", color: "negro", porcentaje: 40 },
      ],
      inv_impresora_lecturas: [{ activo_id: A1, fecha: "2026-12-02", contador_paginas: 45000, niveles: [] }],
    },
    { inv_impresora_lecturas: { pk: ["activo_id", "fecha"] } },
  );
});

describe("POST /api/inventario-ti/agente/impresoras/lecturas", () => {
  it("requires the agent's bearer secret", async () => {
    expect((await llamar({ lecturas: [lecturaOk()] }, null)).status).toBe(401);
    expect(fake.db.inv_impresoras[0].ultima_lectura_at).toBeNull();
  });

  it("refuses malformed bodies", async () => {
    expect((await llamar("no es json")).status).toBe(400);
    expect((await llamar({ lecturas: [{ id: A1 }] })).status).toBe(400);
    expect((await llamar({ lecturas: [lecturaOk({ suministros: [{ nombre: "sin indice" }] })] })).status).toBe(400);
    expect(fake.db.inv_impresoras[0].ultima_lectura_at).toBeNull();
  });

  it("on ok replaces the supplies, updates the printer and upserts the day's row (Dominican date)", async () => {
    const res = await llamar({ lecturas: [lecturaOk()] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(fake.db.inv_impresoras[0]).toMatchObject({
      ultima_lectura_at: "2026-12-03T03:30:00.000Z",
      ultima_respuesta_at: "2026-12-03T03:30:00.000Z",
      en_linea: true,
      estado: "lista",
      alertas: ["Poco tóner"],
      modelo_reportado: "RICOH IM C300",
      serie_reportada: "3100R812345",
      contador_paginas: 45210,
      error: null,
    });
    const deA1 = fake.db.inv_impresora_suministros.filter((s) => s.activo_id === A1);
    expect(deA1.map((s) => [s.indice, s.nombre, s.porcentaje])).toEqual([
      [1, "Black Toner", 60],
      [2, "Cyan Toner", 8],
    ]);
    // The other printer's supplies are untouched.
    expect(fake.db.inv_impresora_suministros.filter((s) => s.activo_id === A2)).toHaveLength(1);
    // 03:30 UTC is still Dec 2 in Santo Domingo: the existing row is replaced.
    expect(fake.db.inv_impresora_lecturas).toEqual([
      {
        activo_id: A1,
        fecha: "2026-12-02",
        contador_paginas: 45210,
        niveles: [
          { indice: 1, nombre: "Black Toner", tipo: "toner", color: "negro", porcentaje: 60 },
          { indice: 2, nombre: "Cyan Toner", tipo: "toner", color: "cian", porcentaje: 8 },
        ],
      },
    ]);
  });

  it("on a failed reading only records the attempt", async () => {
    const res = await llamar({ lecturas: [{ id: A2, ok: false, error: "Sin respuesta SNMP (2 s, 2 reintentos)", leida_at: "2026-12-03T14:00:00Z" }] });
    expect(res.status).toBe(200);
    expect(fake.db.inv_impresoras[1]).toMatchObject({
      ultima_lectura_at: "2026-12-03T14:00:00.000Z",
      ultima_respuesta_at: "2026-12-01T10:00:00Z",
      en_linea: false,
      error: "Sin respuesta SNMP (2 s, 2 reintentos)",
      estado: "lista",
      contador_paginas: 900,
    });
    expect(fake.db.inv_impresora_suministros.filter((s) => s.activo_id === A2)).toHaveLength(1);
    expect(fake.db.inv_impresora_lecturas).toHaveLength(1);
  });

  it("ignores unknown printers and handles several readings in one batch", async () => {
    const res = await llamar({
      lecturas: [lecturaOk({ id: DESCONOCIDA }), lecturaOk({ leida_at: "2026-12-03T15:00:00Z" }), { id: A2, ok: false, error: null }],
    });
    expect(res.status).toBe(200);
    expect(fake.db.inv_impresoras.map((i) => i.activo_id)).toEqual([A1, A2]);
    expect(fake.db.inv_impresora_suministros.some((s) => s.activo_id === DESCONOCIDA)).toBe(false);
    expect(fake.db.inv_impresora_lecturas.map((l) => [l.activo_id, l.fecha])).toEqual([
      [A1, "2026-12-02"],
      [A1, "2026-12-03"],
    ]);
    expect(fake.db.inv_impresoras[1]).toMatchObject({ en_linea: false, error: "La impresora no respondió." });
  });

  it("answers 500 when a write fails", async () => {
    fake.fallar("inv_impresora_suministros", "upsert");
    expect((await llamar({ lecturas: [lecturaOk()] })).status).toBe(500);
  });
});

describe("cartridge changes (toner in the warehouse)", () => {
  const rpcs = () => fake.operaciones.filter((o) => o.op === "rpc");
  // The previous reading: Black at 8 % linked to a stock item, Cyan at 30 % unlinked, waste box at 5 %.
  beforeEach(() => {
    fake.db.inv_impresora_suministros = [
      { activo_id: A1, indice: 1, nombre: "Black Toner", tipo: "toner", color: "negro", porcentaje: 8, stock_item_id: "stk-1" },
      { activo_id: A1, indice: 2, nombre: "Cyan Toner", tipo: "toner", color: "cian", porcentaje: 30, stock_item_id: null },
      { activo_id: A1, indice: 3, nombre: "Waste Toner Box", tipo: "residuos", color: null, porcentaje: 5, stock_item_id: null },
    ];
    fake.db.inv_activos = [{ id: A1, nombre: "RICOH IM C300 Tecnología" }];
    fake.db.inv_impresora_cambios = [];
    fake.alLlamar("inv_registrar_cambio_toner", () => ({ cambio_id: "cam-1", movimiento_id: "mov-1", sin_existencia: false }));
  });

  const lectura = (black: number, cyan: number, waste = 5) =>
    lecturaOk({
      suministros: [
        { indice: 1, nombre: "Black Toner", tipo: "toner", color: "negro", nivel: black, capacidad: 100, porcentaje: black },
        { indice: 2, nombre: "Cyan Toner", tipo: "toner", color: "cian", nivel: cyan, capacidad: 100, porcentaje: cyan },
        { indice: 3, nombre: "Waste Toner Box", tipo: "residuos", color: null, nivel: waste, capacidad: 100, porcentaje: waste },
      ],
    });

  it("records a LOW → FULL change with its linked stock item and keeps the link on the supply", async () => {
    expect((await llamar({ lecturas: [lectura(100, 30)] })).status).toBe(200);
    expect(rpcs()).toEqual([
      {
        tabla: "inv_registrar_cambio_toner",
        op: "rpc",
        valores: {
          p_activo_id: A1,
          p_indice: 1,
          p_suministro: "Black Toner",
          p_stock_item_id: "stk-1",
          p_porcentaje_antes: 8,
          p_porcentaje_despues: 100,
          p_contador_paginas: 45210,
          p_detectado_at: "2026-12-03T03:30:00.000Z",
          p_detalle: "Cambio de tóner detectado en RICOH IM C300 Tecnología (Black Toner): de 8 % a 100 %",
        },
      },
    ]);
    // The supplies were saved first, and the link TI set survives the reading.
    const negro = fake.db.inv_impresora_suministros.find((x) => x.activo_id === A1 && x.indice === 1)!;
    expect(negro).toMatchObject({ porcentaje: 100, stock_item_id: "stk-1" });
    expect(rpcs()).toHaveLength(1);
    const orden = fake.operaciones.map((o) => `${o.tabla}:${o.op}`);
    expect(orden.indexOf("inv_impresora_suministros:upsert")).toBeLessThan(orden.indexOf("inv_registrar_cambio_toner:rpc"));
  });

  it("an unlinked supply is still recorded (the function marks it sin existencia)", async () => {
    await llamar({ lecturas: [lectura(9, 95)] });
    expect(rpcs().map((o) => o.valores)).toEqual([expect.objectContaining({ p_indice: 2, p_stock_item_id: null, p_porcentaje_antes: 30, p_porcentaje_despues: 95 })]);
  });

  it("does nothing when no cartridge went from low to full (waste boxes never count)", async () => {
    await llamar({ lecturas: [lectura(85, 31, 100)] });
    expect(rpcs()).toHaveLength(0);
    fake.db.inv_impresora_suministros[0].porcentaje = 75;
    await llamar({ lecturas: [lectura(100, 31)] });
    expect(rpcs()).toHaveLength(0);
  });

  it("ignores a reading posted again within 6 h of a recorded change", async () => {
    fake.db.inv_impresora_cambios = [{ id: "cam-0", activo_id: A1, suministro_indice: 1, detectado_at: "2026-12-03T01:00:00.000Z" }];
    await llamar({ lecturas: [lectura(100, 30)] });
    expect(rpcs()).toHaveLength(0);
    // Older than 6 h: a new change.
    fake.db.inv_impresora_cambios = [{ id: "cam-0", activo_id: A1, suministro_indice: 1, detectado_at: "2026-12-02T20:00:00.000Z" }];
    fake.db.inv_impresora_suministros[0].porcentaje = 8;
    await llamar({ lecturas: [lectura(100, 30)] });
    expect(rpcs()).toHaveLength(1);
  });

  describe("toner by printer model", () => {
    // The warehouse: one black item for every RICOH IM C300 (as reported), a
    // HP mono toner without color, and a cyan item of another model.
    beforeEach(() => {
      fake.db.inv_activos = [{ id: A1, nombre: "RICOH IM C300 Tecnología", modelo: "RICO IM 300" }];
      fake.db.inv_stock_items = [
        { id: "negro-c300", tipo: "consumible", nombre: "Tóner negro RICOH IM C300", modelo: "842381", compatible_con: "RICO IM 300", total: 3, minimo: 1, activo: true, modelos_impresora: ["RICOH IM C300"], color_toner: "negro", tipo_suministro: "toner" },
        { id: "cian-2010", tipo: "consumible", nombre: "Tóner cian RICOH IM C2010", modelo: null, compatible_con: null, total: 1, minimo: 1, activo: true, modelos_impresora: ["RICOH IM C2010"], color_toner: "cian", tipo_suministro: "toner" },
        { id: "hp-83a", tipo: "consumible", nombre: "Tóner HP 83A", modelo: "CF283A", compatible_con: "HP Laserjet Pro MFP M127fn", total: 2, minimo: 1, activo: true, modelos_impresora: ["HP LASERJET PRO MFP M127FN"], color_toner: null, tipo_suministro: "toner" },
        { id: "mouse", tipo: "accesorio", nombre: "Mouse", modelo: null, compatible_con: null, total: 5, minimo: 1, activo: true, modelos_impresora: ["RICOH IM C300"], color_toner: "negro", tipo_suministro: null },
      ];
      fake.db.inv_impresora_suministros[0].stock_item_id = null;
    });

    it("takes the unit from the consumable of the printer's reported model and color", async () => {
      await llamar({ lecturas: [lectura(100, 30)] });
      expect(rpcs().map((o) => o.valores)).toEqual([expect.objectContaining({ p_indice: 1, p_stock_item_id: "negro-c300" })]);
      // The supply stays without its own link: it uses the model's.
      expect(fake.db.inv_impresora_suministros.find((x) => x.activo_id === A1 && x.indice === 1)?.stock_item_id).toBeNull();
    });

    it("the printer's own link still wins, and another model's or color's item is never used", async () => {
      fake.db.inv_impresora_suministros[0].stock_item_id = "stk-1";
      await llamar({ lecturas: [lectura(100, 95)] });
      const valores = rpcs().map((o) => o.valores as Record<string, unknown>);
      expect(valores.map((v) => [v.p_indice, v.p_stock_item_id])).toEqual([
        [1, "stk-1"],
        [2, null],
      ]);
    });

    it("two consumables for the same model and color: none is taken", async () => {
      fake.db.inv_stock_items.push({ id: "negro-gen", tipo: "consumible", nombre: "Genérico negro C300", modelo: null, compatible_con: null, total: 9, minimo: 1, activo: true, modelos_impresora: ["RICOH IM C300"], color_toner: "negro", tipo_suministro: null });
      const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
      await llamar({ lecturas: [lectura(100, 30)] });
      expect(rpcs().map((o) => o.valores)).toEqual([expect.objectContaining({ p_indice: 1, p_stock_item_id: null })]);
      expect(aviso).toHaveBeenCalledWith(expect.stringContaining("Genérico negro C300, Tóner negro RICOH IM C300"));
      aviso.mockRestore();
    });

    it("falls back to the inventory model when the reading has none, and a mono toner without color matches by type", async () => {
      fake.db.inv_activos = [{ id: A1, nombre: "HP Recepción", modelo: "HP Laserjet Pro MFP M127fn" }];
      fake.db.inv_impresora_suministros = [{ activo_id: A1, indice: 1, nombre: "Black Cartridge HP CF283A", tipo: "toner", color: null, porcentaje: 4, stock_item_id: null }];
      await llamar({
        lecturas: [lecturaOk({ modelo: null, suministros: [{ indice: 1, nombre: "Black Cartridge HP CF283A", tipo: "toner", color: null, nivel: 100, capacidad: 100, porcentaje: 100 }] })],
      });
      expect(rpcs().map((o) => o.valores)).toEqual([expect.objectContaining({ p_indice: 1, p_stock_item_id: "hp-83a", p_detalle: "Cambio de tóner detectado en HP Recepción (Black Cartridge HP CF283A): de 4 % a 100 %" })]);
    });

    it("works before the model columns exist (no match, explicit links only)", async () => {
      for (const r of fake.db.inv_stock_items) for (const col of ["modelos_impresora", "color_toner", "tipo_suministro"]) delete r[col];
      await llamar({ lecturas: [lectura(100, 30)] });
      expect(rpcs().map((o) => o.valores)).toEqual([expect.objectContaining({ p_indice: 1, p_stock_item_id: null })]);
    });
  });

  it("a failed change never loses the reading", async () => {
    fake.fallar("inv_registrar_cambio_toner", "rpc");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await llamar({ lecturas: [lectura(100, 30)] })).status).toBe(200);
    expect(fake.db.inv_impresora_suministros.find((x) => x.indice === 1)).toMatchObject({ porcentaje: 100 });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
