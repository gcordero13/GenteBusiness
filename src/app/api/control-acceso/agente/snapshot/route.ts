import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { leerSnapshot } from "@/lib/controlAcceso/contrato";
import { vincularPorNombre } from "@/lib/controlAcceso/reglas";
import { guardarPersonas, todas, trozos } from "@/lib/controlAcceso/servidor";
import { isAuthorizedAccessAgent } from "../../auth";

// POST: the read-only picture of N3000 the agent uploads every 5 minutes
// (managed controllers and doors, time profiles, groups, people in scope with
// their managed doors). It only updates the portal's copy - nothing here ever
// goes back to N3000. People no longer in N3000 leave the portal's list; the
// unlinked ones are matched to the Agenda by name.

export async function POST(request: Request) {
  if (!isAuthorizedAccessAgent(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const s = leerSnapshot(await request.json().catch(() => null));
  if (!s) return NextResponse.json({ error: "Snapshot no válido." }, { status: 400 });

  const admin = createAdminClient();
  const ahora = new Date().toISOString();

  try {
    // Catalogs. A controller that didn't answer keeps its last answer time.
    const responden = s.controladoras.filter((c) => c.responde);
    const callan = s.controladoras.filter((c) => !c.responde);
    const fila = (c: (typeof s.controladoras)[number]) => ({ n3k_id: c.n3k_id, numero: c.numero, sn: c.sn, ip: c.ip, zona: c.zona });
    if (responden.length > 0) {
      const { error } = await admin
        .from("acc_controladoras")
        .upsert(
          responden.map((c) => ({ ...fila(c), estado: "responde", ultima_respuesta_at: ahora })),
          { onConflict: "n3k_id" },
        );
      if (error) throw error;
    }
    if (callan.length > 0) {
      const { error } = await admin
        .from("acc_controladoras")
        .upsert(
          callan.map((c) => ({ ...fila(c), estado: "sin_respuesta" })),
          { onConflict: "n3k_id" },
        );
      if (error) throw error;
    }
    for (const [tabla, filas] of [
      ["acc_puertas", s.puertas],
      ["acc_franjas", s.franjas],
      ["acc_grupos", s.grupos],
    ] as const) {
      if (filas.length === 0) continue;
      const { error } = await admin.from(tabla).upsert([...filas], { onConflict: "n3k_id" });
      if (error) throw error;
    }

    // People: upsert + replace their doors.
    await guardarPersonas(admin, s.personas, ahora);

    // People no longer in N3000 leave the portal (their acc_permisos go with
    // them). An empty list is never taken as "everyone left".
    if (s.personas.length > 0) {
      const enviadas = new Set(s.personas.map((p) => p.n3k_id));
      const existentes = await todas<{ n3k_id: number }>((d, h) => admin.from("acc_personas").select("n3k_id").order("n3k_id").range(d, h));
      const sobran = existentes.map((p) => p.n3k_id).filter((id) => !enviadas.has(id));
      for (const parte of trozos(sobran, 200)) {
        const permisos = await admin.from("acc_permisos").delete().in("persona_id", parte);
        if (permisos.error) throw permisos.error;
        const { error } = await admin.from("acc_personas").delete().in("n3k_id", parte);
        if (error) throw error;
      }
    }

    // Automatic Agenda links (unambiguous name match, see vincularPorNombre).
    const sinVincular = await todas<{ n3k_id: number; nombre: string; contacto_id: string | null; vinculo: "auto" | "manual" | null }>((d, h) =>
      admin.from("acc_personas").select("n3k_id, nombre, contacto_id, vinculo").is("contacto_id", null).order("n3k_id").range(d, h),
    );
    const candidatas = sinVincular.filter((p) => p.vinculo !== "manual");
    if (candidatas.length > 0) {
      const contactos = await todas<{ id: string; first_name: string | null; last_name: string | null }>((d, h) =>
        admin.from("contacts").select("id, first_name, last_name").eq("status", "active").order("id").range(d, h),
      );
      // Contacts already linked to someone are never offered again.
      const ocupados = new Set(
        (
          await todas<{ contacto_id: string | null }>((d, h) =>
            admin.from("acc_personas").select("contacto_id").not("contacto_id", "is", null).order("n3k_id").range(d, h),
          )
        ).map((p) => p.contacto_id),
      );
      const vinculos = vincularPorNombre(
        candidatas,
        contactos.map((c) => ({
          id: c.id,
          nombre: `${c.first_name ?? ""} ${c.last_name ?? ""}`,
          nombres: c.first_name,
          apellidos: c.last_name,
          ocupado: ocupados.has(c.id),
        })),
      );
      for (const v of vinculos) {
        await admin.from("acc_personas").update({ contacto_id: v.contacto_id, vinculo: "auto" }).eq("n3k_id", v.persona_id).is("contacto_id", null);
      }
    }

    await admin.from("acc_agente").update({ version: s.version || null, ultimo_snapshot_at: ahora, ultima_conexion_at: ahora }).eq("id", true);
  } catch {
    return NextResponse.json({ error: "No se pudo guardar el snapshot." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, personas: s.personas.length });
}
