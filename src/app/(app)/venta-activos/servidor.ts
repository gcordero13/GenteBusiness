import "server-only";

// Helpers shared by the server actions of "Venta de activos" (Fase A:
// actions.ts, Fase B: ventaActions.ts, Fase C: articulosActions.ts). Not a
// "use server" module: nothing here is callable from the browser.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/siteUrl";
import { sendPushToAppUsers } from "@/lib/sendPushNotification";
import { sendVentaEmail } from "@/lib/sendInventarioEmail";
import { CUOTAS_MAX_LIMITE } from "@/lib/venta/reglas";
import type { PermisosVenta } from "@/lib/venta/tipos";

export type Admin = ReturnType<typeof createAdminClient>;

export const SIN_PERMISO = "No tienes permiso para hacer esto en Venta de activos.";
export const ZONA = "America/Santo_Domingo";
/** Where an employee follows their requests and purchases. */
export const URL_MIS_COMPRAS = "/venta-activos?tab=mis-compras";

export const hoyRD = () => new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(new Date());
export const textoCuotas = (n: number) => `${n} ${n === 1 ? "cuota" : "cuotas"}`;

/** TI's note on an inventory publication. */
export const NOTA_MAX = 500;

/** A real YYYY-MM-DD day (rejects 2026-02-30). */
export const fechaValida = (s: unknown): s is string => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export const cuotasValidas = (n: number, max = CUOTAS_MAX_LIMITE) => Number.isInteger(n) && n >= 1 && n <= max;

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
    publicar: Boolean(f?.can_add),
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

/** What a publication sells, for messages: the article's title or the equipment's name. */
export function nombrePublicacion(p: {
  origen?: string | null;
  titulo?: string | null;
  inv_activos?: { nombre: string; modelo: string | null } | null;
}): string {
  if (p.origen === "articulo") return p.titulo?.trim() || "Artículo";
  return nombreEquipo(p.inv_activos);
}

// ── Photos (Fase C) ─────────────────────────────────────────────────────────

export const BUCKET_FOTOS = "venta-fotos";
const BUCKET_MODELOS = "inventario-modelos";
const FIRMA_SEGUNDOS = 3600;

export interface FotosPublicacion {
  /** Signed URLs in order: the stored photos, else the model's photo. */
  urls: string[];
  /** The stored photos with their ids (to remove or reorder them). */
  propias: { id: string; url: string }[];
  /** `urls` is the model's photo, not real photos of this unit. */
  delModelo: boolean;
}

/** Signed URLs for many paths of one bucket in one call each 500 (the API's batch). */
async function firmar(admin: Admin, bucket: string, paths: string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  const unicos = [...new Set(paths.filter(Boolean))];
  for (let i = 0; i < unicos.length; i += 500) {
    const { data } = await admin.storage.from(bucket).createSignedUrls(unicos.slice(i, i + 500), FIRMA_SEGUNDOS);
    for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  }
  return urls;
}

/**
 * The photos of many publications at once: their stored photos in order,
 * and for an inventory item without its own photos, its model's photo
 * (`modeloFotoPath`). Ids go in chunks so the query string stays short.
 */
export async function fotosPublicaciones(
  admin: Admin,
  pubs: { id: string; modeloFotoPath?: string | null }[],
): Promise<Map<string, FotosPublicacion>> {
  const ids = [...new Set(pubs.map((p) => p.id))];
  const filas: { id: string; publicacion_id: string; path: string; orden: number; created_at: string }[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await admin
      .from("venta_fotos")
      .select("id, publicacion_id, path, orden, created_at")
      .in("publicacion_id", ids.slice(i, i + 150));
    filas.push(...((data ?? []) as typeof filas));
  }
  filas.sort((a, b) => a.orden - b.orden || a.created_at.localeCompare(b.created_at));
  const porPub = new Map<string, typeof filas>();
  for (const f of filas) porPub.set(f.publicacion_id, [...(porPub.get(f.publicacion_id) ?? []), f]);

  const sinFotos = pubs.filter((p) => !porPub.has(p.id) && p.modeloFotoPath);
  const [propias, modelos] = await Promise.all([
    firmar(admin, BUCKET_FOTOS, filas.map((f) => f.path)),
    firmar(admin, BUCKET_MODELOS, sinFotos.map((p) => p.modeloFotoPath ?? "")),
  ]);

  const resultado = new Map<string, FotosPublicacion>();
  for (const p of pubs) {
    const mias = (porPub.get(p.id) ?? []).flatMap((f) => {
      const url = propias.get(f.path);
      return url ? [{ id: f.id, url }] : [];
    });
    if (mias.length) {
      resultado.set(p.id, { urls: mias.map((f) => f.url), propias: mias, delModelo: false });
      continue;
    }
    const modelo = p.modeloFotoPath ? modelos.get(p.modeloFotoPath) : undefined;
    resultado.set(p.id, { urls: modelo ? [modelo] : [], propias: [], delModelo: !!modelo });
  }
  return resultado;
}
