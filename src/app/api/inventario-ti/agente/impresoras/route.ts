import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { INTERVALO_LECTURA_MIN, leerYa } from "@/lib/inventario/impresoras";
import { isAuthorizedAccessAgent } from "@/app/api/control-acceso/auth";

// GET: the printers the agent on SVRVM reads over SNMP (read-only), with the
// same bearer as Control de acceso (ACCESS_AGENT_SECRET). Only active ones.
// `leer_ya` = never read yet, or the IP / community changed after the last
// reading: the agent reads those at once and the rest every `intervalo_min`.

interface Fila {
  activo_id: string;
  ip: string;
  comunidad: string | null;
  ultima_lectura_at: string | null;
  actualizado_at: string | null;
}

export async function GET(request: Request) {
  if (!isAuthorizedAccessAgent(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("inv_impresoras")
    .select("activo_id, ip, comunidad, ultima_lectura_at, actualizado_at")
    .eq("activa", true)
    .order("ip");
  if (error) return NextResponse.json({ error: "No se pudieron leer las impresoras." }, { status: 500 });
  return NextResponse.json({
    intervalo_min: INTERVALO_LECTURA_MIN,
    impresoras: ((data ?? []) as Fila[]).map((f) => ({
      id: f.activo_id,
      ip: f.ip,
      comunidad: f.comunidad || "public",
      leer_ya: leerYa(f.ultima_lectura_at, f.actualizado_at),
    })),
  });
}
