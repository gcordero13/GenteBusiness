import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearFakeSupabase, type FakeSupabase } from "@/test/fakeSupabase";

let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake }));

const { GET } = await import("./route");

const SECRETO = "secreto-de-prueba";
const llamar = (auth: string | null = `Bearer ${SECRETO}`) =>
  GET(new Request("https://gente.example.com/api/control-acceso/agente/cambios", { headers: auth ? { authorization: auth } : {} }));

const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

function cambio(id: string, over: Record<string, unknown> = {}) {
  return { id, tipo: "puertas", persona_id: 11218, datos: { tarjeta: 7711598, agregar: [{ puerta_id: 23, franja_id: 1 }], quitar: [24] }, estado: "pendiente", error: null, intentos: 0, motivo: null, creado_por: "u1", created_at: hace(5), tomado_at: null, aplicado_at: null, ...over };
}

beforeEach(() => {
  vi.stubEnv("ACCESS_AGENT_SECRET", SECRETO);
  fake = crearFakeSupabase({
    acc_agente: [{ id: true, ultima_conexion_at: null, version: null, ultimo_snapshot_at: null }],
    app_users: [{ id: "u1", full_name: "Laura Martínez", email: "laura@example.com" }],
    acc_cambios: [],
  });
});

describe("GET /api/control-acceso/agente/cambios", () => {
  it("requires the agent's bearer secret", async () => {
    expect((await llamar(null)).status).toBe(401);
    expect((await llamar("Bearer otro")).status).toBe(401);
    vi.stubEnv("ACCESS_AGENT_SECRET", "");
    expect((await llamar(`Bearer `)).status).toBe(401);
  });

  it("hands out pending and stuck changes oldest first, in the contract's shape, and marks them aplicando", async () => {
    fake.db.acc_cambios.push(
      cambio("b", { created_at: hace(3) }),
      cambio("a", { tipo: "nueva", persona_id: null, created_at: hace(20), datos: { tarjeta: 9900, nombre: "YIRAIDA FERMIN", grupo_id: 21, contacto_id: "c1", agregar: [{ puerta_id: 23, franja_id: 1 }] } }),
      cambio("atascado", { estado: "aplicando", tomado_at: hace(15), intentos: 1, created_at: hace(30), tipo: "retirar", datos: { tarjeta: 5, quitar: [23, 24] } }),
      cambio("en-curso", { estado: "aplicando", tomado_at: hace(2), intentos: 1, created_at: hace(40) }),
      cambio("hecho", { estado: "aplicado", created_at: hace(50) }),
      cambio("fallo", { estado: "error", created_at: hace(60) }),
    );

    const res = await llamar();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cambios.map((c: { id: string }) => c.id)).toEqual(["atascado", "a", "b"]);
    expect(body.cambios[0]).toEqual({ id: "atascado", tipo: "retirar", creado_por: "Laura Martínez", datos: { tarjeta: 5, persona_id: 11218, agregar: [], quitar: [23, 24] } });
    // "nueva": no persona_id, and nothing outside the contract (contacto_id stays in the portal).
    expect(body.cambios[1].datos).toEqual({ tarjeta: 9900, nombre: "YIRAIDA FERMIN", grupo_id: 21, agregar: [{ puerta_id: 23, franja_id: 1 }], quitar: [] });

    const porId = new Map(fake.db.acc_cambios.map((c) => [c.id, c]));
    expect(porId.get("a")).toMatchObject({ estado: "aplicando", intentos: 1 });
    expect(porId.get("atascado")).toMatchObject({ estado: "aplicando", intentos: 2 });
    expect(porId.get("a")!.tomado_at).toBeTruthy();
    expect(porId.get("en-curso")).toMatchObject({ intentos: 1 });
    expect(porId.get("fallo")).toMatchObject({ estado: "error" });
    expect(fake.db.acc_agente[0].ultima_conexion_at).toBeTruthy();
  });

  it("gives at most 20 at a time", async () => {
    for (let i = 0; i < 25; i++) fake.db.acc_cambios.push(cambio(`c${String(i).padStart(2, "0")}`, { created_at: hace(100 - i) }));
    const body = await (await llamar()).json();
    expect(body.cambios).toHaveLength(20);
    expect(body.cambios[0].id).toBe("c00");
    expect(fake.db.acc_cambios.filter((c) => c.estado === "pendiente")).toHaveLength(5);
  });

  it("answers an empty list (and still records the heartbeat)", async () => {
    expect(await (await llamar()).json()).toEqual({ cambios: [] });
    expect(fake.db.acc_agente[0].ultima_conexion_at).toBeTruthy();
  });
});
