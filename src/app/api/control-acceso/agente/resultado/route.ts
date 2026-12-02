import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { leerResultado } from "@/lib/controlAcceso/contrato";
import { guardarPersonas } from "@/lib/controlAcceso/servidor";
import type { DatosCambio, TipoCambio } from "@/lib/controlAcceso/tipos";
import { isAuthorizedAccessAgent } from "../../auth";

// POST { id, ok, error?, persona? }: how a change went. On success the agent
// sends the person as N3000 has them now, so the portal shows it at once
// (without waiting for the next snapshot).

export async function POST(request: Request) {
  if (!isAuthorizedAccessAgent(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const r = leerResultado(await request.json().catch(() => null));
  if (!r) return NextResponse.json({ error: "Resultado no válido." }, { status: 400 });

  const admin = createAdminClient();
  const ahora = new Date().toISOString();
  const { data: cambio, error: errorLeer } = await admin.from("acc_cambios").select("id, tipo, datos, persona_id").eq("id", r.id).maybeSingle();
  if (errorLeer) return NextResponse.json({ error: "No se pudo leer el cambio." }, { status: 500 });
  if (!cambio) return NextResponse.json({ error: "Cambio no encontrado." }, { status: 404 });
  const c = cambio as { id: string; tipo: TipoCambio; datos: DatosCambio; persona_id: number | null };

  await admin.from("acc_agente").update({ ultima_conexion_at: ahora }).eq("id", true);

  if (!r.ok) {
    const { error } = await admin
      .from("acc_cambios")
      .update({ estado: "error", error: (r.error || "El agente no pudo aplicar el cambio.").slice(0, 1000) })
      .eq("id", r.id);
    if (error) return NextResponse.json({ error: "No se pudo guardar el resultado." }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  let personaId = c.persona_id;
  if (r.persona) {
    try {
      await guardarPersonas(admin, [r.persona], ahora);
    } catch {
      return NextResponse.json({ error: "No se pudo guardar la persona." }, { status: 500 });
    }
    personaId = r.persona.n3k_id;
    // A new card given to an Agenda person keeps that link.
    if (c.tipo === "nueva" && c.datos?.contacto_id) {
      await admin.from("acc_personas").update({ contacto_id: c.datos.contacto_id, vinculo: "manual" }).eq("n3k_id", personaId).is("contacto_id", null);
    }
  }

  const { error } = await admin.from("acc_cambios").update({ estado: "aplicado", aplicado_at: ahora, error: null, persona_id: personaId }).eq("id", r.id);
  if (error) return NextResponse.json({ error: "No se pudo guardar el resultado." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
