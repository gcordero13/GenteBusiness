import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearFakeSupabase, type FakeSupabase } from "@/test/fakeSupabase";

let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake }));

const { POST } = await import("./route");

const SECRETO = "secreto-de-prueba";
const llamar = (body: unknown, auth: string | null = `Bearer ${SECRETO}`) =>
  POST(
    new Request("https://gente.example.com/api/control-acceso/agente/snapshot", {
      method: "POST",
      headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
      body: JSON.stringify(body),
    }),
  );

const persona = (n3k_id: number, nombre: string, permisos: { puerta_id: number; franja_id: number }[] = []) => ({
  n3k_id,
  consumer_no: `50005000500${n3k_id}`,
  nombre,
  tarjeta: 7000000 + n3k_id,
  grupo_id: 21,
  vigente_desde: "2026-01-01",
  vigente_hasta: "2099-12-31",
  permisos,
});

function snapshot(personas = [persona(1, "YIRAIDA FERMIN", [{ puerta_id: 23, franja_id: 1 }]), persona(2, "ANA DIAZ", [{ puerta_id: 24, franja_id: 1 }])]) {
  return {
    version: "1.0.0",
    controladoras: [
      { n3k_id: 10, numero: 8, sn: 225011114, ip: "192.168.30.215", zona: "OFICINAS CORPORATIVAS\\SBC", responde: true },
      { n3k_id: 17, numero: 13, sn: 223206462, ip: "192.168.30.220", zona: "OFICINAS CORPORATIVAS\\PMO-CONTENEDOR", responde: false },
    ],
    puertas: [
      { n3k_id: 23, controladora_id: 10, numero: 1, nombre: "Tecnologia", habilitada: true },
      { n3k_id: 24, controladora_id: 10, numero: 2, nombre: "RRHH", habilitada: true },
    ],
    franjas: [{ n3k_id: 1, nombre: "Cualquier hora" }],
    grupos: [{ n3k_id: 21, nombre: "COLABORADORES - TECNOLOGIA" }],
    personas,
  };
}

beforeEach(() => {
  vi.stubEnv("ACCESS_AGENT_SECRET", SECRETO);
  fake = crearFakeSupabase({
    acc_agente: [{ id: true, ultima_conexion_at: null, version: null, ultimo_snapshot_at: null }],
    acc_controladoras: [{ n3k_id: 17, numero: 13, sn: 223206462, estado: "responde", ultima_respuesta_at: "2026-12-01T10:00:00.000Z" }],
    acc_puertas: [],
    acc_franjas: [{ n3k_id: 1, nombre: "Cualquier hora" }],
    acc_grupos: [],
    acc_personas: [
      // Linked by hand: the link must survive the snapshot.
      { n3k_id: 2, nombre: "ANA DIAZ", tarjeta: 7000002, contacto_id: "c-ana", vinculo: "manual" },
      // Gone from N3000.
      { n3k_id: 3, nombre: "PEDRO", tarjeta: 7000003, contacto_id: null, vinculo: null },
    ],
    acc_permisos: [
      { persona_id: 2, puerta_id: 23, franja_id: 1 },
      { persona_id: 3, puerta_id: 23, franja_id: 1 },
    ],
    contacts: [
      { id: "c-yira", first_name: "Yiraida", last_name: "Fermín", status: "active" },
      { id: "c-ana", first_name: "Ana", last_name: "Díaz", status: "active" },
    ],
  });
});

describe("POST /api/control-acceso/agente/snapshot", () => {
  it("requires the agent's bearer secret", async () => {
    expect((await llamar(snapshot(), null)).status).toBe(401);
    expect(fake.db.acc_personas).toHaveLength(2);
  });

  it("refuses a malformed snapshot", async () => {
    expect((await llamar({ version: "1.0.0" })).status).toBe(400);
  });

  it("stores catalogs and people, replaces their doors, drops people gone from N3000 and links by name", async () => {
    const res = await llamar(snapshot());
    expect(await res.json()).toEqual({ ok: true, personas: 2 });

    expect(fake.db.acc_puertas.map((p) => p.nombre)).toEqual(["Tecnologia", "RRHH"]);
    expect(fake.db.acc_grupos).toEqual([{ n3k_id: 21, nombre: "COLABORADORES - TECNOLOGIA" }]);
    const ctrl = new Map(fake.db.acc_controladoras.map((c) => [c.n3k_id, c]));
    expect(ctrl.get(10)).toMatchObject({ estado: "responde" });
    expect(ctrl.get(10)!.ultima_respuesta_at).toBeTruthy();
    // Not answering: keeps the last time it did.
    expect(ctrl.get(17)).toMatchObject({ estado: "sin_respuesta", ultima_respuesta_at: "2026-12-01T10:00:00.000Z" });

    expect(fake.db.acc_personas.map((p) => p.n3k_id).sort()).toEqual([1, 2]);
    const porId = new Map(fake.db.acc_personas.map((p) => [p.n3k_id, p]));
    expect(porId.get(1)).toMatchObject({ contacto_id: "c-yira", vinculo: "auto" });
    expect(porId.get(2)).toMatchObject({ contacto_id: "c-ana", vinculo: "manual" });
    expect(fake.db.acc_permisos).toEqual([
      { persona_id: 1, puerta_id: 23, franja_id: 1 },
      { persona_id: 2, puerta_id: 24, franja_id: 1 },
    ]);
    expect(fake.db.acc_agente[0]).toMatchObject({ version: "1.0.0" });
    expect(fake.db.acc_agente[0].ultimo_snapshot_at).toBeTruthy();
  });

  it("never treats an empty list of people as everyone leaving", async () => {
    await llamar(snapshot([]));
    expect(fake.db.acc_personas).toHaveLength(2);
  });
});
