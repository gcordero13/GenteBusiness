import "server-only";

// Helpers shared by the server actions of "Venta de activos" (Fase A:
// actions.ts, Fase B: ventaActions.ts). Not a "use server" module: nothing
// here is callable from the browser.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/siteUrl";
import { sendPushToAppUsers } from "@/lib/sendPushNotification";
import { sendVentaEmail } from "@/lib/sendInventarioEmail";
import type { PermisosVenta } from "@/lib/venta/tipos";

export type Admin = ReturnType<typeof createAdminClient>;

export const SIN_PERMISO = "No tienes permiso para hacer esto en Venta de activos.";
export const ZONA = "America/Santo_Domingo";
/** Where an employee follows their requests and purchases. */
export const URL_MIS_COMPRAS = "/venta-activos?tab=mis-compras";

export const hoyRD = () => new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(new Date());
export const textoCuotas = (n: number) => `${n} ${n === 1 ? "cuota" : "cuotas"}`;

// ── Session and lookups ─────────────────────────────────────────────────────

export async function sesion() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const [{ data: venta }, { data: inventario }] = await Promise.all([
    supabase.rpc("get_my_module_permissions", { p_module_key: "venta_activos" }),
    supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" }),
  ]);
  const f = venta?.[0];
  const permisos: PermisosVenta = {
    ver: Boolean(f?.can_view),
    gestionar: Boolean(f?.can_edit),
    aprobar: Boolean(f?.can_authorize),
    rrhh: Boolean(inventario?.[0]?.can_authorize),
  };
  return { user, permisos };
}

/** PostgREST returns at most 1000 rows per request: page with .range(). */
export async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await pagina(desde, desde + 999);
    if (error) throw error;
    const lote = (data ?? []) as T[];
    filas.push(...lote);
    if (lote.length < 1000) return filas;
  }
}

export interface ContactoMini {
  first_name: string;
  last_name: string;
  departments?: { name: string } | null;
}

export const nombreDe = (c: ContactoMini | null | undefined) => (c ? `${c.first_name} ${c.last_name}`.replace(/\s+/g, " ").trim() : "Colaborador");

/** Display names of app users: their Agenda contact's name, else full name / email. */
export async function nombresUsuarios(admin: Admin, ids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  const nombres = new Map<string, string>();
  if (!unicos.length) return nombres;
  const { data: us } = await admin.from("app_users").select("id, email, full_name").in("id", unicos);
  const usuarios = (us ?? []) as { id: string; email: string; full_name: string | null }[];
  const { data: cs } = usuarios.length
    ? await admin.from("contacts").select("email, first_name, last_name").in("email", usuarios.map((u) => u.email))
    : { data: [] };
  const porEmail = new Map(
    ((cs ?? []) as { email: string; first_name: string; last_name: string }[]).map((c) => [c.email.toLowerCase(), nombreDe(c)]),
  );
  for (const u of usuarios) nombres.set(u.id, porEmail.get(u.email.toLowerCase()) ?? u.full_name ?? u.email);
  return nombres;
}

/**
 * Active users whose profile has the flag on a module (venta_activos: TI =
 * can_edit, approvers = can_authorize; inventario_ti can_authorize = RRHH).
 */
export async function usuariosConPermiso(
  admin: Admin,
  flag: "can_edit" | "can_authorize",
  moduloKey: "venta_activos" | "inventario_ti" = "venta_activos",
): Promise<{ id: string; email: string }[]> {
  const { data: modulo } = await admin.from("modules").select("id").eq("key", moduloKey).maybeSingle();
  if (!modulo) return [];
  const { data: perfiles } = await admin.from("role_profile_permissions").select("role_profile_id").eq("module_id", modulo.id).eq(flag, true);
  const perfilIds = ((perfiles ?? []) as { role_profile_id: string }[]).map((p) => p.role_profile_id);
  if (!perfilIds.length) return [];
  const { data } = await admin.from("app_users").select("id, email").in("role_profile_id", perfilIds).eq("status", "active");
  return (data ?? []) as { id: string; email: string }[];
}

async function emailsDe(admin: Admin, ids: string[]): Promise<string[]> {
  const unicos = [...new Set(ids.filter(Boolean))];
  if (!unicos.length) return [];
  const { data } = await admin.from("app_users").select("email").in("id", unicos);
  return ((data ?? []) as { email: string | null }[]).map((u) => u.email ?? "").filter(Boolean);
}

/** Push (and optionally email) to some app users. Never throws. */
export async function avisar(
  admin: Admin,
  appUserIds: string[],
  aviso: { titulo: string; cuerpo: string; ruta: string; email?: { asunto: string; titulo: string; parrafos: string[]; cta: string } },
): Promise<void> {
  const ids = [...new Set(appUserIds.filter(Boolean))];
  if (!ids.length) return;
  try {
    const url = `${await getSiteUrl()}${aviso.ruta}`;
    await sendPushToAppUsers(ids, { title: aviso.titulo, body: aviso.cuerpo, url });
    if (aviso.email) {
      const to = await emailsDe(admin, ids);
      await sendVentaEmail({ to, asunto: aviso.email.asunto, titulo: aviso.email.titulo, parrafos: aviso.email.parrafos, ctaTexto: aviso.email.cta, url });
    }
  } catch (err) {
    console.error("Venta de activos: no se pudo notificar:", err);
  }
}

export async function eventoVenta(
  admin: Admin,
  appUserId: string | null,
  eventos: { publicacionId?: string | null; ventaId?: string | null; tipo: string; detalle?: string | null }[],
) {
  if (!eventos.length) return;
  const { error } = await admin.from("venta_eventos").insert(
    eventos.map((e) => ({
      publicacion_id: e.publicacionId ?? null,
      venta_id: e.ventaId ?? null,
      tipo: e.tipo,
      detalle: e.detalle ?? null,
      app_user_id: appUserId,
    })),
  );
  if (error) console.error("Venta de activos: no se pudo registrar el evento:", error.message);
}

export async function eventoInventario(admin: Admin, appUserId: string | null, activoId: string, detalle: string) {
  const { error } = await admin.from("inv_eventos").insert({ activo_id: activoId, tipo: "venta", detalle, app_user_id: appUserId });
  if (error) console.error("Venta de activos: no se pudo registrar en el historial del equipo:", error.message);
}

export function revalidar() {
  revalidatePath("/venta-activos");
  revalidatePath("/inventario-ti");
}

/** "Laptop Latitude 5440": the asset's name plus its model when the name doesn't already say it. */
export function nombreEquipo(a: { nombre: string; modelo: string | null } | null | undefined): string {
  if (!a) return "Equipo";
  if (a.modelo && !a.nombre.toLowerCase().includes(a.modelo.toLowerCase())) return `${a.nombre} ${a.modelo}`;
  return a.nombre;
}
