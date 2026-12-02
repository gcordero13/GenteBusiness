"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { datosAgenda, esMotivo, limpiarTexto, type AjustePersona, type ContactoCarnet, type DatosCarnet, type EstadoCarnet, type MotivoCarnet } from "@/lib/carnet/datos";
import { esOpcion, marcaDeEmpresa, type MarcaCarnet, type OpcionCarnet } from "@/lib/carnet/diseno";
import type { LogoPreview } from "./CarnetPreview";
import {
  cargarAjustes,
  cargarContactos,
  cargarEmpresas,
  cargarPlantillas,
  insertarEmisiones,
  logoEmpresa,
  resolverPersonas,
  sesionCarnet,
  ultimasEmisiones,
  type PermisosCarnet,
} from "./servidor";

// Server side of Carnetización (user, 2026-12-01). Reading needs "Ver";
// adjusting a person's badge text and registering printed badges needs
// "Editar"; choosing a company's design needs "Gestionar". People are active
// Agenda contacts.

interface Resultado {
  error?: string;
}

const SIN_PERMISO = "No tienes permiso para hacer esto en Carnetización.";

export interface EmpresaCarnetizacion {
  id: string;
  nombre: string;
  marca: MarcaCarnet;
  opcion: OpcionCarnet;
  logo: LogoPreview | null;
  /** Why the logo won't print as well as it could (null = fine). */
  avisoLogo: string | null;
}

export interface PersonaCarnetizacion {
  id: string;
  contacto: ContactoCarnet & { departamentoId: string | null };
  ajuste: AjustePersona | null;
  /** The Agenda's own text (for "Restaurar desde la Agenda"). */
  agenda: Omit<DatosCarnet, "fotoUrl" | "empresaId">;
  datos: DatosCarnet;
  estado: EstadoCarnet;
  marca: MarcaCarnet;
  opcion: OpcionCarnet;
  ultimaEmision: string | null;
  totalEmitidos: number;
}

export interface DatosCarnetizacion {
  permisos: PermisosCarnet;
  personas: PersonaCarnetizacion[];
  empresas: EmpresaCarnetizacion[];
  departamentos: { id: string; nombre: string; empresaId: string | null }[];
  emitidosEsteMes: number;
}

function avisoDeLogo(url: string | null, analizado: Awaited<ReturnType<typeof logoEmpresa>>["analizado"], bajado: boolean): string | null {
  if (!url) return "Esta empresa no tiene logo: el carnet lleva su nombre escrito. Súbelo en Ajustes › Empresas (PNG con fondo transparente).";
  if (!bajado) return "No se pudo descargar el logo de esta empresa; el carnet lleva su nombre escrito.";
  if (!analizado?.info.usable)
    return `El logo está en formato ${analizado?.formato === "webp" ? "WebP" : "no compatible"} y no se puede insertar en el PDF: el carnet lleva el nombre escrito. Súbelo de nuevo en PNG (idealmente con fondo transparente) en Ajustes › Empresas.`;
  if (!analizado.info.admiteBlanco) return "El logo no tiene fondo transparente: en la cabecera sale sobre una placa blanca. Para que salga en blanco como en el diseño, súbelo en PNG transparente.";
  if (Math.max(analizado.info.recorte.w, analizado.info.recorte.h) < 400) return "El logo es de baja resolución; puede verse borroso al imprimir. Se recomienda al menos 1000 px de ancho.";
  return null;
}

async function empresasConLogo(admin: ReturnType<typeof createAdminClient>, plantillas: Map<string, OpcionCarnet>): Promise<EmpresaCarnetizacion[]> {
  const empresas = await cargarEmpresas(admin);
  return Promise.all(
    empresas.map(async (e) => {
      const { bytes, analizado } = await logoEmpresa(e.logo_url);
      const info = analizado?.info ?? null;
      // ?v= changes with the logo's URL, so the browser never shows a stale white version.
      const version = encodeURIComponent((e.logo_url ?? "").slice(-48));
      return {
        id: e.id,
        nombre: e.name,
        marca: marcaDeEmpresa(e.name),
        opcion: plantillas.get(e.id) ?? 1,
        logo: e.logo_url && info ? { url: e.logo_url, urlBlanco: info.admiteBlanco ? `/api/carnetizacion/logo/${e.id}?v=${version}` : null, info } : null,
        avisoLogo: avisoDeLogo(e.logo_url, analizado, Boolean(bytes)),
      };
    }),
  );
}

/** Everything the Carnetización screen needs; null without "Ver". */
export async function cargarCarnetizacion(): Promise<DatosCarnetizacion | null> {
  const { user, permisos } = await sesionCarnet();
  if (!user || !permisos.ver) return null;
  const admin = createAdminClient();
  const [contactos, ajustes, emisiones, plantillas, deptos] = await Promise.all([
    cargarContactos(admin),
    cargarAjustes(admin),
    ultimasEmisiones(admin),
    cargarPlantillas(admin),
    admin.from("departments").select("id, name, company_id").order("name"),
  ]);
  const empresas = await empresasConLogo(admin, plantillas);
  const resueltas = resolverPersonas(contactos, ajustes, emisiones, plantillas);

  // "Este mes" in Dominican time (UTC-4, no DST).
  const ahora = new Date(Date.now() - 4 * 3600_000);
  const inicioMes = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), 1, 4)).toISOString();
  const { count } = await admin.from("carnets").select("id", { count: "exact", head: true }).gte("emitido_at", inicioMes);

  return {
    permisos,
    emitidosEsteMes: count ?? 0,
    empresas,
    departamentos: ((deptos.data ?? []) as { id: string; name: string; company_id: string | null }[]).map((d) => ({ id: d.id, nombre: d.name, empresaId: d.company_id })),
    personas: resueltas.map((p) => ({
      id: p.contacto.id,
      contacto: p.contacto,
      ajuste: p.ajuste,
      agenda: datosAgenda(p.contacto),
      datos: p.datos,
      estado: p.estado,
      marca: p.marca,
      opcion: p.opcion,
      ultimaEmision: emisiones.get(p.contacto.id)?.ultimo.emitidoAt ?? null,
      totalEmitidos: emisiones.get(p.contacto.id)?.total ?? 0,
    })),
  };
}

export interface AjustesInput {
  nombre: string;
  apellidos: string;
  puesto: string;
  departamento: string;
}

/**
 * Saves how a person's name / position / department read on the badge. Only
 * real differences from the Agenda are stored (a value equal to the Agenda's,
 * or blank, means "use the Agenda"), so later Agenda edits still flow through.
 */
export async function guardarAjustesPersona(contactoId: string, input: AjustesInput): Promise<Resultado> {
  const { user, permisos } = await sesionCarnet();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const [contacto] = await cargarContactos(admin, [contactoId]);
  if (!contacto) return { error: "No se encontró a la persona en la Agenda." };
  const agenda = datosAgenda(contacto);
  const campo = (valor: string, deAgenda: string) => {
    const v = limpiarTexto(valor).slice(0, 120);
    return v && v !== deAgenda ? v : null;
  };
  const fila = {
    nombre: campo(input.nombre, agenda.nombre),
    apellidos: campo(input.apellidos, agenda.apellidos),
    puesto: campo(input.puesto, agenda.puesto),
    departamento: campo(input.departamento, agenda.departamento),
  };
  const vacio = Object.values(fila).every((v) => v === null);
  const { error } = vacio
    ? await admin.from("carnet_ajustes_persona").delete().eq("contacto_id", contactoId)
    : await admin
        .from("carnet_ajustes_persona")
        .upsert({ contacto_id: contactoId, ...fila, updated_at: new Date().toISOString(), updated_by: user.id }, { onConflict: "contacto_id" });
  if (error) return { error: "No se pudieron guardar los cambios del carnet." };
  revalidatePath("/carnetizacion");
  return {};
}

/** Chooses a company's badge design (1..4). */
export async function guardarPlantilla(companyId: string, opcion: number): Promise<Resultado> {
  const { user, permisos } = await sesionCarnet();
  if (!user || !permisos.administrar) return { error: SIN_PERMISO };
  if (!esOpcion(opcion)) return { error: "Diseño no válido." };
  const admin = createAdminClient();
  const { error } = await admin
    .from("carnet_plantillas")
    .upsert({ company_id: companyId, opcion, updated_at: new Date().toISOString(), updated_by: user.id }, { onConflict: "company_id" });
  if (error) return { error: "No se pudo guardar el diseño." };
  revalidatePath("/carnetizacion");
  return {};
}

/** Registers badges as issued without printing (e.g. printed from a downloaded preview). */
export async function registrarEmision(contactoIds: string[], motivo: string, notas: string | null): Promise<Resultado & { registrados?: number }> {
  const { user, permisos } = await sesionCarnet();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  if (!esMotivo(motivo)) return { error: "Elige el motivo de la emisión." };
  const ids = [...new Set(contactoIds)].slice(0, 500);
  if (ids.length === 0) return { error: "No hay personas seleccionadas." };
  const admin = createAdminClient();
  const [contactos, ajustes, plantillas] = await Promise.all([cargarContactos(admin, ids), cargarAjustes(admin, ids), cargarPlantillas(admin)]);
  const personas = resolverPersonas(contactos, ajustes, new Map(), plantillas);
  const r = await insertarEmisiones(admin, user.id, personas, motivo as MotivoCarnet, limpiarTexto(notas).slice(0, 500) || null);
  if (r.error) return r;
  revalidatePath("/carnetizacion");
  return { registrados: personas.length };
}

export interface FiltrosHistorial {
  desde?: string | null;
  hasta?: string | null;
  empresaId?: string | null;
  motivo?: string | null;
  contactoId?: string | null;
}

export interface FilaHistorial {
  id: string;
  contactoId: string;
  persona: string;
  puesto: string | null;
  departamento: string | null;
  empresaId: string | null;
  empresa: string | null;
  opcion: number;
  motivo: MotivoCarnet;
  notas: string | null;
  emitidoPor: string | null;
  emitidoAt: string;
}

/** Issued badges, newest first (up to 2000 rows for the filters given). */
export async function historialCarnets(filtros: FiltrosHistorial = {}): Promise<FilaHistorial[] | null> {
  const { user, permisos } = await sesionCarnet();
  if (!user || !permisos.ver) return null;
  const admin = createAdminClient();
  let q = admin
    .from("carnets")
    .select("id, contacto_id, company_id, opcion, nombre, apellidos, puesto, departamento, motivo, notas, emitido_por, emitido_at, companies(name)")
    .order("emitido_at", { ascending: false })
    .limit(2000);
  // Dates are Dominican calendar days (UTC-4).
  if (filtros.desde && /^\d{4}-\d{2}-\d{2}$/.test(filtros.desde)) q = q.gte("emitido_at", `${filtros.desde}T04:00:00Z`);
  if (filtros.hasta && /^\d{4}-\d{2}-\d{2}$/.test(filtros.hasta)) {
    const fin = new Date(`${filtros.hasta}T04:00:00Z`);
    fin.setUTCDate(fin.getUTCDate() + 1);
    q = q.lt("emitido_at", fin.toISOString());
  }
  if (filtros.empresaId) q = q.eq("company_id", filtros.empresaId);
  if (filtros.motivo && esMotivo(filtros.motivo)) q = q.eq("motivo", filtros.motivo);
  if (filtros.contactoId) q = q.eq("contacto_id", filtros.contactoId);
  const { data, error } = await q;
  if (error) return [];
  const filas = (data ?? []) as unknown as {
    id: string;
    contacto_id: string;
    company_id: string | null;
    opcion: number;
    nombre: string;
    apellidos: string;
    puesto: string | null;
    departamento: string | null;
    motivo: MotivoCarnet;
    notas: string | null;
    emitido_por: string | null;
    emitido_at: string;
    companies: { name: string } | null;
  }[];
  const usuarios = [...new Set(filas.map((f) => f.emitido_por).filter((v): v is string => Boolean(v)))];
  const nombres = new Map<string, string>();
  for (let i = 0; i < usuarios.length; i += 200) {
    const { data: us } = await admin.from("app_users").select("id, full_name, email").in("id", usuarios.slice(i, i + 200));
    for (const u of (us ?? []) as { id: string; full_name: string | null; email: string }[]) nombres.set(u.id, u.full_name || u.email);
  }
  return filas.map((f) => ({
    id: f.id,
    contactoId: f.contacto_id,
    persona: `${f.nombre} ${f.apellidos}`.trim(),
    puesto: f.puesto,
    departamento: f.departamento,
    empresaId: f.company_id,
    empresa: f.companies?.name ?? null,
    opcion: f.opcion,
    motivo: f.motivo,
    notas: f.notas,
    emitidoPor: f.emitido_por ? (nombres.get(f.emitido_por) ?? null) : null,
    emitidoAt: f.emitido_at,
  }));
}
