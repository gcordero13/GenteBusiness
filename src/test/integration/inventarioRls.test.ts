import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAdminClient } from "@/lib/supabase/admin";
import { createTestUser, deleteTestUser, type TestUser } from "./supabaseTestHelpers";

// Inventario de TI (migration 20261201100000): only "Ver" on the module reads
// the inv_* tables, nobody writes them directly (the server does, with the
// service role), and the act numbering function isn't callable by users.
// Throwaway role profiles, so real profiles can change without breaking this.

async function usuarioConInventario(ver: boolean): Promise<TestUser> {
  const admin = createAdminClient();
  const { data: perfil, error } = await admin.from("role_profiles").insert({ name: `test-inventario-${randomUUID()}` }).select("id").single();
  if (error || !perfil) throw new Error(`create test role profile: ${error?.message}`);
  const { data: modulo } = await admin.from("modules").select("id").eq("key", "inventario_ti").single();
  if (!modulo) throw new Error("inventario_ti module not found: apply the migration first");
  const { error: permError } = await admin.from("role_profile_permissions").insert({ role_profile_id: perfil.id, module_id: modulo.id, can_view: ver });
  if (permError) throw new Error(`grant test permissions: ${permError.message}`);
  const user = await createTestUser("Viewer");
  await admin.from("app_users").update({ role_profile_id: perfil.id }).eq("id", user.id);
  return user;
}

async function borrarUsuario(user: TestUser | undefined) {
  if (!user) return;
  const admin = createAdminClient();
  const { data } = await admin.from("app_users").select("role_profile_id").eq("id", user.id).maybeSingle();
  await deleteTestUser(user.id);
  if (data?.role_profile_id) await admin.from("role_profiles").delete().eq("id", data.role_profile_id).like("name", "test-inventario-%");
}

describe("inventario de TI RLS", () => {
  let conVer: TestUser;
  let sinVer: TestUser;
  let activoId: string;

  beforeAll(async () => {
    conVer = await usuarioConInventario(true);
    sinVer = await usuarioConInventario(false);
    const { data, error } = await createAdminClient()
      .from("inv_activos")
      .insert({ nombre: `Equipo de prueba ${randomUUID()}` })
      .select("id, etiqueta")
      .single();
    if (error || !data) throw new Error(`insert test asset: ${error?.message}`);
    activoId = data.id;
    expect(data.etiqueta).toMatch(/^GSB-\d{5}$/);
  }, 60_000);

  afterAll(async () => {
    if (activoId) await createAdminClient().from("inv_activos").delete().eq("id", activoId);
    await borrarUsuario(conVer);
    await borrarUsuario(sinVer);
  }, 60_000);

  it("lets people with Ver read the inventory", async () => {
    const { data } = await conVer.client.from("inv_activos").select("id").eq("id", activoId);
    expect(data).toHaveLength(1);
    const { data: cats } = await conVer.client.from("inv_categorias").select("id");
    expect((cats ?? []).length).toBeGreaterThan(0);
  });

  it("hides it from everyone else", async () => {
    const { data } = await sinVer.client.from("inv_activos").select("id").eq("id", activoId);
    expect(data ?? []).toHaveLength(0);
    const { data: actas } = await sinVer.client.from("inv_actas").select("id");
    expect(actas ?? []).toHaveLength(0);
  });

  it("doesn't let anyone write directly, not even with Ver", async () => {
    const { error: insertError } = await conVer.client.from("inv_activos").insert({ nombre: "Intruso" });
    expect(insertError).not.toBeNull();
    await conVer.client.from("inv_activos").update({ nombre: "Cambiado" }).eq("id", activoId);
    const { data } = await createAdminClient().from("inv_activos").select("nombre").eq("id", activoId).single();
    expect(data?.nombre).not.toBe("Cambiado");
  });

  it("keeps act numbering server-only and the bell summary per person", async () => {
    const { error } = await conVer.client.rpc("inv_numero_acta", { p_tipo: "entrega" });
    expect(error).not.toBeNull();
    const { data, error: resumenError } = await sinVer.client.rpc("inventario_resumen_campana");
    expect(resumenError).toBeNull();
    expect((data as { personas_por_retirar: number }[])[0].personas_por_retirar).toBe(0);
  });
});
