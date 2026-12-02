import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/siteUrl";
import { sendVentaEmail } from "@/lib/sendInventarioEmail";

// Venta de activos (2026-12-01): daily 8:05 a. m. notice (vercel.json cron,
// 12:05 UTC) to TI (can_edit on venta_activos) of the open publications that
// reached their closing date, once each (cierre_avisado_at). Vercel calls it
// with `Authorization: Bearer $CRON_SECRET`; anything else is refused.
export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || request.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const admin = createAdminClient();
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
  const { data: filas, error } = await admin
    .from("venta_publicaciones")
    .select("id, numero, origen, titulo, cierra_el, publicado_por, inv_activos!activo_id(etiqueta, nombre, modelo)")
    .eq("estado", "abierta")
    .lte("cierra_el", hoy)
    .is("cierre_avisado_at", null)
    .order("cierra_el");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const pubs = (filas ?? []) as unknown as {
    id: string;
    numero: string;
    origen: string;
    titulo: string | null;
    cierra_el: string;
    publicado_por: string | null;
    inv_activos: { etiqueta: string; nombre: string; modelo: string | null } | null;
  }[];
  if (pubs.length === 0) return NextResponse.json({ enviados: 0 });

  const { data: sols } = await admin
    .from("venta_solicitudes")
    .select("publicacion_id")
    .in("publicacion_id", pubs.map((p) => p.id))
    .eq("estado", "activa");
  const interesados = new Map<string, number>();
  for (const s of (sols ?? []) as { publicacion_id: string }[]) interesados.set(s.publicacion_id, (interesados.get(s.publicacion_id) ?? 0) + 1);

  // Recipients: active users whose profile manages sales (can_edit).
  const { data: modulo } = await admin.from("modules").select("id").eq("key", "venta_activos").maybeSingle();
  const { data: perfiles } = modulo
    ? await admin.from("role_profile_permissions").select("role_profile_id").eq("module_id", modulo.id).eq("can_edit", true)
    : { data: [] };
  const perfilIds = ((perfiles ?? []) as { role_profile_id: string }[]).map((p) => p.role_profile_id);
  const { data: usuarios } = perfilIds.length
    ? await admin.from("app_users").select("email").in("role_profile_id", perfilIds).eq("status", "active")
    : { data: [] };
  const para = ((usuarios ?? []) as { email: string | null }[]).map((u) => u.email ?? "").filter(Boolean);

  // Whoever published an article (Fase C) manages it too: they get their own
  // publications (user, 2026-12-01), unless they already get TI's email.
  const publicadores = [...new Set(pubs.map((p) => p.publicado_por).filter((x): x is string => !!x))];
  const { data: pubUsers } = publicadores.length
    ? await admin.from("app_users").select("id, email").in("id", publicadores).eq("status", "active")
    : { data: [] };
  const emailPublicador = new Map(((pubUsers ?? []) as { id: string; email: string | null }[]).map((u) => [u.id, u.email ?? ""]));
  const paraTi = new Set(para.map((e) => e.toLowerCase()));

  const linea = (p: (typeof pubs)[number]) => {
    const a = p.inv_activos;
    // A free article (Fase C) has no asset: its title names it.
    const equipo =
      p.origen === "articulo"
        ? p.titulo?.trim() || "Artículo"
        : a
          ? a.modelo && !a.nombre.toLowerCase().includes(a.modelo.toLowerCase())
            ? `${a.nombre} ${a.modelo}`
            : a.nombre
          : "Equipo";
    const n = interesados.get(p.id) ?? 0;
    return `${p.numero} · ${equipo}${a ? ` (${a.etiqueta})` : ""} · cerró el ${p.cierra_el} · ${n} ${n === 1 ? "interesado" : "interesados"}`;
  };

  // Recipient → the publications they must act on.
  const envios = new Map<string, typeof pubs>();
  for (const e of para) envios.set(e, pubs);
  for (const p of pubs) {
    const e = p.publicado_por ? emailPublicador.get(p.publicado_por) : "";
    if (!e || paraTi.has(e.toLowerCase())) continue;
    envios.set(e, [...(envios.get(e) ?? []), p]);
  }
  // Nobody to tell yet: keep them unmarked so the notice goes out once someone can act.
  if (envios.size === 0) return NextResponse.json({ enviados: 0, publicaciones: pubs.length });

  const url = `${await getSiteUrl()}/venta-activos?tab=solicitudes`;
  let enviados = 0;
  for (const [to, suyas] of envios) {
    try {
      await sendVentaEmail({
        to: [to],
        asunto: `Publicaciones en fecha de cierre (${suyas.length})`,
        titulo: "Llegaron a la fecha de cierre",
        parrafos: ["Llegaron a la fecha de cierre:", ...suyas.map(linea), "Adjudica o sortea las que tienen interesados, o retira las que no."],
        ctaTexto: "Abrir Venta de activos",
        url,
      });
      enviados++;
    } catch (err) {
      console.error("Venta de activos: no se pudo enviar el aviso de cierre:", err);
    }
  }
  if (enviados === 0) return NextResponse.json({ error: "No se pudo enviar el correo" }, { status: 500 });

  await admin
    .from("venta_publicaciones")
    .update({ cierre_avisado_at: new Date().toISOString() })
    .in("id", pubs.map((p) => p.id))
    .is("cierre_avisado_at", null);
  return NextResponse.json({ enviados, publicaciones: pubs.length });
}
