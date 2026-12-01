import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/siteUrl";
import { diasParaRenovar, textoCosto, type Frecuencia, type Moneda } from "@/lib/inventario/costos";
import { DIAS_AVISO_RENOVACION, TIPOS_SERVICIO, type TipoServicio } from "@/lib/inventario/servicios";
import { sendRenovacionesEmail } from "@/lib/sendInventarioEmail";

// Daily 8:10 a. m. reminder (vercel.json cron, 12:10 UTC) to whoever edits
// the IT inventory: licenses and services renewing within 15 days, or whose
// date already passed and nobody set the next one. Nothing is sent when
// there's nothing to renew. Vercel calls it with `Authorization: Bearer
// $CRON_SECRET`; anything else is refused so nobody can trigger emails.

const FECHA = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function cuando(renovacion: string, dias: number): string {
  const fecha = FECHA.format(new Date(`${renovacion}T00:00:00Z`));
  if (dias < 0) return `venció hace ${-dias} ${dias === -1 ? "día" : "días"} (${fecha})`;
  if (dias === 0) return `vence hoy (${fecha})`;
  return `vence en ${dias} ${dias === 1 ? "día" : "días"} (${fecha})`;
}

export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || request.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
  const limite = new Date(Date.parse(`${hoy}T00:00:00Z`) + DIAS_AVISO_RENOVACION * 86_400_000).toISOString().slice(0, 10);

  const admin = createAdminClient();
  const [{ data: lics }, { data: sers }] = await Promise.all([
    admin
      .from("inv_licencias")
      .select("nombre, fabricante, proveedor, costo, moneda, frecuencia, renovacion")
      .eq("activa", true)
      .not("renovacion", "is", null)
      .lte("renovacion", limite)
      .order("renovacion"),
    admin
      .from("inv_servicios")
      .select("nombre, tipo, proveedor, costo, moneda, frecuencia, renovacion, renovacion_automatica, referencia")
      .eq("activo", true)
      .not("renovacion", "is", null)
      .lte("renovacion", limite)
      .order("renovacion"),
  ]);

  type Item = { nombre: string; detalle: string; cuando: string; vencida: boolean; renovacion: string };
  const items: Item[] = [];
  for (const l of (lics ?? []) as { nombre: string; fabricante: string | null; proveedor: string | null; costo: number | string; moneda: Moneda; frecuencia: Frecuencia; renovacion: string }[]) {
    const dias = diasParaRenovar(l.renovacion, hoy) ?? 0;
    items.push({
      nombre: l.nombre,
      detalle: ["Licencia", l.fabricante, l.proveedor, textoCosto(Number(l.costo), l.moneda, l.frecuencia)].filter(Boolean).join(" · "),
      cuando: cuando(l.renovacion, dias),
      vencida: dias < 0,
      renovacion: l.renovacion,
    });
  }
  for (const s of (sers ?? []) as {
    nombre: string;
    tipo: TipoServicio;
    proveedor: string | null;
    costo: number | string;
    moneda: Moneda;
    frecuencia: Frecuencia;
    renovacion: string;
    renovacion_automatica: boolean;
    referencia: string | null;
  }[]) {
    const dias = diasParaRenovar(s.renovacion, hoy) ?? 0;
    items.push({
      nombre: s.nombre,
      detalle: [
        `Servicio · ${TIPOS_SERVICIO[s.tipo] ?? "Otro"}`,
        s.referencia,
        s.proveedor,
        textoCosto(Number(s.costo), s.moneda, s.frecuencia),
        s.renovacion_automatica ? "Renovación automática" : "Renovación manual",
      ]
        .filter(Boolean)
        .join(" · "),
      cuando: cuando(s.renovacion, dias),
      vencida: dias < 0,
      renovacion: s.renovacion,
    });
  }
  if (items.length === 0) return NextResponse.json({ enviados: 0 });
  items.sort((a, b) => a.renovacion.localeCompare(b.renovacion));

  // Recipients: active users whose profile may edit the inventory (TI).
  const { data: modulo } = await admin.from("modules").select("id").eq("key", "inventario_ti").single();
  const { data: perfiles } = modulo
    ? await admin.from("role_profile_permissions").select("role_profile_id").eq("module_id", modulo.id).eq("can_edit", true)
    : { data: [] };
  const perfilIds = ((perfiles ?? []) as { role_profile_id: string }[]).map((p) => p.role_profile_id);
  const { data: usuarios } = perfilIds.length
    ? await admin.from("app_users").select("email").in("role_profile_id", perfilIds).eq("status", "active")
    : { data: [] };
  const para = ((usuarios ?? []) as { email: string }[]).map((u) => u.email);

  await sendRenovacionesEmail({
    to: para,
    items,
    url: `${await getSiteUrl()}/inventario-ti?tab=servicios`,
  });
  return NextResponse.json({ enviados: para.length, renovaciones: items.length });
}
