import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearFakeSupabase, type FakeSupabase } from "@/test/fakeSupabase";

let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake }));

const { POST } = await import("./route");

const SECRETO = "secreto-de-prueba";
const ID = "6f1c0a52-2a0b-4a51-9a3e-7f0c2b7f1d11";
const llamar = (body: unknown, auth: string | null = `Bearer ${SECRETO}`) =>
  POST(
    new Request("https://gente.example.com/api/control-acceso/agente/resultado", {
      method: "POST",
      headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
      body: JSON.stringify(body),
    }),
  );

const PERSONA = {
  n3k_id: 11300,
  consumer_no: "5000500050011152",
  nombre: "YIRAIDA FERMIN",
  tarjeta: 9900,
  grupo_id: 21,
  vigente_desde: "2026-12-02",
  vigente_hasta: "2099-12-31",
  permisos: [
    { puerta_id: 23, franja_id: 1 },
    { puerta_id: 999, franja_id: 1 },
  ],
};

beforeEach(() => {
  vi.stubEnv("ACCESS_AGENT_SECRET", SECRETO);
  fake = crearFakeSupabase({
    acc_agente: [{ id: true, ultima_conexion_at: null }],
    acc_puertas: [{ n3k_id: 23 }, { n3k_id: 24 }],
    acc_franjas: [{ n3k_id: 1, nombre: "Cualquier hora" }],
    acc_personas: [{ n3k_id: 11218, nombre: "ANA DIAZ", tarjeta: 7711598, contacto_id: "c9", vinculo: "manual" }],
    acc_permisos: [
      { persona_id: 11218, puerta_id: 23, franja_id: 1 },
      { persona_id: 11218, puerta_id: 24, franja_id: 1 },
    ],
    acc_cambios: [
      { id: ID, tipo: "nueva", persona_id: null, datos: { tarjeta: 9900, nombre: "YIRAIDA FERMIN", grupo_id: 21, contacto_id: "c1", agregar: [{ puerta_id: 23, franja_id: 1 }] }, estado: "aplicando", error: null },
    ],
  });
});

describe("POST /api/control-acceso/agente/resultado", () => {
  it("requires the agent's bearer secret", async () => {
    expect((await llamar({ id: ID, ok: true }, null)).status).toBe(401);
    expect(fake.db.acc_cambios[0].estado).toBe("aplicando");
  });

  it("refuses a malformed body and an unknown change", async () => {
    expect((await llamar({ ok: true })).status).toBe(400);
    expect((await llamar({ id: "11111111-2222-4333-8444-555555555555", ok: true })).status).toBe(404);
  });

  it("records an error with its reason", async () => {
    const res = await llamar({ id: ID, ok: false, error: "La tarjeta ya existe en N3000 (PEDRO)" });
    expect(await res.json()).toEqual({ ok: true });
    expect(fake.db.acc_cambios[0]).toMatchObject({ estado: "error", error: "La tarjeta ya existe en N3000 (PEDRO)" });
  });

  it("on success stores the new person with its doors, links the Agenda person and the change", async () => {
    const res = await llamar({ id: ID, ok: true, error: null, persona: PERSONA });
    expect(res.status).toBe(200);
    expect(fake.db.acc_cambios[0]).toMatchObject({ estado: "aplicado", persona_id: 11300, error: null });
    expect(fake.db.acc_cambios[0].aplicado_at).toBeTruthy();
    expect(fake.db.acc_personas.find((p) => p.n3k_id === 11300)).toMatchObject({ nombre: "YIRAIDA FERMIN", tarjeta: 9900, contacto_id: "c1", vinculo: "manual" });
    // Unknown doors are skipped; other people's doors are untouched.
    expect(fake.db.acc_permisos.filter((p) => p.persona_id === 11300)).toEqual([{ persona_id: 11300, puerta_id: 23, franja_id: 1 }]);
    expect(fake.db.acc_permisos.filter((p) => p.persona_id === 11218)).toHaveLength(2);
  });

  it("replaces only that person's doors and keeps their Agenda link", async () => {
    fake.db.acc_cambios[0] = { id: ID, tipo: "puertas", persona_id: 11218, datos: { tarjeta: 7711598, agregar: [], quitar: [24] }, estado: "aplicando" };
    await llamar({ id: ID, ok: true, persona: { ...PERSONA, n3k_id: 11218, nombre: "ANA DIAZ", tarjeta: 7711598, permisos: [{ puerta_id: 23, franja_id: 1 }] } });
    expect(fake.db.acc_permisos).toEqual([{ persona_id: 11218, puerta_id: 23, franja_id: 1 }]);
    expect(fake.db.acc_personas[0]).toMatchObject({ contacto_id: "c9", vinculo: "manual" });
    expect(fake.db.acc_cambios[0]).toMatchObject({ estado: "aplicado", persona_id: 11218 });
  });
});
