"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Frecuencia, Moneda } from "@/lib/inventario/costos";
import { AJUSTES_DEFECTO, TIPOS_SERVICIO, type AjustesCostos, type Departamento, type Servicio, type TipoServicio } from "@/lib/inventario/servicios";
import type { PermisosInventario } from "@/lib/inventario/tipos";

// Services (dominio, hosting, internet…) and their fixed cost (user,
// 2026-12-01). Reading needs "Ver"; creating and editing "Editar"; deleting
// "Administrar" (anyone who edits can mark one inactive instead, which keeps
// it out of the costs without losing it). Writes go through the service role.

interface Resultado {
  error?: string;
}

const SIN_PERMISO = "No tienes permiso para hacer esto en el Inventario de TI.";

async function sesion() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" });
  const f = data?.[0];
  const permisos: PermisosInventario = {
    ver: Boolean(f?.can_view),
    crear: Boolean(f?.can_add),
    editar: Boolean(f?.can_edit),
    borrar: Boolean(f?.can_delete),
    administrar: Boolean(f?.can_manage),
    autorizar: Boolean(f?.can_authorize),
  };
  return permisos;
}

interface ServicioRow {
  id: string;
  nombre: string;
  tipo: TipoServicio;
  proveedor: string | null;
  company_id: string | null;
  department_id: string | null;
  responsable_contacto_id: string | null;
  costo: number | string;
  moneda: Moneda;
  frecuencia: Frecuencia;
  renovacion: string | null;
  renovacion_automatica: boolean;
  referencia: string | null;
  notas: string | null;
  activo: boolean;
}

function aServicio(r: ServicioRow): Servicio {
  return {
    id: r.id,
    nombre: r.nombre,
    tipo: r.tipo,
    proveedor: r.proveedor,
    empresaId: r.company_id,
    departamentoId: r.department_id,
    responsableId: r.responsable_contacto_id,
    costo: Number(r.costo),
    moneda: r.moneda,
    frecuencia: r.frecuencia,
    renovacion: r.renovacion,
    renovacionAutomatica: r.renovacion_automatica,
    referencia: r.referencia,
    notas: r.notas,
    activo: r.activo,
  };
}

export interface DatosServicios {
  permisos: PermisosInventario;
  servicios: Servicio[];
  departamentos: Departamento[];
  ajustes: AjustesCostos;
  /** Today in Dominican time (YYYY-MM-DD), so "en N días" doesn't depend on the browser's clock or zone. */
  hoy: string;
}

const hoyRD = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

export async function cargarServicios(): Promise<DatosServicios | null> {
  const permisos = await sesion();
  if (!permisos.ver) return null;
  const admin = createAdminClient();
  const [{ data: filas }, { data: deps }, { data: aj }] = await Promise.all([
    admin
      .from("inv_servicios")
      .select("id, nombre, tipo, proveedor, company_id, department_id, responsable_contacto_id, costo, moneda, frecuencia, renovacion, renovacion_automatica, referencia, notas, activo")
      .order("nombre"),
    admin.from("departments").select("id, name, company_id").order("name"),
    admin.from("inv_costos_ajustes").select("tasa_usd, ajuste_pct").eq("id", true).maybeSingle(),
  ]);
  return {
    permisos,
    servicios: ((filas ?? []) as ServicioRow[]).map(aServicio),
    departamentos: ((deps ?? []) as { id: string; name: string; company_id: string | null }[]).map((d) => ({ id: d.id, nombre: d.name, empresaId: d.company_id })),
    ajustes: aj ? { tasaUsd: Number(aj.tasa_usd), ajustePct: Number(aj.ajuste_pct) } : AJUSTES_DEFECTO,
    hoy: hoyRD(),
  };
}

export interface ServicioInput {
  id?: string;
  nombre: string;
  tipo: TipoServicio;
  proveedor: string;
  empresaId: string;
  departamentoId: string;
  responsableId: string;
  costo: number;
  moneda: Moneda;
  frecuencia: Frecuencia;
  /** YYYY-MM-DD or "" */
  renovacion: string;
  renovacionAutomatica: boolean;
  referencia: string;
  notas: string;
  activo: boolean;
}

const texto = (s: string) => s.trim() || null;

export async function guardarServicio(input: ServicioInput): Promise<Resultado & { id?: string }> {
  const permisos = await sesion();
  if (!permisos.editar) return { error: SIN_PERMISO };

  const nombre = input.nombre.trim();
  if (!nombre) return { error: "Escribe el nombre del servicio." };
  if (!(input.tipo in TIPOS_SERVICIO)) return { error: "Tipo de servicio no válido." };
  if (input.moneda !== "DOP" && input.moneda !== "USD") return { error: "Moneda no válida." };
  if (!["mensual", "anual", "unico"].includes(input.frecuencia)) return { error: "Frecuencia no válida." };
  const costo = Number(input.costo);
  if (!Number.isFinite(costo) || costo < 0) return { error: "El costo debe ser un número mayor o igual a 0." };
  const renovacion = input.renovacion.trim();
  if (renovacion && !/^\d{4}-\d{2}-\d{2}$/.test(renovacion)) return { error: "La fecha de renovación no es válida." };

  const admin = createAdminClient();
  // The person in charge has to be someone still working here; the old one
  // is kept on edit so deactivating them doesn't block editing the service.
  if (input.responsableId) {
    const { data: c } = await admin.from("contacts").select("id, status").eq("id", input.responsableId).maybeSingle();
    if (!c) return { error: "El responsable no existe en la Agenda." };
    if (c.status !== "active") {
      const previo = input.id
        ? (await admin.from("inv_servicios").select("responsable_contacto_id").eq("id", input.id).maybeSingle()).data?.responsable_contacto_id
        : null;
      if (previo !== input.responsableId) return { error: "El responsable debe ser una persona activa." };
    }
  }

  const fila = {
    nombre,
    tipo: input.tipo,
    proveedor: texto(input.proveedor),
    company_id: input.empresaId || null,
    department_id: input.departamentoId || null,
    responsable_contacto_id: input.responsableId || null,
    costo: Math.round(costo * 100) / 100,
    moneda: input.moneda,
    frecuencia: input.frecuencia,
    renovacion: renovacion || null,
    renovacion_automatica: Boolean(input.renovacionAutomatica),
    referencia: texto(input.referencia),
    notas: texto(input.notas),
    activo: Boolean(input.activo),
    updated_at: new Date().toISOString(),
  };

  const { data, error } = input.id
    ? await admin.from("inv_servicios").update(fila).eq("id", input.id).select("id").maybeSingle()
    : await admin.from("inv_servicios").insert(fila).select("id").single();
  if (error) return { error: "No se pudo guardar el servicio. Intenta de nuevo." };
  if (!data) return { error: "El servicio ya no existe." };
  revalidatePath("/inventario-ti");
  return { id: data.id as string };
}

export async function borrarServicio(id: string): Promise<Resultado> {
  const permisos = await sesion();
  if (!permisos.administrar) return { error: "Solo quien administra el Inventario de TI puede borrar servicios. Puedes marcarlo como inactivo." };
  const admin = createAdminClient();
  const { error } = await admin.from("inv_servicios").delete().eq("id", id);
  if (error) return { error: "No se pudo borrar el servicio." };
  revalidatePath("/inventario-ti");
  return {};
}
