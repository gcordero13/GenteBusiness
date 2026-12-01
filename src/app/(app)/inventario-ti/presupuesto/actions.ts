"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Frecuencia, Moneda } from "@/lib/inventario/costos";
import type { LineaPresupuesto } from "@/lib/inventario/presupuesto";
import { AJUSTES_DEFECTO, type AjustesCostos } from "@/lib/inventario/servicios";
import type { PermisosInventario } from "@/lib/inventario/tipos";

// The budget's raw material (user, 2026-12-01): lines with their plan price,
// licenses with the seats in use and services (OPEX), plus next year's CAPEX
// rows (TI's adjustments to replacements and the planned purchases), read
// with the service role after checking "Ver". People and equipment aren't
// read again here: the tab already has them from the inventory page, and the
// budget is computed in the browser so the rate and adjustment can be tried
// out live. CAPEX writes need "Editar" and also go through the service role.

interface Resultado {
  error?: string;
}

const SIN_PERMISO = "No tienes permiso para editar el presupuesto del Inventario de TI.";

export interface LineaCruda {
  estado: LineaPresupuesto["estado"];
  precio: number | null;
  moneda: Moneda;
  contactoId: string | null;
  puesto: string | null;
  empresaId: string | null;
}

export interface LicenciaCruda {
  costo: number;
  costoBase: "por_puesto" | "total";
  puestos: number | null;
  moneda: Moneda;
  frecuencia: Frecuencia;
  activa: boolean;
  empresaId: string | null;
  /** Seats in use: activa and por_liberar (still paid until released). */
  asignaciones: { contactoId: string | null; activoId: string | null }[];
}

export interface ServicioCrudo {
  costo: number;
  moneda: Moneda;
  frecuencia: Frecuencia;
  activo: boolean;
  departamento: string | null;
  empresaId: string | null;
}

/** TI's adjustment of one replacement (origen reposicion). */
export interface AjusteReposicionCrudo {
  activoId: string;
  incluir: boolean;
  costoUnitario: number | null;
  moneda: Moneda;
  notas: string | null;
}

/** A planned purchase (origen planificada), with ids so the dialog can edit it. */
export interface CompraCruda {
  id: string;
  descripcion: string;
  categoriaId: string | null;
  modeloId: string | null;
  cantidad: number;
  costoUnitario: number;
  moneda: Moneda;
  empresaId: string | null;
  departamentoId: string | null;
  mes: number | null;
  incluir: boolean;
  notas: string | null;
}

export interface DatosPresupuesto {
  permisos: PermisosInventario;
  ajustes: AjustesCostos;
  /** The current year in Dominican time; the budget is for the next one. */
  anio: number;
  lineas: LineaCruda[];
  licencias: LicenciaCruda[];
  servicios: ServicioCrudo[];
  /** False until the CAPEX migration runs: replacements are then computed only, read-only. */
  capexDisponible: boolean;
  ajustesReposicion: AjusteReposicionCrudo[];
  compras: CompraCruda[];
  /** For the "Agregar compra" dialog and to name the planned purchases. */
  departamentos: { id: string; nombre: string; empresaId: string | null }[];
  categorias: { id: string; nombre: string }[];
  modelos: { id: string; nombre: string; fabricante: string | null; categoriaId: string | null }[];
}

async function sesion(): Promise<{ permisos: PermisosInventario; userId: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" });
  const f = data?.[0];
  return {
    userId: user?.id ?? null,
    permisos: {
      ver: Boolean(f?.can_view),
      crear: Boolean(f?.can_add),
      editar: Boolean(f?.can_edit),
      borrar: Boolean(f?.can_delete),
      administrar: Boolean(f?.can_manage),
      autorizar: Boolean(f?.can_authorize),
    },
  };
}

const anioRD = () => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo", year: "numeric" }).format(new Date()));

/** PostgREST returns at most 1000 rows per request; a big Office 365 tenant has more seats than that. */
async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<{ data: T[] }> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await pagina(desde, desde + 999);
    if (error || !Array.isArray(data)) return { data: filas };
    filas.push(...(data as T[]));
    if (data.length < 1000) return { data: filas };
  }
}

export async function cargarPresupuesto(): Promise<DatosPresupuesto | null> {
  const { permisos } = await sesion();
  if (!permisos.ver) return null;
  const admin = createAdminClient();
  const anio = anioRD();
  // Until the costs migration runs these tables don't exist: each read then
  // fails and counts as empty, so the tab still shows the replacement part.
  // Likewise inv_capex_items before its migration: the error marks the CAPEX
  // as computed-only instead of breaking the tab.
  const [{ data: lin }, { data: planes }, { data: lic }, { data: asig }, { data: ser }, { data: deps }, { data: aj }, capex, { data: cats }, { data: mods }] =
    await Promise.all([
    todas((d, h) => admin.from("inv_lineas").select("estado, plan_id, contacto_id, puesto, company_id").order("id").range(d, h)),
    admin.from("inv_planes_linea").select("id, precio, moneda"),
    admin.from("inv_licencias").select("id, costo, costo_base, puestos, moneda, frecuencia, activa, company_id"),
    todas((d, h) =>
      admin.from("inv_licencia_asignaciones").select("licencia_id, contacto_id, activo_id").in("estado", ["activa", "por_liberar"]).order("id").range(d, h),
    ),
    admin.from("inv_servicios").select("costo, moneda, frecuencia, activo, department_id, company_id"),
    admin.from("departments").select("id, name, company_id").order("name"),
    admin.from("inv_costos_ajustes").select("tasa_usd, ajuste_pct").eq("id", true).maybeSingle(),
    admin
      .from("inv_capex_items")
      .select("id, origen, activo_id, descripcion, categoria_id, modelo_id, cantidad, costo_unitario, moneda, company_id, department_id, mes, incluir, notas")
      .eq("anio", anio + 1)
      .order("created_at"),
    admin.from("inv_categorias").select("id, nombre").order("orden").order("nombre"),
    admin.from("inv_modelos").select("id, nombre, fabricante, categoria_id").order("nombre"),
  ]);

  const plan = new Map(((planes ?? []) as { id: string; precio: number | string; moneda: Moneda }[]).map((p) => [p.id, p]));
  const listaDeps = (deps ?? []) as { id: string; name: string; company_id: string | null }[];
  const departamento = new Map(listaDeps.map((d) => [d.id, d.name]));
  const asignaciones = new Map<string, LicenciaCruda["asignaciones"]>();
  for (const a of (asig ?? []) as { licencia_id: string; contacto_id: string | null; activo_id: string | null }[]) {
    const lista = asignaciones.get(a.licencia_id) ?? [];
    lista.push({ contactoId: a.contacto_id, activoId: a.activo_id });
    asignaciones.set(a.licencia_id, lista);
  }

  type LineaRow = { estado: LineaCruda["estado"]; plan_id: string | null; contacto_id: string | null; puesto: string | null; company_id: string | null };
  type LicRow = {
    id: string;
    costo: number | string;
    costo_base: "por_puesto" | "total";
    puestos: number | null;
    moneda: Moneda;
    frecuencia: Frecuencia;
    activa: boolean;
    company_id: string | null;
  };
  type SerRow = { costo: number | string; moneda: Moneda; frecuencia: Frecuencia; activo: boolean; department_id: string | null; company_id: string | null };
  type CapexRow = {
    id: string;
    origen: "reposicion" | "planificada";
    activo_id: string | null;
    descripcion: string | null;
    categoria_id: string | null;
    modelo_id: string | null;
    cantidad: number;
    costo_unitario: number | string | null;
    moneda: Moneda;
    company_id: string | null;
    department_id: string | null;
    mes: number | null;
    incluir: boolean;
    notas: string | null;
  };
  const filasCapex = (capex.data ?? []) as CapexRow[];

  return {
    permisos,
    ajustes: aj ? { tasaUsd: Number(aj.tasa_usd), ajustePct: Number(aj.ajuste_pct) } : AJUSTES_DEFECTO,
    anio,
    lineas: ((lin ?? []) as LineaRow[]).map((l) => {
      const p = l.plan_id ? plan.get(l.plan_id) : undefined;
      return {
        estado: l.estado,
        precio: p ? Number(p.precio) : null,
        moneda: p?.moneda ?? "DOP",
        contactoId: l.contacto_id,
        puesto: l.puesto,
        empresaId: l.company_id,
      };
    }),
    licencias: ((lic ?? []) as LicRow[]).map((l) => ({
      costo: Number(l.costo),
      costoBase: l.costo_base,
      puestos: l.puestos,
      moneda: l.moneda,
      frecuencia: l.frecuencia,
      activa: l.activa,
      empresaId: l.company_id,
      asignaciones: asignaciones.get(l.id) ?? [],
    })),
    servicios: ((ser ?? []) as SerRow[]).map((s) => ({
      costo: Number(s.costo),
      moneda: s.moneda,
      frecuencia: s.frecuencia,
      activo: s.activo,
      departamento: s.department_id ? (departamento.get(s.department_id) ?? null) : null,
      empresaId: s.company_id,
    })),
    capexDisponible: !capex.error,
    ajustesReposicion: filasCapex
      .filter((c) => c.origen === "reposicion" && c.activo_id)
      .map((c) => ({
        activoId: c.activo_id as string,
        incluir: c.incluir,
        costoUnitario: c.costo_unitario === null ? null : Number(c.costo_unitario),
        moneda: c.moneda,
        notas: c.notas,
      })),
    compras: filasCapex
      .filter((c) => c.origen === "planificada")
      .map((c) => ({
        id: c.id,
        descripcion: c.descripcion ?? "",
        categoriaId: c.categoria_id,
        modeloId: c.modelo_id,
        cantidad: c.cantidad,
        costoUnitario: Number(c.costo_unitario ?? 0),
        moneda: c.moneda,
        empresaId: c.company_id,
        departamentoId: c.department_id,
        mes: c.mes,
        incluir: c.incluir,
        notas: c.notas,
      })),
    departamentos: listaDeps.map((d) => ({ id: d.id, nombre: d.name, empresaId: d.company_id })),
    categorias: (cats ?? []) as { id: string; nombre: string }[],
    modelos: ((mods ?? []) as { id: string; nombre: string; fabricante: string | null; categoria_id: string | null }[]).map((m) => ({
      id: m.id,
      nombre: m.nombre,
      fabricante: m.fabricante,
      categoriaId: m.categoria_id,
    })),
  };
}

// ── CAPEX writes ──────────────────────────────────────────────────────────

const texto = (s: string | null | undefined) => (s ?? "").trim() || null;

/** Only this year's or next year's budget is edited from the tab; anything else is a stale or forged request. */
function anioValido(anio: number): boolean {
  const hoy = anioRD();
  return Number.isInteger(anio) && anio >= hoy && anio <= hoy + 1;
}

export interface CompraInput {
  id?: string;
  anio: number;
  origen: "planificada";
  descripcion: string;
  categoriaId: string | null;
  modeloId: string | null;
  cantidad: number;
  costoUnitario: number;
  moneda: Moneda;
  companyId: string | null;
  departmentId: string | null;
  mes: number | null;
  notas: string | null;
}

/** Creates or edits a planned purchase. */
export async function guardarCapexItem(input: CompraInput): Promise<Resultado & { id?: string }> {
  const { permisos, userId } = await sesion();
  if (!permisos.editar) return { error: SIN_PERMISO };
  if (input.origen !== "planificada") return { error: "Solo se pueden agregar compras planificadas." };
  if (!anioValido(input.anio)) return { error: "El año del presupuesto no es válido." };
  const cantidad = Number(input.cantidad);
  if (!Number.isInteger(cantidad) || cantidad < 1) return { error: "La cantidad debe ser un número entero mayor que 0." };
  const costo = Number(input.costoUnitario);
  if (!Number.isFinite(costo) || costo < 0) return { error: "El costo unitario debe ser un número mayor o igual a 0." };
  if (input.moneda !== "DOP" && input.moneda !== "USD") return { error: "Moneda no válida." };
  const mes = input.mes === null || input.mes === undefined ? null : Number(input.mes);
  if (mes !== null && (!Number.isInteger(mes) || mes < 1 || mes > 12)) return { error: "El mes no es válido." };

  const admin = createAdminClient();
  let descripcion = texto(input.descripcion);
  let categoriaId = input.categoriaId || null;
  if (input.modeloId) {
    const { data: modelo } = await admin.from("inv_modelos").select("nombre, fabricante, categoria_id").eq("id", input.modeloId).maybeSingle();
    if (!modelo) return { error: "El modelo ya no existe en el catálogo." };
    // Picking a model is enough: it names the purchase and brings its category.
    descripcion ??= [modelo.fabricante, modelo.nombre].filter(Boolean).join(" ");
    categoriaId ??= (modelo.categoria_id as string | null) ?? null;
  }
  if (!descripcion) return { error: "Escribe qué se va a comprar o elige un modelo." };

  const fila = {
    anio: input.anio,
    origen: "planificada" as const,
    activo_id: null,
    descripcion,
    categoria_id: categoriaId,
    modelo_id: input.modeloId || null,
    cantidad,
    costo_unitario: Math.round(costo * 100) / 100,
    moneda: input.moneda,
    company_id: input.companyId || null,
    department_id: input.departmentId || null,
    mes,
    notas: texto(input.notas),
    updated_at: new Date().toISOString(),
  };

  const { data, error } = input.id
    ? await admin.from("inv_capex_items").update(fila).eq("id", input.id).eq("origen", "planificada").select("id").maybeSingle()
    : await admin
        .from("inv_capex_items")
        .insert({ ...fila, created_by: userId })
        .select("id")
        .single();
  if (error) return { error: "No se pudo guardar la compra. Intenta de nuevo." };
  if (!data) return { error: "La compra ya no existe." };
  revalidatePath("/inventario-ti");
  return { id: data.id as string };
}

/** Deletes a planned purchase; a replacement is excluded with ajustarReposicion instead. */
export async function borrarCapexItem(id: string): Promise<Resultado> {
  const { permisos } = await sesion();
  if (!permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { error } = await admin.from("inv_capex_items").delete().eq("id", id).eq("origen", "planificada");
  if (error) return { error: "No se pudo borrar la compra." };
  revalidatePath("/inventario-ti");
  return {};
}

export interface AjusteReposicionInput {
  anio: number;
  activoId: string;
  incluir: boolean;
  /** RD$; null = the computed cost. */
  costoUnitario: number | null;
  notas: string | null;
}

/** TI's estimated cost or exclusion of one replacement in a year's budget (one row per asset and year). */
export async function ajustarReposicion(input: AjusteReposicionInput): Promise<Resultado> {
  const { permisos, userId } = await sesion();
  if (!permisos.editar) return { error: SIN_PERMISO };
  if (!anioValido(input.anio)) return { error: "El año del presupuesto no es válido." };
  const costo = input.costoUnitario === null || input.costoUnitario === undefined ? null : Number(input.costoUnitario);
  if (costo !== null && (!Number.isFinite(costo) || costo < 0)) return { error: "El costo estimado debe ser un número mayor o igual a 0." };

  const admin = createAdminClient();
  const { data: activo } = await admin.from("inv_activos").select("id").eq("id", input.activoId).maybeSingle();
  if (!activo) return { error: "El equipo ya no existe." };

  const notas = texto(input.notas);
  // Back to the computed default: drop the row instead of keeping an adjustment that adjusts nothing.
  const { error } =
    input.incluir && costo === null && !notas
      ? await admin.from("inv_capex_items").delete().eq("anio", input.anio).eq("activo_id", input.activoId)
      : await admin.from("inv_capex_items").upsert(
          {
            anio: input.anio,
            origen: "reposicion",
            activo_id: input.activoId,
            incluir: Boolean(input.incluir),
            costo_unitario: costo === null ? null : Math.round(costo * 100) / 100,
            moneda: "DOP",
            notas,
            created_by: userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "anio,activo_id" },
        );
  if (error) return { error: "No se pudo guardar el ajuste de la reposición." };
  revalidatePath("/inventario-ti");
  return {};
}
