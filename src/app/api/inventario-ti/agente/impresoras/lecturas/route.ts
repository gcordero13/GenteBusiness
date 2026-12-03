import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fechaRD, leerLecturas, momentoLectura, type LecturaImpresora } from "@/lib/inventario/impresorasContrato";
import { HORAS_VENTANA_CAMBIO, cambioReciente, detalleCambioToner, detectarCambios } from "@/lib/inventario/impresorasStock";
import type { TipoSuministro } from "@/lib/inventario/impresoras";
import { leerStockToner } from "@/lib/inventario/impresorasServidor";
import { tonerParaSuministro } from "@/lib/inventario/tonerModelo";
import { isAuthorizedAccessAgent } from "@/app/api/control-acceso/auth";

// POST { lecturas: [...] }: what the agent read from each printer (one batch).
// A failed reading only records the attempt (ultima_lectura_at, en_linea =
// false, error). A good one replaces the printer's supplies, updates its
// fields (model, serial, pages, state, alerts) and keeps today's row in
// inv_impresora_lecturas (Dominican date) for trends. Unknown printer ids
// are ignored (deleted since the agent got the list).
//
// Cartridge changes (2026-12-03): the supplies as they were BEFORE this
// reading are read first; a toner / ink / drum that went from ≤ 70 % to
// ≥ 95 % was replaced, so inv_registrar_cambio_toner records the change and
// takes 1 unit of its linked stock item out of the warehouse (or marks it
// "sin existencia"). A change of the same supply within 6 h is a re-posted
// reading and is skipped here and again inside the function. Supplies are
// upserted (not deleted and inserted) so their stock link survives.
//
// Toner by printer model (2026-12-03): the item taken out is the supply's
// own link when TI set one, else the single active consumable whose models
// include the printer's (the model it reports, else the inventory's) and
// whose color (or type, for a supply without color) matches. Two or more
// candidates: none is taken and the change is "sin existencia".

type Admin = ReturnType<typeof createAdminClient>;

interface SuministroPrevio {
  indice: number;
  porcentaje: number | null;
  tipo: TipoSuministro;
  /** Missing before migration 20261203110000. */
  stock_item_id?: string | null;
}

/** Records the cartridge changes of one good reading. A failure is logged, never loses the reading. */
async function registrarCambios(admin: Admin, l: LecturaImpresora, previos: SuministroPrevio[], momento: string): Promise<void> {
  const cambios = detectarCambios(previos, l.suministros);
  if (cambios.length === 0) return;
  const ventana = HORAS_VENTANA_CAMBIO * 3_600_000;
  const t = Date.parse(momento);
  const [{ data: activo }, recientes, stock] = await Promise.all([
    admin.from("inv_activos").select("id, nombre, modelo").eq("id", l.id).maybeSingle(),
    admin
      .from("inv_impresora_cambios")
      .select("suministro_indice, detectado_at")
      .eq("activo_id", l.id)
      .gt("detectado_at", new Date(t - ventana).toISOString())
      .lt("detectado_at", new Date(t + ventana).toISOString()),
    leerStockToner(admin),
  ]);
  if (recientes.error) {
    console.error("[impresoras] no se pudieron leer los cambios de tóner", recientes.error.message);
    return;
  }
  const yaRegistrados = ((recientes.data ?? []) as { suministro_indice: number; detectado_at: string }[]).map((c) => ({ indice: c.suministro_indice, detectadoAt: c.detectado_at }));
  const fila = activo as { nombre: string; modelo?: string | null } | null;
  const impresora = fila?.nombre ?? l.modelo ?? "la impresora";
  const vinculo = new Map(previos.map((p) => [p.indice, p.stock_item_id ?? null]));
  // The model just reported, else the inventory's; the supplies of this reading.
  const conModelo = { modelo: fila?.modelo ?? null, modeloReportado: l.modelo, suministros: l.suministros };

  for (const c of cambios) {
    if (cambioReciente(yaRegistrados, c.indice, momento)) continue;
    const suministro = l.suministros.find((s) => s.indice === c.indice);
    const toner = tonerParaSuministro(conModelo, { tipo: c.tipo, color: suministro?.color ?? null, stockItemId: vinculo.get(c.indice) ?? null }, stock);
    if (toner.ambiguo.length > 0) {
      console.warn(`[impresoras] varios consumibles coinciden con ${impresora} (${c.nombre}): ${toner.ambiguo.map((i) => i.nombre).join(", ")}`);
    }
    const { error } = await admin.rpc("inv_registrar_cambio_toner", {
      p_activo_id: l.id,
      p_indice: c.indice,
      p_suministro: c.nombre,
      p_stock_item_id: toner.itemId,
      p_porcentaje_antes: c.antes,
      p_porcentaje_despues: c.despues,
      p_contador_paginas: l.contador_paginas,
      p_detectado_at: momento,
      p_detalle: detalleCambioToner(impresora, c.nombre, c.antes, c.despues, c.tipo),
    });
    if (error) console.error("[impresoras] no se pudo registrar el cambio de tóner", error.message);
  }
}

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

  // The supplies before this reading ("*": stock_item_id may not exist yet).
  const { data: antes, error: errorAntes } = await admin.from("inv_impresora_suministros").select("*").eq("activo_id", l.id);
  if (errorAntes) return false;
  const previos = (antes ?? []) as SuministroPrevio[];

  const nuevos = new Set(l.suministros.map((s) => s.indice));
  const ausentes = previos.map((p) => p.indice).filter((i) => !nuevos.has(i));
  if (ausentes.length > 0) {
    const { error: errorBorrar } = await admin.from("inv_impresora_suministros").delete().eq("activo_id", l.id).in("indice", ausentes);
    if (errorBorrar) return false;
  }
  if (l.suministros.length > 0) {
    // Upsert without stock_item_id: the link TI set on each supply stays.
    const { error } = await admin.from("inv_impresora_suministros").upsert(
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
      { onConflict: "activo_id,indice" },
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
  if (errorDia) return false;

  try {
    await registrarCambios(admin, l, previos, momento);
  } catch (e) {
    console.error("[impresoras] error al revisar los cambios de tóner", e);
  }
  return true;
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
