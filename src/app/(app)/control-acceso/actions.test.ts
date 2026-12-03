import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearFakeSupabase, type FakeSupabase } from "@/test/fakeSupabase";

let fake: FakeSupabase;
let flags: Record<string, boolean> = {};
let usuario: { id: string } | null = { id: "u1" };

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: usuario } }) },
    rpc: async () => ({ data: [flags], error: null }),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { cargarControlAcceso, crearTarjeta, guardarPuertas, reintentarCambio, retirarAccesos, vincularContacto } = await import("./actions");

let seq = 0;
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

beforeEach(() => {
  usuario = { id: "u1" };
  flags = { can_view: true, can_add: true, can_edit: true };
  fake = crearFakeSupabase(
    {
      acc_puertas: [
        { n3k_id: 23, controladora_id: 10, numero: 1, nombre: "Tecnologia", habilitada: true },
        { n3k_id: 24, controladora_id: 10, numero: 2, nombre: "RRHH", habilitada: true },
        { n3k_id: 31, controladora_id: 17, numero: 2, nombre: "m013-2", habilitada: false },
      ],
      acc_controladoras: [
        { n3k_id: 10, numero: 8, sn: 225011114, ip: "192.168.30.215", zona: "SBC", estado: "responde", ultima_respuesta_at: hace(1) },
        { n3k_id: 17, numero: 13, sn: 223206462, ip: "192.168.30.220", zona: "PMO", estado: "responde", ultima_respuesta_at: hace(1) },
      ],
      acc_franjas: [
        { n3k_id: 1, nombre: "Cualquier hora" },
        { n3k_id: 2, nombre: "06:00-18:00" },
      ],
      acc_grupos: [
        { n3k_id: 21, nombre: "COLABORADORES - TECNOLOGIA" },
        { n3k_id: 5, nombre: "RESIDENTES CDS" },
      ],
      acc_personas: [
        { n3k_id: 100, consumer_no: "1", nombre: "ANA DIAZ", tarjeta: 7711598, grupo_id: 21, contacto_id: "c-ana", vinculo: "auto" },
        { n3k_id: 101, consumer_no: "2", nombre: "PEDRO GOMEZ", tarjeta: 7711599, grupo_id: 21, contacto_id: "c-pedro", vinculo: "manual" },
      ],
      acc_permisos: [
        { persona_id: 100, puerta_id: 23, franja_id: 1 },
        { persona_id: 100, puerta_id: 24, franja_id: 1 },
        { persona_id: 101, puerta_id: 23, franja_id: 1 },
      ],
      acc_cambios: [],
      acc_agente: [{ id: true, ultima_conexion_at: hace(0.5), version: "1.0.0", ultimo_snapshot_at: hace(3) }],
      contacts: [
        { id: "c-ana", first_name: "Ana", last_name: "Díaz", department_id: "d1", status: "active", deactivated_at: null, photo_url: "https://fotos.example/ana.jpg" },
        { id: "c-pedro", first_name: "Pedro", last_name: "Gómez", department_id: "d1", status: "deactivated", deactivated_at: hace(60 * 24) },
        { id: "c-luis", first_name: "Luis", last_name: "Mora", department_id: null, status: "active", deactivated_at: null },
      ],
      departments: [{ id: "d1", name: "Tecnología" }],
      app_users: [{ id: "u1", full_name: "Laura Martínez", email: "laura@example.com" }],
    },
    { acc_cambios: { defaults: () => ({ id: `cambio-${++seq}`, created_at: new Date(Date.now() + seq).toISOString(), intentos: 0, error: null, motivo: null, aplicado_at: null, tomado_at: null }) } },
  );
});

const cambios = () => fake.db.acc_cambios;

describe("cargarControlAcceso", () => {
  it("returns null without Ver", async () => {
    flags = { can_view: false };
    expect(await cargarControlAcceso()).toBeNull();
    usuario = null;
    expect(await cargarControlAcceso()).toBeNull();
  });

  it("loads people with doors, controllers, COLABORADORES groups, contacts and the deactivated with access", async () => {
    fake.db.acc_cambios.push({ id: "x", tipo: "puertas", persona_id: 100, datos: { tarjeta: 7711598, agregar: [], quitar: [24] }, estado: "pendiente", error: null, intentos: 0, motivo: null, creado_por: "u1", created_at: hace(1), aplicado_at: null });
    const d = (await cargarControlAcceso())!;
    expect(d.permisos).toEqual({ ver: true, agregar: true, editar: true });
    const ana = d.personas.find((p) => p.id === 100)!;
    expect(ana.permisos).toHaveLength(2);
    expect(ana.contacto).toEqual({ id: "c-ana", nombre: "Ana Díaz", departamento: "Tecnología", activo: true, foto: "https://fotos.example/ana.jpg" });
    expect(d.personas.find((p) => p.id === 101)!.contacto?.foto).toBeNull();
    expect(ana.cambioPendiente).toMatchObject({ id: "x", quitar: [24] });
    expect(d.controladoras[0].puertas.map((p) => [p.nombre, p.personas])).toEqual([
      ["Tecnologia", 2],
      ["RRHH", 1],
    ]);
    expect(d.grupos).toEqual([{ id: 21, nombre: "COLABORADORES - TECNOLOGIA" }]);
    expect(d.contactos.map((c) => c.id).sort()).toEqual(["c-ana", "c-luis"]);
    expect(d.desactivados).toEqual([expect.objectContaining({ personaId: 101, contactoNombre: "Pedro Gómez", puertas: 1, pendiente: false })]);
    expect(d.historial[0]).toMatchObject({ id: "x", creadoPor: "Laura Martínez", nombre: "ANA DIAZ" });
    expect(d.agente.estado).toBe("conectado");
  });
});

describe("crearTarjeta", () => {
  const base = { tarjeta: "9900", nombre: "  LUIS   MORA ", contacto_id: "c-luis", grupo_id: 21, puertas: [{ puerta_id: 23, franja_id: 1 }] };

  it("needs Agregar", async () => {
    flags = { can_view: true, can_edit: true };
    expect((await crearTarjeta(base)).error).toMatch(/permiso/);
    expect(cambios()).toHaveLength(0);
  });

  it("queues a new card with its doors", async () => {
    expect(await crearTarjeta(base)).toEqual({});
    expect(cambios()[0]).toMatchObject({
      tipo: "nueva",
      persona_id: null,
      estado: "pendiente",
      creado_por: "u1",
      datos: { tarjeta: 9900, nombre: "LUIS MORA", grupo_id: 21, contacto_id: "c-luis", agregar: [{ puerta_id: 23, franja_id: 1 }] },
    });
  });

  it("rejects a used or queued card, unknown or disabled doors, non COLABORADORES groups and bad numbers", async () => {
    expect((await crearTarjeta({ ...base, tarjeta: "7711598" })).error).toMatch(/ANA DIAZ/);
    expect((await crearTarjeta({ ...base, tarjeta: "77a" })).error).toMatch(/números/);
    expect((await crearTarjeta({ ...base, puertas: [{ puerta_id: 999, franja_id: 1 }] })).error).toMatch(/administradas/);
    expect((await crearTarjeta({ ...base, puertas: [{ puerta_id: 31, franja_id: 1 }] })).error).toMatch(/deshabilitada/);
    expect((await crearTarjeta({ ...base, puertas: [{ puerta_id: 23, franja_id: 9 }] })).error).toMatch(/horarios/);
    expect((await crearTarjeta({ ...base, puertas: [] })).error).toMatch(/al menos una/);
    expect((await crearTarjeta({ ...base, grupo_id: 5 })).error).toMatch(/COLABORADORES/);
    expect((await crearTarjeta({ ...base, contacto_id: "c-pedro" })).error).toMatch(/activa/);
    expect(cambios()).toHaveLength(0);
    await crearTarjeta(base);
    expect((await crearTarjeta(base)).error).toMatch(/en cola/);
  });
});

describe("guardarPuertas", () => {
  it("sends only what changed: the unchecked door is the only removal", async () => {
    expect(
      await guardarPuertas(100, [
        { puerta_id: 23, franja_id: 2 },
        { puerta_id: 31, franja_id: 1 },
      ]).then((r) => r.error),
    ).toMatch(/deshabilitada/);
    expect(await guardarPuertas(100, [{ puerta_id: 23, franja_id: 2 }])).toEqual({});
    expect(cambios()[0]).toMatchObject({ tipo: "puertas", persona_id: 100, datos: { tarjeta: 7711598, agregar: [{ puerta_id: 23, franja_id: 2 }], quitar: [24] } });
  });

  it("refuses when nothing changed, when a change is already queued, and without Editar", async () => {
    expect((await guardarPuertas(100, [{ puerta_id: 23, franja_id: 1 }, { puerta_id: 24, franja_id: 1 }])).error).toMatch(/No hay cambios/);
    await guardarPuertas(100, [{ puerta_id: 23, franja_id: 1 }]);
    expect((await guardarPuertas(100, [])).error).toMatch(/en cola/);
    flags = { can_view: true, can_add: true };
    expect((await guardarPuertas(101, [])).error).toMatch(/permiso/);
    expect(cambios()).toHaveLength(1);
  });
});

describe("retirarAccesos", () => {
  it("needs a reason and removes exactly the doors held", async () => {
    expect((await retirarAccesos(100, "   ")).error).toMatch(/motivo/);
    expect(await retirarAccesos(100, "Salió de la empresa")).toEqual({});
    expect(cambios()[0]).toMatchObject({ tipo: "retirar", persona_id: 100, motivo: "Salió de la empresa", datos: { tarjeta: 7711598, quitar: [23, 24] } });
  });
});

describe("vincularContacto", () => {
  it("links and unlinks by hand", async () => {
    expect(await vincularContacto(100, "c-luis")).toEqual({});
    expect(fake.db.acc_personas[0]).toMatchObject({ contacto_id: "c-luis", vinculo: "manual" });
    expect(await vincularContacto(100, null)).toEqual({});
    expect(fake.db.acc_personas[0]).toMatchObject({ contacto_id: null, vinculo: "manual" });
    expect((await vincularContacto(100, "c-pedro")).error).toMatch(/activa/);
  });
});

describe("reintentarCambio", () => {
  it("puts a failed change back in the queue unless a newer one exists", async () => {
    fake.db.acc_cambios.push({ id: "e1", tipo: "puertas", persona_id: 101, datos: { tarjeta: 7711599, agregar: [{ puerta_id: 24, franja_id: 1 }], quitar: [] }, estado: "error", error: "sin respuesta", created_at: hace(10) });
    expect(await reintentarCambio("e1")).toEqual({});
    expect(fake.db.acc_cambios[0]).toMatchObject({ estado: "pendiente", error: null });

    fake.db.acc_cambios[0].estado = "error";
    fake.db.acc_cambios.push({ id: "e2", tipo: "retirar", persona_id: 101, datos: { tarjeta: 7711599, quitar: [23] }, estado: "aplicado", created_at: hace(5) });
    expect((await reintentarCambio("e1")).error).toMatch(/más reciente/);
    expect((await reintentarCambio("e2")).error).toMatch(/Solo/);
  });
});
