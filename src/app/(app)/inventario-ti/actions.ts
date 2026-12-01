"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/siteUrl";
import { sendActaParaFirmarEmail } from "@/lib/sendInventarioEmail";
import type {
  Activo,
  ActaDocumento,
  ActaResumen,
  Categoria,
  Contacto,
  Empresa,
  EstadoActa,
  EstadoActivo,
  Modelo,
  PermisosInventario,
  TipoActa,
  Ubicacion,
} from "@/lib/inventario/tipos";

// Server side of the IT inventory (Fase 1, user 2026-12-01). Reading needs
// "Ver" on inventario_ti; every write checks its flag here and goes through
// the service role (the inv_* tables have no write policies). People are
// Agenda contacts; the person in an act may read and sign their own act.

type Admin = ReturnType<typeof createAdminClient>;
interface Resultado {
  error?: string;
}

const SIN_PERMISO = "No tienes permiso para hacer esto en el Inventario de TI.";
const ESTADOS_VALIDOS: EstadoActivo[] = ["disponible", "asignado", "pendiente", "en_reparacion", "danado", "robado", "archivado"];

async function sesion() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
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
  return { user, permisos };
}

export async function permisosInventario(): Promise<PermisosInventario> {
  return (await sesion()).permisos;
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

interface ContactoRow {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  extension: string | null;
  position: string | null;
  status: string;
  deactivated_at: string | null;
  company_id: string | null;
  departments: { name: string } | null;
  companies: { name: string } | null;
}

function aContacto(c: ContactoRow): Contacto {
  return {
    id: c.id,
    nombre: `${c.first_name} ${c.last_name}`.replace(/\s+/g, " ").trim(),
    email: c.email,
    puesto: c.position,
    extension: c.extension,
    departamento: c.departments?.name ?? null,
    empresaId: c.company_id,
    empresa: c.companies?.name ?? null,
    activo: c.status === "active",
    inactivoDesde: c.status === "active" ? null : c.deactivated_at,
  };
}

const CONTACTO_SELECT =
  "id, first_name, last_name, email, extension, position, status, deactivated_at, company_id, departments(name), companies(name)";

async function cargarContactos(admin: Admin): Promise<Contacto[]> {
  const filas = await todas<ContactoRow>((d, h) =>
    admin.from("contacts").select(CONTACTO_SELECT).order("first_name").range(d, h) as unknown as PromiseLike<{
      data: ContactoRow[] | null;
      error: unknown;
    }>,
  );
  return filas.map(aContacto);
}

async function contactoPorId(admin: Admin, id: string): Promise<Contacto | null> {
  const { data } = await admin.from("contacts").select(CONTACTO_SELECT).eq("id", id).maybeSingle();
  return data ? aContacto(data as unknown as ContactoRow) : null;
}

async function contactoPorEmail(admin: Admin, email: string): Promise<Contacto | null> {
  const { data } = await admin.from("contacts").select(CONTACTO_SELECT).ilike("email", email).limit(1);
  return data?.[0] ? aContacto(data[0] as unknown as ContactoRow) : null;
}

/** The name that signs "Entregado por": the logged-in person's contact, else their email. */
async function nombreDeUsuario(admin: Admin, user: { id: string; email?: string }): Promise<string> {
  if (user.email) {
    const c = await contactoPorEmail(admin, user.email);
    if (c) return c.nombre;
  }
  const { data } = await admin.from("app_users").select("full_name, email").eq("id", user.id).maybeSingle();
  return data?.full_name || data?.email || user.email || "Departamento de Tecnología";
}

interface ActivoRow {
  id: string;
  etiqueta: string;
  nombre: string;
  modelo_id: string | null;
  modelo: string | null;
  fabricante: string | null;
  categoria_id: string | null;
  serie: string | null;
  mac: string | null;
  imei: string | null;
  imei2: string | null;
  company_id: string | null;
  ubicacion_id: string | null;
  estado: EstadoActivo;
  contacto_id: string | null;
  puesto: string | null;
  asignado_at: string | null;
  prestamo_hasta: string | null;
  acta_entrega_id: string | null;
  fecha_compra: string | null;
  costo: number | string | null;
  garantia_meses: number | null;
  orden_compra: string | null;
  proveedor: string | null;
  notas: string | null;
}

const ACTIVO_SELECT =
  "id, etiqueta, nombre, modelo_id, modelo, fabricante, categoria_id, serie, mac, imei, imei2, company_id, ubicacion_id, estado, contacto_id, puesto, asignado_at, prestamo_hasta, acta_entrega_id, fecha_compra, costo, garantia_meses, orden_compra, proveedor, notas";

export interface DatosInventario {
  permisos: PermisosInventario;
  activos: Activo[];
  contactos: Contacto[];
  actas: ActaResumen[];
  categorias: Categoria[];
  ubicaciones: Ubicacion[];
  empresas: Empresa[];
  modelos: Modelo[];
}

/** Bucket of the catalog models' photos (private: read through signed URLs). */
const BUCKET_MODELOS = "inventario-modelos";

/** Signed URLs (1 h) for photo paths, in one request; path -> URL. */
async function urlsFirmadas(admin: Admin, paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(paths.filter((p): p is string => !!p))];
  const urls = new Map<string, string>();
  if (unicos.length === 0) return urls;
  const { data } = await admin.storage.from(BUCKET_MODELOS).createSignedUrls(unicos, 3600);
  for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  return urls;
}

interface ModeloRow {
  id: string;
  nombre: string;
  fabricante: string | null;
  categoria_id: string | null;
  numero_modelo: string | null;
  foto_path: string | null;
  notas: string | null;
}

export async function cargarInventario(): Promise<DatosInventario | null> {
  const { permisos } = await sesion();
  if (!permisos.ver) return null;
  const admin = createAdminClient();

  const [activosRows, actasRows, itemsRows, { data: cats }, { data: ubis }, { data: emps }, contactos, { data: mods }] = await Promise.all([
    todas<ActivoRow>((d, h) =>
      admin.from("inv_activos").select(ACTIVO_SELECT).order("etiqueta").range(d, h) as unknown as PromiseLike<{
        data: ActivoRow[] | null;
        error: unknown;
      }>,
    ),
    todas<{ id: string; numero: string; tipo: TipoActa; contacto_id: string; actualizado_at: string; estado: EstadoActa }>((d, h) =>
      admin
        .from("inv_actas")
        .select("id, numero, tipo, contacto_id, actualizado_at, estado")
        .order("actualizado_at", { ascending: false })
        .range(d, h) as unknown as PromiseLike<{
        data: { id: string; numero: string; tipo: TipoActa; contacto_id: string; actualizado_at: string; estado: EstadoActa }[] | null;
        error: unknown;
      }>,
    ),
    todas<{ acta_id: string; activo_id: string | null; firmado_at: string | null }>((d, h) =>
      admin.from("inv_acta_items").select("acta_id, activo_id, firmado_at").range(d, h) as unknown as PromiseLike<{
        data: { acta_id: string; activo_id: string | null; firmado_at: string | null }[] | null;
        error: unknown;
      }>,
    ),
    admin.from("inv_categorias").select("id, nombre, vida_util_meses, icono").order("orden").order("nombre"),
    admin.from("inv_ubicaciones").select("id, nombre, es_almacen").order("nombre"),
    admin.from("companies").select("id, name, logo_url").order("name"),
    cargarContactos(admin),
    admin.from("inv_modelos").select("id, nombre, fabricante, categoria_id, numero_modelo, foto_path, notas").order("nombre"),
  ]);

  const categorias: Categoria[] = ((cats ?? []) as { id: string; nombre: string; vida_util_meses: number; icono: string }[]).map((c) => ({
    id: c.id,
    nombre: c.nombre,
    vidaUtilMeses: c.vida_util_meses,
    icono: c.icono,
  }));
  const ubicaciones: Ubicacion[] = ((ubis ?? []) as { id: string; nombre: string; es_almacen: boolean }[]).map((u) => ({
    id: u.id,
    nombre: u.nombre,
    esAlmacen: u.es_almacen,
  }));
  const empresas: Empresa[] = ((emps ?? []) as { id: string; name: string; logo_url: string | null }[]).map((e) => ({
    id: e.id,
    nombre: e.name,
    logoUrl: e.logo_url,
  }));

  const modelosRows = (mods ?? []) as ModeloRow[];
  const fotoDe = await urlsFirmadas(admin, modelosRows.map((m) => m.foto_path));
  const usoModelo = new Map<string, number>();
  for (const a of activosRows) if (a.modelo_id) usoModelo.set(a.modelo_id, (usoModelo.get(a.modelo_id) ?? 0) + 1);
  const modelos: Modelo[] = modelosRows.map((m) => ({
    id: m.id,
    nombre: m.nombre,
    fabricante: m.fabricante,
    categoriaId: m.categoria_id,
    numeroModelo: m.numero_modelo,
    fotoUrl: m.foto_path ? (fotoDe.get(m.foto_path) ?? null) : null,
    notas: m.notas,
    activos: usoModelo.get(m.id) ?? 0,
  }));

  const contactoDe = new Map(contactos.map((c) => [c.id, c]));
  // Each line of a person's act knows whether it was signed: that's the
  // asset's "Acuse" (one act per person, lines added and removed over time).
  const lineaFirmada = new Map<string, EstadoActa>();
  const itemsPorActa = new Map<string, number>();
  for (const i of itemsRows) {
    itemsPorActa.set(i.acta_id, (itemsPorActa.get(i.acta_id) ?? 0) + 1);
    if (i.activo_id) lineaFirmada.set(`${i.acta_id}:${i.activo_id}`, i.firmado_at ? "firmado" : "pendiente");
  }

  return {
    permisos,
    activos: activosRows.map((r) => aActivo(r, { categorias, ubicaciones, empresas, contactoDe, lineaFirmada })),
    contactos,
    actas: actasRows.map((a) => ({
      id: a.id,
      numero: a.numero,
      tipo: a.tipo,
      contactoId: a.contacto_id,
      persona: contactoDe.get(a.contacto_id)?.nombre ?? "—",
      fecha: a.actualizado_at,
      estado: a.estado,
      equipos: itemsPorActa.get(a.id) ?? 0,
    })),
    categorias,
    ubicaciones,
    empresas,
    modelos,
  };
}

function aActivo(
  r: ActivoRow,
  ctx: {
    categorias: Categoria[];
    ubicaciones: Ubicacion[];
    empresas: Empresa[];
    contactoDe: Map<string, Contacto>;
    lineaFirmada: Map<string, EstadoActa>;
  },
): Activo {
  const cat = ctx.categorias.find((c) => c.id === r.categoria_id);
  return {
    id: r.id,
    etiqueta: r.etiqueta,
    nombre: r.nombre,
    modeloId: r.modelo_id,
    modelo: r.modelo,
    fabricante: r.fabricante,
    categoriaId: r.categoria_id,
    categoria: cat?.nombre ?? null,
    icono: cat?.icono ?? "otro",
    vidaUtilMeses: cat?.vidaUtilMeses ?? null,
    serie: r.serie,
    mac: r.mac,
    imei: r.imei,
    imei2: r.imei2,
    empresaId: r.company_id,
    empresa: ctx.empresas.find((e) => e.id === r.company_id)?.nombre ?? null,
    ubicacionId: r.ubicacion_id,
    ubicacion: ctx.ubicaciones.find((u) => u.id === r.ubicacion_id)?.nombre ?? null,
    estado: r.estado,
    contactoId: r.contacto_id,
    persona: r.contacto_id ? (ctx.contactoDe.get(r.contacto_id)?.nombre ?? null) : null,
    puesto: r.puesto,
    asignadoAt: r.asignado_at,
    prestamoHasta: r.prestamo_hasta,
    actaEntregaId: r.acta_entrega_id,
    acuse: r.acta_entrega_id ? (ctx.lineaFirmada.get(`${r.acta_entrega_id}:${r.id}`) ?? null) : null,
    fechaCompra: r.fecha_compra,
    costo: r.costo === null ? null : Number(r.costo),
    garantiaMeses: r.garantia_meses,
    ordenCompra: r.orden_compra,
    proveedor: r.proveedor,
    notas: r.notas,
  };
}

// ── History ───────────────────────────────────────────────────────────────

export interface HistorialActivo {
  asignaciones: {
    id: string;
    titular: string;
    desde: string;
    hasta: string | null;
    motivo: string | null;
    actaEntregaId: string | null;
    actaDevolucionId: string | null;
  }[];
  eventos: { id: string; tipo: string; detalle: string | null; quien: string | null; fecha: string }[];
}

export async function historialActivo(activoId: string): Promise<HistorialActivo | null> {
  const { permisos } = await sesion();
  if (!permisos.ver) return null;
  const admin = createAdminClient();
  const [{ data: asig }, { data: evs }] = await Promise.all([
    admin
      .from("inv_asignaciones")
      .select("id, contacto_id, puesto, desde, hasta, motivo_salida, acta_entrega_id, acta_devolucion_id")
      .eq("activo_id", activoId)
      .order("desde", { ascending: false }),
    admin.from("inv_eventos").select("id, tipo, detalle, app_user_id, created_at").eq("activo_id", activoId).order("created_at", { ascending: false }),
  ]);
  const asignaciones = (asig ?? []) as {
    id: string;
    contacto_id: string | null;
    puesto: string | null;
    desde: string;
    hasta: string | null;
    motivo_salida: string | null;
    acta_entrega_id: string | null;
    acta_devolucion_id: string | null;
  }[];
  const eventos = (evs ?? []) as { id: string; tipo: string; detalle: string | null; app_user_id: string | null; created_at: string }[];

  const contactoIds = [...new Set(asignaciones.map((a) => a.contacto_id).filter((x): x is string => !!x))];
  const { data: cs } = contactoIds.length
    ? await admin.from("contacts").select("id, first_name, last_name").in("id", contactoIds)
    : { data: [] };
  const nombreContacto = new Map(
    ((cs ?? []) as { id: string; first_name: string; last_name: string }[]).map((c) => [c.id, `${c.first_name} ${c.last_name}`.trim()]),
  );
  const userIds = [...new Set(eventos.map((e) => e.app_user_id).filter((x): x is string => !!x))];
  const quien = new Map<string, string>();
  if (userIds.length) {
    const { data: us } = await admin.from("app_users").select("id, email, full_name").in("id", userIds);
    for (const u of (us ?? []) as { id: string; email: string; full_name: string | null }[]) {
      const c = await contactoPorEmail(admin, u.email);
      quien.set(u.id, c?.nombre ?? u.full_name ?? u.email);
    }
  }

  return {
    asignaciones: asignaciones.map((a) => ({
      id: a.id,
      titular: a.contacto_id ? (nombreContacto.get(a.contacto_id) ?? "Persona") : (a.puesto ?? "Ubicación"),
      desde: a.desde,
      hasta: a.hasta,
      motivo: a.motivo_salida,
      actaEntregaId: a.acta_entrega_id,
      actaDevolucionId: a.acta_devolucion_id,
    })),
    eventos: eventos.map((e) => ({
      id: e.id,
      tipo: e.tipo,
      detalle: e.detalle,
      quien: e.app_user_id ? (quien.get(e.app_user_id) ?? null) : null,
      fecha: e.created_at,
    })),
  };
}

async function registrar(admin: Admin, appUserId: string | null, eventos: { activoId: string; tipo: string; detalle?: string | null }[]) {
  if (eventos.length === 0) return;
  await admin
    .from("inv_eventos")
    .insert(eventos.map((e) => ({ activo_id: e.activoId, tipo: e.tipo, detalle: e.detalle ?? null, app_user_id: appUserId })));
}

function revalidar() {
  revalidatePath("/inventario-ti");
  revalidatePath("/mis-equipos");
}

// ── Create / edit / delete ──────────────────────────────────────────────

export interface ActivoInput {
  id?: string;
  /** Empty = next GSB tag. */
  etiqueta?: string;
  nombre: string;
  /**
   * The catalog model. Set: its name becomes the asset's text model, and its
   * manufacturer/category fill the asset's when those are empty. null: no
   * catalog model (the free-text `modelo` is kept). Omitted: left as it is.
   */
  modeloId?: string | null;
  modelo?: string | null;
  fabricante?: string | null;
  categoriaId: string | null;
  serie?: string | null;
  mac?: string | null;
  imei?: string | null;
  imei2?: string | null;
  empresaId: string | null;
  ubicacionId: string | null;
  /** Only for assets nobody holds: disponible, pendiente, en_reparacion, danado, robado, archivado. */
  estado?: EstadoActivo;
  fechaCompra?: string | null;
  costo?: number | null;
  garantiaMeses?: number | null;
  ordenCompra?: string | null;
  proveedor?: string | null;
  notas?: string | null;
}

const limpio = (v: string | null | undefined) => {
  const t = (v ?? "").trim();
  return t ? t : null;
};

export async function guardarActivo(input: ActivoInput): Promise<Resultado & { id?: string }> {
  const { user, permisos } = await sesion();
  if (!user || (input.id ? !permisos.editar : !permisos.crear)) return { error: SIN_PERMISO };
  const nombre = limpio(input.nombre);
  if (!nombre) return { error: "Escribe el nombre del equipo." };
  if (input.costo != null && (!Number.isFinite(input.costo) || input.costo < 0)) return { error: "El costo no es válido." };
  if (input.garantiaMeses != null && (!Number.isInteger(input.garantiaMeses) || input.garantiaMeses < 0)) {
    return { error: "La garantía debe ser un número de meses." };
  }
  if (input.fechaCompra && !/^\d{4}-\d{2}-\d{2}$/.test(input.fechaCompra)) return { error: "La fecha de compra no es válida." };

  const admin = createAdminClient();
  const fila: Record<string, unknown> = {
    nombre,
    modelo: limpio(input.modelo),
    fabricante: limpio(input.fabricante),
    categoria_id: input.categoriaId || null,
    serie: limpio(input.serie),
    mac: limpio(input.mac)?.toUpperCase() ?? null,
    imei: limpio(input.imei),
    imei2: limpio(input.imei2),
    company_id: input.empresaId || null,
    ubicacion_id: input.ubicacionId || null,
    fecha_compra: input.fechaCompra || null,
    costo: input.costo ?? null,
    garantia_meses: input.garantiaMeses ?? null,
    orden_compra: limpio(input.ordenCompra),
    proveedor: limpio(input.proveedor),
    notas: limpio(input.notas),
    updated_at: new Date().toISOString(),
  };
  const etiqueta = limpio(input.etiqueta)?.toUpperCase();
  if (etiqueta) fila.etiqueta = etiqueta;

  if (input.modeloId) {
    const { data: modelo } = await admin.from("inv_modelos").select("nombre, fabricante, categoria_id").eq("id", input.modeloId).maybeSingle();
    if (!modelo) return { error: "Ese modelo ya no existe en el catálogo. Recarga la página." };
    // The text column keeps the catalog's spelling so lists, exports and
    // acts all name the model the same way.
    fila.modelo_id = input.modeloId;
    fila.modelo = modelo.nombre;
    fila.fabricante = fila.fabricante ?? modelo.fabricante ?? null;
    fila.categoria_id = fila.categoria_id ?? modelo.categoria_id ?? null;
  } else if (input.modeloId === null) {
    fila.modelo_id = null;
  }

  if (input.id) {
    const { data: actual } = await admin.from("inv_activos").select("estado, contacto_id, puesto").eq("id", input.id).maybeSingle();
    if (!actual) return { error: "El equipo ya no existe." };
    const asignado = actual.estado === "asignado";
    // The state of a held asset changes only by retiring it.
    if (input.estado && input.estado !== actual.estado) {
      // Venta de activos owns "Publicado en venta" and "Vendido": only it moves an asset in or out of them.
      if (actual.estado === "publicado" || actual.estado === "vendido") {
        return { error: "Este equipo está en Venta de activos: su estado se cambia desde ese módulo." };
      }
      if (asignado || input.estado === "asignado" || !ESTADOS_VALIDOS.includes(input.estado)) {
        return { error: "Para cambiar el estado de un equipo asignado, primero retíralo." };
      }
      fila.estado = input.estado;
    }
    const { error } = await admin.from("inv_activos").update(fila).eq("id", input.id);
    if (error) return { error: error.message.includes("inv_activos_etiqueta_key") ? "Ya existe un equipo con esa etiqueta." : error.message };
    await registrar(admin, user.id, [
      { activoId: input.id, tipo: "editado", detalle: fila.estado ? `Estado: ${String(fila.estado)}` : null },
    ]);
    revalidar();
    return { id: input.id };
  }

  const estado = input.estado && input.estado !== "asignado" && ESTADOS_VALIDOS.includes(input.estado) ? input.estado : "disponible";
  const { data, error } = await admin
    .from("inv_activos")
    .insert({ ...fila, estado, created_by: user.id })
    .select("id")
    .single();
  if (error || !data) {
    return { error: error?.message.includes("inv_activos_etiqueta_key") ? "Ya existe un equipo con esa etiqueta." : (error?.message ?? "No se pudo guardar.") };
  }
  await registrar(admin, user.id, [{ activoId: data.id, tipo: "creado" }]);
  revalidar();
  return { id: data.id };
}

export async function borrarActivo(id: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.borrar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const [{ count: asignaciones }, { count: enActas }] = await Promise.all([
    admin.from("inv_asignaciones").select("id", { count: "exact", head: true }).eq("activo_id", id),
    admin.from("inv_acta_items").select("id", { count: "exact", head: true }).eq("activo_id", id),
  ]);
  if ((asignaciones ?? 0) > 0 || (enActas ?? 0) > 0) {
    return { error: "Este equipo ya fue asignado alguna vez: archívalo en vez de borrarlo para conservar su historial." };
  }
  const { error } = await admin.from("inv_activos").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidar();
  return {};
}

// ── Entregar / retirar ───────────────────────────────────────────────────

function identificacion(a: Pick<ActivoRow, "serie" | "imei" | "imei2" | "mac">): string | null {
  const partes = [
    a.serie && `S/N ${a.serie}`,
    a.imei && `${a.imei2 ? "IMEI 1" : "IMEI"} ${a.imei}`,
    a.imei2 && `IMEI 2 ${a.imei2}`,
    a.mac && `MAC ${a.mac}`,
  ].filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}

async function ubicacionesClave(admin: Admin) {
  const { data } = await admin.from("inv_ubicaciones").select("id, nombre, es_almacen");
  const lista = (data ?? []) as { id: string; nombre: string; es_almacen: boolean }[];
  const porNombre = (n: string) => lista.find((u) => u.nombre.toLowerCase() === n.toLowerCase())?.id ?? null;
  return {
    almacen: lista.find((u) => u.es_almacen)?.id ?? null,
    oficina: porNombre("Oficina principal"),
    kexford: porNombre("Kexford"),
    nombre: (id: string | null) => lista.find((u) => u.id === id)?.nombre ?? null,
  };
}

async function crearActa(
  admin: Admin,
  input: {
    tipo: TipoActa;
    contacto: Contacto;
    tecnico: { id: string; nombre: string };
    activos: ActivoRow[];
    categoriaDe: Map<string, string>;
    estado: EstadoActa;
    notas: string | null;
  },
): Promise<{ id: string; numero: string } | { error: string }> {
  const { data: numero, error: numError } = await admin.rpc("inv_numero_acta", { p_tipo: input.tipo });
  if (numError || !numero) return { error: "No se pudo numerar el acuse." };
  const ahora = new Date().toISOString();
  const { data: acta, error } = await admin
    .from("inv_actas")
    .insert({
      numero,
      tipo: input.tipo,
      contacto_id: input.contacto.id,
      company_id: input.contacto.empresaId,
      tecnico_app_user_id: input.tecnico.id,
      tecnico_nombre: input.tecnico.nombre,
      estado: input.estado,
      firmado_at: input.estado === "firmado" ? ahora : null,
      notas: input.notas,
    })
    .select("id, numero")
    .single();
  if (error || !acta) return { error: error?.message ?? "No se pudo crear el acuse." };
  const fotoDe = await fotosDeModelos(admin, input.activos);
  const { error: itemsError } = await admin.from("inv_acta_items").insert(
    input.activos.map((a, i) => ({
      acta_id: acta.id,
      activo_id: a.id,
      etiqueta: a.etiqueta,
      nombre: a.nombre,
      modelo: a.modelo,
      categoria: a.categoria_id ? (input.categoriaDe.get(a.categoria_id) ?? null) : null,
      identificacion: identificacion(a),
      asignado_at: input.tipo === "entrega" ? ahora : a.asignado_at,
      foto_path: a.modelo_id ? (fotoDe.get(a.modelo_id) ?? null) : null,
      orden: i,
    })),
  );
  if (itemsError) {
    await admin.from("inv_actas").delete().eq("id", acta.id);
    return { error: itemsError.message };
  }
  return { id: acta.id as string, numero: acta.numero as string };
}

/**
 * The current photo of each asset's catalog model (model id -> path). Act
 * lines copy it when they're added, so the act keeps showing what was signed.
 */
async function fotosDeModelos(admin: Admin, activos: Pick<ActivoRow, "modelo_id">[]): Promise<Map<string, string>> {
  const ids = [...new Set(activos.map((a) => a.modelo_id).filter((x): x is string => !!x))];
  if (ids.length === 0) return new Map();
  const { data } = await admin.from("inv_modelos").select("id, foto_path").in("id", ids);
  return new Map(((data ?? []) as { id: string; foto_path: string | null }[]).filter((m) => m.foto_path).map((m) => [m.id, m.foto_path!]));
}

async function categoriasPorId(admin: Admin): Promise<Map<string, string>> {
  const { data } = await admin.from("inv_categorias").select("id, nombre");
  return new Map(((data ?? []) as { id: string; nombre: string }[]).map((c) => [c.id, c.nombre]));
}

/**
 * The person's single delivery act (user, 2026-12-01): created the first time
 * and kept in step with everything they hold — lines for equipment they got
 * (pending until they sign) are added, lines for what they no longer have are
 * removed. Signed only while every line is signed. The assignment history
 * (inv_asignaciones) and the return acts keep the past.
 */
async function sincronizarActaPersona(
  admin: Admin,
  contacto: Contacto,
  tecnico: { id: string; nombre: string } | null,
  notas: string | null = null,
): Promise<{ id: string; numero: string; nuevas: { etiqueta: string; nombre: string }[] } | { error: string } | null> {
  const [{ data: actual }, { data: filas }, categoriaDe] = await Promise.all([
    admin.from("inv_actas").select("id, numero").eq("tipo", "entrega").eq("contacto_id", contacto.id).maybeSingle(),
    admin.from("inv_activos").select(ACTIVO_SELECT).eq("contacto_id", contacto.id).order("asignado_at"),
    categoriasPorId(admin),
  ]);
  const suyos = (filas ?? []) as ActivoRow[];
  if (!actual && suyos.length === 0) return null;

  let acta = actual as { id: string; numero: string } | null;
  if (!acta) {
    const { data: numero, error: numError } = await admin.rpc("inv_numero_acta", { p_tipo: "entrega" });
    if (numError || !numero) return { error: "No se pudo numerar el acuse." };
    const { data, error } = await admin
      .from("inv_actas")
      .insert({
        numero,
        tipo: "entrega",
        contacto_id: contacto.id,
        company_id: contacto.empresaId,
        tecnico_app_user_id: tecnico?.id ?? null,
        tecnico_nombre: tecnico?.nombre ?? "Departamento de Tecnología",
        estado: "pendiente",
      })
      .select("id, numero")
      .single();
    if (error || !data) return { error: error?.message ?? "No se pudo crear el acuse." };
    acta = data as { id: string; numero: string };
  }

  const { data: lineas } = await admin.from("inv_acta_items").select("id, activo_id, orden").eq("acta_id", acta.id);
  const existentes = (lineas ?? []) as { id: string; activo_id: string | null; orden: number }[];
  const tiene = new Set(suyos.map((a) => a.id));
  const sobran = existentes.filter((l) => !l.activo_id || !tiene.has(l.activo_id)).map((l) => l.id);
  if (sobran.length) await admin.from("inv_acta_items").delete().in("id", sobran);
  const yaEstan = new Set(existentes.map((l) => l.activo_id));
  const faltan = suyos.filter((a) => !yaEstan.has(a.id));
  let orden = existentes.reduce((m, l) => Math.max(m, l.orden), -1);
  if (faltan.length) {
    const fotoDe = await fotosDeModelos(admin, faltan);
    const { error } = await admin.from("inv_acta_items").insert(
      faltan.map((a) => ({
        acta_id: acta!.id,
        activo_id: a.id,
        etiqueta: a.etiqueta,
        nombre: a.nombre,
        modelo: a.modelo,
        categoria: a.categoria_id ? (categoriaDe.get(a.categoria_id) ?? null) : null,
        identificacion: identificacion(a),
        asignado_at: a.asignado_at,
        foto_path: a.modelo_id ? (fotoDe.get(a.modelo_id) ?? null) : null,
        orden: ++orden,
      })),
    );
    if (error) return { error: error.message };
  }
  if (suyos.length) await admin.from("inv_activos").update({ acta_entrega_id: acta.id }).in("id", suyos.map((a) => a.id));

  const { count: sinFirmar } = await admin
    .from("inv_acta_items")
    .select("id", { count: "exact", head: true })
    .eq("acta_id", acta.id)
    .is("firmado_at", null);
  await admin
    .from("inv_actas")
    .update({
      estado: (sinFirmar ?? 0) > 0 ? "pendiente" : "firmado",
      actualizado_at: new Date().toISOString(),
      company_id: contacto.empresaId,
      // Whoever delivered last signs "Entregado por".
      ...(tecnico && faltan.length ? { tecnico_app_user_id: tecnico.id, tecnico_nombre: tecnico.nombre } : {}),
      ...(notas ? { notas } : {}),
    })
    .eq("id", acta.id);
  return { id: acta.id, numero: acta.numero, nuevas: faltan.map((a) => ({ etiqueta: a.etiqueta, nombre: a.nombre })) };
}

/** Brings these people's delivery acts in step with what they hold (after an import). */
export async function sincronizarActas(contactoIds: string[]): Promise<Resultado> {
  const { permisos } = await sesion();
  if (!permisos.editar && !permisos.administrar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  for (const id of [...new Set(contactoIds)].slice(0, 5000)) {
    const contacto = await contactoPorId(admin, id);
    if (!contacto) continue;
    const r = await sincronizarActaPersona(admin, contacto, null);
    if (r && "error" in r) return { error: r.error };
  }
  revalidar();
  return {};
}

export interface EntregarInput {
  destino: { tipo: "persona"; contactoId: string } | { tipo: "puesto"; ubicacionId: string; extension?: string | null };
  activoIds: string[];
  /** YYYY-MM-DD; null = permanent. */
  prestamoHasta: string | null;
  notas?: string | null;
  firma: "pantalla" | "correo";
}

export async function entregarEquipos(input: EntregarInput): Promise<Resultado & { actaId?: string; aviso?: string }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const ids = [...new Set(input.activoIds)];
  if (ids.length === 0) return { error: "Elige al menos un equipo." };
  if (input.prestamoHasta && !/^\d{4}-\d{2}-\d{2}$/.test(input.prestamoHasta)) return { error: "La fecha de devolución no es válida." };

  const admin = createAdminClient();
  const { data: filas } = await admin.from("inv_activos").select(ACTIVO_SELECT).in("id", ids);
  const activos = (filas ?? []) as ActivoRow[];
  if (activos.length !== ids.length || activos.some((a) => a.estado !== "disponible")) {
    return { error: "Algunos equipos ya no están disponibles. Recarga la página e inténtalo de nuevo." };
  }

  const ubis = await ubicacionesClave(admin);
  const ahora = new Date().toISOString();
  const tecnico = { id: user.id, nombre: await nombreDeUsuario(admin, user) };

  if (input.destino.tipo === "puesto") {
    const ubicacion = ubis.nombre(input.destino.ubicacionId);
    if (!ubicacion) return { error: "Elige la ubicación." };
    const ext = limpio(input.destino.extension);
    const puesto = ext ? `Puesto · Ext. ${ext}` : ubicacion;
    const { error } = await admin
      .from("inv_activos")
      .update({
        estado: "asignado",
        contacto_id: null,
        puesto,
        ubicacion_id: input.destino.ubicacionId,
        asignado_at: ahora,
        prestamo_hasta: input.prestamoHasta,
        acta_entrega_id: null,
        updated_at: ahora,
      })
      .in("id", ids);
    if (error) return { error: error.message };
    await admin.from("inv_asignaciones").insert(ids.map((id) => ({ activo_id: id, puesto, desde: ahora, registrado_por: user.id })));
    await registrar(admin, user.id, ids.map((id) => ({ activoId: id, tipo: "entrega", detalle: `Asignado a ${puesto}` })));
    revalidar();
    return {};
  }

  const contacto = await contactoPorId(admin, input.destino.contactoId);
  if (!contacto || !contacto.activo) return { error: "Esa persona no está activa en la Agenda." };

  // Where the equipment lives now: Kexford people work at Kexford; what
  // leaves the IT storeroom goes to the main office; otherwise it stays put.
  const esKexford = (contacto.empresa ?? "").toLowerCase().includes("kexford");
  for (const a of activos) {
    const ubicacion = esKexford && ubis.kexford ? ubis.kexford : a.ubicacion_id === ubis.almacen ? (ubis.oficina ?? a.ubicacion_id) : a.ubicacion_id;
    await admin
      .from("inv_activos")
      .update({
        estado: "asignado",
        contacto_id: contacto.id,
        puesto: null,
        ubicacion_id: ubicacion,
        asignado_at: ahora,
        prestamo_hasta: input.prestamoHasta,
        updated_at: ahora,
      })
      .eq("id", a.id);
  }
  // The new equipment joins the person's single act, pending their signature.
  const acta = await sincronizarActaPersona(admin, contacto, tecnico, limpio(input.notas));
  if (!acta || "error" in acta) return { error: acta?.error ?? "No se pudo actualizar el acuse." };
  await admin
    .from("inv_asignaciones")
    .insert(ids.map((id) => ({ activo_id: id, contacto_id: contacto.id, desde: ahora, acta_entrega_id: acta.id, registrado_por: user.id })));
  await registrar(admin, user.id, ids.map((id) => ({ activoId: id, tipo: "entrega", detalle: `Entregado a ${contacto.nombre} · ${acta.numero}` })));

  let aviso: string | undefined;
  if (input.firma === "correo") {
    aviso = await enviarActaPorCorreo(admin, acta.id, contacto, tecnico.nombre, acta.numero, activos);
  }
  revalidar();
  return { actaId: acta.id, aviso };
}

async function enviarActaPorCorreo(
  admin: Admin,
  actaId: string,
  contacto: Contacto,
  tecnico: string,
  numero: string,
  activos: { etiqueta: string; nombre: string }[],
): Promise<string | undefined> {
  if (!contacto.email) return `${contacto.nombre} no tiene correo en la Agenda: firma el acuse en pantalla.`;
  try {
    await sendActaParaFirmarEmail({
      to: contacto.email,
      nombre: contacto.nombre,
      numero,
      tecnico,
      equipos: activos.map((a) => ({ etiqueta: a.etiqueta, nombre: a.nombre })),
      url: `${await getSiteUrl()}/acuses/${actaId}`,
    });
    await admin.from("inv_actas").update({ enviado_por_correo_at: new Date().toISOString() }).eq("id", actaId);
    return undefined;
  } catch (err) {
    console.error("Failed to send inventory act email:", err);
    return "No se pudo enviar el correo. Puedes reenviarlo desde el acuse.";
  }
}

export interface RetirarInput {
  contactoId: string;
  activoIds: string[];
  destino: "disponible" | "en_reparacion" | "archivado";
  generarActa: boolean;
}

const MOTIVO_SALIDA: Record<RetirarInput["destino"], string> = {
  disponible: "Devuelto a TI",
  en_reparacion: "En reparación",
  archivado: "Archivado",
};

export async function retirarEquipos(input: RetirarInput): Promise<Resultado & { actaId?: string; alPuesto?: number }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  if (!(input.destino in MOTIVO_SALIDA)) return { error: "Destino no válido." };
  const admin = createAdminClient();
  const contacto = await contactoPorId(admin, input.contactoId);
  if (!contacto) return { error: "Esa persona ya no existe en la Agenda." };

  const { data: filas } = await admin.from("inv_activos").select(ACTIVO_SELECT).eq("contacto_id", contacto.id);
  const suyos = (filas ?? []) as ActivoRow[];
  const elegidos = suyos.filter((a) => input.activoIds.includes(a.id));
  if (elegidos.length === 0) return { error: "Elige al menos un equipo." };

  const ubis = await ubicacionesClave(admin);
  const ahora = new Date().toISOString();
  const tecnico = { id: user.id, nombre: await nombreDeUsuario(admin, user) };
  const categoriaDe = await categoriasPorId(admin);

  let actaId: string | null = null;
  if (input.generarActa) {
    // The technician receives the equipment in person: the return act is
    // complete when it's generated.
    const acta = await crearActa(admin, { tipo: "devolucion", contacto, tecnico, activos: elegidos, categoriaDe, estado: "firmado", notas: null });
    if ("error" in acta) return { error: acta.error };
    actaId = acta.id;
  }

  const ids = elegidos.map((a) => a.id);
  const { error } = await admin
    .from("inv_activos")
    .update({
      estado: input.destino,
      contacto_id: null,
      puesto: null,
      asignado_at: null,
      prestamo_hasta: null,
      acta_entrega_id: null,
      updated_at: ahora,
      ...(input.destino === "disponible" && ubis.almacen ? { ubicacion_id: ubis.almacen } : {}),
    })
    .in("id", ids);
  if (error) return { error: error.message };
  await admin
    .from("inv_asignaciones")
    .update({ hasta: ahora, motivo_salida: MOTIVO_SALIDA[input.destino], acta_devolucion_id: actaId })
    .in("activo_id", ids)
    .is("hasta", null);
  await registrar(admin, user.id, ids.map((id) => ({ activoId: id, tipo: "retiro", detalle: `Retirado de ${contacto.nombre} · ${MOTIVO_SALIDA[input.destino]}` })));

  // An inactive person's IP phones that weren't retired stay on the desk
  // for whoever takes the seat next.
  let alPuesto = 0;
  if (!contacto.activo) {
    const telefonos = suyos.filter((a) => !ids.includes(a.id) && (categoriaDe.get(a.categoria_id ?? "") ?? "").toLowerCase().startsWith("teléfonos ip"));
    for (const t of telefonos) {
      const puesto = contacto.extension ? `Puesto · Ext. ${contacto.extension}` : (ubis.nombre(t.ubicacion_id) ?? "Puesto");
      await admin
        .from("inv_activos")
        .update({ contacto_id: null, puesto, acta_entrega_id: null, updated_at: ahora })
        .eq("id", t.id);
      await admin.from("inv_asignaciones").update({ hasta: ahora, motivo_salida: "Pasó al puesto" }).eq("activo_id", t.id).is("hasta", null);
      await admin.from("inv_asignaciones").insert({ activo_id: t.id, puesto, desde: ahora, registrado_por: user.id });
      await registrar(admin, user.id, [{ activoId: t.id, tipo: "puesto", detalle: `Queda en ${puesto}` }]);
      alPuesto++;
    }
  }

  // What left goes off the person's act; the history and the return act keep it.
  await sincronizarActaPersona(admin, contacto, null);
  revalidar();
  return { actaId: actaId ?? undefined, alPuesto };
}

// ── Acts ─────────────────────────────────────────────────────────────────

export interface VistaActa {
  acta: ActaDocumento;
  /** The person in the act is looking (may sign it while pending). */
  esLaPersona: boolean;
  /** Has the module (may resend it). */
  esTi: boolean;
  puedeReenviar: boolean;
  firmaPersonaUrl: string | null;
  logoUrl: string | null;
}

interface ActaRow {
  id: string;
  numero: string;
  tipo: TipoActa;
  contacto_id: string;
  company_id: string | null;
  fecha: string;
  tecnico_nombre: string;
  estado: EstadoActa;
  firmado_at: string | null;
  firma_path: string | null;
  notas: string | null;
  actualizado_at: string;
}

/** The act plus who may see it; null when it doesn't exist or isn't theirs. */
export async function cargarActa(id: string) {
  const { user, permisos } = await sesion();
  if (!user) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("inv_actas")
    .select("id, numero, tipo, contacto_id, company_id, fecha, tecnico_nombre, estado, firmado_at, firma_path, notas, actualizado_at")
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const acta = data as ActaRow;
  const contacto = await contactoPorId(admin, acta.contacto_id);
  const esLaPersona = !!user.email && !!contacto?.email && contacto.email.toLowerCase() === user.email.toLowerCase();
  if (!permisos.ver && !esLaPersona) return null;

  const [{ data: items }, { data: empresa }] = await Promise.all([
    admin.from("inv_acta_items").select("etiqueta, nombre, modelo, categoria, identificacion, asignado_at, firmado_at, foto_path").eq("acta_id", id).order("orden"),
    acta.company_id ? admin.from("companies").select("name, logo_url").eq("id", acta.company_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const filasItems = (items ?? []) as {
    etiqueta: string;
    nombre: string;
    modelo: string | null;
    categoria: string | null;
    identificacion: string | null;
    asignado_at: string | null;
    firmado_at: string | null;
    foto_path: string | null;
  }[];
  const fotoUrl = await urlsFirmadas(admin, filasItems.map((i) => i.foto_path));

  const documento: ActaDocumento = {
    id: acta.id,
    numero: acta.numero,
    tipo: acta.tipo,
    // A person's delivery act is kept up to date: its date is the last change.
    fecha: acta.tipo === "entrega" ? acta.actualizado_at : acta.fecha,
    estado: acta.estado,
    firmadoAt: acta.firmado_at,
    notas: acta.notas,
    persona: {
      nombre: contacto?.nombre ?? "—",
      puesto: contacto?.puesto ?? null,
      departamento: contacto?.departamento ?? null,
      extension: contacto?.extension ?? null,
    },
    empresa: (empresa as { name: string } | null)?.name ?? contacto?.empresa ?? "Sánchez Business & Corp",
    tecnicoNombre: acta.tecnico_nombre,
    items: filasItems.map((i) => ({
      etiqueta: i.etiqueta,
      nombre: i.nombre,
      modelo: i.modelo,
      categoria: i.categoria,
      identificacion: i.identificacion,
      asignadoAt: i.asignado_at,
      firmadoAt: acta.tipo === "entrega" ? i.firmado_at : null,
      fotoUrl: i.foto_path ? (fotoUrl.get(i.foto_path) ?? null) : null,
    })),
  };
  return {
    documento,
    esLaPersona,
    permisos,
    firmaPath: acta.firma_path,
    /** Storage paths of the line photos, aligned with documento.items (the PDF embeds them). */
    fotoPaths: filasItems.map((i) => i.foto_path),
    logoUrl: (empresa as { logo_url: string | null } | null)?.logo_url ?? null,
    contacto,
  };
}

export async function verActa(id: string): Promise<VistaActa | null> {
  const datos = await cargarActa(id);
  if (!datos) return null;
  let firmaPersonaUrl: string | null = null;
  if (datos.firmaPath) {
    const { data } = await createAdminClient().storage.from("inventario-firmas").createSignedUrl(datos.firmaPath, 3600);
    firmaPersonaUrl = data?.signedUrl ?? null;
  }
  return {
    acta: datos.documento,
    esLaPersona: datos.esLaPersona,
    esTi: datos.permisos.ver,
    puedeReenviar: datos.permisos.editar && datos.documento.tipo === "entrega" && datos.documento.estado === "pendiente",
    firmaPersonaUrl,
    logoUrl: datos.logoUrl,
  };
}

const MAX_FIRMA_BYTES = 300 * 1024;

export async function firmarActa(id: string, pngDataUrl: string): Promise<Resultado> {
  const datos = await cargarActa(id);
  if (!datos || !datos.esLaPersona) return { error: "Solo la persona del acuse puede firmarlo." };
  if (datos.documento.estado !== "pendiente") return { error: "Este acuse ya está firmado." };
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(pngDataUrl);
  if (!m) return { error: "La firma no es válida." };
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length > MAX_FIRMA_BYTES) return { error: "La firma es demasiado grande." };

  const admin = createAdminClient();
  const path = `actas/${id}/persona-${Date.now()}.png`;
  const { error: upError } = await admin.storage.from("inventario-firmas").upload(path, bytes, { contentType: "image/png" });
  if (upError) return { error: "No se pudo guardar la firma." };
  // The signature covers the lines still pending; it's kept with that list.
  const ahora = new Date().toISOString();
  const { data: pendientes } = await admin.from("inv_acta_items").select("id, etiqueta, nombre").eq("acta_id", id).is("firmado_at", null).order("orden");
  const lineas = (pendientes ?? []) as { id: string; etiqueta: string; nombre: string }[];
  const { data: firma, error: firmaError } = await admin
    .from("inv_actas_firmas")
    .insert({ acta_id: id, firma_path: path, firmado_at: ahora, firmado_por: (await sesion()).user?.id ?? null, equipos: lineas.map((l) => `${l.etiqueta} · ${l.nombre}`) })
    .select("id")
    .single();
  if (firmaError || !firma) return { error: "No se pudo guardar la firma." };
  if (lineas.length) await admin.from("inv_acta_items").update({ firmado_at: ahora, firma_id: firma.id }).in("id", lineas.map((l) => l.id));
  const { data: updated, error } = await admin
    .from("inv_actas")
    .update({ estado: "firmado", firmado_at: ahora, firma_path: path })
    .eq("id", id)
    .eq("estado", "pendiente")
    .select("id");
  if (error || !updated?.length) return { error: "Este acuse ya está firmado." };
  revalidar();
  revalidatePath(`/acuses/${id}`);
  return {};
}

export async function reenviarActa(id: string): Promise<Resultado> {
  const datos = await cargarActa(id);
  if (!datos || !datos.permisos.editar) return { error: SIN_PERMISO };
  if (datos.documento.estado !== "pendiente" || datos.documento.tipo !== "entrega" || !datos.contacto) {
    return { error: "Este acuse ya no está pendiente de firma." };
  }
  const aviso = await enviarActaPorCorreo(
    createAdminClient(),
    id,
    datos.contacto,
    datos.documento.tecnicoNombre,
    datos.documento.numero,
    datos.documento.items,
  );
  return aviso ? { error: aviso } : {};
}

// ── The person's own equipment (Mi perfil, bell) ────────────────────────────

export interface MisEquipos {
  equipos: { id: string; etiqueta: string; nombre: string; modelo: string | null; categoria: string | null; asignadoAt: string | null; prestamoHasta: string | null }[];
  pendientes: { id: string; numero: string; fecha: string; equipos: number }[];
}

export async function misEquipos(): Promise<MisEquipos> {
  const { user } = await sesion();
  const vacio: MisEquipos = { equipos: [], pendientes: [] };
  if (!user?.email) return vacio;
  const admin = createAdminClient();
  const contacto = await contactoPorEmail(admin, user.email);
  if (!contacto) return vacio;
  const [{ data: activos }, { data: actas }, categoriaDe] = await Promise.all([
    admin
      .from("inv_activos")
      .select("id, etiqueta, nombre, modelo, categoria_id, asignado_at, prestamo_hasta")
      .eq("contacto_id", contacto.id)
      .order("asignado_at", { ascending: false }),
    admin.from("inv_actas").select("id, numero, fecha").eq("contacto_id", contacto.id).eq("estado", "pendiente").eq("tipo", "entrega").order("fecha"),
    categoriasPorId(admin),
  ]);
  const pendientes = (actas ?? []) as { id: string; numero: string; fecha: string }[];
  const conteo = new Map<string, number>();
  if (pendientes.length) {
    const { data: items } = await admin.from("inv_acta_items").select("acta_id").in("acta_id", pendientes.map((a) => a.id));
    for (const i of (items ?? []) as { acta_id: string }[]) conteo.set(i.acta_id, (conteo.get(i.acta_id) ?? 0) + 1);
  }
  return {
    equipos: ((activos ?? []) as { id: string; etiqueta: string; nombre: string; modelo: string | null; categoria_id: string | null; asignado_at: string | null; prestamo_hasta: string | null }[]).map(
      (a) => ({
        id: a.id,
        etiqueta: a.etiqueta,
        nombre: a.nombre,
        modelo: a.modelo,
        categoria: a.categoria_id ? (categoriaDe.get(a.categoria_id) ?? null) : null,
        asignadoAt: a.asignado_at,
        prestamoHasta: a.prestamo_hasta,
      }),
    ),
    pendientes: pendientes.map((a) => ({ id: a.id, numero: a.numero, fecha: a.fecha, equipos: conteo.get(a.id) ?? 0 })),
  };
}
