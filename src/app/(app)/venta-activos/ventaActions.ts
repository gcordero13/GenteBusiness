"use server";

// Venta de activos — Fase B (user, 2026-12-01): approval, preparation
// checklist, delivery with the buyer's signature and the "Acuse de venta",
// and RRHH registering the payroll deduction. CONTRACT shared with the
// screens. Requirements:
// docs/superpowers/specs/2026-12-01-venta-activos-requisitos.md
//
// Permissions: gestionar (Editar on venta_activos, TI), aprobar (Autorizar
// on venta_activos), rrhh (Autorizar on inventario_ti), the buyer
// (venta.app_user_id) and, since Fase C, the publisher of a free article
// (Agregar), who prepares and delivers only the sales of what they published
// (puedeGestionar). Every state change is conditional on the current state,
// so a double click can't apply it twice. Notifications never make an action
// fail.

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatoRD } from "@/lib/inventario/valor";
import { montosCuotas, pasosPara, preparacionCompleta, puedeGestionar, type Condicion, type OrigenVenta, type PasoPreparacion } from "@/lib/venta/reglas";
import type { EstadoVenta, SorteoRegistro, VentaDetalle } from "@/lib/venta/tipos";
import {
  avisar,
  eventoInventario,
  eventoVenta,
  fotosPublicaciones,
  nombreDe,
  nombrePublicacion,
  nombresUsuarios,
  revalidar,
  sesion,
  SIN_PERMISO,
  textoCuotas,
  URL_MIS_COMPRAS,
  usuariosConPermiso,
  type Admin,
} from "./servidor";

export interface Resultado {
  error?: string;
}

const BUCKET = "venta-documentos";
const EMPRESA_POR_DEFECTO = "Sánchez Business & Corp";
const MOTIVO_MAX = 500;
const MAX_FIRMA_BYTES = 300 * 1024;
const MAX_CERTIFICADO_BYTES = 3 * 1024 * 1024;
const TIPOS_CERTIFICADO: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const EXTENSIONES_CERTIFICADO: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

const urlVenta = (id: string) => `/venta-activos?tab=ventas&venta=${id}`;
const urlAcuse = (id: string) => `/venta-activos/acuse/${id}`;

function revalidarVenta(id: string) {
  revalidar();
  revalidatePath(urlAcuse(id));
}

type Checklist = Partial<Record<PasoPreparacion, { hecho_at: string; por: string | null }>>;

interface VentaBase {
  id: string;
  numero: string;
  publicacion_id: string;
  solicitud_id: string;
  /** Null for a free article. */
  activo_id: string | null;
  contacto_id: string;
  app_user_id: string;
  precio: number | string;
  cuotas: number;
  estado: EstadoVenta;
  checklist: Checklist | null;
  certificado_path: string | null;
  updated_at: string;
  contacts: { first_name: string; last_name: string; departments?: { name: string } | null } | null;
  inv_activos: { etiqueta: string; nombre: string; modelo: string | null } | null;
  venta_publicaciones: { numero: string; origen: OrigenVenta; titulo: string | null; publicado_por: string | null } | null;
}

const VENTA_BASE_SELECT =
  "id, numero, publicacion_id, solicitud_id, activo_id, contacto_id, app_user_id, precio, cuotas, estado, checklist, certificado_path, updated_at, contacts!contacto_id(first_name, last_name, departments(name)), inv_activos!activo_id(etiqueta, nombre, modelo), venta_publicaciones!publicacion_id(numero, origen, titulo, publicado_por)";

const origenDe = (v: { venta_publicaciones: { origen: OrigenVenta } | null }): OrigenVenta => (v.venta_publicaciones?.origen === "articulo" ? "articulo" : "inventario");

/** What the sale is of, for messages: the article's title or the equipment's name. */
const nombreVendido = (v: Pick<VentaBase, "venta_publicaciones" | "inv_activos">) =>
  nombrePublicacion({ origen: v.venta_publicaciones?.origen, titulo: v.venta_publicaciones?.titulo, inv_activos: v.inv_activos });

async function ventaBase(admin: Admin, id: string): Promise<VentaBase | null> {
  if (typeof id !== "string" || !id) return null;
  const { data } = await admin.from("venta_ventas").select(VENTA_BASE_SELECT).eq("id", id).maybeSingle();
  return (data ?? null) as unknown as VentaBase | null;
}

/** Conditional update of a sale (double-click safe): true when this call changed it. */
async function cambiarVenta(admin: Admin, id: string, desde: EstadoVenta, cambios: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await admin
    .from("venta_ventas")
    .update({ ...cambios, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("estado", desde)
    .select("id");
  if (error) console.error("Venta de activos: no se pudo actualizar la venta:", error.message);
  return !!data?.length;
}

/** TI plus the publisher of the sale's publication (who prepares an article), minus whoever acted. */
async function gestoresMenos(admin: Admin, yo: string, publicadoPor: string | null | undefined): Promise<string[]> {
  const ti = (await usuariosConPermiso(admin, "can_edit").catch(() => [])).map((u) => u.id);
  return [...new Set([...ti, publicadoPor ?? ""])].filter((id) => id && id !== yo);
}

async function nombreUsuario(admin: Admin, user: { id: string; email?: string }): Promise<string> {
  return (await nombresUsuarios(admin, [user.id]).catch(() => new Map<string, string>())).get(user.id) ?? user.email ?? "Usuario";
}

function identificacion(a: { serie: string | null; imei: string | null; imei2: string | null; mac: string | null }): string | null {
  const partes = [
    a.serie && `S/N ${a.serie}`,
    a.imei && `${a.imei2 ? "IMEI 1" : "IMEI"} ${a.imei}`,
    a.imei2 && `IMEI 2 ${a.imei2}`,
    a.mac && `MAC ${a.mac}`,
  ].filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}

// ── Reading ─────────────────────────────────────────────────────────────────

interface VentaDetalleRow {
  id: string;
  numero: string;
  publicacion_id: string;
  activo_id: string | null;
  contacto_id: string;
  app_user_id: string;
  precio: number | string;
  cuotas: number;
  forma: "adjudicacion" | "sorteo";
  sorteo_id: string | null;
  estado: EstadoVenta;
  created_at: string;
  aprobada_por: string | null;
  aprobada_at: string | null;
  motivo_rechazo: string | null;
  checklist: Checklist | null;
  certificado_path: string | null;
  entregada_at: string | null;
  firma_path: string | null;
  tecnico_nombre: string | null;
  rrhh_registrado_at: string | null;
  rrhh_nombre: string | null;
  contacts: { first_name: string; last_name: string; position: string | null; departments?: { name: string } | null } | null;
  inv_activos: {
    etiqueta: string;
    nombre: string;
    modelo: string | null;
    modelo_id: string | null;
    categoria_id: string | null;
    serie: string | null;
    mac: string | null;
    imei: string | null;
    imei2: string | null;
    company_id: string | null;
  } | null;
  venta_publicaciones: {
    numero: string;
    condicion: Condicion;
    nota: string | null;
    origen: OrigenVenta;
    titulo: string | null;
    categoria: string | null;
    company_id: string | null;
    ubicacion: string | null;
    publicado_por: string | null;
  } | null;
}

const VENTA_DETALLE_SELECT =
  "id, numero, publicacion_id, activo_id, contacto_id, app_user_id, precio, cuotas, forma, sorteo_id, estado, created_at, aprobada_por, aprobada_at, motivo_rechazo, checklist, certificado_path, entregada_at, firma_path, tecnico_nombre, rrhh_registrado_at, rrhh_nombre, contacts!contacto_id(first_name, last_name, position, departments(name)), inv_activos!activo_id(etiqueta, nombre, modelo, modelo_id, categoria_id, serie, mac, imei, imei2, company_id), venta_publicaciones!publicacion_id(numero, condicion, nota, origen, titulo, categoria, company_id, ubicacion, publicado_por)";

/** One sale for TI, approvers, RRHH, the publisher of its publication or the buyer themselves; null otherwise. */
export async function cargarVentaDetalle(ventaId: string): Promise<VentaDetalle | null> {
  const { user, permisos } = await sesion();
  if (!user || typeof ventaId !== "string" || !ventaId) return null;
  const admin = createAdminClient();
  const { data } = await admin.from("venta_ventas").select(VENTA_DETALLE_SELECT).eq("id", ventaId).maybeSingle();
  const v = (data ?? null) as unknown as VentaDetalleRow | null;
  if (!v) return null;
  const pub = v.venta_publicaciones;
  const gestiona = puedeGestionar(permisos, pub?.publicado_por, user.id);
  if (!gestiona && !permisos.aprobar && !permisos.rrhh && v.app_user_id !== user.id) return null;

  const origen: OrigenVenta = pub?.origen === "articulo" ? "articulo" : "inventario";
  const articulo = origen === "articulo";
  const a = v.inv_activos;
  const checklistRow: Checklist = v.checklist ?? {};
  // The seller: the article's company, else the asset's.
  const companyId = articulo ? (pub?.company_id ?? null) : (a?.company_id ?? null);

  const [categoria, empresa, fotoPath, firmaUrl, sorteoRow, eventosRows] = await Promise.all([
    articulo
      ? Promise.resolve(pub?.categoria?.trim() || null)
      : a?.categoria_id
      ? admin
          .from("inv_categorias")
          .select("nombre")
          .eq("id", a.categoria_id)
          .maybeSingle()
          .then(({ data: c }) => (c as { nombre: string } | null)?.nombre ?? null)
      : Promise.resolve(null),
    companyId
      ? admin
          .from("companies")
          .select("name")
          .eq("id", companyId)
          .maybeSingle()
          .then(({ data: c }) => (c as { name: string | null } | null)?.name ?? null)
      : Promise.resolve(null),
    a?.modelo_id
      ? admin
          .from("inv_modelos")
          .select("foto_path")
          .eq("id", a.modelo_id)
          .maybeSingle()
          .then(({ data: m }) => (m as { foto_path: string | null } | null)?.foto_path ?? null)
      : Promise.resolve(null),
    v.firma_path
      ? admin.storage
          .from(BUCKET)
          .createSignedUrl(v.firma_path, 3600)
          .then(({ data: d }) => d?.signedUrl ?? null)
      : Promise.resolve(null),
    v.forma === "sorteo" && v.sorteo_id
      ? admin
          .from("venta_sorteos")
          .select("semilla, algoritmo, participantes, ganador_solicitud_id, realizado_por, realizado_at")
          .eq("id", v.sorteo_id)
          .maybeSingle()
          .then(
            ({ data: s }) =>
              s as {
                semilla: string;
                algoritmo: string;
                participantes: SorteoRegistro["participantes"] | null;
                ganador_solicitud_id: string;
                realizado_por: string | null;
                realizado_at: string;
              } | null,
          )
      : Promise.resolve(null),
    admin
      .from("venta_eventos")
      .select("id, tipo, detalle, app_user_id, created_at")
      .or(`venta_id.eq.${v.id},publicacion_id.eq.${v.publicacion_id}`)
      .order("created_at")
      .limit(500)
      .then(({ data: e }) => (e ?? []) as { id: string; tipo: string; detalle: string | null; app_user_id: string | null; created_at: string }[]),
  ]);

  // The publication's own photos, else (equipment) its model's photo.
  const fotos = (await fotosPublicaciones(admin, [{ id: v.publicacion_id, modeloFotoPath: articulo ? null : fotoPath }])).get(v.publicacion_id)?.urls ?? [];

  const nombres = await nombresUsuarios(admin, [
    v.aprobada_por ?? "",
    sorteoRow?.realizado_por ?? "",
    ...eventosRows.map((e) => e.app_user_id ?? ""),
    ...Object.values(checklistRow).map((p) => p?.por ?? ""),
  ]);

  const checklist: VentaDetalle["checklist"] = {};
  for (const p of pasosPara(origen)) {
    const hecho = checklistRow[p.clave];
    if (hecho?.hecho_at) checklist[p.clave] = { hechoAt: hecho.hecho_at, por: (hecho.por && nombres.get(hecho.por)) || "—" };
  }

  const sorteo: SorteoRegistro | null = sorteoRow
    ? {
        semilla: sorteoRow.semilla,
        algoritmo: sorteoRow.algoritmo,
        realizadoAt: sorteoRow.realizado_at,
        realizadoPor: sorteoRow.realizado_por ? (nombres.get(sorteoRow.realizado_por) ?? null) : null,
        participantes: sorteoRow.participantes ?? [],
        ganadorSolicitudId: sorteoRow.ganador_solicitud_id,
      }
    : null;

  const completa = preparacionCompleta(checklistRow, origen);
  return {
    id: v.id,
    numero: v.numero,
    publicacionId: v.publicacion_id,
    publicacionNumero: pub?.numero ?? "—",
    origen,
    activoId: v.activo_id,
    etiqueta: articulo ? null : (a?.etiqueta ?? "—"),
    nombre: articulo ? pub?.titulo?.trim() || "Artículo" : (a?.nombre ?? "Equipo"),
    modelo: articulo ? null : (a?.modelo ?? null),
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
    condicion: v.venta_publicaciones?.condicion ?? "bueno",
    nota: v.venta_publicaciones?.nota ?? null,
    categoria,
    identificacion: !articulo && a ? identificacion(a) : null,
    fotoUrl: fotos[0] ?? null,
    fotos,
    ubicacion: articulo ? pub?.ubicacion?.trim() || null : null,
    empresa: empresa?.trim() || EMPRESA_POR_DEFECTO,
    puesto: v.contacts?.position ?? null,
    checklist,
    certificado: v.certificado_path ? { nombre: v.certificado_path.split("/").pop() ?? "certificado" } : null,
    aprobadaPor: v.aprobada_por ? (nombres.get(v.aprobada_por) ?? null) : null,
    motivoRechazo: v.motivo_rechazo,
    tecnicoNombre: v.tecnico_nombre,
    firmaUrl,
    rrhhNombre: v.rrhh_nombre,
    rrhhRegistradoAt: v.rrhh_registrado_at,
    sorteo,
    eventos: eventosRows.map((e) => ({
      id: e.id,
      tipo: e.tipo,
      detalle: e.detalle,
      quien: e.app_user_id ? (nombres.get(e.app_user_id) ?? null) : null,
      fecha: e.created_at,
    })),
    puede: {
      aprobar: permisos.aprobar && v.estado === "por_aprobar",
      preparar: gestiona && v.estado === "aprobada",
      entregar: gestiona && v.estado === "aprobada" && completa,
      registrarDescuento: permisos.rrhh && v.estado === "entregada",
    },
  };
}

// ── Approval ────────────────────────────────────────────────────────────────

/** Superuser approves a sale pending approval → "Aprobada · preparando equipo". */
export async function aprobarVenta(ventaId: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.aprobar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const v = await ventaBase(admin, ventaId);
  if (!v) return { error: "No encontramos esa venta." };
  if (v.estado !== "por_aprobar") return { error: "Esta venta ya no está pendiente de aprobación." };

  const ahora = new Date().toISOString();
  if (!(await cambiarVenta(admin, v.id, "por_aprobar", { estado: "aprobada", aprobada_por: user.id, aprobada_at: ahora }))) {
    return { error: "Esta venta ya no está pendiente de aprobación." };
  }

  const equipo = nombreVendido(v);
  const comprador = nombreDe(v.contacts);
  const articulo = origenDe(v) === "articulo";
  await Promise.all([
    eventoVenta(admin, user.id, [{ publicacionId: v.publicacion_id, ventaId: v.id, tipo: "aprobada", detalle: `${v.numero} · ${comprador}` }]),
    v.activo_id ? eventoInventario(admin, user.id, v.activo_id, `Venta aprobada · ${v.numero} · ${comprador}`) : Promise.resolve(),
  ]);

  const texto = articulo
    ? `Tu compra de ${equipo} fue aprobada. Se está preparando la entrega; te avisaremos cuando esté listo para retirar.`
    : `Tu compra de ${equipo} fue aprobada. TI está preparando el equipo; te avisaremos cuando esté listo para retirar.`;
  await avisar(admin, [v.app_user_id], {
    titulo: "Compra aprobada",
    cuerpo: texto,
    ruta: URL_MIS_COMPRAS,
    email: { asunto: `Compra aprobada · ${equipo}`, titulo: "Tu compra fue aprobada", parrafos: [`Hola, ${comprador}.`, `${texto} (${v.numero})`], cta: "Ver mis compras" },
  });
  await avisar(admin, await gestoresMenos(admin, user.id, v.venta_publicaciones?.publicado_por), {
    titulo: articulo ? "Venta aprobada · prepara el artículo" : "Venta aprobada · prepara el equipo",
    cuerpo: `${v.numero} · ${equipo} · ${comprador}`,
    ruta: urlVenta(v.id),
  });
  revalidarVenta(v.id);
  return {};
}

/** Superuser rejects it (reason required): the publication reopens without that person. */
export async function rechazarVenta(ventaId: string, motivo: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.aprobar) return { error: SIN_PERMISO };
  const texto = (typeof motivo === "string" ? motivo : "").trim();
  if (!texto) return { error: "Escribe el motivo del rechazo." };
  if (texto.length > MOTIVO_MAX) return { error: `El motivo no puede pasar de ${MOTIVO_MAX} caracteres.` };
  const admin = createAdminClient();
  const v = await ventaBase(admin, ventaId);
  if (!v) return { error: "No encontramos esa venta." };
  if (v.estado !== "por_aprobar") return { error: "Esta venta ya no está pendiente de aprobación." };

  if (!(await cambiarVenta(admin, v.id, "por_aprobar", { estado: "rechazada", motivo_rechazo: texto }))) {
    return { error: "Esta venta ya no está pendiente de aprobación." };
  }

  const ahora = new Date().toISOString();
  // The winner's request ends; the publication reopens without them and the
  // requests that lost the award are waiting again (they were active before).
  await admin.from("venta_solicitudes").update({ estado: "rechazada", updated_at: ahora }).eq("id", v.solicitud_id).eq("estado", "ganadora");
  await admin
    .from("venta_publicaciones")
    .update({ estado: "abierta", adjudicada_at: null, updated_at: ahora })
    .eq("id", v.publicacion_id)
    .eq("estado", "adjudicada");
  const { data: perdedoras } = await admin
    .from("venta_solicitudes")
    .select("id")
    .eq("publicacion_id", v.publicacion_id)
    .eq("estado", "no_adjudicada")
    .neq("contacto_id", v.contacto_id);
  let reactivadas = 0;
  for (const s of (perdedoras ?? []) as { id: string }[]) {
    // One by one: a clash with the one-active-request-per-person index skips only that row.
    const { data: ok } = await admin
      .from("venta_solicitudes")
      .update({ estado: "activa", updated_at: ahora })
      .eq("id", s.id)
      .eq("estado", "no_adjudicada")
      .select("id");
    if (ok?.length) reactivadas++;
  }

  const equipo = nombreVendido(v);
  const comprador = nombreDe(v.contacts);
  const pubNumero = v.venta_publicaciones?.numero ?? "La publicación";
  await Promise.all([
    eventoVenta(admin, user.id, [
      { publicacionId: v.publicacion_id, ventaId: v.id, tipo: "rechazada", detalle: `${v.numero} · ${comprador} · ${texto}` },
      {
        publicacionId: v.publicacion_id,
        tipo: "reabierta",
        detalle: `${pubNumero} reabierta${reactivadas ? ` · ${reactivadas} solicitud(es) en espera otra vez` : ""}`,
      },
    ]),
    v.activo_id ? eventoInventario(admin, user.id, v.activo_id, `Venta rechazada · ${v.numero} · sigue publicado en venta`) : Promise.resolve(),
  ]);

  await avisar(admin, [v.app_user_id], {
    titulo: "Compra no aprobada",
    cuerpo: `${equipo}: ${texto}`,
    ruta: URL_MIS_COMPRAS,
    email: {
      asunto: `Compra no aprobada · ${equipo}`,
      titulo: "Tu compra no fue aprobada",
      parrafos: [`Hola, ${comprador}. La compra de ${equipo} (${v.numero}) no fue aprobada.`, `Motivo: ${texto}`, "No se aplicará ningún descuento por nómina."],
      cta: "Ver mis compras",
    },
  });
  await avisar(admin, await gestoresMenos(admin, user.id, v.venta_publicaciones?.publicado_por), {
    titulo: `Venta rechazada · ${v.numero}`,
    cuerpo: `${equipo} · ${comprador} · la publicación se reabrió`,
    ruta: `/venta-activos?tab=solicitudes&publicacion=${v.publicacion_id}`,
  });
  revalidarVenta(v.id);
  return {};
}

// ── Preparation ─────────────────────────────────────────────────────────────

function tipoCertificado(archivo: File): { ext: string; contentType: string } | null {
  const porMime = TIPOS_CERTIFICADO[archivo.type];
  if (porMime) return { ext: porMime, contentType: archivo.type };
  if (archivo.type) return null;
  const ext = (archivo.name.split(".").pop() ?? "").toLowerCase();
  const contentType = EXTENSIONES_CERTIFICADO[ext];
  return contentType ? { ext: TIPOS_CERTIFICADO[contentType], contentType } : null;
}

/** TI attaches the secure-erasure certificate (PDF or photo). */
export async function subirCertificado(ventaId: string, archivo: File): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.gestionar && !permisos.publicar)) return { error: SIN_PERMISO };
  if (!archivo || typeof archivo !== "object" || typeof archivo.arrayBuffer !== "function") return { error: "Elige el archivo del certificado." };
  const tipo = tipoCertificado(archivo);
  if (!tipo) return { error: "El certificado debe ser un PDF o una foto (JPG, PNG o WebP)." };
  if (archivo.size <= 0) return { error: "El archivo está vacío." };
  if (archivo.size > MAX_CERTIFICADO_BYTES) return { error: "El certificado no puede pasar de 3 MB." };

  const admin = createAdminClient();
  const v = await ventaBase(admin, ventaId);
  if (!v) return { error: "No encontramos esa venta." };
  if (!puedeGestionar(permisos, v.venta_publicaciones?.publicado_por, user.id)) return { error: SIN_PERMISO };
  if (origenDe(v) === "articulo") return { error: "Los artículos no llevan certificado de borrado." };
  if (v.estado !== "aprobada") return { error: "Solo se adjunta el certificado de una venta aprobada que se está preparando." };

  const path = `ventas/${v.id}/certificado-${Date.now()}.${tipo.ext}`;
  const bytes = Buffer.from(await archivo.arrayBuffer());
  const { error: upError } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: tipo.contentType });
  if (upError) return { error: "No se pudo guardar el certificado." };

  const anterior = v.certificado_path;
  const q = admin
    .from("venta_ventas")
    .update({ certificado_path: path, updated_at: new Date().toISOString() })
    .eq("id", v.id)
    .eq("estado", "aprobada");
  const { data: hecho } = await (anterior ? q.eq("certificado_path", anterior) : q.is("certificado_path", null)).select("id");
  if (!hecho?.length) {
    await admin.storage.from(BUCKET).remove([path]);
    return { error: "La venta cambió mientras tanto. Recarga la página." };
  }
  if (anterior) {
    const { error } = await admin.storage.from(BUCKET).remove([anterior]);
    if (error) console.error("Venta de activos: no se pudo borrar el certificado anterior:", error.message);
  }

  await eventoVenta(admin, user.id, [
    { publicacionId: v.publicacion_id, ventaId: v.id, tipo: "certificado", detalle: anterior ? "Certificado de borrado reemplazado" : "Certificado de borrado adjuntado" },
  ]);
  revalidarVenta(v.id);
  return {};
}

/** Signed URL to open the certificate. */
export async function urlCertificado(ventaId: string): Promise<{ url?: string; error?: string }> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.gestionar && !permisos.aprobar && !permisos.rrhh)) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const v = await ventaBase(admin, ventaId);
  if (!v) return { error: "No encontramos esa venta." };
  if (!v.certificado_path) return { error: "Esta venta no tiene certificado adjunto." };
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(v.certificado_path, 600);
  if (error || !data?.signedUrl) return { error: "No se pudo abrir el certificado." };
  return { url: data.signedUrl };
}

/** TI (or the article's publisher) ticks or unticks a preparation step (the erasure needs the certificate). */
export async function marcarPaso(ventaId: string, paso: PasoPreparacion, hecho: boolean): Promise<Resultado & { completa?: boolean }> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.gestionar && !permisos.publicar)) return { error: SIN_PERMISO };
  if (typeof hecho !== "boolean") return { error: "Indica si el paso está hecho." };
  const admin = createAdminClient();

  // Read-modify-write of the checklist, guarded by updated_at so two people
  // ticking different steps at once don't overwrite each other.
  for (let intento = 0; intento < 3; intento++) {
    const v = await ventaBase(admin, ventaId);
    if (!v) return { error: "No encontramos esa venta." };
    if (!puedeGestionar(permisos, v.venta_publicaciones?.publicado_por, user.id)) return { error: SIN_PERMISO };
    const origen = origenDe(v);
    const def = pasosPara(origen).find((p) => p.clave === paso);
    if (!def) return { error: "Ese paso no existe." };
    if (v.estado !== "aprobada") return { error: "Solo se prepara una venta aprobada." };
    const antes: Checklist = v.checklist ?? {};
    const yaHecho = !!antes[paso];
    if (yaHecho === hecho) return { completa: preparacionCompleta(antes, origen) };
    if (hecho && def.requiereCertificado && !v.certificado_path) return { error: "Adjunta primero el certificado de borrado seguro." };

    const despues: Checklist = { ...antes };
    if (hecho) despues[paso] = { hecho_at: new Date().toISOString(), por: user.id };
    else delete despues[paso];

    const { data: ok } = await admin
      .from("venta_ventas")
      .update({ checklist: despues, updated_at: new Date().toISOString() })
      .eq("id", v.id)
      .eq("estado", "aprobada")
      .eq("updated_at", v.updated_at)
      .select("id");
    if (!ok?.length) continue;

    const completa = preparacionCompleta(despues, origen);
    await eventoVenta(admin, user.id, [
      { publicacionId: v.publicacion_id, ventaId: v.id, tipo: hecho ? "paso" : "paso_deshecho", detalle: `${def.label}${hecho ? "" : " · desmarcado"}` },
    ]);

    if (completa && !preparacionCompleta(antes, origen)) {
      // Tell the buyer once, even if a step is unticked and ticked again later.
      const { count } = await admin.from("venta_eventos").select("id", { count: "exact", head: true }).eq("venta_id", v.id).eq("tipo", "lista");
      if (!count) {
        const equipo = nombreVendido(v);
        const comprador = nombreDe(v.contacts);
        await eventoVenta(admin, user.id, [{ publicacionId: v.publicacion_id, ventaId: v.id, tipo: "lista", detalle: `${v.numero} · listo para retirar` }]);
        const texto = origen === "articulo" ? `Tu artículo ${equipo} está listo para retirar.` : `Tu equipo ${equipo} está listo para retirar en TI.`;
        await avisar(admin, [v.app_user_id], {
          titulo: "Listo para retirar",
          cuerpo: texto,
          ruta: URL_MIS_COMPRAS,
          email: {
            asunto: `Listo para retirar · ${equipo}`,
            titulo: origen === "articulo" ? "Tu artículo está listo para retirar" : "Tu equipo está listo para retirar",
            parrafos: [`Hola, ${comprador}.`, `${texto} Al recibirlo firmarás el acuse de venta (${v.numero}).`],
            cta: "Ver mis compras",
          },
        });
      }
    }
    revalidarVenta(v.id);
    return { completa };
  }
  return { error: "La venta cambió mientras tanto. Recarga la página." };
}

// ── Delivery ────────────────────────────────────────────────────────────────

/**
 * TI delivers: the buyer signs on screen (PNG data URL); the asset becomes
 * Vendido, the "Acuse de venta" is ready and RRHH receives the deduction order.
 */
export async function entregarVenta(ventaId: string, firmaPngDataUrl: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.gestionar && !permisos.publicar)) return { error: SIN_PERMISO };
  const m = typeof firmaPngDataUrl === "string" ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(firmaPngDataUrl) : null;
  if (!m) return { error: "La firma no es válida." };
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length === 0) return { error: "La firma no es válida." };
  if (bytes.length > MAX_FIRMA_BYTES) return { error: "La firma es demasiado grande." };

  const admin = createAdminClient();
  const v = await ventaBase(admin, ventaId);
  if (!v) return { error: "No encontramos esa venta." };
  if (!puedeGestionar(permisos, v.venta_publicaciones?.publicado_por, user.id)) return { error: SIN_PERMISO };
  const origen = origenDe(v);
  if (v.estado !== "aprobada") return { error: "Solo se entrega una venta aprobada." };
  if (!preparacionCompleta(v.checklist ?? {}, origen)) return { error: "Completa todos los pasos de preparación antes de entregar." };

  const path = `ventas/${v.id}/firma-${Date.now()}.png`;
  const { error: upError } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: "image/png" });
  if (upError) return { error: "No se pudo guardar la firma." };

  const ahora = new Date().toISOString();
  const tecnico = await nombreUsuario(admin, user);
  if (!(await cambiarVenta(admin, v.id, "aprobada", { estado: "entregada", entregada_por: user.id, entregada_at: ahora, firma_path: path, tecnico_nombre: tecnico }))) {
    await admin.storage.from(BUCKET).remove([path]);
    return { error: "Esta venta ya no está lista para entregar. Recarga la página." };
  }

  const comprador = nombreDe(v.contacts);
  const departamento = v.contacts?.departments?.name ?? null;
  const equipo = nombreVendido(v);
  const etiqueta = v.inv_activos?.etiqueta ?? "—";
  const precio = Number(v.precio);

  // The asset is sold: out of the inventory's custody, with the sale in its
  // history. A free article has no asset, so the inventory is left alone.
  if (v.activo_id) await marcarVendido(admin, { activoId: v.activo_id, contactoId: v.contacto_id, numero: v.numero, ahora, userId: user.id, comprador });

  await eventoVenta(admin, user.id, [
    { publicacionId: v.publicacion_id, ventaId: v.id, tipo: "entregada", detalle: `${v.numero} · entregado a ${comprador} · orden de descuento enviada a RRHH` },
  ]);
  const montos = montosCuotas(precio, v.cuotas);
  const rrhh = (await usuariosConPermiso(admin, "can_authorize", "inventario_ti").catch(() => [])).map((u) => u.id);
  await avisar(admin, rrhh, {
    titulo: `Orden de descuento por nómina · ${v.numero}`,
    cuerpo: `${comprador} · ${formatoRD(precio)} en ${textoCuotas(v.cuotas)}`,
    ruta: urlVenta(v.id),
    email: {
      asunto: `Orden de descuento por nómina · ${v.numero}`,
      titulo: "Orden de descuento por nómina",
      parrafos: [
        origen === "articulo"
          ? `Se entregó el artículo de la venta ${v.numero}. Registra el descuento por nómina y confírmalo en el portal.`
          : `El Departamento de Tecnología entregó el equipo de la venta ${v.numero}. Registra el descuento por nómina y confírmalo en el portal.`,
        `Colaborador: ${comprador}${departamento ? ` · ${departamento}` : ""}`,
        origen === "articulo" ? `Artículo: ${equipo}` : `Equipo: ${equipo} (${etiqueta})`,
        `Total: ${formatoRD(precio)} en ${textoCuotas(v.cuotas)}`,
        `Cuotas: ${montos.map((monto, i) => `${i + 1}) ${formatoRD(monto)}`).join(" · ")}`,
      ],
      cta: "Ver la venta",
    },
  });
  await avisar(admin, [v.app_user_id], {
    titulo: "Entregado · tu acuse de venta está disponible",
    cuerpo: `${equipo} · ${v.numero}`,
    ruta: urlAcuse(v.id),
  });
  revalidarVenta(v.id);
  return {};
}

/** The sold asset leaves the inventory's custody, with the sale in its assignment history and events. */
async function marcarVendido(
  admin: Admin,
  x: { activoId: string; contactoId: string; numero: string; ahora: string; userId: string; comprador: string },
) {
  const { error: activoError } = await admin
    .from("inv_activos")
    .update({
      estado: "vendido",
      contacto_id: null,
      puesto: null,
      ubicacion_id: null,
      acta_entrega_id: null,
      asignado_at: null,
      prestamo_hasta: null,
      updated_at: x.ahora,
    })
    .eq("id", x.activoId);
  if (activoError) console.error("Venta de activos: no se pudo marcar el equipo como vendido:", activoError.message);
  await admin.from("inv_asignaciones").update({ hasta: x.ahora, motivo_salida: `Vendido · ${x.numero}` }).eq("activo_id", x.activoId).is("hasta", null);
  const { error: histError } = await admin.from("inv_asignaciones").insert({
    activo_id: x.activoId,
    contacto_id: x.contactoId,
    desde: x.ahora,
    hasta: x.ahora,
    motivo_salida: `Vendido · ${x.numero}`,
    registrado_por: x.userId,
  });
  if (histError) console.error("Venta de activos: no se pudo registrar la venta en el historial:", histError.message);
  await eventoInventario(admin, x.userId, x.activoId, `Vendido a ${x.comprador} · ${x.numero}`);
}

/** RRHH confirms the payroll deduction is set up → "En descuento por nómina"; their name goes on the acuse. */
export async function registrarDescuento(ventaId: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.rrhh) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const v = await ventaBase(admin, ventaId);
  if (!v) return { error: "No encontramos esa venta." };
  if (v.estado !== "entregada") return { error: "Esta venta no está esperando el registro del descuento." };

  const nombre = await nombreUsuario(admin, user);
  if (
    !(await cambiarVenta(admin, v.id, "entregada", {
      estado: "en_descuento",
      rrhh_registrado_por: user.id,
      rrhh_registrado_at: new Date().toISOString(),
      rrhh_nombre: nombre,
    }))
  ) {
    return { error: "Esta venta no está esperando el registro del descuento." };
  }

  const precio = Number(v.precio);
  await eventoVenta(admin, user.id, [
    { publicacionId: v.publicacion_id, ventaId: v.id, tipo: "descuento", detalle: `Descuento registrado · ${formatoRD(precio)} en ${textoCuotas(v.cuotas)}` },
  ]);
  await avisar(admin, [v.app_user_id], {
    titulo: "Tu descuento por nómina quedó registrado",
    cuerpo: `${nombreVendido(v)} · ${formatoRD(precio)} en ${textoCuotas(v.cuotas)}`,
    ruta: urlAcuse(v.id),
  });
  revalidarVenta(v.id);
  return {};
}
