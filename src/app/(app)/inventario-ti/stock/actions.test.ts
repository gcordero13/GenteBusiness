import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearFakeSupabase, type FakeSupabase } from "@/test/fakeSupabase";

// Accesorios y Consumibles: the printer-model fields of a consumable (toner
// por modelo, 2026-12-03) and what cargarStock brings to resolve them.

let fake: FakeSupabase;
let flags: Record<string, boolean> = {};

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => ({ data: [flags], error: null }),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { cargarStock, guardarItem } = await import("./actions");

let seq = 0;
const base = {
  tipo: "consumible" as const,
  nombre: "Tóner negro RICOH IM C300",
  categoria: "Tóner",
  modelo: "842381",
  compatibleCon: "RICO IM 300",
  unidad: "unidad",
  total: 2,
  minimo: 1,
  costoUnitario: null,
  moneda: "DOP" as const,
  ubicacionId: "",
  proveedor: "",
  notas: "",
  activo: true,
};

beforeEach(() => {
  flags = { can_view: true, can_edit: true };
  fake = crearFakeSupabase(
    {
      inv_stock_items: [
        // Before the migration: no model columns.
        { id: "viejo", tipo: "consumible", nombre: "Tóner HP 83A", categoria: "Tóner", modelo: "CF283A", compatible_con: "HP Laserjet Pro MFP M127fn", unidad: "unidad", total: 1, minimo: 1, costo_unitario: null, moneda: "DOP", ubicacion_id: null, proveedor: null, notas: null, activo: true },
        { id: "mouse", tipo: "accesorio", nombre: "Mouse", categoria: null, modelo: null, compatible_con: null, unidad: "unidad", total: 3, minimo: 1, costo_unitario: null, moneda: "DOP", ubicacion_id: null, proveedor: null, notas: null, activo: true },
      ],
      inv_stock_movimientos: [],
      inv_ubicaciones: [],
      inv_impresoras: [
        { activo_id: "p1", ip: "192.168.30.136", comunidad: "public", ubicacion_id: null, contacto_id: null, proveedor_id: null, umbral: 15, activa: true, modelo_reportado: "RICOH IM C300", created_at: "2026-12-01T00:00:00Z" },
        { activo_id: "p2", ip: "192.168.30.140", comunidad: "public", ubicacion_id: null, contacto_id: null, proveedor_id: null, umbral: 15, activa: false, modelo_reportado: "RICOH IM C300", created_at: "2026-12-01T00:00:00Z" },
      ],
      inv_activos: [{ id: "p1", etiqueta: "GSB-01101", nombre: "RICOH IM C300 Tecnología", modelo: "RICO IM 300", fabricante: "Ricoh", serie: null, company_id: null }],
      inv_impresora_suministros: [
        { activo_id: "p1", indice: 1, nombre: "Black Toner", tipo: "toner", color: "negro", porcentaje: 62, nivel: 62, capacidad: 100 },
        { activo_id: "p1", indice: 2, nombre: "Waste Toner Bottle", tipo: "residuos", color: null, porcentaje: null, nivel: null, capacidad: null },
      ],
    },
    {
      inv_stock_items: { defaults: () => ({ id: `stk-${++seq}` }) },
      inv_stock_movimientos: { defaults: () => ({ id: `mov-${++seq}` }) },
    },
  );
});

describe("consumables by printer model", () => {
  it("saves the models as keys, the color and the type", async () => {
    const r = await guardarItem({ ...base, modelosImpresora: ["Ricoh IM C300", "RICOH IM C300", " "], colorToner: "negro", tipoSuministro: "toner" });
    expect(r.error).toBeUndefined();
    expect(fake.db.inv_stock_items.find((i) => i.id === r.id)).toMatchObject({ modelos_impresora: ["RICOH IM C300"], color_toner: "negro", tipo_suministro: "toner", compatible_con: "RICO IM 300" });

    // Editing without the fields leaves them; "" clears color and type.
    await guardarItem({ ...base, id: r.id, nombre: "Tóner negro C300" });
    expect(fake.db.inv_stock_items.find((i) => i.id === r.id)).toMatchObject({ nombre: "Tóner negro C300", modelos_impresora: ["RICOH IM C300"], color_toner: "negro" });
    await guardarItem({ ...base, id: r.id, modelosImpresora: [], colorToner: "", tipoSuministro: "" });
    expect(fake.db.inv_stock_items.find((i) => i.id === r.id)).toMatchObject({ modelos_impresora: [], color_toner: null, tipo_suministro: null });
  });

  it("validates the fields and needs Editar", async () => {
    expect((await guardarItem({ ...base, colorToner: "verde" as never })).error).toMatch(/Color no válido/);
    expect((await guardarItem({ ...base, tipoSuministro: "residuos" as never })).error).toMatch(/Tipo de suministro no válido/);
    expect((await guardarItem({ ...base, modelosImpresora: Array.from({ length: 21 }, (_, n) => `Modelo ${n}`) })).error).toMatch(/como máximo 20/);
    flags = { can_view: true, can_edit: false };
    expect((await guardarItem({ ...base, modelosImpresora: ["RICOH IM C300"] })).error).toMatch(/permiso/);
    expect(fake.db.inv_stock_items).toHaveLength(2);
  });

  it("never writes printer fields on an accessory", async () => {
    const r = await guardarItem({ ...base, tipo: "accesorio", nombre: "Dock", modelosImpresora: ["RICOH IM C300"], colorToner: "negro", tipoSuministro: "toner" });
    const fila = fake.db.inv_stock_items.find((i) => i.id === r.id)!;
    expect(fila).not.toHaveProperty("modelos_impresora");
    expect(fila).not.toHaveProperty("color_toner");
  });

  it("loads the fields (empty before the migration) and the monitored printers with their cartridges", async () => {
    fake.db.inv_stock_items.push({ ...fake.db.inv_stock_items[0], id: "nuevo", nombre: "Tóner negro C300", modelos_impresora: ["RICOH IM C300"], color_toner: "negro", tipo_suministro: "toner" });
    const d = (await cargarStock("consumible"))!;
    expect(d.items.map((i) => [i.id, i.modelosImpresora, i.colorToner, i.tipoSuministro])).toEqual([
      ["viejo", [], null, null],
      ["nuevo", ["RICOH IM C300"], "negro", "toner"],
    ]);
    expect(d.impresoras).toEqual([
      {
        activoId: "p1",
        nombre: "RICOH IM C300 Tecnología",
        modelo: "RICO IM 300",
        modeloReportado: "RICOH IM C300",
        suministros: [expect.objectContaining({ indice: 1, nombre: "Black Toner", color: "negro", porcentaje: 62 })],
      },
    ]);
    // Accessories don't need printers.
    expect((await cargarStock("accesorio"))!.impresoras).toEqual([]);
  });
});
