import "server-only";
import { createClient } from "@/lib/supabase/server";
import { estadoAgente } from "@/lib/controlAcceso/reglas";
import { nombresUsuarios, todas, trozos, type Admin } from "@/lib/controlAcceso/servidor";
import type { DatosCambio, EstadoCambio, PermisoPuerta, TipoCambio } from "@/lib/controlAcceso/tipos";
import type {
  CambioResumen,
  ContactoAcceso,
  ContactoVinculado,
  ControladoraAcceso,
  DatosControlAcceso,
  DesactivadoConAcceso,
  FilaHistorialAcceso,
  PermisosAcceso,
  PersonaAcceso,
  TarjetaNueva,
} from "@/lib/controlAcceso/vista";

// Server-side pieces of the Control de acceso actions. Reading needs "Ver" on
// control_acceso; writes check their own flag and use the service role.

export async function sesionAcceso() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, permisos: { ver: false, agregar: false, editar: false } as PermisosAcceso };
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "control_acceso" });
  const f = data?.[0];
  const permisos: PermisosAcceso = { ver: Boolean(f?.can_view), agregar: Boolean(f?.can_add), editar: Boolean(f?.can_edit) };
  return { user, permisos };
}

export interface CambioRow {
  id: string;
  tipo: TipoCambio;
  persona_id: number | null;
  datos: DatosCambio;
  estado: EstadoCambio;
  error: string | null;
  intentos: number;
  motivo: string | null;
  creado_por: string | null;
  created_at: string;
  aplicado_at: string | null;
}

const CAMBIO_SELECT = "id, tipo, persona_id, datos, estado, error, intentos, motivo, creado_por, created_at, aplicado_at";
export const ACTIVOS: EstadoCambio[] = ["pendiente", "aplicando"];

interface PersonaRow {
  n3k_id: number;
  consumer_no: string | null;
  nombre: string;
  tarjeta: number | null;
  grupo_id: number | null;
  vigente_desde: string | null;
  vigente_hasta: string | null;
  contacto_id: string | null;
  vinculo: "auto" | "manual" | null;
}

interface ContactoRow {
  id: string;
  first_name: string | null;
  last_name: string | null;
  department_id: string | null;
  status: string | null;
  deactivated_at: string | null;
  photo_url: string | null;
}

const CONTACTO_SELECT = "id, first_name, last_name, department_id, status, deactivated_at, photo_url";

const nombreContacto = (c: { first_name: string | null; last_name: string | null }) => `${c.first_name ?? ""} ${c.last_name ?? ""}`.replace(/\s+/g, " ").trim();

function resumen(c: CambioRow): CambioResumen {
  return { id: c.id, tipo: c.tipo, estado: c.estado, error: c.error, createdAt: c.created_at, agregar: c.datos?.agregar ?? [], quitar: c.datos?.quitar ?? [] };
}

/** The doors a person holds now (portal copy of N3000). */
export async function permisosDe(admin: Admin, personaId: number): Promise<PermisoPuerta[]> {
  const { data, error } = await admin.from("acc_permisos").select("puerta_id, franja_id").eq("persona_id", personaId);
  if (error) throw error;
  return ((data ?? []) as PermisoPuerta[]).map((p) => ({ puerta_id: p.puerta_id, franja_id: p.franja_id }));
}

/** A change for this person waiting for (or being applied by) the agent. */
export async function hayCambioActivo(admin: Admin, personaId: number): Promise<boolean> {
  const { data, error } = await admin.from("acc_cambios").select("id").eq("persona_id", personaId).in("estado", ACTIVOS).limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Everything the screen needs (the caller already checked "Ver"). */
export async function cargarDatos(admin: Admin, permisos: PermisosAcceso): Promise<DatosControlAcceso> {
  const [personas, permisosRows, puertas, controladoras, franjas, grupos, agente, activos, historial, deptos] = await Promise.all([
    todas<PersonaRow>((d, h) =>
      admin.from("acc_personas").select("n3k_id, consumer_no, nombre, tarjeta, grupo_id, vigente_desde, vigente_hasta, contacto_id, vinculo").order("nombre").order("n3k_id").range(d, h),
    ),
    todas<{ persona_id: number; puerta_id: number; franja_id: number }>((d, h) =>
      admin.from("acc_permisos").select("persona_id, puerta_id, franja_id").order("persona_id").order("puerta_id").range(d, h),
    ),
    admin.from("acc_puertas").select("n3k_id, controladora_id, numero, nombre, habilitada").order("controladora_id").order("numero"),
    admin.from("acc_controladoras").select("n3k_id, numero, sn, ip, zona, estado, ultima_respuesta_at").order("numero"),
    admin.from("acc_franjas").select("n3k_id, nombre").order("n3k_id"),
    admin.from("acc_grupos").select("n3k_id, nombre").order("nombre"),
    admin.from("acc_agente").select("ultima_conexion_at, version, ultimo_snapshot_at").eq("id", true).maybeSingle(),
    admin.from("acc_cambios").select(CAMBIO_SELECT).in("estado", ACTIVOS).order("created_at", { ascending: true }),
    admin.from("acc_cambios").select(CAMBIO_SELECT).order("created_at", { ascending: false }).limit(200),
    admin.from("departments").select("id, name"),
  ]);
  for (const r of [puertas, controladoras, franjas, grupos, agente, activos, historial]) if (r.error) throw r.error;

  // Agenda: active people (for linking / new cards) + the linked ones that aren't active.
  const activosAgenda = await todas<ContactoRow>((d, h) =>
    admin.from("contacts").select(CONTACTO_SELECT).eq("status", "active").order("first_name").order("id").range(d, h),
  );
  const contactoPorId = new Map(activosAgenda.map((c) => [c.id, c]));
  const faltan = [...new Set(personas.map((p) => p.contacto_id).filter((id): id is string => Boolean(id) && !contactoPorId.has(id!)))];
  for (const parte of trozos(faltan, 200)) {
    const { data, error } = await admin.from("contacts").select(CONTACTO_SELECT).in("id", parte);
    if (error) throw error;
    for (const c of (data ?? []) as ContactoRow[]) contactoPorId.set(c.id, c);
  }
  const deptoPorId = new Map(((deptos.data ?? []) as { id: string; name: string }[]).map((d) => [d.id, d.name]));
  const vinculado = (id: string | null): ContactoVinculado | null => {
    const c = id ? contactoPorId.get(id) : undefined;
    if (!c) return null;
    return { id: c.id, nombre: nombreContacto(c), departamento: c.department_id ? (deptoPorId.get(c.department_id) ?? null) : null, activo: c.status === "active", foto: c.photo_url?.trim() || null };
  };

  const permisosPorPersona = new Map<number, PermisoPuerta[]>();
  for (const p of permisosRows) permisosPorPersona.set(p.persona_id, [...(permisosPorPersona.get(p.persona_id) ?? []), { puerta_id: p.puerta_id, franja_id: p.franja_id }]);
  const activosRows = (activos.data ?? []) as CambioRow[];
  const pendientePorPersona = new Map<number, CambioRow>();
  for (const c of activosRows) if (c.persona_id !== null && !pendientePorPersona.has(c.persona_id)) pendientePorPersona.set(c.persona_id, c);
  const historialRows = (historial.data ?? []) as CambioRow[];
  // Newest change per person (history is newest first).
  const ultimoPorPersona = new Map<number, CambioRow>();
  for (const c of historialRows) if (c.persona_id !== null && !ultimoPorPersona.has(c.persona_id)) ultimoPorPersona.set(c.persona_id, c);

  const grupoPorId = new Map(((grupos.data ?? []) as { n3k_id: number; nombre: string }[]).map((g) => [g.n3k_id, g.nombre]));
  const personasVista: PersonaAcceso[] = personas.map((p) => {
    const pendiente = pendientePorPersona.get(p.n3k_id);
    const ultimo = ultimoPorPersona.get(p.n3k_id);
    return {
      id: p.n3k_id,
      consumerNo: p.consumer_no,
      nombre: p.nombre,
      tarjeta: p.tarjeta,
      grupoId: p.grupo_id,
      grupo: p.grupo_id !== null ? (grupoPorId.get(p.grupo_id) ?? null) : null,
      vigenteDesde: p.vigente_desde,
      vigenteHasta: p.vigente_hasta,
      contacto: vinculado(p.contacto_id),
      vinculo: p.vinculo,
      permisos: permisosPorPersona.get(p.n3k_id) ?? [],
      cambioPendiente: pendiente ? resumen(pendiente) : null,
      ultimoError: !pendiente && ultimo?.estado === "error" ? resumen(ultimo) : null,
    };
  });

  const nuevas: TarjetaNueva[] = activosRows
    .filter((c) => c.tipo === "nueva")
    .map((c) => ({
      cambioId: c.id,
      tarjeta: c.datos.tarjeta,
      nombre: c.datos.nombre ?? "",
      grupoId: c.datos.grupo_id ?? null,
      contactoId: c.datos.contacto_id ?? null,
      estado: c.estado,
      agregar: c.datos.agregar ?? [],
      createdAt: c.created_at,
    }));

  const personasPorPuerta = new Map<number, number>();
  for (const p of permisosRows) personasPorPuerta.set(p.puerta_id, (personasPorPuerta.get(p.puerta_id) ?? 0) + 1);
  const puertasRows = (puertas.data ?? []) as { n3k_id: number; controladora_id: number; numero: number; nombre: string; habilitada: boolean }[];
  const controladorasVista: ControladoraAcceso[] = (
    (controladoras.data ?? []) as { n3k_id: number; numero: number | null; sn: number; ip: string | null; zona: string | null; estado: string | null; ultima_respuesta_at: string | null }[]
  ).map((c) => ({
    id: c.n3k_id,
    numero: c.numero,
    sn: c.sn,
    ip: c.ip,
    zona: c.zona,
    estado: c.estado,
    ultimaRespuestaAt: c.ultima_respuesta_at,
    puertas: puertasRows
      .filter((p) => p.controladora_id === c.n3k_id)
      .map((p) => ({ id: p.n3k_id, controladoraId: p.controladora_id, numero: p.numero, nombre: p.nombre, habilitada: p.habilitada, personas: personasPorPuerta.get(p.n3k_id) ?? 0 })),
  }));

  const nombres = await nombresUsuarios(
    admin,
    historialRows.map((c) => c.creado_por),
  );
  const nombrePersona = new Map(personas.map((p) => [p.n3k_id, p.nombre]));
  const historialVista: FilaHistorialAcceso[] = historialRows.map((c) => ({
    id: c.id,
    tipo: c.tipo,
    estado: c.estado,
    error: c.error,
    intentos: c.intentos,
    motivo: c.motivo,
    creadoPor: c.creado_por ? (nombres.get(c.creado_por) ?? null) : null,
    createdAt: c.created_at,
    aplicadoAt: c.aplicado_at,
    tarjeta: c.datos?.tarjeta ?? null,
    personaId: c.persona_id,
    nombre: (c.persona_id !== null ? nombrePersona.get(c.persona_id) : undefined) ?? c.datos?.nombre ?? "",
    agregar: c.datos?.agregar ?? [],
    quitar: c.datos?.quitar ?? [],
  }));

  const contactos: ContactoAcceso[] = activosAgenda
    .map((c) => ({ id: c.id, nombre: nombreContacto(c), departamento: c.department_id ? (deptoPorId.get(c.department_id) ?? null) : null }))
    .filter((c) => c.nombre);

  const desactivados: DesactivadoConAcceso[] = personasVista
    .filter((p) => p.contacto && !p.contacto.activo && p.permisos.length > 0)
    .map((p) => ({
      personaId: p.id,
      nombre: p.nombre,
      tarjeta: p.tarjeta,
      contactoNombre: p.contacto!.nombre,
      desactivadoAt: contactoPorId.get(p.contacto!.id)?.deactivated_at ?? null,
      puertas: p.permisos.length,
      pendiente: p.cambioPendiente !== null,
    }));

  const ag = agente.data as { ultima_conexion_at: string | null; version: string | null; ultimo_snapshot_at: string | null } | null;
  return {
    permisos,
    personas: personasVista,
    nuevas,
    controladoras: controladorasVista,
    franjas: ((franjas.data ?? []) as { n3k_id: number; nombre: string }[]).map((f) => ({ id: f.n3k_id, nombre: f.nombre })),
    grupos: ((grupos.data ?? []) as { n3k_id: number; nombre: string }[]).filter((g) => esGrupoColaboradores(g.nombre)).map((g) => ({ id: g.n3k_id, nombre: g.nombre })),
    agente: {
      estado: estadoAgente(ag?.ultima_conexion_at ?? null),
      ultimaConexionAt: ag?.ultima_conexion_at ?? null,
      version: ag?.version ?? null,
      ultimoSnapshotAt: ag?.ultimo_snapshot_at ?? null,
    },
    historial: historialVista,
    contactos,
    desactivados,
  };
}

export function esGrupoColaboradores(nombre: string): boolean {
  return nombre.trim().toUpperCase().startsWith("COLABORADORES");
}
