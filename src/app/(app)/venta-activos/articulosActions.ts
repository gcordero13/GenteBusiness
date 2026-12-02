"use server";

// Venta de activos — Fase C (user, 2026-12-01): free articles and their
// publishers. Any company article (furniture, vehicles, anything else) can be
// sold, not only IT inventory; people with "Agregar" on venta_activos upload
// it (title, photos, description, price…) and publish it. TI (Editar) manages
// everything; a publisher only what they published (puedeGestionar). Photos
// go to the private "venta-fotos" bucket and also apply to inventory items.
// Requirements: docs/superpowers/specs/2026-12-01-venta-activos-requisitos.md

import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatoRD } from "@/lib/inventario/valor";
import {
  CATEGORIA_MAX,
  CONDICIONES,
  CUOTAS_MAX_LIMITE,
  DESCRIPCION_MAX,
  MAX_FOTO_BYTES,
  MAX_FOTOS,
  puedeGestionar,
  TITULO_MAX,
  UBICACION_MAX,
  type Condicion,
  type OrigenVenta,
} from "@/lib/venta/reglas";
import { BUCKET_FOTOS, cuotasValidas, eventoVenta, fechaValida, hoyRD, revalidar, sesion, SIN_PERMISO, textoCuotas, type Admin } from "./servidor";

export interface Resultado {
  error?: string;
}

const PRECIO_MAX = 100_000_000;

const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const EXTENSIONES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** A browser may send a photo without a MIME type: fall back to its extension. */
function tipoFoto(archivo: File): { ext: string; contentType: string } | null {
  const porMime = TIPOS[archivo.type];
  if (porMime) return { ext: porMime, contentType: archivo.type };
  if (archivo.type) return null;
  const contentType = EXTENSIONES[(archivo.name.split(".").pop() ?? "").toLowerCase()];
  return contentType ? { ext: TIPOS[contentType], contentType } : null;
}

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The validations shared by publishing and editing; returns the error, if any. */
function validarComunes(x: { precio?: unknown; cuotasMax?: unknown; condicion?: unknown; cierraEl?: unknown; descripcion?: unknown }): string | null {
  if (x.precio !== undefined && (typeof x.precio !== "number" || !Number.isFinite(x.precio) || x.precio <= 0 || x.precio > PRECIO_MAX)) {
    return "El precio debe ser mayor que cero.";
  }
  if (x.cuotasMax !== undefined && !cuotasValidas(x.cuotasMax as number)) return `Las cuotas máximas deben estar entre 1 y ${CUOTAS_MAX_LIMITE}.`;
  if (x.condicion !== undefined && !(typeof x.condicion === "string" && x.condicion in CONDICIONES)) return "Elige la condición.";
  if (x.cierraEl !== undefined && (!fechaValida(x.cierraEl) || x.cierraEl < hoyRD())) return "La fecha de cierre debe ser hoy o una fecha futura.";
  if (x.descripcion !== undefined && texto(x.descripcion).length > DESCRIPCION_MAX) return `La descripción no puede pasar de ${DESCRIPCION_MAX} caracteres.`;
  return null;
}

/** The publication behind a photo action, if the viewer may manage it. */
async function publicacionGestionable(
  admin: Admin,
  publicacionId: unknown,
  ctx: { userId: string; permisos: { gestionar: boolean; publicar: boolean } },
): Promise<{ pub: { id: string; numero: string; estado: string; origen: OrigenVenta; publicado_por: string | null } | null; error?: string }> {
  if (typeof publicacionId !== "string" || !publicacionId) return { pub: null, error: "No encontramos esa publicación." };
  const { data } = await admin.from("venta_publicaciones").select("id, numero, estado, origen, publicado_por").eq("id", publicacionId).maybeSingle();
  const pub = data as { id: string; numero: string; estado: string; origen: OrigenVenta; publicado_por: string | null } | null;
  if (!pub) return { pub: null, error: "No encontramos esa publicación." };
  if (!puedeGestionar(ctx.permisos, pub.publicado_por, ctx.userId)) return { pub: null, error: SIN_PERMISO };
  // Photos and details change only while people can still ask for it: once
  // awarded, the buyer agreed to what was on screen.
  if (pub.estado !== "abierta") return { pub: null, error: "Esta publicación ya no está abierta." };
  return { pub };
}

// ── Publish an article ──────────────────────────────────────────────────────

export interface PublicarArticuloInput {
  titulo: string;
  /** Free text; the form suggests the ones already in use. */
  categoria: string;
  /** Stored as the publication's note (the catalog's "Descripción"). */
  descripcion: string | null;
  condicion: Condicion;
  /** E.g. a vehicle's model year; optional. */
  anio: number | null;
  /** The selling company (printed on the acuse); optional. */
  companyId: string | null;
  /** Where it is / where to pick it up; optional. */
  ubicacion: string | null;
  precio: number;
  cuotasMax: number;
  /** YYYY-MM-DD, today or later */
  cierraEl: string;
}

/**
 * TI or a publisher publishes a free article. Its photos are uploaded right
 * after, one per call (subirFotoPublicacion), so each request stays small.
 */
export async function publicarArticulo(input: PublicarArticuloInput): Promise<Resultado & { id?: string; numero?: string }> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.gestionar && !permisos.publicar)) return { error: SIN_PERMISO };
  if (!input || typeof input !== "object") return { error: "Faltan los datos del artículo." };

  const titulo = texto(input.titulo);
  const categoria = texto(input.categoria);
  const ubicacion = texto(input.ubicacion);
  const descripcion = texto(input.descripcion);
  if (!titulo) return { error: "Escribe el nombre del artículo." };
  if (titulo.length > TITULO_MAX) return { error: `El nombre no puede pasar de ${TITULO_MAX} caracteres.` };
  if (!categoria) return { error: "Indica la categoría del artículo." };
  if (categoria.length > CATEGORIA_MAX) return { error: `La categoría no puede pasar de ${CATEGORIA_MAX} caracteres.` };
  if (ubicacion.length > UBICACION_MAX) return { error: `La ubicación no puede pasar de ${UBICACION_MAX} caracteres.` };
  const anioMax = Number(hoyRD().slice(0, 4)) + 1;
  if (input.anio != null && (!Number.isInteger(input.anio) || input.anio < 1900 || input.anio > anioMax)) return { error: `El año debe estar entre 1900 y ${anioMax}.` };
  const comun = validarComunes({ precio: input.precio, cuotasMax: input.cuotasMax, condicion: input.condicion, cierraEl: input.cierraEl, descripcion: input.descripcion ?? "" });
  if (comun) return { error: comun };

  const admin = createAdminClient();
  const companyId = typeof input.companyId === "string" && input.companyId ? input.companyId : null;
  if (companyId) {
    const { data: empresa } = await admin.from("companies").select("id").eq("id", companyId).maybeSingle();
    if (!empresa) return { error: "Esa empresa ya no existe. Recarga la página." };
  }

  const { data: numero, error: numError } = await admin.rpc("venta_numero", { p_tipo: "publicacion" });
  if (numError || !numero) return { error: "No se pudo numerar la publicación." };
  const precio = Math.round(input.precio * 100) / 100;
  const { data: pub, error } = await admin
    .from("venta_publicaciones")
    .insert({
      numero,
      origen: "articulo",
      activo_id: null,
      titulo,
      categoria,
      anio: input.anio ?? null,
      company_id: companyId,
      ubicacion: ubicacion || null,
      precio,
      cuotas_max: input.cuotasMax,
      condicion: input.condicion,
      nota: descripcion || null,
      cierra_el: input.cierraEl,
      estado: "abierta",
      publicado_por: user.id,
    })
    .select("id, numero")
    .single();
  if (error || !pub) return { error: error?.message ?? "No se pudo publicar el artículo." };

  await eventoVenta(admin, user.id, [
    { publicacionId: pub.id, tipo: "publicada", detalle: `${pub.numero} · ${titulo} · ${formatoRD(precio)} · hasta ${textoCuotas(input.cuotasMax)}` },
  ]);
  revalidar();
  return { id: pub.id, numero: pub.numero };
}

// ── Photos ──────────────────────────────────────────────────────────────────

/**
 * Adds one photo (already compressed by the browser) at the end of a
 * publication's gallery. One photo per call keeps each request well under
 * the server action's body limit.
 */
export async function subirFotoPublicacion(publicacionId: string, archivo: File): Promise<Resultado & { foto?: { id: string; url: string } }> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.gestionar && !permisos.publicar)) return { error: SIN_PERMISO };
  if (!archivo || typeof archivo !== "object" || typeof archivo.arrayBuffer !== "function") return { error: "Elige una foto." };
  const tipo = tipoFoto(archivo);
  if (!tipo) return { error: "La foto debe ser JPG, PNG o WebP." };
  if (archivo.size <= 0) return { error: "La foto está vacía." };
  if (archivo.size > MAX_FOTO_BYTES) return { error: "La foto no puede pasar de 2 MB." };

  const admin = createAdminClient();
  const { pub, error: noPub } = await publicacionGestionable(admin, publicacionId, { userId: user.id, permisos });
  if (!pub) return { error: noPub };

  const { data: actuales } = await admin.from("venta_fotos").select("orden").eq("publicacion_id", pub.id);
  const ordenes = ((actuales ?? []) as { orden: number }[]).map((f) => f.orden);
  if (ordenes.length >= MAX_FOTOS) return { error: `Cada publicación admite hasta ${MAX_FOTOS} fotos.` };

  // Timestamp plus a random suffix: two uploads in the same millisecond can't collide.
  const path = `publicaciones/${pub.id}/${Date.now()}-${randomBytes(3).toString("hex")}.${tipo.ext}`;
  const bytes = Buffer.from(await archivo.arrayBuffer());
  const { error: upError } = await admin.storage.from(BUCKET_FOTOS).upload(path, bytes, { contentType: tipo.contentType });
  if (upError) return { error: "No se pudo guardar la foto." };

  const { data: fila, error } = await admin
    .from("venta_fotos")
    .insert({ publicacion_id: pub.id, path, orden: ordenes.length ? Math.max(...ordenes) + 1 : 0 })
    .select("id")
    .single();
  if (error || !fila) {
    await admin.storage.from(BUCKET_FOTOS).remove([path]);
    return { error: "No se pudo guardar la foto." };
  }
  const { data: firmada } = await admin.storage.from(BUCKET_FOTOS).createSignedUrl(path, 3600);
  await eventoVenta(admin, user.id, [{ publicacionId: pub.id, tipo: "foto_agregada", detalle: `${pub.numero} · foto agregada` }]);
  revalidar();
  return { foto: { id: fila.id as string, url: firmada?.signedUrl ?? "" } };
}

/** Removes one photo from an open publication (row first, then the file). */
export async function quitarFotoPublicacion(fotoId: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.gestionar && !permisos.publicar)) return { error: SIN_PERMISO };
  if (typeof fotoId !== "string" || !fotoId) return { error: "No encontramos esa foto." };
  const admin = createAdminClient();
  const { data } = await admin.from("venta_fotos").select("id, publicacion_id, path").eq("id", fotoId).maybeSingle();
  const foto = data as { id: string; publicacion_id: string; path: string } | null;
  if (!foto) return { error: "No encontramos esa foto." };
  const { pub, error: noPub } = await publicacionGestionable(admin, foto.publicacion_id, { userId: user.id, permisos });
  if (!pub) return { error: noPub };

  const { error } = await admin.from("venta_fotos").delete().eq("id", foto.id);
  if (error) return { error: "No se pudo quitar la foto." };
  const { error: rmError } = await admin.storage.from(BUCKET_FOTOS).remove([foto.path]);
  if (rmError) console.error("Venta de activos: no se pudo borrar el archivo de la foto:", rmError.message);
  await eventoVenta(admin, user.id, [{ publicacionId: pub.id, tipo: "foto_quitada", detalle: `${pub.numero} · foto quitada` }]);
  revalidar();
  return {};
}

/** Saves a new order for a publication's photos; `ids` must be exactly its photos. The first is the cover. */
export async function ordenarFotos(publicacionId: string, ids: string[]): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.gestionar && !permisos.publicar)) return { error: SIN_PERMISO };
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string") || new Set(ids).size !== ids.length) return { error: "El orden de las fotos no es válido." };
  const admin = createAdminClient();
  const { pub, error: noPub } = await publicacionGestionable(admin, publicacionId, { userId: user.id, permisos });
  if (!pub) return { error: noPub };

  const { data } = await admin.from("venta_fotos").select("id").eq("publicacion_id", pub.id);
  const actuales = new Set(((data ?? []) as { id: string }[]).map((f) => f.id));
  if (actuales.size !== ids.length || ids.some((id) => !actuales.has(id))) return { error: "Las fotos cambiaron mientras tanto. Recarga la página." };

  for (const [orden, id] of ids.entries()) {
    const { error } = await admin.from("venta_fotos").update({ orden }).eq("id", id).eq("publicacion_id", pub.id);
    if (error) return { error: "No se pudo guardar el orden de las fotos." };
  }
  await eventoVenta(admin, user.id, [{ publicacionId: pub.id, tipo: "fotos_ordenadas", detalle: `${pub.numero} · fotos reordenadas` }]);
  revalidar();
  return {};
}

// ── Edit an open publication ────────────────────────────────────────────────

export interface CambiosPublicacion {
  /** Articles only. */
  titulo?: string;
  /** Articles only. */
  categoria?: string;
  nota?: string | null;
  condicion?: Condicion;
  /** Articles only. */
  ubicacion?: string | null;
  precio?: number;
  cierraEl?: string;
}

/**
 * Edits an open publication. The price is frozen once someone asked for it:
 * they accepted that amount, so changing it means withdrawing and publishing
 * again (their requests close and they're told).
 */
export async function editarPublicacion(publicacionId: string, cambios: CambiosPublicacion): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || (!permisos.gestionar && !permisos.publicar)) return { error: SIN_PERMISO };
  if (!cambios || typeof cambios !== "object") return { error: "No hay cambios que guardar." };
  const comun = validarComunes({ precio: cambios.precio, condicion: cambios.condicion, cierraEl: cambios.cierraEl, descripcion: cambios.nota ?? undefined });
  if (comun) return { error: comun };

  const admin = createAdminClient();
  const { pub, error: noPub } = await publicacionGestionable(admin, publicacionId, { userId: user.id, permisos });
  if (!pub) return { error: noPub };
  const { data: actual } = await admin.from("venta_publicaciones").select("titulo, categoria, nota, condicion, ubicacion, precio, cierra_el").eq("id", pub.id).single();
  const antes = actual as { titulo: string | null; categoria: string | null; nota: string | null; condicion: Condicion; ubicacion: string | null; precio: number | string; cierra_el: string };

  const update: Record<string, unknown> = {};
  const resumen: string[] = [];
  const articulo = pub.origen === "articulo";

  if (cambios.titulo !== undefined || cambios.categoria !== undefined || cambios.ubicacion !== undefined) {
    if (!articulo) return { error: "El nombre, la categoría y la ubicación de un equipo vienen del inventario." };
  }
  if (cambios.titulo !== undefined) {
    const t = texto(cambios.titulo);
    if (!t) return { error: "Escribe el nombre del artículo." };
    if (t.length > TITULO_MAX) return { error: `El nombre no puede pasar de ${TITULO_MAX} caracteres.` };
    if (t !== (antes.titulo ?? "")) {
      update.titulo = t;
      resumen.push("nombre");
    }
  }
  if (cambios.categoria !== undefined) {
    const c = texto(cambios.categoria);
    if (!c) return { error: "Indica la categoría del artículo." };
    if (c.length > CATEGORIA_MAX) return { error: `La categoría no puede pasar de ${CATEGORIA_MAX} caracteres.` };
    if (c !== (antes.categoria ?? "")) {
      update.categoria = c;
      resumen.push("categoría");
    }
  }
  if (cambios.ubicacion !== undefined) {
    const u = texto(cambios.ubicacion);
    if (u.length > UBICACION_MAX) return { error: `La ubicación no puede pasar de ${UBICACION_MAX} caracteres.` };
    if ((u || null) !== antes.ubicacion) {
      update.ubicacion = u || null;
      resumen.push("ubicación");
    }
  }
  if (cambios.nota !== undefined) {
    const n = texto(cambios.nota);
    if ((n || null) !== antes.nota) {
      update.nota = n || null;
      resumen.push("descripción");
    }
  }
  if (cambios.condicion !== undefined && cambios.condicion !== antes.condicion) {
    update.condicion = cambios.condicion;
    resumen.push(`condición: ${CONDICIONES[cambios.condicion].label}`);
  }
  if (cambios.cierraEl !== undefined && cambios.cierraEl !== antes.cierra_el) {
    update.cierra_el = cambios.cierraEl;
    // A new closing date deserves a new closing notice to TI.
    update.cierre_avisado_at = null;
    resumen.push(`cierre: ${cambios.cierraEl}`);
  }
  if (cambios.precio !== undefined) {
    const precio = Math.round(cambios.precio * 100) / 100;
    if (precio !== Number(antes.precio)) {
      const { count } = await admin.from("venta_solicitudes").select("id", { count: "exact", head: true }).eq("publicacion_id", pub.id).eq("estado", "activa");
      if (count) return { error: "Ya hay interesados; retira y vuelve a publicar para cambiar el precio" };
      update.precio = precio;
      resumen.push(`precio: ${formatoRD(Number(antes.precio))} → ${formatoRD(precio)}`);
    }
  }
  if (!resumen.length) return {};

  const { data: hecho, error } = await admin
    .from("venta_publicaciones")
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq("id", pub.id)
    .eq("estado", "abierta")
    .select("id");
  if (error) return { error: error.message };
  if (!hecho?.length) return { error: "Esta publicación ya no está abierta." };
  await eventoVenta(admin, user.id, [{ publicacionId: pub.id, tipo: "editada", detalle: `${pub.numero} · ${resumen.join(" · ")}` }]);
  revalidar();
  return {};
}
