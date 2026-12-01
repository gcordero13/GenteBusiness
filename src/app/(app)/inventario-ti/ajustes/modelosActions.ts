"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Catalog of models of the IT inventory (user, 2026-12-01): assets pick a
// model so the same equipment is named the same way, and the model's photo
// shows on the acuse. Only "Superusuario" (can_manage) maintains it; writes
// go through the service role because inv_modelos has no write policies.

type Admin = ReturnType<typeof createAdminClient>;

interface Resultado {
  error?: string;
}

const SIN_PERMISO = "No tienes permiso para cambiar los ajustes del Inventario de TI.";
const BUCKET = "inventario-modelos";
/** The client compresses to ~800 px JPEG first, so this only stops odd files. */
const MAX_FOTO_BYTES = 2 * 1024 * 1024;
const EXTENSION: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

async function puedeAdministrar(): Promise<boolean> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" });
  return Boolean(data?.[0]?.can_manage);
}

function revalidar() {
  revalidatePath("/inventario-ti");
  revalidatePath("/inventario-ti/ajustes");
}

const limpio = (v: string | null | undefined, max = 200) => {
  const t = (v ?? "").trim().slice(0, max);
  return t ? t : null;
};

/** Postgres unique_violation: that name + manufacturer already exists. */
function esDuplicado(error: { code?: string; message?: string }) {
  return error.code === "23505" || /duplicate|unique/i.test(error.message ?? "");
}

/**
 * Removes a photo file unless an act line still shows it: act lines keep a
 * snapshot of the model's photo, so a signed act must not lose its picture
 * when the model's photo is changed or removed.
 */
async function borrarFotoSiNadieLaUsa(admin: Admin, path: string | null) {
  if (!path) return;
  const { count } = await admin.from("inv_acta_items").select("id", { count: "exact", head: true }).eq("foto_path", path);
  if ((count ?? 0) > 0) return;
  await admin.storage.from(BUCKET).remove([path]);
}

export async function guardarModelo(input: {
  id?: string;
  nombre: string;
  fabricante?: string | null;
  categoriaId?: string | null;
  numeroModelo?: string | null;
  notas?: string | null;
}): Promise<Resultado & { id?: string }> {
  if (!(await puedeAdministrar())) return { error: SIN_PERMISO };
  const nombre = limpio(input.nombre);
  if (!nombre) return { error: "Escribe el nombre del modelo." };

  const admin = createAdminClient();
  const fila = {
    nombre,
    fabricante: limpio(input.fabricante),
    categoria_id: input.categoriaId || null,
    numero_modelo: limpio(input.numeroModelo),
    notas: limpio(input.notas, 2000),
    updated_at: new Date().toISOString(),
  };
  const { data, error } = input.id
    ? await admin.from("inv_modelos").update(fila).eq("id", input.id).select("id").maybeSingle()
    : await admin.from("inv_modelos").insert(fila).select("id").single();
  if (error) return { error: esDuplicado(error) ? "Ya existe ese modelo" : error.message };
  if (!data) return { error: "El modelo ya no existe." };

  // A renamed model renames its assets' text model too, so lists and new act
  // lines keep naming it the catalog's way.
  if (input.id) await admin.from("inv_activos").update({ modelo: nombre }).eq("modelo_id", input.id);
  revalidar();
  return { id: data.id as string };
}

export async function subirFotoModelo(modeloId: string, file: File): Promise<Resultado> {
  if (!(await puedeAdministrar())) return { error: SIN_PERMISO };
  if (!file || file.size === 0) return { error: "Elige una foto." };
  const ext = EXTENSION[file.type];
  if (!ext) return { error: "La foto debe ser JPG, PNG o WebP." };
  if (file.size > MAX_FOTO_BYTES) return { error: "La foto pesa más de 2 MB." };

  const admin = createAdminClient();
  const { data: modelo } = await admin.from("inv_modelos").select("foto_path").eq("id", modeloId).maybeSingle();
  if (!modelo) return { error: "El modelo ya no existe." };

  // A new name per upload: signed URLs and browser caches of the old photo
  // never show the new one by mistake, and act snapshots keep their file.
  const path = `modelos/${modeloId}/${Date.now()}.${ext}`;
  const { error: upError } = await admin.storage.from(BUCKET).upload(path, file, { contentType: file.type });
  if (upError) return { error: "No se pudo subir la foto." };
  const { error } = await admin.from("inv_modelos").update({ foto_path: path, updated_at: new Date().toISOString() }).eq("id", modeloId);
  if (error) {
    await admin.storage.from(BUCKET).remove([path]);
    return { error: error.message };
  }
  await borrarFotoSiNadieLaUsa(admin, modelo.foto_path as string | null);
  revalidar();
  return {};
}

export async function quitarFotoModelo(id: string): Promise<Resultado> {
  if (!(await puedeAdministrar())) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { data: modelo } = await admin.from("inv_modelos").select("foto_path").eq("id", id).maybeSingle();
  if (!modelo) return { error: "El modelo ya no existe." };
  const { error } = await admin.from("inv_modelos").update({ foto_path: null, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { error: error.message };
  await borrarFotoSiNadieLaUsa(admin, modelo.foto_path as string | null);
  revalidar();
  return {};
}

export async function borrarModelo(id: string): Promise<Resultado> {
  if (!(await puedeAdministrar())) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { count, error: countError } = await admin.from("inv_activos").select("id", { count: "exact", head: true }).eq("modelo_id", id);
  if (countError) return { error: countError.message };
  if ((count ?? 0) > 0) return { error: "Hay equipos con este modelo" };
  const { data: modelo } = await admin.from("inv_modelos").select("foto_path").eq("id", id).maybeSingle();
  const { error } = await admin.from("inv_modelos").delete().eq("id", id);
  if (error) return { error: error.message };
  await borrarFotoSiNadieLaUsa(admin, (modelo?.foto_path as string | null) ?? null);
  revalidar();
  return {};
}
