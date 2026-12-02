import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { nombresUsuarios } from "@/lib/controlAcceso/servidor";
import type { CambioAgente, DatosCambio, DatosCambioAgente, RespuestaCambios, TipoCambio } from "@/lib/controlAcceso/tipos";
import { isAuthorizedAccessAgent } from "../../auth";

// GET: the changes the agent must apply - pending ones, plus any left in
// "aplicando" for more than 10 minutes (the agent stopped mid-way) - oldest
// first, at most 20. Each one handed out is marked "aplicando". Every call is
// also the agent's heartbeat.

const MAXIMO = 20;
const ATASCADO_MS = 10 * 60_000;

interface CambioRow {
  id: string;
  tipo: TipoCambio;
  persona_id: number | null;
  datos: DatosCambio;
  estado: string;
  intentos: number;
  creado_por: string | null;
  created_at: string;
}

const SELECT = "id, tipo, persona_id, datos, estado, intentos, creado_por, created_at";

/** Only the contract's fields: the agent gets exactly what it applies. */
function datosParaAgente(c: CambioRow): DatosCambioAgente {
  const d = c.datos ?? ({} as DatosCambio);
  const agregar = (d.agregar ?? []).map((a) => ({ puerta_id: a.puerta_id, franja_id: a.franja_id }));
  const quitar = [...(d.quitar ?? [])];
  if (c.tipo === "nueva") return { tarjeta: d.tarjeta, nombre: d.nombre ?? "", grupo_id: d.grupo_id ?? 0, agregar, quitar };
  return { tarjeta: d.tarjeta, persona_id: c.persona_id ?? undefined, agregar, quitar };
}

export async function GET(request: Request) {
  if (!isAuthorizedAccessAgent(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const ahora = new Date();
  const ahoraIso = ahora.toISOString();

  await admin.from("acc_agente").update({ ultima_conexion_at: ahoraIso }).eq("id", true);

  const [pendientes, atascados] = await Promise.all([
    admin.from("acc_cambios").select(SELECT).eq("estado", "pendiente").order("created_at", { ascending: true }).limit(MAXIMO),
    admin
      .from("acc_cambios")
      .select(SELECT)
      .eq("estado", "aplicando")
      .lt("tomado_at", new Date(ahora.getTime() - ATASCADO_MS).toISOString())
      .order("created_at", { ascending: true })
      .limit(MAXIMO),
  ]);
  if (pendientes.error || atascados.error) {
    return NextResponse.json({ error: "No se pudieron leer los cambios." }, { status: 500 });
  }
  const candidatos = [...((pendientes.data ?? []) as CambioRow[]), ...((atascados.data ?? []) as CambioRow[])]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .slice(0, MAXIMO);

  // Claimed one by one, only if nobody touched it since it was read.
  const tomados: CambioRow[] = [];
  for (const c of candidatos) {
    const { data, error } = await admin
      .from("acc_cambios")
      .update({ estado: "aplicando", tomado_at: ahoraIso, intentos: c.intentos + 1 })
      .eq("id", c.id)
      .eq("estado", c.estado)
      .eq("intentos", c.intentos)
      .select("id");
    if (!error && Array.isArray(data) && data.length === 1) tomados.push(c);
  }

  const nombres = await nombresUsuarios(
    admin,
    tomados.map((c) => c.creado_por),
  );
  const cambios: CambioAgente[] = tomados.map((c) => ({
    id: c.id,
    tipo: c.tipo,
    creado_por: (c.creado_por && nombres.get(c.creado_por)) || "Portal",
    datos: datosParaAgente(c),
  }));
  return NextResponse.json({ cambios } satisfies RespuestaCambios);
}
