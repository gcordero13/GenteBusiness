import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fechaRD, leerLecturas, momentoLectura, type LecturaImpresora } from "@/lib/inventario/impresorasContrato";
import { isAuthorizedAccessAgent } from "@/app/api/control-acceso/auth";

// POST { lecturas: [...] }: what the agent read from each printer (one batch).
// A failed reading only records the attempt (ultima_lectura_at, en_linea =
// false, error). A good one replaces the printer's supplies, updates its
// fields (model, serial, pages, state, alerts) and keeps today's row in
// inv_impresora_lecturas (Dominican date) for trends. Unknown printer ids
// are ignored (deleted since the agent got the list).

type Admin = ReturnType<typeof createAdminClient>;

async function guardarLectura(admin: Admin, l: LecturaImpresora, ahora: Date): Promise<boolean> {
  const momento = momentoLectura(l.leida_at, ahora);
  if (!l.ok) {
    const { error } = await admin
      .from("inv_impresoras")
      .update({ ultima_lectura_at: momento, en_linea: false, error: l.error ?? "La impresora no respondió." })
      .eq("activo_id", l.id);
    return !error;
  }

  const { error: errorImpresora } = await admin
    .from("inv_impresoras")
    .update({
      ultima_lectura_at: momento,
      ultima_respuesta_at: momento,
      en_linea: true,
      estado: l.estado,
      alertas: l.alertas,
      modelo_reportado: l.modelo,
      serie_reportada: l.serie,
      contador_paginas: l.contador_paginas,
      error: null,
    })
    .eq("activo_id", l.id);
  if (errorImpresora) return false;

  const { error: errorBorrar } = await admin.from("inv_impresora_suministros").delete().eq("activo_id", l.id);
  if (errorBorrar) return false;
  if (l.suministros.length > 0) {
    const { error } = await admin.from("inv_impresora_suministros").insert(
      l.suministros.map((s) => ({
        activo_id: l.id,
        indice: s.indice,
        nombre: s.nombre,
        tipo: s.tipo,
        color: s.color,
        porcentaje: s.porcentaje,
        nivel: s.nivel,
        capacidad: s.capacidad,
        actualizado_at: momento,
      })),
    );
    if (error) return false;
  }

  const { error: errorDia } = await admin.from("inv_impresora_lecturas").upsert(
    {
      activo_id: l.id,
      fecha: fechaRD(momento),
      contador_paginas: l.contador_paginas,
      niveles: l.suministros.map((s) => ({ indice: s.indice, nombre: s.nombre, tipo: s.tipo, color: s.color, porcentaje: s.porcentaje })),
    },
    { onConflict: "activo_id,fecha" },
  );
  return !errorDia;
}

export async function POST(request: Request) {
  if (!isAuthorizedAccessAgent(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const lecturas = leerLecturas(await request.json().catch(() => null));
  if (!lecturas) return NextResponse.json({ error: "Lecturas no válidas." }, { status: 400 });
  if (lecturas.length === 0) return NextResponse.json({ ok: true });

  const admin = createAdminClient();
  const ids = [...new Set(lecturas.map((l) => l.id))];
  const { data, error } = await admin.from("inv_impresoras").select("activo_id").in("activo_id", ids);
  if (error) return NextResponse.json({ error: "No se pudieron leer las impresoras." }, { status: 500 });
  const conocidas = new Set(((data ?? []) as { activo_id: string }[]).map((f) => f.activo_id));

  const ahora = new Date();
  let fallos = 0;
  for (const l of lecturas) {
    if (!conocidas.has(l.id)) continue;
    if (!(await guardarLectura(admin, l, ahora))) fallos++;
  }
  if (fallos > 0) return NextResponse.json({ error: "No se pudieron guardar algunas lecturas." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
