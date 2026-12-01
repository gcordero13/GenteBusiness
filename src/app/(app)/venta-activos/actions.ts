"use server";

// Server side of "Venta de activos" (user, 2026-12-01) — Fase A: publish,
// catalog, requests, award / raffle / withdraw. CONTRACT: these signatures
// are shared with the screens.
// Requirements: docs/superpowers/specs/2026-12-01-venta-activos-requisitos.md
//
// Permissions come from venta_activos (Ver = catalog and requests, Editar =
// TI, Autorizar = approvers) and "Autorizar" on inventario_ti (RRHH). Every
// write checks its flag here and goes through the service role; the venta_*
// tables have no write policies. Only active Agenda contacts may ask to buy.
// Notifications are best effort: they never make an action fail.

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/siteUrl";
import { sendPushToAppUsers } from "@/lib/sendPushNotification";
import { sendVentaEmail } from "@/lib/sendInventarioEmail";
import { formatoRD, valorEnLibros } from "@/lib/inventario/valor";
import {
  ajustarCuotas,
  CONDICIONES,
  CUOTAS_MAX_LIMITE,
  cuotasSugeridas,
  motivosNoElegible,
  precioSugerido,
  type Condicion,
} from "@/lib/venta/reglas";
import { ALGORITMO_SORTEO, ganadorSorteo, ordenarParticipantes, type Participante } from "@/lib/venta/sorteo";
import type {
  DatosVenta,
  Elegible,
  EstadoPublicacion,
  EstadoSolicitud,
  EstadoVenta,
  Interesado,
  KpisVenta,
  MiCompra,
  MiSolicitudAbierta,
  PermisosVenta,
  PublicacionAdmin,
  PublicacionCatalogo,
  SorteoRegistro,
  VentaResumen,
} from "@/lib/venta/tipos";

export interface Resultado {
  error?: string;
}

type Admin = ReturnType<typeof createAdminClient>;

const SIN_PERMISO = "No tienes permiso para hacer esto en Venta de activos.";
const ZONA = "America/Santo_Domingo";
/** Inventory states an asset may be published from (unassigned, no seat). */
const ESTADOS_ELEGIBLES = ["disponible", "archivado", "danado"];
const LIMITE_PUBLICACIONES_ADMIN = 500;
const NOTA_MAX = 500;
/** Where an employee follows their requests and purchases. */
const URL_MIS_COMPRAS = "/venta-activos?tab=mis-compras";

const hoyRD = () => new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(new Date());
const anioRD = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric" }).format(new Date(iso));
const textoCuotas = (n: number) => `${n} ${n === 1 ? "cuota" : "cuotas"}`;

// ── Session and lookups ─────────────────────────────────────────────────────

async function sesion() {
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
  };
  return { user, permisos };
}

/** PostgREST returns at most 1000 rows per request: page with .range(). */
async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await pagina(desde, desde + 999);
    if (error) throw error;
    const lote = (data ?? []) as T[];
    filas.push(...lote);
    if (lote.length < 1000) return filas;
  }
}

interface ContactoMini {
  first_name: string;
  last_name: string;
  departments?: { name: string } | null;
}

const nombreDe = (c: ContactoMini | null | undefined) => (c ? `${c.first_name} ${c.last_name}`.replace(/\s+/g, " ").trim() : "Colaborador");

/** The logged-in person's ACTIVE Agenda contact (only they may ask to buy). */
async function colaborador(admin: Admin, email: string | undefined) {
  if (!email) return null;
  const patron = email.trim().replace(/[\\%_]/g, (m) => `\\${m}`);
  const { data } = await admin
    .from("contacts")
    .select("id, first_name, last_name, email, hire_date, status")
    .ilike("email", patron)
    .eq("status", "active")
    .limit(1);
  const c = (data?.[0] ?? null) as { id: string; first_name: string; last_name: string; email: string | null; hire_date: string | null } | null;
  return c ? { id: c.id, nombre: nombreDe(c), email: c.email, ingreso: c.hire_date } : null;
}

/** Display names of app users: their Agenda contact's name, else full name / email. */
async function nombresUsuarios(admin: Admin, ids: string[]): Promise<Map<string, string>> {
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

/** Active users whose profile has the flag on venta_activos (TI = can_edit, approvers = can_authorize). */
async function usuariosConPermiso(admin: Admin, flag: "can_edit" | "can_authorize"): Promise<{ id: string; email: string }[]> {
  const { data: modulo } = await admin.from("modules").select("id").eq("key", "venta_activos").maybeSingle();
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
async function avisar(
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

async function eventoVenta(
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

async function eventoInventario(admin: Admin, appUserId: string | null, activoId: string, detalle: string) {
  const { error } = await admin.from("inv_eventos").insert({ activo_id: activoId, tipo: "venta", detalle, app_user_id: appUserId });
  if (error) console.error("Venta de activos: no se pudo registrar en el historial del equipo:", error.message);
}

function revalidar() {
  revalidatePath("/venta-activos");
  revalidatePath("/inventario-ti");
}

/** "Laptop Latitude 5440": the asset's name plus its model when the name doesn't already say it. */
function nombreEquipo(a: { nombre: string; modelo: string | null } | null | undefined): string {
  if (!a) return "Equipo";
  if (a.modelo && !a.nombre.toLowerCase().includes(a.modelo.toLowerCase())) return `${a.nombre} ${a.modelo}`;
  return a.nombre;
}

// ── Reading ─────────────────────────────────────────────────────────────────

interface ActivoEmb {
  id: string;
  etiqueta: string;
  nombre: string;
  modelo: string | null;
  modelo_id: string | null;
  categoria_id: string | null;
  fecha_compra: string | null;
  costo: number | string | null;
  estado: string;
}

const ACTIVO_EMB = "id, etiqueta, nombre, modelo, modelo_id, categoria_id, fecha_compra, costo, estado";

interface PublicacionRow {
  id: string;
  numero: string;
  activo_id: string;
  precio: number | string;
  cuotas_max: number;
  condicion: Condicion;
  nota: string | null;
  cierra_el: string;
  estado: EstadoPublicacion;
  created_at: string;
  inv_activos: ActivoEmb | null;
}

const PUBLICACION_SELECT = `id, numero, activo_id, precio, cuotas_max, condicion, nota, cierra_el, estado, created_at, inv_activos!activo_id(${ACTIVO_EMB})`;

interface SolicitudRow {
  id: string;
  publicacion_id: string;
  contacto_id: string;
  app_user_id: string;
  cuotas: number;
  estado: EstadoSolicitud;
  created_at: string;
  contacts: ContactoMini | null;
}

const SOLICITUD_SELECT = "id, publicacion_id, contacto_id, app_user_id, cuotas, estado, created_at, contacts!contacto_id(first_name, last_name, departments(name))";

interface VentaRow {
  id: string;
  numero: string;
  publicacion_id: string;
  activo_id: string;
  contacto_id: string;
  app_user_id: string;
  precio: number | string;
  cuotas: number;
  forma: "adjudicacion" | "sorteo";
  estado: EstadoVenta;
  created_at: string;
  aprobada_at: string | null;
  entregada_at: string | null;
  contacts: ContactoMini | null;
  inv_activos: { etiqueta: string; nombre: string; modelo: string | null } | null;
  venta_publicaciones: { numero: string } | null;
}

const VENTA_SELECT =
  "id, numero, publicacion_id, activo_id, contacto_id, app_user_id, precio, cuotas, forma, estado, created_at, aprobada_at, entregada_at, contacts!contacto_id(first_name, last_name, departments(name)), inv_activos!activo_id(etiqueta, nombre, modelo), venta_publicaciones!publicacion_id(numero)";

interface SorteoRow {
  id: string;
  publicacion_id: string;
  semilla: string;
  algoritmo: string;
  participantes: { solicitudId: string; nombre: string; solicitadoAt: string }[];
  ganador_solicitud_id: string;
  realizado_por: string | null;
  realizado_at: string;
}

/** Everything the page needs for the viewer; null without "Ver" on venta_activos. */
export async function cargarVenta(): Promise<DatosVenta | null> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.ver && !permisos.gestionar && !permisos.aprobar)) return null;
  const esAdmin = permisos.gestionar || permisos.aprobar;
  const admin = createAdminClient();

  const [yo, abiertasRows, { data: cats }, { data: mods }] = await Promise.all([
    colaborador(admin, user.email),
    todas<PublicacionRow>((d, h) =>
      admin.from("venta_publicaciones").select(PUBLICACION_SELECT).eq("estado", "abierta").order("cierra_el").order("created_at").range(d, h),
    ),
    admin.from("inv_categorias").select("id, nombre, vida_util_meses, icono"),
    admin.from("inv_modelos").select("id, foto_path"),
  ]);
  const categoria = new Map(
    ((cats ?? []) as { id: string; nombre: string; vida_util_meses: number | null; icono: string }[]).map((c) => [c.id, c]),
  );
  const fotoPath = new Map(((mods ?? []) as { id: string; foto_path: string | null }[]).map((m) => [m.id, m.foto_path]));

  // Solicitudes: TI needs them all (history of each publication); everyone
  // else only the active ones (counts and their own).
  const solicitudesRows = await todas<SolicitudRow>((d, h) => {
    const q = admin.from("venta_solicitudes").select(SOLICITUD_SELECT).order("created_at").range(d, h);
    return esAdmin ? q : q.eq("estado", "activa");
  });
  const activas = solicitudesRows.filter((s) => s.estado === "activa");
  const esMia = (s: { contacto_id: string; app_user_id: string }) => (yo ? s.contacto_id === yo.id : s.app_user_id === user.id);

  // Admin-only reads, in parallel.
  const [otrasRows, ventasRows, sorteosRows, ajustesRow, elegiblesRows] = esAdmin
    ? await Promise.all([
        abiertasRows.length >= LIMITE_PUBLICACIONES_ADMIN
          ? Promise.resolve([] as PublicacionRow[])
          : admin
              .from("venta_publicaciones")
              .select(PUBLICACION_SELECT)
              .neq("estado", "abierta")
              .order("created_at", { ascending: false })
              .limit(LIMITE_PUBLICACIONES_ADMIN - abiertasRows.length)
              .then(({ data }) => (data ?? []) as unknown as PublicacionRow[]),
        todas<VentaRow>((d, h) => admin.from("venta_ventas").select(VENTA_SELECT).order("created_at", { ascending: false }).range(d, h)),
        todas<SorteoRow>((d, h) => admin.from("venta_sorteos").select("*").order("realizado_at").range(d, h)),
        admin
          .from("venta_ajustes")
          .select("porcentaje_minimo, dias_cierre")
          .eq("id", true)
          .maybeSingle()
          .then(({ data }) => data as { porcentaje_minimo: number; dias_cierre: number } | null),
        todas<ActivoEmb>((d, h) =>
          admin
            .from("inv_activos")
            .select(ACTIVO_EMB)
            .in("estado", ESTADOS_ELEGIBLES)
            .is("contacto_id", null)
            .is("puesto", null)
            .order("etiqueta")
            .range(d, h),
        ),
      ])
    : [[] as PublicacionRow[], [] as VentaRow[], [] as SorteoRow[], null, [] as ActivoEmb[]];

  // My purchases (any state); TI already has every sale loaded.
  const misVentasRows: VentaRow[] = esAdmin
    ? ventasRows.filter(esMia)
    : (((
        await (yo
          ? admin.from("venta_ventas").select(VENTA_SELECT).eq("contacto_id", yo.id)
          : admin.from("venta_ventas").select(VENTA_SELECT).eq("app_user_id", user.id)
        ).order("created_at", { ascending: false })
      ).data ?? []) as unknown as VentaRow[]);

  const publicacionesAdmin = esAdmin ? [...abiertasRows, ...otrasRows] : [];

  // One batch of signed photo URLs for everything shown.
  const activosVistos = [...abiertasRows, ...publicacionesAdmin].map((p) => p.inv_activos).concat(elegiblesRows);
  const paths = [...new Set(activosVistos.map((a) => (a?.modelo_id ? fotoPath.get(a.modelo_id) : null)).filter((p): p is string => !!p))];
  const fotoUrl = new Map<string, string>();
  if (paths.length) {
    const { data } = await admin.storage.from("inventario-modelos").createSignedUrls(paths, 3600);
    for (const d of data ?? []) if (d.path && d.signedUrl) fotoUrl.set(d.path, d.signedUrl);
  }
  const foto = (a: ActivoEmb | null) => {
    const p = a?.modelo_id ? fotoPath.get(a.modelo_id) : null;
    return p ? (fotoUrl.get(p) ?? null) : null;
  };
  const cat = (a: ActivoEmb | null) => (a?.categoria_id ? categoria.get(a.categoria_id) : undefined);
  const costoDe = (a: ActivoEmb | null) => (a?.costo == null ? null : Number(a.costo));
  const librosDe = (a: ActivoEmb | null) =>
    a ? (valorEnLibros({ costo: costoDe(a), fechaCompra: a.fecha_compra, vidaUtilMeses: cat(a)?.vida_util_meses ?? null })?.valor ?? null) : null;

  const interesados = new Map<string, number>();
  for (const s of activas) interesados.set(s.publicacion_id, (interesados.get(s.publicacion_id) ?? 0) + 1);

  const base = (p: PublicacionRow): Omit<PublicacionCatalogo, "miSolicitud"> => {
    const a = p.inv_activos;
    return {
      id: p.id,
      numero: p.numero,
      activoId: p.activo_id,
      etiqueta: a?.etiqueta ?? "—",
      nombre: a?.nombre ?? "Equipo",
      modelo: a?.modelo ?? null,
      categoria: cat(a)?.nombre ?? null,
      icono: cat(a)?.icono ?? "otro",
      anioCompra: a?.fecha_compra ? Number(a.fecha_compra.slice(0, 4)) : null,
      fotoUrl: foto(a),
      condicion: p.condicion,
      nota: p.nota,
      precio: Number(p.precio),
      cuotasMax: p.cuotas_max,
      cierraEl: p.cierra_el,
      interesados: interesados.get(p.id) ?? 0,
    };
  };

  const catalogo: PublicacionCatalogo[] = abiertasRows.map((p) => {
    const mia = activas.find((s) => s.publicacion_id === p.id && esMia(s));
    return { ...base(p), miSolicitud: mia ? { id: mia.id, cuotas: mia.cuotas } : null };
  });

  const abiertaPorId = new Map(abiertasRows.map((p) => [p.id, p]));
  const misSolicitudes: MiSolicitudAbierta[] = activas
    .filter(esMia)
    .flatMap((s) => {
      const p = abiertaPorId.get(s.publicacion_id);
      if (!p) return [];
      return [
        {
          solicitudId: s.id,
          publicacionId: p.id,
          nombre: p.inv_activos?.nombre ?? "Equipo",
          modelo: p.inv_activos?.modelo ?? null,
          precio: Number(p.precio),
          cuotas: s.cuotas,
          cierraEl: p.cierra_el,
          solicitadoAt: s.created_at,
        },
      ];
    });

  const misCompras: MiCompra[] = misVentasRows.map((v) => ({
    ventaId: v.id,
    numero: v.numero,
    nombre: v.inv_activos?.nombre ?? "Equipo",
    modelo: v.inv_activos?.modelo ?? null,
    precio: Number(v.precio),
    cuotas: v.cuotas,
    estado: v.estado,
    // The latest step reached: delivered, approved, else awarded.
    fecha: v.entregada_at ?? v.aprobada_at ?? v.created_at,
  }));

  const datos: DatosVenta = { permisos, esColaborador: !!yo, catalogo, misSolicitudes, misCompras, admin: null };
  if (!esAdmin) return datos;

  // ── Admin ──
  const ajustes = { porcentajeMinimo: ajustesRow?.porcentaje_minimo ?? 10, diasCierre: ajustesRow?.dias_cierre ?? 10 };
  const nombresSorteo = await nombresUsuarios(admin, sorteosRows.map((s) => s.realizado_por ?? ""));

  const solicitudesDe = new Map<string, SolicitudRow[]>();
  for (const s of solicitudesRows) solicitudesDe.set(s.publicacion_id, [...(solicitudesDe.get(s.publicacion_id) ?? []), s]);
  const sorteoDe = new Map<string, SorteoRow>();
  for (const s of sorteosRows) sorteoDe.set(s.publicacion_id, s); // ordered by date: the latest wins
  const ventaDe = new Map<string, VentaRow>();
  for (const v of [...ventasRows].reverse()) ventaDe.set(v.publicacion_id, v); // newest last → kept

  const aInteresado = (s: SolicitudRow): Interesado => ({
    solicitudId: s.id,
    contactoId: s.contacto_id,
    nombre: nombreDe(s.contacts),
    departamento: s.contacts?.departments?.name ?? null,
    solicitadoAt: s.created_at,
    cuotas: s.cuotas,
    estado: s.estado,
  });

  const publicaciones: PublicacionAdmin[] = publicacionesAdmin
    .sort((x, y) => Number(y.estado === "abierta") - Number(x.estado === "abierta") || y.created_at.localeCompare(x.created_at))
    .slice(0, LIMITE_PUBLICACIONES_ADMIN)
    .map((p) => {
      const sols = solicitudesDe.get(p.id) ?? [];
      const v = ventaDe.get(p.id);
      const so = sorteoDe.get(p.id);
      const sorteo: SorteoRegistro | null = so
        ? {
            semilla: so.semilla,
            algoritmo: so.algoritmo,
            realizadoAt: so.realizado_at,
            realizadoPor: so.realizado_por ? (nombresSorteo.get(so.realizado_por) ?? null) : null,
            participantes: so.participantes ?? [],
            ganadorSolicitudId: so.ganador_solicitud_id,
          }
        : null;
      return {
        ...base(p),
        estado: p.estado,
        costo: costoDe(p.inv_activos),
        valorLibros: librosDe(p.inv_activos),
        publicadoAt: p.created_at,
        solicitudes: [...sols.filter((s) => s.estado === "activa"), ...sols.filter((s) => s.estado !== "activa")].map(aInteresado),
        venta: v ? { id: v.id, numero: v.numero, estado: v.estado } : null,
        sorteo,
      };
    });

  const elegibles: Elegible[] = elegiblesRows.map((a) => {
    const costo = costoDe(a);
    const valorLibros = librosDe(a);
    const precio = precioSugerido(costo, valorLibros, ajustes.porcentajeMinimo);
    return {
      activoId: a.id,
      etiqueta: a.etiqueta,
      nombre: a.nombre,
      modelo: a.modelo,
      categoria: cat(a)?.nombre ?? null,
      icono: cat(a)?.icono ?? "otro",
      estado: a.estado,
      fotoUrl: foto(a),
      fechaCompra: a.fecha_compra,
      costo,
      valorLibros,
      precioSugerido: precio,
      cuotasSugeridas: cuotasSugeridas(precio ?? 0),
    };
  });

  const aVentaResumen = (v: VentaRow): VentaResumen => ({
    id: v.id,
    numero: v.numero,
    publicacionId: v.publicacion_id,
    publicacionNumero: v.venta_publicaciones?.numero ?? "—",
    activoId: v.activo_id,
    etiqueta: v.inv_activos?.etiqueta ?? "—",
    nombre: v.inv_activos?.nombre ?? "Equipo",
    modelo: v.inv_activos?.modelo ?? null,
    contactoId: v.contacto_id,
    comprador: nombreDe(v.contacts),
    departamento: v.contacts?.departments?.name ?? null,
    precio: Number(v.precio),
    cuotas: v.cuotas,
    forma: v.forma,
    estado: v.estado,
    creadaAt: v.created_at,
    aprobadaAt: v.aprobada_at,
    entregadaAt: v.entregada_at,
  });

  const anio = hoyRD().slice(0, 4);
  const vendidas = ventasRows.filter((v) => (v.estado === "entregada" || v.estado === "en_descuento") && v.entregada_at && anioRD(v.entregada_at) === anio);
  const abiertasIds = new Set(abiertasRows.map((p) => p.id));
  const kpis: KpisVenta = {
    publicados: abiertasRows.length,
    solicitudes: activas.filter((s) => abiertasIds.has(s.publicacion_id)).length,
    porAprobar: ventasRows.filter((v) => v.estado === "por_aprobar").length,
    vendidosAnio: vendidas.length,
    recuperadoAnio: vendidas.reduce((t, v) => t + Number(v.precio), 0),
  };

  datos.admin = { publicaciones, elegibles, ventas: ventasRows.map(aVentaResumen), kpis, ajustes };
  return datos;
}

// ── Publish ─────────────────────────────────────────────────────────────────

export interface PublicarItem {
  activoId: string;
  precio: number;
  cuotasMax: number;
  condicion: Condicion;
  nota: string | null;
  /** YYYY-MM-DD, today or later */
  cierraEl: string;
}

const fechaValida = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const cuotasValidas = (n: number, max = CUOTAS_MAX_LIMITE) => Number.isInteger(n) && n >= 1 && n <= max;

/** TI publishes one or more eligible assets; each becomes "Publicado en venta". */
export async function publicarActivos(items: PublicarItem[]): Promise<Resultado & { publicados?: number }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.gestionar) return { error: SIN_PERMISO };
  if (!Array.isArray(items) || items.length === 0) return { error: "Elige al menos un equipo para publicar." };
  if (items.length > 200) return { error: "Publica como máximo 200 equipos a la vez." };
  const ids = items.map((i) => i.activoId);
  if (new Set(ids).size !== ids.length) return { error: "Hay un equipo repetido en la lista." };

  const hoy = hoyRD();
  for (const i of items) {
    if (!Number.isFinite(i.precio) || i.precio <= 0) return { error: "El precio debe ser mayor que cero." };
    if (!cuotasValidas(i.cuotasMax)) return { error: `Las cuotas máximas deben estar entre 1 y ${CUOTAS_MAX_LIMITE}.` };
    if (!(i.condicion in CONDICIONES)) return { error: "Elige la condición del equipo." };
    if (!fechaValida(i.cierraEl) || i.cierraEl < hoy) return { error: "La fecha de cierre debe ser hoy o una fecha futura." };
    if ((i.nota ?? "").trim().length > NOTA_MAX) return { error: `La nota no puede pasar de ${NOTA_MAX} caracteres.` };
  }

  const admin = createAdminClient();
  const { data: acts } = await admin.from("inv_activos").select("id, etiqueta, nombre, estado, contacto_id, puesto").in("id", ids);
  const activos = new Map(
    ((acts ?? []) as { id: string; etiqueta: string; nombre: string; estado: string; contacto_id: string | null; puesto: string | null }[]).map((a) => [
      a.id,
      a,
    ]),
  );
  for (const i of items) {
    const a = activos.get(i.activoId);
    if (!a) return { error: "Uno de los equipos ya no existe. Recarga la página." };
    if (!ESTADOS_ELEGIBLES.includes(a.estado) || a.contacto_id || a.puesto) {
      return { error: `${a.etiqueta} ya no se puede publicar: solo equipos disponibles, archivados o dañados sin asignar.` };
    }
  }

  let publicados = 0;
  const fallos: string[] = [];
  const ahora = new Date().toISOString();
  for (const i of items) {
    const a = activos.get(i.activoId)!;
    // Claim the asset first (conditional), so a double submit or a delivery
    // in between can't publish it twice or publish a held unit.
    const { data: tomado } = await admin
      .from("inv_activos")
      .update({ estado: "publicado", updated_at: ahora })
      .eq("id", a.id)
      .eq("estado", a.estado)
      .is("contacto_id", null)
      .is("puesto", null)
      .select("id");
    if (!tomado?.length) {
      fallos.push(`${a.etiqueta}: cambió mientras tanto`);
      continue;
    }
    const devolver = () => admin.from("inv_activos").update({ estado: a.estado, updated_at: new Date().toISOString() }).eq("id", a.id).eq("estado", "publicado");
    const { data: numero, error: numError } = await admin.rpc("venta_numero", { p_tipo: "publicacion" });
    if (numError || !numero) {
      await devolver();
      fallos.push(`${a.etiqueta}: no se pudo numerar`);
      continue;
    }
    const { data: pub, error } = await admin
      .from("venta_publicaciones")
      .insert({
        numero,
        activo_id: a.id,
        precio: Math.round(i.precio * 100) / 100,
        cuotas_max: i.cuotasMax,
        condicion: i.condicion,
        nota: (i.nota ?? "").trim() || null,
        cierra_el: i.cierraEl,
        estado: "abierta",
        estado_previo: a.estado,
        publicado_por: user.id,
      })
      .select("id, numero")
      .single();
    if (error || !pub) {
      await devolver();
      fallos.push(`${a.etiqueta}: ${error?.message ?? "no se pudo publicar"}`);
      continue;
    }
    publicados++;
    await Promise.all([
      eventoInventario(admin, user.id, a.id, `Publicado en venta · ${pub.numero}`),
      eventoVenta(admin, user.id, [
        { publicacionId: pub.id, tipo: "publicada", detalle: `${pub.numero} · ${a.etiqueta} · ${formatoRD(i.precio)} · hasta ${textoCuotas(i.cuotasMax)}` },
      ]),
    ]);
  }

  if (publicados > 0) revalidar();
  if (fallos.length) return { publicados, error: `No se publicaron ${fallos.length} equipo(s): ${fallos.join("; ")}.` };
  return { publicados };
}

// ── Employee requests ───────────────────────────────────────────────────────

/** An active employee asks to buy, choosing 1..cuotasMax installments and accepting the conditions. */
export async function solicitarCompra(publicacionId: string, cuotas: number, aceptoCondiciones: boolean): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.ver) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const yo = await colaborador(admin, user.email);
  if (!yo) return { error: "Solo los colaboradores activos pueden solicitar" };
  if (aceptoCondiciones !== true) return { error: "Debes aceptar las condiciones de la venta." };

  const { data: p } = await admin
    .from("venta_publicaciones")
    .select("id, numero, activo_id, precio, cuotas_max, cierra_el, estado, inv_activos!activo_id(nombre, modelo)")
    .eq("id", publicacionId)
    .maybeSingle();
  const pub = p as unknown as
    | { id: string; numero: string; activo_id: string; precio: number | string; cuotas_max: number; cierra_el: string; estado: string; inv_activos: { nombre: string; modelo: string | null } | null }
    | null;
  if (!pub || pub.estado !== "abierta") return { error: "Este equipo ya no está disponible." };
  if (pub.cierra_el < hoyRD()) return { error: "Las solicitudes para este equipo ya cerraron." };
  if (!cuotasValidas(cuotas, pub.cuotas_max)) return { error: `Elige entre 1 y ${pub.cuotas_max} cuotas.` };

  const { data: previas } = await admin
    .from("venta_ventas")
    .select("entregada_at")
    .eq("contacto_id", yo.id)
    .in("estado", ["entregada", "en_descuento"]);
  const motivos = motivosNoElegible({
    contactoId: yo.id,
    ingreso: yo.ingreso,
    comprasPrevias: ((previas ?? []) as { entregada_at: string | null }[]).map((v) => v.entregada_at).filter((x): x is string => !!x),
  });
  if (motivos.length) return { error: motivos[0] };

  const { data: sol, error } = await admin
    .from("venta_solicitudes")
    .insert({
      publicacion_id: pub.id,
      contacto_id: yo.id,
      app_user_id: user.id,
      cuotas,
      acepto_condiciones_at: new Date().toISOString(),
      estado: "activa",
    })
    .select("id")
    .single();
  if (error || !sol) {
    if (error?.code === "23505" || error?.message.includes("venta_solicitudes_una_activa")) return { error: "Ya solicitaste este equipo" };
    return { error: error?.message ?? "No se pudo enviar la solicitud." };
  }

  const equipo = nombreEquipo(pub.inv_activos);
  const precio = Number(pub.precio);
  await eventoVenta(admin, user.id, [{ publicacionId: pub.id, tipo: "solicitud", detalle: `${yo.nombre} · ${textoCuotas(cuotas)}` }]);
  await avisar(admin, [user.id], {
    titulo: "Solicitud recibida",
    cuerpo: `${equipo} · ${formatoRD(precio)} en ${textoCuotas(cuotas)}`,
    ruta: URL_MIS_COMPRAS,
    email: {
      asunto: `Solicitud recibida · ${equipo}`,
      titulo: "Recibimos tu solicitud",
      parrafos: [
        `Hola, ${yo.nombre}. Recibimos tu solicitud para comprar ${equipo} (${pub.numero}) por ${formatoRD(precio)}, a pagar en ${textoCuotas(cuotas)} por descuento de nómina.`,
        `Las solicitudes cierran el ${pub.cierra_el}. Después, el Departamento de Tecnología adjudicará el equipo y te avisaremos el resultado. Puedes retirar tu solicitud mientras la publicación esté abierta.`,
      ],
      cta: "Ver mis compras",
    },
  });
  const ti = (await usuariosConPermiso(admin, "can_edit").catch(() => [])).map((u) => u.id).filter((id) => id !== user.id);
  await avisar(admin, ti, {
    titulo: `Nueva solicitud · ${equipo}`,
    cuerpo: `${yo.nombre} · ${textoCuotas(cuotas)} · ${pub.numero}`,
    ruta: `/venta-activos?tab=solicitudes&publicacion=${pub.id}`,
  });
  revalidar();
  return {};
}

/** The employee withdraws their own request while the publication is open. */
export async function retirarSolicitud(solicitudId: string): Promise<Resultado> {
  const { user } = await sesion();
  if (!user) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { data } = await admin
    .from("venta_solicitudes")
    .select("id, publicacion_id, app_user_id, contacto_id, estado, venta_publicaciones!publicacion_id(estado)")
    .eq("id", solicitudId)
    .maybeSingle();
  const s = data as unknown as { id: string; publicacion_id: string; app_user_id: string; contacto_id: string; estado: string; venta_publicaciones: { estado: string } | null } | null;
  const yo = s && s.app_user_id !== user.id ? await colaborador(admin, user.email) : null;
  if (!s || (s.app_user_id !== user.id && yo?.id !== s.contacto_id)) return { error: "No encontramos esa solicitud." };
  if (s.estado !== "activa") return { error: "Esta solicitud ya no está activa." };
  if (s.venta_publicaciones?.estado !== "abierta") return { error: "La publicación ya cerró: no se puede retirar la solicitud." };

  const { data: hecho } = await admin
    .from("venta_solicitudes")
    .update({ estado: "retirada", updated_at: new Date().toISOString() })
    .eq("id", s.id)
    .eq("estado", "activa")
    .select("id");
  if (!hecho?.length) return { error: "Esta solicitud ya no está activa." };
  await eventoVenta(admin, user.id, [{ publicacionId: s.publicacion_id, tipo: "solicitud_retirada" }]);
  revalidar();
  return {};
}

// ── TI: manage an open publication ─────────────────────────────────────────

async function publicacionAbierta(admin: Admin, id: string) {
  const { data } = await admin
    .from("venta_publicaciones")
    .select("id, numero, activo_id, precio, cuotas_max, cierra_el, estado, inv_activos!activo_id(etiqueta, nombre, modelo)")
    .eq("id", id)
    .maybeSingle();
  return data as unknown as {
    id: string;
    numero: string;
    activo_id: string;
    precio: number | string;
    cuotas_max: number;
    cierra_el: string;
    estado: EstadoPublicacion;
    inv_activos: { etiqueta: string; nombre: string; modelo: string | null } | null;
  } | null;
}

/** TI changes an open publication's maximum installments; requests above it come down and their people are told. */
export async function cambiarCuotasMax(publicacionId: string, cuotasMax: number): Promise<Resultado & { ajustadas?: number }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.gestionar) return { error: SIN_PERMISO };
  if (!cuotasValidas(cuotasMax)) return { error: `Las cuotas máximas deben estar entre 1 y ${CUOTAS_MAX_LIMITE}.` };
  const admin = createAdminClient();
  const pub = await publicacionAbierta(admin, publicacionId);
  if (!pub || pub.estado !== "abierta") return { error: "Esta publicación ya no está abierta." };

  const { data: hecho } = await admin
    .from("venta_publicaciones")
    .update({ cuotas_max: cuotasMax, updated_at: new Date().toISOString() })
    .eq("id", pub.id)
    .eq("estado", "abierta")
    .select("id");
  if (!hecho?.length) return { error: "Esta publicación ya no está abierta." };

  const { data: sols } = await admin.from("venta_solicitudes").select("id, cuotas, app_user_id").eq("publicacion_id", pub.id).eq("estado", "activa");
  const activas = (sols ?? []) as { id: string; cuotas: number; app_user_id: string }[];
  const cambios = ajustarCuotas(activas, cuotasMax);
  const avisados: string[] = [];
  for (const c of cambios) {
    const { data: ok } = await admin
      .from("venta_solicitudes")
      .update({ cuotas: c.ahora, updated_at: new Date().toISOString() })
      .eq("id", c.id)
      .eq("estado", "activa")
      .select("id");
    if (ok?.length) avisados.push(activas.find((s) => s.id === c.id)!.app_user_id);
  }

  await eventoVenta(admin, user.id, [
    {
      publicacionId: pub.id,
      tipo: "cuotas",
      detalle: `Cuotas máximas: ${pub.cuotas_max} → ${cuotasMax}${avisados.length ? ` · ${avisados.length} solicitud(es) ajustada(s)` : ""}`,
    },
  ]);
  if (avisados.length) {
    const equipo = nombreEquipo(pub.inv_activos);
    const texto = `${equipo}: ahora se puede pagar en hasta ${textoCuotas(cuotasMax)}; tu solicitud quedó en ${textoCuotas(cuotasMax)}.`;
    await avisar(admin, avisados, {
      titulo: "Cambiaron las cuotas de tu solicitud",
      cuerpo: texto,
      ruta: URL_MIS_COMPRAS,
      email: { asunto: `Cuotas ajustadas · ${equipo}`, titulo: "Cambiaron las cuotas de tu solicitud", parrafos: [texto], cta: "Ver mis compras" },
    });
  }
  revalidar();
  return { ajustadas: avisados.length };
}

/**
 * Award an open publication (already claimed: estado 'adjudicada') to one of
 * its active requests: the sale pending approval, the winner and the others'
 * requests, events and notices. Shared by adjudicar and sortear.
 */
async function otorgar(
  admin: Admin,
  ctx: {
    pub: NonNullable<Awaited<ReturnType<typeof publicacionAbierta>>>;
    solicitudId: string;
    appUserId: string;
    forma: "adjudicacion" | "sorteo";
    sorteoId: string | null;
  },
): Promise<Resultado & { ventaId?: string; ganador?: string }> {
  const { pub } = ctx;
  const ahora = () => new Date().toISOString();
  const reabrir = () =>
    admin.from("venta_publicaciones").update({ estado: "abierta", adjudicada_at: null, updated_at: ahora() }).eq("id", pub.id).eq("estado", "adjudicada");

  const { data: g } = await admin
    .from("venta_solicitudes")
    .update({ estado: "ganadora", updated_at: ahora() })
    .eq("id", ctx.solicitudId)
    .eq("publicacion_id", pub.id)
    .eq("estado", "activa")
    .select("id, contacto_id, app_user_id, cuotas, contacts!contacto_id(first_name, last_name)");
  const ganadora = (g?.[0] ?? null) as unknown as { id: string; contacto_id: string; app_user_id: string; cuotas: number; contacts: ContactoMini | null } | null;
  if (!ganadora) {
    await reabrir();
    return { error: "Esa solicitud ya no está activa. Recarga la página." };
  }
  const deshacerGanadora = () => admin.from("venta_solicitudes").update({ estado: "activa", updated_at: ahora() }).eq("id", ganadora.id).eq("estado", "ganadora");

  const { data: numero, error: numError } = await admin.rpc("venta_numero", { p_tipo: "venta" });
  const { data: venta, error } =
    numError || !numero
      ? { data: null, error: numError ?? { message: "No se pudo numerar la venta." } }
      : await admin
          .from("venta_ventas")
          .insert({
            numero,
            publicacion_id: pub.id,
            solicitud_id: ganadora.id,
            activo_id: pub.activo_id,
            contacto_id: ganadora.contacto_id,
            app_user_id: ganadora.app_user_id,
            precio: Number(pub.precio),
            cuotas: ganadora.cuotas,
            forma: ctx.forma,
            sorteo_id: ctx.sorteoId,
            estado: "por_aprobar",
            adjudicada_por: ctx.appUserId,
          })
          .select("id, numero")
          .single();
  if (error || !venta) {
    await deshacerGanadora();
    await reabrir();
    return { error: `No se pudo crear la venta: ${error?.message ?? "error desconocido"}` };
  }

  const { data: otras } = await admin
    .from("venta_solicitudes")
    .update({ estado: "no_adjudicada", updated_at: ahora() })
    .eq("publicacion_id", pub.id)
    .eq("estado", "activa")
    .select("app_user_id");
  const perdedores = ((otras ?? []) as { app_user_id: string }[]).map((o) => o.app_user_id);

  const comprador = nombreDe(ganadora.contacts);
  const equipo = nombreEquipo(pub.inv_activos);
  const precio = Number(pub.precio);
  const como = ctx.forma === "sorteo" ? "por sorteo" : "por adjudicación";
  await Promise.all([
    eventoVenta(admin, ctx.appUserId, [
      { publicacionId: pub.id, ventaId: venta.id, tipo: ctx.forma === "sorteo" ? "sorteo" : "adjudicada", detalle: `${venta.numero} · ${comprador} · ${como}` },
    ]),
    eventoInventario(admin, ctx.appUserId, pub.activo_id, `Adjudicado a ${comprador} ${como} · ${venta.numero} · pendiente de aprobación`),
  ]);

  await avisar(admin, [ganadora.app_user_id], {
    titulo: `¡Te adjudicaron ${equipo}!`,
    cuerpo: `Pendiente de aprobación · ${formatoRD(precio)} en ${textoCuotas(ganadora.cuotas)}`,
    ruta: URL_MIS_COMPRAS,
    email: {
      asunto: `¡Te adjudicaron ${equipo}!`,
      titulo: `¡Te adjudicaron ${equipo}!`,
      parrafos: [
        `Hola, ${comprador}. El equipo ${equipo} (${pub.numero}) se te adjudicó ${como}: venta ${venta.numero} por ${formatoRD(precio)} en ${textoCuotas(ganadora.cuotas)} por descuento de nómina.`,
        "La venta está pendiente de aprobación. Te avisaremos cuando se apruebe y el equipo esté listo para retirar.",
      ],
      cta: "Ver mis compras",
    },
  });
  await avisar(admin, perdedores, {
    titulo: `${equipo} se adjudicó a otra persona`,
    cuerpo: "Gracias por tu interés. Revisa el catálogo para otros equipos.",
    ruta: "/venta-activos",
    email: {
      asunto: `${equipo} se adjudicó a otra persona`,
      titulo: `${equipo} se adjudicó a otra persona`,
      parrafos: [`El equipo ${equipo} (${pub.numero}) que solicitaste se adjudicó a otra persona ${como}.`, "Gracias por tu interés. Revisa el catálogo: hay otros equipos disponibles."],
      cta: "Ver el catálogo",
    },
  });
  const aprobadores = (await usuariosConPermiso(admin, "can_authorize").catch(() => [])).map((u) => u.id);
  await avisar(admin, aprobadores, {
    titulo: `Venta por aprobar · ${venta.numero}`,
    cuerpo: `${equipo} · ${comprador} · ${formatoRD(precio)} en ${textoCuotas(ganadora.cuotas)}`,
    ruta: "/venta-activos?tab=ventas",
  });

  return { ventaId: venta.id, ganador: comprador };
}

/** Claim an open publication for an award (double-click safe): true when this call got it. */
async function reclamar(admin: Admin, publicacionId: string): Promise<boolean> {
  const ahora = new Date().toISOString();
  const { data } = await admin
    .from("venta_publicaciones")
    .update({ estado: "adjudicada", adjudicada_at: ahora, updated_at: ahora })
    .eq("id", publicacionId)
    .eq("estado", "abierta")
    .select("id");
  return !!data?.length;
}

/** TI awards an open publication to one of its active requests → a sale pending approval. */
export async function adjudicar(publicacionId: string, solicitudId: string): Promise<Resultado & { ventaId?: string }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.gestionar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const pub = await publicacionAbierta(admin, publicacionId);
  if (!pub || pub.estado !== "abierta") return { error: "Esta publicación ya no está abierta." };
  const { data: s } = await admin.from("venta_solicitudes").select("id, publicacion_id, estado").eq("id", solicitudId).maybeSingle();
  if (!s || s.publicacion_id !== pub.id || s.estado !== "activa") return { error: "Esa solicitud ya no está activa. Recarga la página." };

  if (!(await reclamar(admin, pub.id))) return { error: "Esta publicación ya no está abierta." };
  const r = await otorgar(admin, { pub, solicitudId, appUserId: user.id, forma: "adjudicacion", sorteoId: null });
  revalidar();
  return r.error ? { error: r.error } : { ventaId: r.ventaId };
}

/** TI raffles among the active requests (auditable: seed, date, ordered participants are stored). */
export async function sortear(publicacionId: string): Promise<Resultado & { ventaId?: string; ganador?: string }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.gestionar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const pub = await publicacionAbierta(admin, publicacionId);
  if (!pub || pub.estado !== "abierta") return { error: "Esta publicación ya no está abierta." };

  const { data: sols } = await admin
    .from("venta_solicitudes")
    .select("id, created_at, contacts!contacto_id(first_name, last_name)")
    .eq("publicacion_id", pub.id)
    .eq("estado", "activa");
  const filas = (sols ?? []) as unknown as { id: string; created_at: string; contacts: ContactoMini | null }[];
  if (!filas.length) return { error: "No hay solicitudes activas para sortear." };
  const participantes: Participante[] = ordenarParticipantes(filas.map((f) => ({ solicitudId: f.id, nombre: nombreDe(f.contacts), solicitadoAt: f.created_at })));
  const semilla = randomBytes(32).toString("hex");
  const { ganador } = ganadorSorteo(semilla, participantes);

  if (!(await reclamar(admin, pub.id))) return { error: "Esta publicación ya no está abierta." };
  const { data: sorteo, error } = await admin
    .from("venta_sorteos")
    .insert({
      publicacion_id: pub.id,
      semilla,
      algoritmo: ALGORITMO_SORTEO,
      participantes,
      ganador_solicitud_id: ganador.solicitudId,
      realizado_por: user.id,
    })
    .select("id")
    .single();
  if (error || !sorteo) {
    await admin.from("venta_publicaciones").update({ estado: "abierta", adjudicada_at: null, updated_at: new Date().toISOString() }).eq("id", pub.id).eq("estado", "adjudicada");
    return { error: `No se pudo registrar el sorteo: ${error?.message ?? "error desconocido"}` };
  }

  const r = await otorgar(admin, { pub, solicitudId: ganador.solicitudId, appUserId: user.id, forma: "sorteo", sorteoId: sorteo.id });
  if (r.error) {
    // The award was undone (publication reopened): drop the orphan raffle.
    await admin.from("venta_sorteos").delete().eq("id", sorteo.id);
    return { error: r.error };
  }
  revalidar();
  return { ventaId: r.ventaId, ganador: r.ganador ?? ganador.nombre };
}

/** TI withdraws an open publication: the asset goes back to Archivado and requests end. */
export async function retirarPublicacion(publicacionId: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.gestionar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const pub = await publicacionAbierta(admin, publicacionId);
  if (!pub || pub.estado !== "abierta") return { error: "Esta publicación ya no está abierta." };

  const ahora = new Date().toISOString();
  const { data: hecho } = await admin
    .from("venta_publicaciones")
    .update({ estado: "retirada", updated_at: ahora })
    .eq("id", pub.id)
    .eq("estado", "abierta")
    .select("id");
  if (!hecho?.length) return { error: "Esta publicación ya no está abierta." };

  await admin.from("inv_activos").update({ estado: "archivado", updated_at: ahora }).eq("id", pub.activo_id).eq("estado", "publicado");
  const { data: cerradas } = await admin
    .from("venta_solicitudes")
    .update({ estado: "no_adjudicada", updated_at: ahora })
    .eq("publicacion_id", pub.id)
    .eq("estado", "activa")
    .select("app_user_id");
  const afectados = ((cerradas ?? []) as { app_user_id: string }[]).map((c) => c.app_user_id);

  await Promise.all([
    eventoVenta(admin, user.id, [
      { publicacionId: pub.id, tipo: "retirada", detalle: `${pub.numero} retirada${afectados.length ? ` · ${afectados.length} solicitud(es) cerrada(s)` : ""}` },
    ]),
    eventoInventario(admin, user.id, pub.activo_id, `Retirado de la venta · ${pub.numero} · vuelve a Archivado`),
  ]);
  if (afectados.length) {
    const equipo = nombreEquipo(pub.inv_activos);
    await avisar(admin, afectados, {
      titulo: `${equipo} ya no está a la venta`,
      cuerpo: "El Departamento de Tecnología retiró la publicación; tu solicitud quedó cerrada.",
      ruta: "/venta-activos",
      email: {
        asunto: `${equipo} ya no está a la venta`,
        titulo: `${equipo} ya no está a la venta`,
        parrafos: [`El Departamento de Tecnología retiró la publicación ${pub.numero} de ${equipo}, así que tu solicitud quedó cerrada.`, "Gracias por tu interés. Revisa el catálogo: hay otros equipos disponibles."],
        cta: "Ver el catálogo",
      },
    });
  }
  revalidar();
  return {};
}

/** TI changes the price floor (% of cost) and the default closing window (days). */
export async function guardarAjustesVenta(ajustes: { porcentajeMinimo: number; diasCierre: number }): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.gestionar) return { error: SIN_PERMISO };
  const { porcentajeMinimo, diasCierre } = ajustes ?? ({} as typeof ajustes);
  if (!Number.isInteger(porcentajeMinimo) || porcentajeMinimo < 0 || porcentajeMinimo > 100) return { error: "El porcentaje mínimo debe ser un entero entre 0 y 100." };
  if (!Number.isInteger(diasCierre) || diasCierre < 1 || diasCierre > 90) return { error: "Los días de cierre deben ser un entero entre 1 y 90." };
  const admin = createAdminClient();
  const { error } = await admin
    .from("venta_ajustes")
    .upsert({ id: true, porcentaje_minimo: porcentajeMinimo, dias_cierre: diasCierre, updated_at: new Date().toISOString() });
  if (error) return { error: error.message };
  await eventoVenta(admin, user.id, [{ tipo: "ajustes", detalle: `Precio mínimo ${porcentajeMinimo} % del costo · cierre a ${diasCierre} días` }]);
  revalidar();
  return {};
}
