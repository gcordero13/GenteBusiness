import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/siteUrl";
import { inactivosConEquipos, textoAlerta } from "@/lib/inventario/inactivos";
import { sendInactivosEmail } from "@/lib/sendInventarioEmail";
import type { Activo, Contacto, EstadoActivo } from "@/lib/inventario/tipos";

// Daily 8:00 a. m. reminder (vercel.json cron, 12:00 UTC) to whoever can
// retire equipment in the IT inventory: inactive people who still hold
// some. Vercel calls it with `Authorization: Bearer $CRON_SECRET`; anything
// else is refused so nobody can trigger emails from outside.
export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || request.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const admin = createAdminClient();
  // "Alertar retiro de equipos (diario)" in the Tareas tab's automations. Any
  // read error (e.g. migration 20261202190000 not run yet) keeps the alert
  // on, which is how it behaved before the switch existed.
  const { data: auto, error: errorAuto } = await admin.from("inv_automatizaciones").select("alerta_diaria_retiro").maybeSingle();
  if (!errorAuto && auto?.alerta_diaria_retiro === false) return NextResponse.json({ enviados: 0, desactivada: true });

  const { data: filas } = await admin
    .from("inv_activos")
    .select("id, etiqueta, nombre, contacto_id, estado, inv_categorias(nombre)")
    .not("contacto_id", "is", null);
  const activosRows = (filas ?? []) as unknown as {
    id: string;
    etiqueta: string;
    nombre: string;
    contacto_id: string;
    estado: EstadoActivo;
    inv_categorias: { nombre: string } | null;
  }[];
  const contactoIds = [...new Set(activosRows.map((a) => a.contacto_id))];
  if (contactoIds.length === 0) return NextResponse.json({ enviados: 0 });

  const { data: cs } = await admin
    .from("contacts")
    .select("id, first_name, last_name, email, extension, position, status, deactivated_at")
    .in("id", contactoIds)
    .eq("status", "deactivated");
  const contactos: Contacto[] = ((cs ?? []) as {
    id: string;
    first_name: string;
    last_name: string;
    email: string | null;
    extension: string | null;
    position: string | null;
    deactivated_at: string | null;
  }[]).map((c) => ({
    id: c.id,
    nombre: `${c.first_name} ${c.last_name}`.trim(),
    email: c.email,
    puesto: c.position,
    extension: c.extension,
    departamento: null,
    empresaId: null,
    empresa: null,
    activo: false,
    inactivoDesde: c.deactivated_at,
  }));
  if (contactos.length === 0) return NextResponse.json({ enviados: 0 });

  // Only the fields the alert reads; the rest of Activo isn't needed here.
  const activos = activosRows.map(
    (a) =>
      ({
        id: a.id,
        etiqueta: a.etiqueta,
        nombre: a.nombre,
        contactoId: a.contacto_id,
        estado: a.estado,
        categoria: a.inv_categorias?.nombre ?? null,
      }) as Activo,
  );
  const alertas = inactivosConEquipos(contactos, activos);
  if (alertas.length === 0) return NextResponse.json({ enviados: 0 });

  // Recipients: active users whose profile may retire equipment (can_edit).
  const { data: modulo } = await admin.from("modules").select("id").eq("key", "inventario_ti").single();
  const { data: perfiles } = modulo
    ? await admin.from("role_profile_permissions").select("role_profile_id").eq("module_id", modulo.id).eq("can_edit", true)
    : { data: [] };
  const perfilIds = ((perfiles ?? []) as { role_profile_id: string }[]).map((p) => p.role_profile_id);
  const { data: usuarios } = perfilIds.length
    ? await admin.from("app_users").select("email").in("role_profile_id", perfilIds).eq("status", "active")
    : { data: [] };
  const para = ((usuarios ?? []) as { email: string }[]).map((u) => u.email);

  await sendInactivosEmail({
    to: para,
    personas: alertas.map((a) => ({ texto: textoAlerta(a), equipos: a.equipos.map((e) => `${e.nombre} (${e.etiqueta})`) })),
    url: `${await getSiteUrl()}/inventario-ti?tab=personas`,
  });
  return NextResponse.json({ enviados: para.length, personas: alertas.length });
}
