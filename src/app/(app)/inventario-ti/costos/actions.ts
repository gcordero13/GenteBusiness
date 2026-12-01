"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AJUSTES_DEFECTO, type AjustesCostos } from "@/lib/inventario/servicios";

// The USD → RD$ rate and next year's adjustment every cost tab uses
// (inv_costos_ajustes, one row). Anyone with "Ver" reads them; only
// "Administrar" changes them, through the service role.

async function permisosCostos() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" });
  const f = data?.[0];
  return { ver: Boolean(f?.can_view), administrar: Boolean(f?.can_manage) };
}

/** The saved settings; the defaults while the costs migration hasn't run (no table yet). */
export async function cargarAjustesCostos(): Promise<AjustesCostos | null> {
  const { ver } = await permisosCostos();
  if (!ver) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.from("inv_costos_ajustes").select("tasa_usd, ajuste_pct").eq("id", true).maybeSingle();
  if (error || !data) return AJUSTES_DEFECTO;
  return { tasaUsd: Number(data.tasa_usd), ajustePct: Number(data.ajuste_pct) };
}

export async function guardarAjustesCostos(input: AjustesCostos): Promise<{ error?: string }> {
  const { administrar } = await permisosCostos();
  if (!administrar) return { error: "Solo quien administra el Inventario de TI puede cambiar la tasa y el ajuste." };
  const tasaUsd = Number(input.tasaUsd);
  const ajustePct = Number(input.ajustePct);
  if (!Number.isFinite(tasaUsd) || tasaUsd <= 0 || tasaUsd > 1000) return { error: "La tasa del dólar debe ser mayor que 0." };
  // numeric(5,2) in the table; a budget cut deeper than -100 % makes no sense.
  if (!Number.isFinite(ajustePct) || ajustePct < -100 || ajustePct > 999) return { error: "El ajuste debe estar entre -100 % y 999 %." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("inv_costos_ajustes")
    .upsert({ id: true, tasa_usd: Math.round(tasaUsd * 10000) / 10000, ajuste_pct: Math.round(ajustePct * 100) / 100, updated_at: new Date().toISOString() });
  if (error) return { error: "No se pudo guardar. Intenta de nuevo." };
  revalidatePath("/inventario-ti");
  return {};
}
