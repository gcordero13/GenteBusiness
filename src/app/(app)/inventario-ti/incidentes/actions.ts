"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/siteUrl";
import { sendPushToAppUsers } from "@/lib/sendPushNotification";
import { sendCobroPorAprobarEmail } from "@/lib/sendInventarioEmail";
import { valorEnLibros, formatoRD } from "@/lib/inventario/valor";
import { calcularCobro, faltaParaEnviar, TIPOS_INCIDENTE } from "@/lib/inventario/incidentes";
import type { BaseCobro, EstadoIncidente, Incidente, PermisosInventario, TipoIncidente } from "@/lib/inventario/tipos";
import { sincronizarActas } from "../actions";

// Incidents (daño / robo / pérdida) and their payroll charge (Fase 3, user
// 2026-12-01). TI ("Editar") reports them; Recursos Humanos ("Autorizar")
// approves or rejects the charge and marks it charged. Writes go through the
// service role after checking the module's flags here.

type Admin = ReturnType<typeof createAdminClient>;
interface Resultado {
  error?: string;
}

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

const hoyRD = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

function revalidar() {
  revalidatePath("/inventario-ti");
  revalidatePath("/inventario-ti/incidentes");
}

interface IncidenteRow {
  id: string;
  numero: string;
  activo_id: string;
  contacto_id: string | null;
  tipo: TipoIncidente;
  fecha_incidente: string;
  descripcion: string;
  base: BaseCobro;
  valor_libros: number | string;
  monto_estimado: number | string | null;
  justificacion: string | null;
  porcentaje: number;
  cuotas: number;
  total: number | string;
  estado: EstadoIncidente;
  creado_por: string | null;
  enviado_at: string | null;
  resuelto_por: string | null;
  resuelto_at: string | null;
  motivo_rechazo: string | null;
  cobrado_at: string | null;
  created_at: string;
}

const SELECT =
  "id, numero, activo_id, contacto_id, tipo, fecha_incidente, descripcion, base, valor_libros, monto_estimado, justificacion, porcentaje, cuotas, total, estado, creado_por, enviado_at, resuelto_por, resuelto_at, motivo_rechazo, cobrado_at, created_at";

async function nombresUsuarios(admin: Admin, ids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter(Boolean))];
  const nombres = new Map<string, string>();
  if (!unicos.length) return nombres;
  const { data: us } = await admin.from("app_users").select("id, email, full_name").in("id", unicos);
  const usuarios = (us ?? []) as { id: string; email: string; full_name: string | null }[];
  const { data: cs } = await admin.from("contacts").select("email, first_name, last_name").in("email", usuarios.map((u) => u.email));
  const porEmail = new Map(((cs ?? []) as { email: string; first_name: string; last_name: string }[]).map((c) => [c.email.toLowerCase(), `${c.first_name} ${c.last_name}`.trim()]));
  for (const u of usuarios) nombres.set(u.id, porEmail.get(u.email.toLowerCase()) ?? u.full_name ?? u.email);
  return nombres;
}

async function aIncidentes(admin: Admin, filas: IncidenteRow[]): Promise<Incidente[]> {
  if (!filas.length) return [];
  const activoIds = [...new Set(filas.map((f) => f.activo_id))];
  const contactoIds = [...new Set(filas.map((f) => f.contacto_id).filter((x): x is string => !!x))];
  const [{ data: acts }, { data: cts }, { data: evs }, { data: cats }, { data: emps }, nombres] = await Promise.all([
    admin.from("inv_activos").select("id, etiqueta, nombre, modelo, categoria_id, serie, imei, imei2, mac, costo, fecha_compra, company_id").in("id", activoIds),
    contactoIds.length
      ? admin.from("contacts").select("id, first_name, last_name, position, company_id, departments(name), companies(name)").in("id", contactoIds)
      : Promise.resolve({ data: [] }),
    admin.from("inv_incidente_evidencias").select("id, incidente_id, nombre, es_denuncia").in("incidente_id", filas.map((f) => f.id)).order("created_at"),
    admin.from("inv_categorias").select("id, nombre, vida_util_meses"),
    admin.from("companies").select("id, name"),
    nombresUsuarios(admin, filas.flatMap((f) => [f.creado_por ?? "", f.resuelto_por ?? ""])),
  ]);
  type ActRow = { id: string; etiqueta: string; nombre: string; modelo: string | null; categoria_id: string | null; serie: string | null; imei: string | null; imei2: string | null; mac: string | null; costo: number | string | null; fecha_compra: string | null; company_id: string | null };
  const activo = new Map(((acts ?? []) as ActRow[]).map((a) => [a.id, a]));
  const categoria = new Map(((cats ?? []) as { id: string; nombre: string; vida_util_meses: number }[]).map((c) => [c.id, c]));
  const empresa = new Map(((emps ?? []) as { id: string; name: string }[]).map((e) => [e.id, e.name]));
  type CtRow = { id: string; first_name: string; last_name: string; position: string | null; company_id: string | null; departments: { name: string } | null; companies: { name: string } | null };
  const contacto = new Map(((cts ?? []) as unknown as CtRow[]).map((c) => [c.id, c]));
  const evidencias = (evs ?? []) as { id: string; incidente_id: string; nombre: string; es_denuncia: boolean }[];

  return filas.map((f) => {
    const a = activo.get(f.activo_id);
    const c = f.contacto_id ? contacto.get(f.contacto_id) : undefined;
    const cat = a?.categoria_id ? categoria.get(a.categoria_id) : undefined;
    const ident = a
      ? [a.serie && `S/N ${a.serie}`, a.imei && `IMEI ${a.imei}`, a.imei2 && `IMEI 2 ${a.imei2}`, a.mac && `MAC ${a.mac}`].filter(Boolean).join(" · ") || null
      : null;
    return {
      id: f.id,
      numero: f.numero,
      tipo: f.tipo,
      estado: f.estado,
      fechaIncidente: f.fecha_incidente,
      descripcion: f.descripcion,
      activoId: f.activo_id,
      activo: {
        etiqueta: a?.etiqueta ?? "—",
        nombre: a?.nombre ?? "Equipo",
        modelo: a?.modelo ?? null,
        categoria: cat?.nombre ?? null,
        identificacion: ident,
        costo: a?.costo == null ? null : Number(a.costo),
        fechaCompra: a?.fecha_compra ?? null,
        vidaUtilMeses: cat?.vida_util_meses ?? null,
      },
      contactoId: f.contacto_id,
      persona: c
        ? { nombre: `${c.first_name} ${c.last_name}`.trim(), puesto: c.position, departamento: c.departments?.name ?? null, empresa: c.companies?.name ?? null }
        : null,
      empresa: (a?.company_id && empresa.get(a.company_id)) || c?.companies?.name || "Sánchez Business & Corp",
      base: f.base,
      valorLibros: Number(f.valor_libros),
      montoEstimado: f.monto_estimado == null ? null : Number(f.monto_estimado),
      justificacion: f.justificacion,
      porcentaje: f.porcentaje,
      cuotas: f.cuotas,
      total: Number(f.total),
      evidencias: evidencias.filter((e) => e.incidente_id === f.id).map((e) => ({ id: e.id, nombre: e.nombre, esDenuncia: e.es_denuncia })),
      creadoPor: (f.creado_por && nombres.get(f.creado_por)) || "Departamento de Tecnología",
      creadoAt: f.created_at,
      enviadoAt: f.enviado_at,
      resueltoPor: f.resuelto_por ? (nombres.get(f.resuelto_por) ?? null) : null,
      resueltoAt: f.resuelto_at,
      motivoRechazo: f.motivo_rechazo,
      cobradoAt: f.cobrado_at,
    };
  });
}

export async function cargarIncidentes(): Promise<{ permisos: PermisosInventario; incidentes: Incidente[] } | null> {
  const { permisos } = await sesion();
  if (!permisos.ver && !permisos.autorizar) return null;
  const admin = createAdminClient();
  const { data } = await admin.from("inv_incidentes").select(SELECT).order("created_at", { ascending: false }).limit(1000);
  return { permisos, incidentes: await aIncidentes(admin, (data ?? []) as IncidenteRow[]) };
}

/** One incident for its charge-request PDF; null when not allowed. */
export async function cargarIncidente(id: string): Promise<Incidente | null> {
  const { permisos } = await sesion();
  if (!permisos.ver && !permisos.autorizar) return null;
  const admin = createAdminClient();
  const { data } = await admin.from("inv_incidentes").select(SELECT).eq("id", id).maybeSingle();
  if (!data) return null;
  return (await aIncidentes(admin, [data as IncidenteRow]))[0] ?? null;
}

export async function urlEvidencia(evidenciaId: string): Promise<{ url?: string; error?: string }> {
  const { permisos } = await sesion();
  if (!permisos.ver && !permisos.autorizar) return { error: "No autorizado" };
  const admin = createAdminClient();
  const { data } = await admin.from("inv_incidente_evidencias").select("path").eq("id", evidenciaId).maybeSingle();
  if (!data) return { error: "No existe" };
  const { data: firmada } = await admin.storage.from("inventario-evidencias").createSignedUrl(data.path, 600);
  return firmada?.signedUrl ? { url: firmada.signedUrl } : { error: "No se pudo abrir el archivo" };
}

const TIPOS_EVIDENCIA: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const MAX_EVIDENCIAS = 6;
const MAX_EVIDENCIA_BYTES = 3 * 1024 * 1024;

export interface ReporteIncidenteInput {
  activoId: string;
  tipo: TipoIncidente;
  fechaIncidente: string;
  descripcion: string;
  base: BaseCobro;
  montoEstimado: number | null;
  justificacion: string | null;
  porcentaje: number;
  cuotas: number;
  /** true = send to Recursos Humanos now; false = keep as a draft. */
  enviar: boolean;
}

/**
 * Reports an incident. Evidence comes as files (photos already shrunk in the
 * browser); `denuncias` are the indexes of the police report(s) among them.
 */
export async function reportarIncidente(
  input: ReporteIncidenteInput,
  evidencias: File[] = [],
  denuncias: number[] = [],
): Promise<Resultado & { id?: string }> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: "No tienes permiso para reportar incidentes." };
  if (!(input.tipo in TIPOS_INCIDENTE)) return { error: "Tipo de incidente no válido." };
  const archivos = evidencias.filter((f) => f.size > 0);
  if (archivos.length > MAX_EVIDENCIAS) return { error: `Adjunta hasta ${MAX_EVIDENCIAS} archivos.` };
  for (const f of archivos) {
    if (!TIPOS_EVIDENCIA[f.type]) return { error: "La evidencia debe ser foto (JPG, PNG, WEBP) o PDF." };
    if (f.size > MAX_EVIDENCIA_BYTES) return { error: `«${f.name}» pesa demasiado (máximo 3 MB).` };
  }

  const admin = createAdminClient();
  const { data: a } = await admin
    .from("inv_activos")
    .select("id, etiqueta, nombre, estado, contacto_id, costo, fecha_compra, categoria_id, inv_categorias(vida_util_meses)")
    .eq("id", input.activoId)
    .maybeSingle();
  if (!a) return { error: "El equipo ya no existe." };
  const activo = a as unknown as {
    id: string;
    etiqueta: string;
    nombre: string;
    estado: string;
    contacto_id: string | null;
    costo: number | string | null;
    fecha_compra: string | null;
    inv_categorias: { vida_util_meses: number } | null;
  };
  if (!["asignado", "disponible", "en_reparacion", "pendiente"].includes(activo.estado)) {
    return { error: "Solo se reportan incidentes de equipos en uso o disponibles." };
  }
  const costo = activo.costo == null ? null : Number(activo.costo);
  const libros = valorEnLibros({ costo, fechaCompra: activo.fecha_compra, vidaUtilMeses: activo.inv_categorias?.vida_util_meses ?? null })?.valor ?? 0;
  const borrador = {
    tipo: input.tipo,
    fechaIncidente: input.fechaIncidente,
    descripcion: input.descripcion,
    tieneResponsable: !!activo.contacto_id,
    base: input.base,
    valorLibros: libros,
    costo,
    montoEstimado: input.montoEstimado,
    justificacion: input.justificacion,
    porcentaje: input.porcentaje,
    cuotas: input.cuotas,
    evidencias: archivos.length,
    tieneDenuncia: denuncias.some((i) => i >= 0 && i < archivos.length),
  };
  if (input.enviar) {
    const falta = faltaParaEnviar(borrador, hoyRD());
    if (falta) return { error: falta };
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(input.fechaIncidente)) {
    return { error: "Indica la fecha del incidente" };
  }
  const cobro = calcularCobro({ base: input.base, valorLibros: libros, montoEstimado: input.montoEstimado, porcentaje: input.porcentaje, cuotas: input.cuotas });

  const { data: numero, error: numError } = await admin.rpc("inv_numero_incidente");
  if (numError || !numero) return { error: "No se pudo numerar el incidente." };
  const ahora = new Date().toISOString();
  const { data: inc, error } = await admin
    .from("inv_incidentes")
    .insert({
      numero,
      activo_id: activo.id,
      contacto_id: activo.contacto_id,
      tipo: input.tipo,
      fecha_incidente: input.fechaIncidente,
      descripcion: input.descripcion.trim(),
      base: input.base,
      valor_libros: libros,
      monto_estimado: input.base === "estimado" ? input.montoEstimado : null,
      justificacion: input.base === "estimado" ? input.justificacion : null,
      porcentaje: input.porcentaje,
      cuotas: input.cuotas,
      total: cobro.total,
      estado: input.enviar ? "rrhh" : "borrador",
      creado_por: user.id,
      enviado_at: input.enviar ? ahora : null,
    })
    .select("id")
    .single();
  if (error || !inc) return { error: error?.message ?? "No se pudo guardar el incidente." };

  for (const [i, f] of archivos.entries()) {
    const path = `incidentes/${inc.id}/${Date.now()}-${i + 1}.${TIPOS_EVIDENCIA[f.type]}`;
    const { error: upError } = await admin.storage.from("inventario-evidencias").upload(path, Buffer.from(await f.arrayBuffer()), { contentType: f.type });
    if (upError) {
      await admin.from("inv_incidentes").delete().eq("id", inc.id);
      return { error: `No se pudo subir «${f.name}».` };
    }
    await admin.from("inv_incidente_evidencias").insert({ incidente_id: inc.id, path, nombre: f.name.slice(0, 200), tipo_mime: f.type, es_denuncia: denuncias.includes(i) });
  }

  if (input.enviar) await aplicarAlActivo(admin, user.id, inc.id);
  else await admin.from("inv_eventos").insert({ activo_id: activo.id, tipo: "incidente", detalle: `${numero} · borrador`, app_user_id: user.id });
  revalidar();
  return { id: inc.id };
}

/** A draft goes to Recursos Humanos once everything they need is there. */
export async function enviarIncidente(id: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: "No tienes permiso para enviar incidentes." };
  const inc = await cargarIncidente(id);
  if (!inc) return { error: "El incidente ya no existe." };
  if (inc.estado !== "borrador") return { error: "Este incidente ya fue enviado." };
  const falta = faltaParaEnviar(
    {
      tipo: inc.tipo,
      fechaIncidente: inc.fechaIncidente,
      descripcion: inc.descripcion,
      tieneResponsable: !!inc.contactoId,
      base: inc.base,
      valorLibros: inc.valorLibros,
      costo: inc.activo.costo,
      montoEstimado: inc.montoEstimado,
      justificacion: inc.justificacion,
      porcentaje: inc.porcentaje,
      cuotas: inc.cuotas,
      evidencias: inc.evidencias.length,
      tieneDenuncia: inc.evidencias.some((e) => e.esDenuncia),
    },
    hoyRD(),
  );
  if (falta) return { error: falta };
  const admin = createAdminClient();
  const { data } = await admin
    .from("inv_incidentes")
    .update({ estado: "rrhh", enviado_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("estado", "borrador")
    .select("id");
  if (!data?.length) return { error: "Este incidente ya fue enviado." };
  await aplicarAlActivo(admin, user.id, id);
  revalidar();
  return {};
}

/**
 * Sent to Recursos Humanos: the asset becomes Dañado or Robado / Perdido,
 * leaves its holder (and their act), and the approvers are notified.
 */
async function aplicarAlActivo(admin: Admin, appUserId: string, incidenteId: string) {
  const { data: f } = await admin.from("inv_incidentes").select("numero, tipo, activo_id, contacto_id, total, cuotas").eq("id", incidenteId).single();
  if (!f) return;
  const tipo = TIPOS_INCIDENTE[f.tipo as TipoIncidente];
  const ahora = new Date().toISOString();
  const { data: almacen } = await admin.from("inv_ubicaciones").select("id").eq("es_almacen", true).limit(1);
  await admin
    .from("inv_activos")
    .update({
      estado: tipo.estadoActivo,
      contacto_id: null,
      puesto: null,
      asignado_at: null,
      prestamo_hasta: null,
      acta_entrega_id: null,
      updated_at: ahora,
      // A damaged unit comes back to IT's storeroom; a stolen or lost one is nowhere.
      ubicacion_id: f.tipo === "dano" ? (almacen?.[0]?.id ?? null) : null,
    })
    .eq("id", f.activo_id);
  await admin
    .from("inv_asignaciones")
    .update({ hasta: ahora, motivo_salida: f.tipo === "dano" ? "Daño reportado" : "Robo / pérdida" })
    .eq("activo_id", f.activo_id)
    .is("hasta", null);
  await admin.from("inv_eventos").insert({ activo_id: f.activo_id, tipo: "incidente", detalle: `${f.numero} · ${tipo.label} · enviado a RRHH`, app_user_id: appUserId });
  if (f.contacto_id) await sincronizarActas([f.contacto_id]);

  try {
    const { data: modulo } = await admin.from("modules").select("id").eq("key", "inventario_ti").single();
    const { data: perfiles } = modulo
      ? await admin.from("role_profile_permissions").select("role_profile_id").eq("module_id", modulo.id).eq("can_authorize", true)
      : { data: [] };
    const perfilIds = ((perfiles ?? []) as { role_profile_id: string }[]).map((p) => p.role_profile_id);
    const { data: aprobadores } = perfilIds.length
      ? await admin.from("app_users").select("id, email").in("role_profile_id", perfilIds).eq("status", "active")
      : { data: [] };
    const lista = (aprobadores ?? []) as { id: string; email: string }[];
    const url = `${await getSiteUrl()}/inventario-ti/incidentes?incidente=${incidenteId}`;
    const total = Number(f.total);
    await sendPushToAppUsers(
      lista.map((u) => u.id),
      { title: `Cobro por ${tipo.label.toLowerCase()} de equipo · ${f.numero}`, body: total > 0 ? `${formatoRD(total)} en ${f.cuotas} ${f.cuotas === 1 ? "descuento" : "cuotas"} · por aprobar` : "Sin cobro · para conocimiento", url },
    );
    await sendCobroPorAprobarEmail({ to: lista.map((u) => u.email), numero: f.numero, tipo: tipo.label, total: total > 0 ? formatoRD(total) : null, cuotas: f.cuotas, url });
  } catch (err) {
    console.error("Failed to notify incident approvers:", err);
  }
}

/** Recursos Humanos approves or rejects the payroll charge. */
export async function resolverIncidente(id: string, decision: "aprobar" | "rechazar", motivo?: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.autorizar) return { error: "Solo Recursos Humanos puede aprobar o rechazar cobros." };
  if (decision === "rechazar" && !motivo?.trim()) return { error: "Escribe por qué se rechaza." };
  const admin = createAdminClient();
  const ahora = new Date().toISOString();
  const { data } = await admin
    .from("inv_incidentes")
    .update({
      estado: decision === "aprobar" ? "aprobado" : "rechazado",
      resuelto_por: user.id,
      resuelto_at: ahora,
      motivo_rechazo: decision === "rechazar" ? motivo!.trim() : null,
      updated_at: ahora,
    })
    .eq("id", id)
    .eq("estado", "rrhh")
    .select("numero, activo_id, creado_por");
  const fila = data?.[0] as { numero: string; activo_id: string; creado_por: string | null } | undefined;
  if (!fila) return { error: "Este cobro ya no está pendiente." };
  await admin.from("inv_eventos").insert({
    activo_id: fila.activo_id,
    tipo: "incidente",
    detalle: `${fila.numero} · ${decision === "aprobar" ? "cobro aprobado por RRHH" : "cobro rechazado por RRHH"}`,
    app_user_id: user.id,
  });
  if (fila.creado_por) {
    try {
      await sendPushToAppUsers([fila.creado_por], {
        title: `${fila.numero} ${decision === "aprobar" ? "aprobado" : "rechazado"} por RRHH`,
        body: decision === "aprobar" ? "El descuento quedó programado en nómina." : (motivo ?? ""),
        url: `${await getSiteUrl()}/inventario-ti/incidentes?incidente=${id}`,
      });
    } catch (err) {
      console.error("Failed to notify incident reporter:", err);
    }
  }
  revalidar();
  return {};
}

/** Recursos Humanos marks an approved charge as fully deducted. */
export async function marcarCobrado(id: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.autorizar) return { error: "Solo Recursos Humanos puede marcar cobros." };
  const admin = createAdminClient();
  const ahora = new Date().toISOString();
  const { data } = await admin
    .from("inv_incidentes")
    .update({ estado: "cobrado", cobrado_at: ahora, updated_at: ahora })
    .eq("id", id)
    .eq("estado", "aprobado")
    .select("numero, activo_id");
  const fila = data?.[0] as { numero: string; activo_id: string } | undefined;
  if (!fila) return { error: "Solo se marcan como cobrados los cobros aprobados." };
  await admin.from("inv_eventos").insert({ activo_id: fila.activo_id, tipo: "incidente", detalle: `${fila.numero} · cobrado`, app_user_id: user.id });
  revalidar();
  return {};
}

/** A draft can be discarded (nothing was applied to the asset yet). */
export async function borrarBorrador(id: string): Promise<Resultado> {
  const { user, permisos } = await sesion();
  if (!user || !permisos.editar) return { error: "No tienes permiso." };
  const admin = createAdminClient();
  const { data: evs } = await admin.from("inv_incidente_evidencias").select("path").eq("incidente_id", id);
  const { data } = await admin.from("inv_incidentes").delete().eq("id", id).eq("estado", "borrador").select("id");
  if (!data?.length) return { error: "Solo se pueden borrar borradores." };
  const paths = ((evs ?? []) as { path: string }[]).map((e) => e.path);
  if (paths.length) await admin.storage.from("inventario-evidencias").remove(paths);
  revalidar();
  return {};
}
