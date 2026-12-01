"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Frecuencia, Moneda } from "@/lib/inventario/costos";
import type { PermisosInventario } from "@/lib/inventario/tipos";
import type {
  AsignacionLicencia,
  CostoBase,
  DatosLicencias,
  EstadoAsignacion,
  FamiliaLicencia,
  Licencia,
  TipoLicencia,
} from "./modelo";

// Licenses and their seats (user, 2026-12-01). Reading needs "Ver"; every
// write needs "Editar" (borrar a product needs "Borrar") and goes through the
// service role after checking the module's flags here, like the rest of the
// inventory.

type Admin = ReturnType<typeof createAdminClient>;
interface Resultado {
  error?: string;
}

async function permisos(): Promise<PermisosInventario> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" });
  const f = data?.[0];
  return {
    ver: Boolean(f?.can_view),
    crear: Boolean(f?.can_add),
    editar: Boolean(f?.can_edit),
    borrar: Boolean(f?.can_delete),
    administrar: Boolean(f?.can_manage),
    autorizar: Boolean(f?.can_authorize),
  };
}

function revalidar() {
  revalidatePath("/inventario-ti");
}

const TASA_POR_DEFECTO = 63.5;

interface LicenciaRow {
  id: string;
  nombre: string;
  fabricante: string | null;
  familia: FamiliaLicencia;
  tipo: TipoLicencia;
  puestos: number | null;
  costo: number | string;
  costo_base: CostoBase;
  moneda: Moneda;
  frecuencia: Frecuencia;
  renovacion: string | null;
  proveedor: string | null;
  company_id: string | null;
  notas: string | null;
  activa: boolean;
  companies: { name: string } | null;
}

interface AsignacionRow {
  id: string;
  licencia_id: string;
  contacto_id: string | null;
  activo_id: string | null;
  cuenta: string | null;
  estado: EstadoAsignacion;
  asignada_at: string;
  liberada_at: string | null;
}

interface ContactoRow {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  status: string;
  departments: { name: string } | null;
}

const LICENCIA_SELECT =
  "id, nombre, fabricante, familia, tipo, puestos, costo, costo_base, moneda, frecuencia, renovacion, proveedor, company_id, notas, activa, companies(name)";
const ASIGNACION_SELECT = "id, licencia_id, contacto_id, activo_id, cuenta, estado, asignada_at, liberada_at";

const nombreDe = (c: ContactoRow) => `${c.first_name} ${c.last_name}`.replace(/\s+/g, " ").trim();

async function aAsignaciones(admin: Admin, filas: AsignacionRow[]): Promise<AsignacionLicencia[]> {
  const contactoIds = [...new Set(filas.map((f) => f.contacto_id).filter((x): x is string => !!x))];
  const activoIds = [...new Set(filas.map((f) => f.activo_id).filter((x): x is string => !!x))];
  const [{ data: cs }, { data: as }] = await Promise.all([
    contactoIds.length
      ? admin.from("contacts").select("id, first_name, last_name, email, status, departments(name)").in("id", contactoIds)
      : Promise.resolve({ data: [] }),
    activoIds.length ? admin.from("inv_activos").select("id, etiqueta, nombre").in("id", activoIds) : Promise.resolve({ data: [] }),
  ]);
  const contacto = new Map(((cs ?? []) as unknown as ContactoRow[]).map((c) => [c.id, c]));
  const activo = new Map(((as ?? []) as { id: string; etiqueta: string; nombre: string }[]).map((a) => [a.id, `${a.etiqueta} · ${a.nombre}`]));
  return filas.map((f) => {
    const c = f.contacto_id ? contacto.get(f.contacto_id) : undefined;
    const personaActiva = c ? c.status === "active" : null;
    return {
      id: f.id,
      licenciaId: f.licencia_id,
      contactoId: f.contacto_id,
      persona: c ? nombreDe(c) : null,
      departamento: c?.departments?.name ?? null,
      email: c?.email ?? null,
      personaActiva,
      activoId: f.activo_id,
      activo: f.activo_id ? (activo.get(f.activo_id) ?? null) : null,
      cuenta: f.cuenta,
      // The trigger only marks seats when someone is deactivated from now on;
      // people who left before it existed still hold "activa" seats, so they
      // are shown (and counted) as por liberar too.
      estado: f.estado === "activa" && personaActiva === false ? "por_liberar" : f.estado,
      asignadaAt: f.asignada_at,
      liberadaAt: f.liberada_at,
    };
  });
}

/** Everything the Licencias tab shows; null without "Ver". */
export async function cargarLicencias(): Promise<DatosLicencias | null> {
  const p = await permisos();
  if (!p.ver) return null;
  const admin = createAdminClient();
  const [{ data: ls, error }, { data: asg }, { data: ajuste }] = await Promise.all([
    admin.from("inv_licencias").select(LICENCIA_SELECT).order("nombre"),
    admin.from("inv_licencia_asignaciones").select(ASIGNACION_SELECT).order("asignada_at", { ascending: false }),
    admin.from("inv_costos_ajustes").select("tasa_usd").maybeSingle(),
  ]);
  if (error) throw new Error("No se pudieron cargar las licencias.");
  const asignaciones = await aAsignaciones(admin, (asg ?? []) as AsignacionRow[]);
  const licencias: Licencia[] = ((ls ?? []) as unknown as LicenciaRow[]).map((l) => {
    const propias = asignaciones.filter((a) => a.licenciaId === l.id);
    return {
      id: l.id,
      nombre: l.nombre,
      fabricante: l.fabricante,
      familia: l.familia,
      tipo: l.tipo,
      puestos: l.puestos,
      costo: Number(l.costo),
      costoBase: l.costo_base,
      moneda: l.moneda,
      frecuencia: l.frecuencia,
      renovacion: l.renovacion,
      proveedor: l.proveedor,
      companyId: l.company_id,
      empresa: l.companies?.name ?? null,
      notas: l.notas,
      activa: l.activa,
      asignadas: {
        activa: propias.filter((a) => a.estado === "activa").length,
        porLiberar: propias.filter((a) => a.estado === "por_liberar").length,
        liberada: propias.filter((a) => a.estado === "liberada").length,
      },
    };
  });
  return { licencias, asignaciones, tasaUsd: ajuste?.tasa_usd ? Number(ajuste.tasa_usd) : TASA_POR_DEFECTO };
}

export interface LicenciaInput {
  id?: string;
  nombre: string;
  fabricante: string | null;
  familia: FamiliaLicencia;
  tipo: TipoLicencia;
  puestos: number | null;
  costo: number;
  costoBase: CostoBase;
  moneda: Moneda;
  frecuencia: Frecuencia;
  renovacion: string | null;
  proveedor: string | null;
  companyId: string | null;
  notas: string | null;
  activa: boolean;
}

const texto = (s: string | null | undefined) => (s ?? "").trim() || null;

/** Seats still taken (a person who left keeps theirs until it's released). */
async function puestosOcupados(admin: Admin, licenciaId: string, excepto?: string): Promise<number> {
  let q = admin.from("inv_licencia_asignaciones").select("id", { count: "exact", head: true }).eq("licencia_id", licenciaId).in("estado", ["activa", "por_liberar"]);
  if (excepto) q = q.neq("id", excepto);
  const { count } = await q;
  return count ?? 0;
}

export async function guardarLicencia(input: LicenciaInput): Promise<Resultado & { id?: string }> {
  const p = await permisos();
  if (!p.editar) return { error: "No tienes permiso para editar licencias." };
  const nombre = (input.nombre ?? "").trim();
  if (!nombre) return { error: "Escribe el nombre de la licencia." };
  if (nombre.length > 120) return { error: "El nombre es demasiado largo." };
  if (!["office365", "otra"].includes(input.familia)) return { error: "Familia no válida." };
  if (!["por_usuario", "por_equipo", "global"].includes(input.tipo)) return { error: "Tipo no válido." };
  if (!["por_puesto", "total"].includes(input.costoBase)) return { error: "Elige si el costo es por puesto o total." };
  if (!["DOP", "USD"].includes(input.moneda)) return { error: "Moneda no válida." };
  if (!["mensual", "anual", "unico"].includes(input.frecuencia)) return { error: "Frecuencia no válida." };
  if (!Number.isFinite(input.costo) || input.costo < 0) return { error: "El costo debe ser un número mayor o igual a 0." };
  if (input.puestos !== null && (!Number.isInteger(input.puestos) || input.puestos < 0)) return { error: "Los puestos deben ser un número entero." };
  if (input.renovacion && !/^\d{4}-\d{2}-\d{2}$/.test(input.renovacion)) return { error: "La fecha de renovación no es válida." };

  const admin = createAdminClient();
  if (input.id && input.puestos !== null) {
    const ocupados = await puestosOcupados(admin, input.id);
    if (input.puestos < ocupados) return { error: `Hay ${ocupados} puestos en uso; libera algunos antes de bajar a ${input.puestos}.` };
  }
  const fila = {
    nombre,
    fabricante: texto(input.fabricante),
    familia: input.familia,
    tipo: input.tipo,
    puestos: input.puestos,
    costo: Math.round(input.costo * 100) / 100,
    costo_base: input.costoBase,
    moneda: input.moneda,
    frecuencia: input.frecuencia,
    renovacion: input.renovacion || null,
    proveedor: texto(input.proveedor),
    company_id: input.companyId || null,
    notas: texto(input.notas),
    activa: input.activa,
    updated_at: new Date().toISOString(),
  };
  const r = input.id
    ? await admin.from("inv_licencias").update(fila).eq("id", input.id).select("id").maybeSingle()
    : await admin.from("inv_licencias").insert(fila).select("id").single();
  if (r.error || !r.data) return { error: "No se pudo guardar la licencia." };
  revalidar();
  return { id: r.data.id };
}

export async function borrarLicencia(id: string): Promise<Resultado> {
  const p = await permisos();
  if (!p.borrar) return { error: "No tienes permiso para borrar licencias." };
  const admin = createAdminClient();
  const { count } = await admin.from("inv_licencia_asignaciones").select("id", { count: "exact", head: true }).eq("licencia_id", id);
  // Its assignments are the history of who had the product; deleting would
  // cascade them away, so a product that was ever used is retired instead.
  if (count) return { error: "Esta licencia tiene asignaciones. Márcala como inactiva en lugar de borrarla." };
  const { error } = await admin.from("inv_licencias").delete().eq("id", id);
  if (error) return { error: "No se pudo borrar la licencia." };
  revalidar();
  return {};
}

export async function asignarLicencia(
  licenciaId: string,
  destino: { contactoId?: string | null; activoId?: string | null; cuenta?: string | null },
): Promise<Resultado & { id?: string }> {
  const p = await permisos();
  if (!p.editar) return { error: "No tienes permiso para asignar licencias." };
  const contactoId = destino.contactoId || null;
  const activoId = destino.activoId || null;
  if (!contactoId && !activoId) return { error: "Elige a la persona o el equipo." };

  const admin = createAdminClient();
  const { data: l } = await admin.from("inv_licencias").select("id, familia, puestos, activa").eq("id", licenciaId).maybeSingle();
  if (!l) return { error: "La licencia ya no existe." };
  if (!l.activa) return { error: "La licencia está inactiva." };

  let cuenta = texto(destino.cuenta);
  if (contactoId) {
    const { data: c } = await admin.from("contacts").select("id, email, status").eq("id", contactoId).maybeSingle();
    if (!c) return { error: "La persona ya no existe en la Agenda." };
    if (c.status !== "active") return { error: "La persona está inactiva en la Agenda." };
    const { count: repetida } = await admin
      .from("inv_licencia_asignaciones")
      .select("id", { count: "exact", head: true })
      .eq("licencia_id", licenciaId)
      .eq("contacto_id", contactoId)
      .in("estado", ["activa", "por_liberar"]);
    if (repetida) return { error: "Esta persona ya tiene esta licencia." };
    // The Microsoft 365 account is the person's mailbox, as in the Agenda.
    if (!cuenta && l.familia === "office365") cuenta = texto(c.email);
  }
  if (activoId) {
    const { data: a } = await admin.from("inv_activos").select("id").eq("id", activoId).maybeSingle();
    if (!a) return { error: "El equipo ya no existe." };
  }
  if (l.puestos !== null && (await puestosOcupados(admin, licenciaId)) >= l.puestos) return { error: "No quedan puestos disponibles." };

  const { data, error } = await admin
    .from("inv_licencia_asignaciones")
    .insert({ licencia_id: licenciaId, contacto_id: contactoId, activo_id: activoId, cuenta, estado: "activa" })
    .select("id")
    .single();
  if (error || !data) return { error: "No se pudo asignar la licencia." };
  revalidar();
  return { id: data.id };
}

export async function liberarAsignacion(id: string): Promise<Resultado> {
  const p = await permisos();
  if (!p.editar) return { error: "No tienes permiso para liberar licencias." };
  const admin = createAdminClient();
  const { error } = await admin
    .from("inv_licencia_asignaciones")
    .update({ estado: "liberada", liberada_at: new Date().toISOString() })
    .eq("id", id)
    .neq("estado", "liberada");
  if (error) return { error: "No se pudo liberar la licencia." };
  revalidar();
  return {};
}

export async function reactivarAsignacion(id: string): Promise<Resultado> {
  const p = await permisos();
  if (!p.editar) return { error: "No tienes permiso para reactivar licencias." };
  const admin = createAdminClient();
  const { data: a } = await admin.from("inv_licencia_asignaciones").select("id, licencia_id, contacto_id, estado").eq("id", id).maybeSingle();
  if (!a) return { error: "La asignación ya no existe." };
  if (a.contacto_id) {
    const { data: c } = await admin.from("contacts").select("status").eq("id", a.contacto_id).maybeSingle();
    if (c?.status !== "active") return { error: "La persona está inactiva en la Agenda." };
  }
  if (a.estado === "activa") return {};
  const { data: l } = await admin.from("inv_licencias").select("puestos, activa").eq("id", a.licencia_id).maybeSingle();
  if (!l?.activa) return { error: "La licencia está inactiva." };
  // A por_liberar seat is already counted as taken; a released one needs a free seat.
  if (a.estado === "liberada" && l.puestos !== null && (await puestosOcupados(admin, a.licencia_id, id)) >= l.puestos) {
    return { error: "No quedan puestos disponibles." };
  }
  const { error } = await admin.from("inv_licencia_asignaciones").update({ estado: "activa", liberada_at: null }).eq("id", id);
  if (error) return { error: "No se pudo reactivar la licencia." };
  revalidar();
  return {};
}

export async function editarCuenta(id: string, cuenta: string | null): Promise<Resultado> {
  const p = await permisos();
  if (!p.editar) return { error: "No tienes permiso para editar licencias." };
  const valor = texto(cuenta);
  if (valor && valor.length > 200) return { error: "La cuenta es demasiado larga." };
  const admin = createAdminClient();
  const { error } = await admin.from("inv_licencia_asignaciones").update({ cuenta: valor }).eq("id", id);
  if (error) return { error: "No se pudo guardar la cuenta." };
  revalidar();
  return {};
}

export interface LicenciaDePersona {
  id: string;
  licencia: string;
  cuenta: string | null;
  estado: EstadoAsignacion;
}

/** The person's seats, for the Personas drawer (released ones last). */
export async function licenciasDePersona(contactoId: string): Promise<LicenciaDePersona[]> {
  const p = await permisos();
  if (!p.ver) return [];
  const admin = createAdminClient();
  const [{ data }, { data: c }] = await Promise.all([
    admin.from("inv_licencia_asignaciones").select("id, cuenta, estado, inv_licencias(nombre)").eq("contacto_id", contactoId).order("asignada_at", { ascending: false }),
    admin.from("contacts").select("status").eq("id", contactoId).maybeSingle(),
  ]);
  const inactiva = c ? c.status !== "active" : false;
  const orden: Record<EstadoAsignacion, number> = { por_liberar: 0, activa: 1, liberada: 2 };
  return ((data ?? []) as unknown as { id: string; cuenta: string | null; estado: EstadoAsignacion; inv_licencias: { nombre: string } | null }[])
    .map((f) => ({
      id: f.id,
      licencia: f.inv_licencias?.nombre ?? "Licencia",
      cuenta: f.cuenta,
      // Same rule as the tab: a seat of someone who already left is to be released.
      estado: f.estado === "activa" && inactiva ? ("por_liberar" as const) : f.estado,
    }))
    .sort((a, b) => orden[a.estado] - orden[b.estado]);
}
