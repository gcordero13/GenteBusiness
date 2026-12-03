import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearFakeSupabase, type FakeSupabase } from "@/test/fakeSupabase";

let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake }));

const { GET } = await import("./route");

const SECRETO = "secreto-de-prueba";
const llamar = (auth: string | null = `Bearer ${SECRETO}`) =>
  GET(new Request("https://gente.example.com/api/inventario-ti/agente/impresoras", { headers: auth ? { authorization: auth } : {} }));

beforeEach(() => {
  vi.stubEnv("ACCESS_AGENT_SECRET", SECRETO);
  fake = crearFakeSupabase({
    inv_impresoras: [
      // Read, not edited since: wait for the interval.
      { activo_id: "a1", ip: "192.168.30.136", comunidad: "public", activa: true, ultima_lectura_at: "2026-12-03T14:00:00Z", actualizado_at: "2026-12-02T10:00:00Z" },
      // Never read.
      { activo_id: "a2", ip: "192.168.30.75", comunidad: "public", activa: true, ultima_lectura_at: null, actualizado_at: "2026-12-03T09:00:00Z" },
      // IP changed after the last reading.
      { activo_id: "a3", ip: "192.168.30.192", comunidad: "gsb-ro", activa: true, ultima_lectura_at: "2026-12-03T14:00:00Z", actualizado_at: "2026-12-03T14:10:00Z" },
      // Not monitored any more.
      { activo_id: "a4", ip: "192.168.31.66", comunidad: "public", activa: false, ultima_lectura_at: null, actualizado_at: "2026-12-03T09:00:00Z" },
    ],
  });
});

describe("GET /api/inventario-ti/agente/impresoras", () => {
  it("requires the agent's bearer secret", async () => {
    expect((await llamar(null)).status).toBe(401);
    expect((await llamar("Bearer otro")).status).toBe(401);
    vi.stubEnv("ACCESS_AGENT_SECRET", "");
    expect((await llamar()).status).toBe(401);
  });

  it("lists the active printers with leer_ya per the contract", async () => {
    const res = await llamar();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      intervalo_min: 30,
      impresoras: [
        { id: "a1", ip: "192.168.30.136", comunidad: "public", leer_ya: false },
        { id: "a3", ip: "192.168.30.192", comunidad: "gsb-ro", leer_ya: true },
        { id: "a2", ip: "192.168.30.75", comunidad: "public", leer_ya: true },
      ],
    });
  });

  it("answers 500 when the table can't be read", async () => {
    fake.fallar("inv_impresoras", "select");
    expect((await llamar()).status).toBe(500);
  });
});
