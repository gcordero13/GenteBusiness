"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Frecuencia, Moneda } from "@/lib/inventario/costos";
import type { LineaPresupuesto } from "@/lib/inventario/presupuesto";
import { AJUSTES_DEFECTO, type AjustesCostos } from "@/lib/inventario/servicios";
import type { PermisosInventario } from "@/lib/inventario/tipos";

// The budget's raw material (user, 2026-12-01): lines with their plan price,
// licenses with the seats in use and services, read with the service role
// after checking "Ver". People and equipment aren't read again here: the tab
// already has them from the inventory page, and the budget is computed in
// the browser so the rate and adjustment can be tried out live.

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

export interface DatosPresupuesto {
  permisos: PermisosInventario;
  ajustes: AjustesCostos;
  /** The current year in Dominican time; the budget is for the next one. */
  anio: number;
  lineas: LineaCruda[];
  licencias: LicenciaCruda[];
  servicios: ServicioCrudo[];
}

async function sesion(): Promise<PermisosInventario> {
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
  const permisos = await sesion();
  if (!permisos.ver) return null;
  const admin = createAdminClient();
  // Until the costs migration runs these tables don't exist: each read then
  // fails and counts as empty, so the tab still shows the replacement part.
  const [{ data: lin }, { data: planes }, { data: lic }, { data: asig }, { data: ser }, { data: deps }, { data: aj }] = await Promise.all([
    todas((d, h) => admin.from("inv_lineas").select("estado, plan_id, contacto_id, puesto, company_id").order("id").range(d, h)),
    admin.from("inv_planes_linea").select("id, precio, moneda"),
    admin.from("inv_licencias").select("id, costo, costo_base, puestos, moneda, frecuencia, activa, company_id"),
    todas((d, h) =>
      admin.from("inv_licencia_asignaciones").select("licencia_id, contacto_id, activo_id").in("estado", ["activa", "por_liberar"]).order("id").range(d, h),
    ),
    admin.from("inv_servicios").select("costo, moneda, frecuencia, activo, department_id, company_id"),
    admin.from("departments").select("id, name"),
    admin.from("inv_costos_ajustes").select("tasa_usd, ajuste_pct").eq("id", true).maybeSingle(),
  ]);

  const plan = new Map(((planes ?? []) as { id: string; precio: number | string; moneda: Moneda }[]).map((p) => [p.id, p]));
  const departamento = new Map(((deps ?? []) as { id: string; name: string }[]).map((d) => [d.id, d.name]));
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

  return {
    permisos,
    ajustes: aj ? { tasaUsd: Number(aj.tasa_usd), ajustePct: Number(aj.ajuste_pct) } : AJUSTES_DEFECTO,
    anio: Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo", year: "numeric" }).format(new Date())),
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
  };
}
