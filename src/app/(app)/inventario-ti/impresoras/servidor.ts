import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { DatosImpresoras, PermisosImpresoras, Proveedor, Zona } from "@/lib/inventario/impresoras";
import { fechasSinMonitoreo, leerCambios, leerCotizaciones, leerImpresoras, leerStockToner, nombreContacto, type Admin } from "@/lib/inventario/impresorasServidor";

// Server-side pieces of the Impresoras tab's actions (Inventario de TI,
// 2026-12-02). Reading needs "Ver" on inventario_ti; every write "Editar".

export const SIN_PERMISO = "No tienes permiso para hacer esto en el Inventario de TI.";
export const CATEGORIA_IMPRESORAS = "Impresoras";

export async function sesionImpresoras() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, permisos: { ver: false, editar: false } as PermisosImpresoras };
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" });
  const f = data?.[0];
  const permisos: PermisosImpresoras = { ver: Boolean(f?.can_view), editar: Boolean(f?.can_edit) };
  return { user, permisos };
}

/** PostgREST returns at most 1000 rows per request: page with .range(). */
async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await pagina(desde, desde + 999);
    if (error) throw error;
    filas.push(...(data ?? []));
    if (!data || data.length < 1000) return filas;
  }
}

/** The name that signs a quote: the person's Agenda contact, else their user name, else the email. */
export async function solicitanteDe(admin: Admin, user: { id: string; email?: string | null }): Promise<{ nombre: string; email: string | null }> {
  const { data: u } = await admin.from("app_users").select("full_name, email").eq("id", user.id).maybeSingle();
  const email = (u as { email?: string | null } | null)?.email || user.email || null;
  if (email) {
    const { data } = await admin.from("contacts").select("first_name, last_name").ilike("email", email).limit(1);
    const c = (data as { first_name: string | null; last_name: string | null }[] | null)?.[0];
    if (c && nombreContacto(c)) return { nombre: nombreContacto(c), email };
  }
  return { nombre: (u as { full_name?: string | null } | null)?.full_name || email || "Departamento de Tecnología", email };
}

export interface ProveedorRow {
  id: string;
  nombre: string;
  contacto: string | null;
  whatsapp: string | null;
  correo: string | null;
  notas: string | null;
  activo: boolean;
}

export const PROVEEDOR_SELECT = "id, nombre, contacto, whatsapp, correo, notas, activo";

export const aProveedor = (r: ProveedorRow): Proveedor => ({
  id: r.id,
  nombre: r.nombre,
  contacto: r.contacto,
  whatsapp: r.whatsapp,
  correo: r.correo,
  notas: r.notas,
  activo: r.activo,
});

/** The "Impresoras" category of the inventory (seeded by the first inventory migration). */
export async function categoriaImpresoras(admin: Admin): Promise<string | null> {
  const { data } = await admin.from("inv_categorias").select("id, nombre").eq("nombre", CATEGORIA_IMPRESORAS).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

/** Everything the Impresoras tab shows. */
export async function cargarDatos(admin: Admin, permisos: PermisosImpresoras, user: { id: string; email?: string | null }): Promise<DatosImpresoras> {
  const [impresoras, cotizaciones, proveedores, ubicaciones, contactos, departamentos, categoriaId, solicitante, stock, cambios] = await Promise.all([
    leerImpresoras(admin),
    leerCotizaciones(admin),
    admin.from("inv_proveedores").select(PROVEEDOR_SELECT).order("nombre"),
    // "*": descripcion only exists after migration 20261203110000.
    admin.from("inv_ubicaciones").select("*").order("nombre"),
    todas<{ id: string; first_name: string | null; last_name: string | null; department_id: string | null }>((d, h) =>
      admin.from("contacts").select("id, first_name, last_name, department_id").eq("status", "active").order("first_name").range(d, h) as unknown as PromiseLike<{
        data: { id: string; first_name: string | null; last_name: string | null; department_id: string | null }[] | null;
        error: unknown;
      }>,
    ),
    admin.from("departments").select("id, name"),
    categoriaImpresoras(admin),
    solicitanteDe(admin, user),
    leerStockToner(admin),
    leerCambios(admin),
  ]);

  const monitoreadas = new Set(impresoras.filter((i) => i.activa).map((i) => i.activoId));
  const [{ data: activos }, sinMonitoreo] = await Promise.all([
    categoriaId ? admin.from("inv_activos").select("id, etiqueta, nombre, modelo, estado").eq("categoria_id", categoriaId).order("nombre") : Promise.resolve({ data: [] }),
    // "No monitoreadas": since when (the "Dejar de monitorear" event).
    fechasSinMonitoreo(
      admin,
      impresoras.filter((i) => !i.activa).map((i) => i.activoId),
    ),
  ]);
  const depto = new Map(((departamentos.data ?? []) as { id: string; name: string }[]).map((d) => [d.id, d.name]));

  return {
    permisos,
    impresoras: impresoras.map((i) => (i.activa ? i : { ...i, desactivadaAt: sinMonitoreo.get(i.activoId) ?? null })),
    proveedores: ((proveedores.data ?? []) as ProveedorRow[]).map(aProveedor),
    cotizaciones,
    ubicaciones: ((ubicaciones.data ?? []) as { id: string; nombre: string; descripcion?: string | null }[]).map((u): Zona => ({ id: u.id, nombre: u.nombre, descripcion: u.descripcion ?? null })),
    stock,
    cambios,
    contactos: contactos.map((c) => ({ id: c.id, nombre: nombreContacto(c), departamento: c.department_id ? (depto.get(c.department_id) ?? null) : null })),
    activosSinMonitorear: ((activos ?? []) as { id: string; etiqueta: string; nombre: string; modelo: string | null; estado: string }[])
      .filter((a) => !monitoreadas.has(a.id) && a.estado !== "vendido" && a.estado !== "archivado")
      .map((a) => ({ id: a.id, etiqueta: a.etiqueta, nombre: a.nombre, modelo: a.modelo })),
    solicitante,
  };
}
