"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Ajustes of the IT inventory (Fase 1): categories (their useful life drives
// the book value) and locations. Only "Superusuario" (can_manage) may change
// them; writes go through the service role because the inv_* tables have no
// write policies.

interface Resultado {
  error?: string;
}

const SIN_PERMISO = "No tienes permiso para cambiar los ajustes del Inventario de TI.";
const ICONOS = ["laptop", "desktop", "monitor", "telefono", "celular", "tablet", "impresora", "red", "energia", "gps", "otro"];
/** Twenty years: nothing TI buys is depreciated over longer, so more is a typo. */
const VIDA_UTIL_MAXIMA = 240;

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

/** Postgres unique_violation: the name is already taken. */
function esDuplicado(error: { code?: string; message?: string }) {
  return error.code === "23505" || /duplicate|unique/i.test(error.message ?? "");
}

export async function guardarCategoria(input: { id?: string; nombre: string; vidaUtilMeses: number; icono: string }): Promise<Resultado> {
  if (!(await puedeAdministrar())) return { error: SIN_PERMISO };
  const nombre = (input.nombre ?? "").trim();
  if (!nombre) return { error: "Escribe el nombre de la categoría." };
  if (!Number.isInteger(input.vidaUtilMeses) || input.vidaUtilMeses < 0 || input.vidaUtilMeses > VIDA_UTIL_MAXIMA) {
    return { error: `La vida útil debe ser un número entero de meses entre 0 y ${VIDA_UTIL_MAXIMA}.` };
  }
  const icono = ICONOS.includes(input.icono) ? input.icono : "otro";

  const admin = createAdminClient();
  const fila = { nombre, vida_util_meses: input.vidaUtilMeses, icono };
  const { error } = input.id
    ? await admin.from("inv_categorias").update(fila).eq("id", input.id)
    : await admin.from("inv_categorias").insert(fila);
  if (error) return { error: esDuplicado(error) ? "Ya existe una categoría con ese nombre" : error.message };
  revalidar();
  return {};
}

export async function borrarCategoria(id: string): Promise<Resultado> {
  if (!(await puedeAdministrar())) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { count, error: countError } = await admin.from("inv_activos").select("id", { count: "exact", head: true }).eq("categoria_id", id);
  if (countError) return { error: countError.message };
  if ((count ?? 0) > 0) return { error: "Hay equipos en esta categoría" };
  const { error } = await admin.from("inv_categorias").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidar();
  return {};
}

export async function guardarUbicacion(input: { id?: string; nombre: string; esAlmacen: boolean }): Promise<Resultado> {
  if (!(await puedeAdministrar())) return { error: SIN_PERMISO };
  const nombre = (input.nombre ?? "").trim();
  if (!nombre) return { error: "Escribe el nombre de la ubicación." };

  const admin = createAdminClient();
  const fila = { nombre, es_almacen: Boolean(input.esAlmacen) };
  const { data, error } = input.id
    ? await admin.from("inv_ubicaciones").update(fila).eq("id", input.id).select("id").maybeSingle()
    : await admin.from("inv_ubicaciones").insert(fila).select("id").single();
  if (error) return { error: esDuplicado(error) ? "Ya existe una ubicación con ese nombre" : error.message };
  if (!data) return { error: "La ubicación ya no existe." };

  // Returned equipment goes to the one IT storeroom, so marking a new one
  // unmarks the rest. Done after the save so a failed save (e.g. a duplicate
  // name) never leaves the inventory without a storeroom.
  if (fila.es_almacen) {
    const { error: limpiarError } = await admin.from("inv_ubicaciones").update({ es_almacen: false }).eq("es_almacen", true).neq("id", data.id);
    if (limpiarError) return { error: limpiarError.message };
  }
  revalidar();
  return {};
}

export async function borrarUbicacion(id: string): Promise<Resultado> {
  if (!(await puedeAdministrar())) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { count, error: countError } = await admin.from("inv_activos").select("id", { count: "exact", head: true }).eq("ubicacion_id", id);
  if (countError) return { error: countError.message };
  if ((count ?? 0) > 0) return { error: "Hay equipos en esta ubicación" };
  const { error } = await admin.from("inv_ubicaciones").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidar();
  return {};
}
