"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

interface ActionResult {
  error?: string;
}

// Seals are assigned to each person (asked by the user 2026-11-29): whoever
// manages Sellos y Firmas (can_manage) assigns existing seals to the people
// whose role has the module's permission; those people only see and use
// their own (enforced by RLS - see migration 20261129230000).

async function callerManages(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "document_stamps" });
  return data?.[0]?.can_manage ? user.id : null;
}

export interface SealHolder {
  appUserId: string;
  name: string;
  email: string;
  roleName: string | null;
  /** Manages seals: sees all of them, needs no assignment. */
  manages: boolean;
  sealIds: string[];
}

/** Everyone whose role grants Sellos y Firmas, with the seals assigned to them. */
export async function listSealHolders(): Promise<SealHolder[]> {
  if (!(await callerManages())) return [];

  const admin = createAdminClient();
  const { data: module } = await admin.from("modules").select("id").eq("key", "document_stamps").single();
  if (!module?.id) return [];

  const { data: perms } = await admin
    .from("role_profile_permissions")
    .select("role_profile_id, can_add, can_manage, role_profiles(name)")
    .eq("module_id", module.id)
    .or("can_add.eq.true,can_manage.eq.true");
  const permByProfile = new Map(
    (perms ?? []).map((p) => [
      p.role_profile_id as string,
      {
        manages: Boolean(p.can_manage),
        roleName: (p.role_profiles as unknown as { name: string } | null)?.name ?? null,
      },
    ]),
  );
  if (permByProfile.size === 0) return [];

  const { data: users } = await admin
    .from("app_users")
    .select("id, email, full_name, role_profile_id")
    .in("role_profile_id", Array.from(permByProfile.keys()))
    .eq("status", "active");
  const lista = (users ?? []) as { id: string; email: string; full_name: string | null; role_profile_id: string }[];
  if (lista.length === 0) return [];

  const [{ data: contacts }, { data: assignments }] = await Promise.all([
    admin.from("contacts").select("email, first_name, last_name").in("email", lista.map((u) => u.email)),
    admin.from("company_seal_assignments").select("seal_id, app_user_id").in("app_user_id", lista.map((u) => u.id)),
  ]);
  const nameByEmail = new Map(
    ((contacts ?? []) as { email: string; first_name: string; last_name: string }[]).map((c) => [
      c.email,
      `${c.first_name} ${c.last_name}`.trim(),
    ]),
  );
  const sealsByUser = new Map<string, string[]>();
  for (const a of (assignments ?? []) as { seal_id: string; app_user_id: string }[]) {
    sealsByUser.set(a.app_user_id, [...(sealsByUser.get(a.app_user_id) ?? []), a.seal_id]);
  }

  return lista
    .map((u) => {
      const perm = permByProfile.get(u.role_profile_id);
      return {
        appUserId: u.id,
        name: u.full_name || nameByEmail.get(u.email) || u.email,
        email: u.email,
        roleName: perm?.roleName ?? null,
        manages: perm?.manages ?? false,
        sealIds: sealsByUser.get(u.id) ?? [],
      };
    })
    .sort((a, b) => Number(a.manages) - Number(b.manages) || a.name.localeCompare(b.name));
}

/** Replaces the seals assigned to one person with `sealIds`. */
export async function setSealAssignments(appUserId: string, sealIds: string[]): Promise<ActionResult> {
  const callerId = await callerManages();
  if (!callerId) return { error: "No autorizado" };

  const supabase = await createClient();
  const unicos = Array.from(new Set(sealIds));

  const { data: actuales, error: readError } = await supabase
    .from("company_seal_assignments")
    .select("seal_id")
    .eq("app_user_id", appUserId);
  if (readError) return { error: readError.message };

  const tenia = new Set((actuales ?? []).map((a) => a.seal_id as string));
  const quitar = Array.from(tenia).filter((id) => !unicos.includes(id));
  const agregar = unicos.filter((id) => !tenia.has(id));

  if (quitar.length > 0) {
    const { error } = await supabase
      .from("company_seal_assignments")
      .delete()
      .eq("app_user_id", appUserId)
      .in("seal_id", quitar);
    if (error) return { error: error.message };
  }
  if (agregar.length > 0) {
    const { error } = await supabase
      .from("company_seal_assignments")
      .insert(agregar.map((sealId) => ({ seal_id: sealId, app_user_id: appUserId, assigned_by: callerId })));
    if (error) return { error: error.message };
  }

  revalidatePath("/document-stamps");
  return {};
}
