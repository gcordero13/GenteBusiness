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
    fake.fallar("inv_impresora_suministros", "insert");
    expect((await llamar({ lecturas: [lecturaOk()] })).status).toBe(500);
  });
});
