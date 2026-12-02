import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { datosCarnet, estadoCarnet, type AjustePersona, type ContactoCarnet, type DatosCarnet, type EmisionCarnet, type EstadoCarnet, type MotivoCarnet } from "@/lib/carnet/datos";
import { esOpcion, marcaDeEmpresa, type MarcaCarnet, type OpcionCarnet } from "@/lib/carnet/diseno";
import { analizarLogo, bajarImagen, type LogoAnalizado } from "@/lib/carnet/imagen";

// Server-side pieces shared by the Carnetización actions and its API routes
// (PDF and white logo). Reading needs "Ver" on carnetizacion; writes check
// their own flag and go through the service role.

export type Admin = ReturnType<typeof createAdminClient>;

export interface PermisosCarnet {
  ver: boolean;
  /** Adjust a person's badge text, print and register badges. */
  editar: boolean;
  /** Choose each company's design. */
  administrar: boolean;
}

export async function sesionCarnet() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, permisos: { ver: false, editar: false, administrar: false } as PermisosCarnet };
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "carnetizacion" });
  const f = data?.[0];
  const permisos: PermisosCarnet = {
    ver: Boolean(f?.can_view),
    editar: Boolean(f?.can_edit),
    administrar: Boolean(f?.can_manage),
  };
  return { user, permisos };
}

/** PostgREST returns at most 1000 rows per request: page with .range(). */
export async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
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
  position: string | null;
  photo_url: string | null;
  company_id: string | null;
  department_id: string | null;
  departments: { name: string } | null;
  companies: { name: string } | null;
}

const CONTACTO_SELECT = "id, first_name, last_name, position, photo_url, company_id, department_id, departments(name), companies(name)";

export interface ContactoConDepto extends ContactoCarnet {
  departamentoId: string | null;
}

function aContacto(c: ContactoRow): ContactoConDepto {
  return {
    id: c.id,
    nombres: c.first_name ?? "",
    apellidos: c.last_name ?? "",
    puesto: c.position,
    departamento: c.departments?.name ?? null,
    departamentoId: c.department_id,
    empresaId: c.company_id,
    empresa: c.companies?.name ?? null,
    fotoUrl: c.photo_url,
  };
}

/** Active Agenda contacts (all of them, or only `ids`). */
export async function cargarContactos(admin: Admin, ids?: string[]): Promise<ContactoConDepto[]> {
  if (ids) {
    const filas: ContactoRow[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin.from("contacts").select(CONTACTO_SELECT).in("id", ids.slice(i, i + 200));
      if (error) throw error;
      filas.push(...((data ?? []) as unknown as ContactoRow[]));
    }
    return filas.map(aContacto);
  }
  const filas = await todas<ContactoRow>(
    (d, h) =>
      admin.from("contacts").select(CONTACTO_SELECT).eq("status", "active").order("first_name").order("id").range(d, h) as unknown as PromiseLike<{
        data: ContactoRow[] | null;
        error: unknown;
      }>,
  );
  return filas.map(aContacto);
}

interface AjusteRow {
  contacto_id: string;
  nombre: string | null;
  apellidos: string | null;
  puesto: string | null;
  departamento: string | null;
}

export async function cargarAjustes(admin: Admin, ids?: string[]): Promise<Map<string, AjustePersona>> {
  const filas: AjusteRow[] = [];
  if (ids) {
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin.from("carnet_ajustes_persona").select("contacto_id, nombre, apellidos, puesto, departamento").in("contacto_id", ids.slice(i, i + 200));
      if (error) throw error;
      filas.push(...((data ?? []) as AjusteRow[]));
    }
  } else {
    filas.push(
      ...(await todas<AjusteRow>(
        (d, h) =>
          admin.from("carnet_ajustes_persona").select("contacto_id, nombre, apellidos, puesto, departamento").range(d, h) as unknown as PromiseLike<{
            data: AjusteRow[] | null;
            error: unknown;
          }>,
      )),
    );
  }
  return new Map(filas.map((a) => [a.contacto_id, { nombre: a.nombre, apellidos: a.apellidos, puesto: a.puesto, departamento: a.departamento }]));
}

export interface EmpresaRow {
  id: string;
  name: string;
  logo_url: string | null;
}

export async function cargarEmpresas(admin: Admin): Promise<EmpresaRow[]> {
  const { data, error } = await admin.from("companies").select("id, name, logo_url").order("name");
  if (error) throw error;
  return (data ?? []) as EmpresaRow[];
}

/** Each company's chosen design (1 when never chosen). */
export async function cargarPlantillas(admin: Admin): Promise<Map<string, OpcionCarnet>> {
  const { data, error } = await admin.from("carnet_plantillas").select("company_id, opcion");
  if (error) throw error;
  return new Map(((data ?? []) as { company_id: string; opcion: number }[]).map((p) => [p.company_id, esOpcion(p.opcion) ? p.opcion : 1]));
}

// Logos are analyzed (format, transparency, visible part) once per URL and
// kept in memory: a page load or a 200-card batch shouldn't decode the same
// PNG again. A new upload has a new URL, so it's never stale.
const cacheLogos = new Map<string, Promise<{ bytes: Uint8Array | null; analizado: LogoAnalizado | null }>>();

export function logoEmpresa(url: string | null): Promise<{ bytes: Uint8Array | null; analizado: LogoAnalizado | null }> {
  if (!url) return Promise.resolve({ bytes: null, analizado: null });
  let p = cacheLogos.get(url);
  if (!p) {
    p = (async () => {
      const bytes = await bajarImagen(url, 6000);
      const analizado = await analizarLogo(bytes).catch(() => null);
      return { bytes, analizado };
    })();
    // A failed download must be retried next time, not cached forever.
    p.then((r) => {
      if (!r.bytes) cacheLogos.delete(url);
    });
    if (cacheLogos.size > 50) cacheLogos.delete(cacheLogos.keys().next().value!);
    cacheLogos.set(url, p);
  }
  return p;
}

/** The latest issued badge of each person (and how many they've had). */
export async function ultimasEmisiones(admin: Admin, ids?: string[]): Promise<Map<string, { ultimo: EmisionCarnet; total: number }>> {
  interface Row {
    contacto_id: string;
    company_id: string | null;
    nombre: string;
    apellidos: string;
    puesto: string | null;
    departamento: string | null;
    foto_url: string | null;
    emitido_at: string;
  }
  const select = "contacto_id, company_id, nombre, apellidos, puesto, departamento, foto_url, emitido_at";
  let filas: Row[];
  if (ids) {
    filas = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin.from("carnets").select(select).in("contacto_id", ids.slice(i, i + 200)).order("emitido_at", { ascending: false });
      if (error) throw error;
      filas.push(...((data ?? []) as Row[]));
    }
    filas.sort((a, b) => b.emitido_at.localeCompare(a.emitido_at));
  } else {
    filas = await todas<Row>(
      (d, h) => admin.from("carnets").select(select).order("emitido_at", { ascending: false }).order("id").range(d, h) as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>,
    );
  }
  const mapa = new Map<string, { ultimo: EmisionCarnet; total: number }>();
  for (const f of filas) {
    const actual = mapa.get(f.contacto_id);
    if (actual) {
      actual.total++;
      continue;
    }
    mapa.set(f.contacto_id, {
      total: 1,
      ultimo: {
        nombre: f.nombre,
        apellidos: f.apellidos,
        puesto: f.puesto ?? "",
        departamento: f.departamento ?? "",
        fotoUrl: f.foto_url,
        empresaId: f.company_id,
        emitidoAt: f.emitido_at,
      },
    });
  }
  return mapa;
}

export interface PersonaResuelta {
  contacto: ContactoConDepto;
  ajuste: AjustePersona | null;
  datos: DatosCarnet;
  estado: EstadoCarnet;
  marca: MarcaCarnet;
  opcion: OpcionCarnet;
}

/** Resolves what each person's badge says today (Agenda + overrides) and its design. */
export function resolverPersonas(
  contactos: ContactoConDepto[],
  ajustes: Map<string, AjustePersona>,
  emisiones: Map<string, { ultimo: EmisionCarnet }>,
  plantillas: Map<string, OpcionCarnet>,
): PersonaResuelta[] {
  return contactos.map((c) => {
    const ajuste = ajustes.get(c.id) ?? null;
    const datos = datosCarnet(c, ajuste);
    return {
      contacto: c,
      ajuste,
      datos,
      estado: estadoCarnet(datos, emisiones.get(c.id)?.ultimo ?? null),
      marca: marcaDeEmpresa(c.empresa),
      opcion: (c.empresaId && plantillas.get(c.empresaId)) || 1,
    };
  });
}

/** Logs the printed badges with a snapshot of what each one says. */
export async function insertarEmisiones(admin: Admin, userId: string, personas: PersonaResuelta[], motivo: MotivoCarnet, notas: string | null): Promise<{ error?: string }> {
  if (personas.length === 0) return {};
  const filas = personas.map((p) => ({
    contacto_id: p.contacto.id,
    company_id: p.contacto.empresaId,
    opcion: p.opcion,
    nombre: p.datos.nombre,
    apellidos: p.datos.apellidos,
    puesto: p.datos.puesto || null,
    departamento: p.datos.departamento || null,
    foto_url: p.datos.fotoUrl,
    motivo,
    notas,
    emitido_por: userId,
  }));
  const { error } = await admin.from("carnets").insert(filas);
  return error ? { error: "No se pudo registrar la emisión de los carnets." } : {};
}
