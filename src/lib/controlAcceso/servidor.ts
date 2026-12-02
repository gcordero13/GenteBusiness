import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { PersonaN3k } from "./tipos";

// Server-side pieces shared by the agent API and the module's server actions.

export type Admin = ReturnType<typeof createAdminClient>;

type Pagina<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/** PostgREST returns at most 1000 rows per request: page with .range(). */
export async function todas<T>(pagina: (desde: number, hasta: number) => Pagina<T>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await pagina(desde, desde + 999);
    if (error) throw error;
    filas.push(...(data ?? []));
    if (!data || data.length < 1000) return filas;
  }
}

export function trozos<T>(lista: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < lista.length; i += n) out.push(lista.slice(i, i + n));
  return out;
}

/** app_users display names (full name, else email). */
export async function nombresUsuarios(admin: Admin, ids: (string | null)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  const nombres = new Map<string, string>();
  for (const parte of trozos(unicos, 200)) {
    const { data } = await admin.from("app_users").select("id, full_name, email").in("id", parte);
    for (const u of (data ?? []) as { id: string; full_name: string | null; email: string | null }[]) nombres.set(u.id, u.full_name || u.email || "");
  }
  return nombres;
}

/**
 * Stores people exactly as N3000 has them: upserts their rows (keeping the
 * Agenda link, which only the portal sets) and replaces their acc_permisos.
 * Doors the portal doesn't know are skipped; an unknown time profile gets a
 * placeholder name until the next snapshot brings it.
 */
export async function guardarPersonas(admin: Admin, personas: PersonaN3k[], ahora: string): Promise<void> {
  if (personas.length === 0) return;
  for (const parte of trozos(personas, 500)) {
    const { error } = await admin.from("acc_personas").upsert(
      parte.map((p) => ({
        n3k_id: p.n3k_id,
        consumer_no: p.consumer_no,
        nombre: p.nombre,
        tarjeta: p.tarjeta,
        grupo_id: p.grupo_id,
        vigente_desde: p.vigente_desde,
        vigente_hasta: p.vigente_hasta,
        sincronizado_at: ahora,
      })),
      { onConflict: "n3k_id" },
    );
    if (error) throw error;
  }

  const [puertas, franjas] = await Promise.all([admin.from("acc_puertas").select("n3k_id"), admin.from("acc_franjas").select("n3k_id")]);
  if (puertas.error) throw puertas.error;
  if (franjas.error) throw franjas.error;
  const puertasConocidas = new Set(((puertas.data ?? []) as { n3k_id: number }[]).map((p) => p.n3k_id));
  const franjasConocidas = new Set(((franjas.data ?? []) as { n3k_id: number }[]).map((f) => f.n3k_id));

  const permisos = new Map<string, { persona_id: number; puerta_id: number; franja_id: number }>();
  for (const p of personas)
    for (const x of p.permisos) if (puertasConocidas.has(x.puerta_id)) permisos.set(`${p.n3k_id}:${x.puerta_id}`, { persona_id: p.n3k_id, puerta_id: x.puerta_id, franja_id: x.franja_id });
  const franjasNuevas = [...new Set([...permisos.values()].map((p) => p.franja_id))].filter((id) => !franjasConocidas.has(id));
  if (franjasNuevas.length > 0) {
    const { error } = await admin.from("acc_franjas").upsert(
      franjasNuevas.map((id) => ({ n3k_id: id, nombre: `Franja ${id}` })),
      { onConflict: "n3k_id", ignoreDuplicates: true },
    );
    if (error) throw error;
  }

  for (const parte of trozos(personas.map((p) => p.n3k_id), 200)) {
    const { error } = await admin.from("acc_permisos").delete().in("persona_id", parte);
    if (error) throw error;
  }
  for (const parte of trozos([...permisos.values()], 1000)) {
    const { error } = await admin.from("acc_permisos").insert(parte);
    if (error) throw error;
  }
}
