"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { construirCambioPuertas, validarTarjeta } from "@/lib/controlAcceso/reglas";
import type { Admin } from "@/lib/controlAcceso/servidor";
import type { DatosCambio, PermisoPuerta } from "@/lib/controlAcceso/tipos";
import type { DatosControlAcceso } from "@/lib/controlAcceso/vista";
import { ACTIVOS, cargarDatos, esGrupoColaboradores, hayCambioActivo, permisosDe, sesionAcceso, type CambioRow } from "./servidor";

// Server side of Control de acceso (user, 2026-12-02). Reading needs "Ver";
// a new card needs "Agregar"; changing / withdrawing doors, linking people to
// the Agenda and retrying failed changes need "Editar". Nothing here touches
// N3000: changes are queued in acc_cambios with explicit "agregar" / "quitar"
// lists and the agent on the N3000 server applies them.

interface Resultado {
  error?: string;
}

const SIN_PERMISO = "No tienes permiso para hacer esto en Control de acceso.";
const RUTA = "/control-acceso";

/** Everything the Control de acceso screen needs; null without "Ver". */
export async function cargarControlAcceso(): Promise<DatosControlAcceso | null> {
  const { user, permisos } = await sesionAcceso();
  if (!user || !permisos.ver) return null;
  return cargarDatos(createAdminClient(), permisos);
}

export interface PuertaMarcada {
  puerta_id: number;
  franja_id: number;
}

/**
 * Checks the doors and time profiles exist (the portal only knows the 5
 * managed controllers' doors) and drops repeats. A disabled door can't be
 * given, only kept by someone who already has it.
 */
async function validarPuertas(admin: Admin, marcadas: PuertaMarcada[], actuales: PermisoPuerta[] = []): Promise<{ puertas: PermisoPuerta[] } | { error: string }> {
  if (!Array.isArray(marcadas)) return { error: "Puertas no válidas." };
  const [puertas, franjas] = await Promise.all([admin.from("acc_puertas").select("n3k_id, nombre, habilitada"), admin.from("acc_franjas").select("n3k_id")]);
  if (puertas.error || franjas.error) return { error: "No se pudieron leer las puertas." };
  const puertaPorId = new Map(((puertas.data ?? []) as { n3k_id: number; nombre: string; habilitada: boolean }[]).map((p) => [p.n3k_id, p]));
  const franjasIds = new Set(((franjas.data ?? []) as { n3k_id: number }[]).map((f) => f.n3k_id));
  const tenia = new Set(actuales.map((p) => p.puerta_id));
  const vistas = new Map<number, PermisoPuerta>();
  for (const m of marcadas) {
    const puertaId = Number(m?.puerta_id);
    const franjaId = Number(m?.franja_id ?? 1);
    const puerta = puertaPorId.get(puertaId);
    if (!puerta) return { error: "Una de las puertas no es de las controladoras administradas." };
    if (!franjasIds.has(franjaId)) return { error: "Uno de los horarios no existe." };
    if (!puerta.habilitada && !tenia.has(puertaId)) return { error: `La puerta ${puerta.nombre} está deshabilitada en N3000.` };
    if (!vistas.has(puertaId)) vistas.set(puertaId, { puerta_id: puertaId, franja_id: franjaId });
  }
  return { puertas: [...vistas.values()] };
}

function limpiar(texto: unknown, max: number): string {
  return String(texto ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export interface NuevaTarjetaInput {
  tarjeta: string | number;
  contacto_id?: string | null;
  nombre: string;
  grupo_id: number;
  puertas: PuertaMarcada[];
}

/** Queues a new card (person + doors) for the agent to create in N3000. */
export async function crearTarjeta(input: NuevaTarjetaInput): Promise<Resultado> {
  const { user, permisos } = await sesionAcceso();
  if (!user || !permisos.agregar) return { error: SIN_PERMISO };
  const t = validarTarjeta(input?.tarjeta);
  if (!t.ok) return { error: t.error };
  const nombre = limpiar(input.nombre, 50);
  if (!nombre) return { error: "Escribe el nombre de la persona." };
  const admin = createAdminClient();

  const contactoId = input.contacto_id || null;
  if (contactoId) {
    const { data } = await admin.from("contacts").select("id, status").eq("id", contactoId).maybeSingle();
    if (!data || (data as { status: string }).status !== "active") return { error: "La persona elegida no está activa en la Agenda." };
  }

  const grupoId = Number(input.grupo_id);
  const { data: grupo } = await admin.from("acc_grupos").select("n3k_id, nombre").eq("n3k_id", grupoId).maybeSingle();
  if (!grupo || !esGrupoColaboradores((grupo as { nombre: string }).nombre)) return { error: "Elige un grupo de COLABORADORES." };

  const v = await validarPuertas(admin, input.puertas);
  if ("error" in v) return v;
  if (v.puertas.length === 0) return { error: "Marca al menos una puerta." };

  const { data: existente } = await admin.from("acc_personas").select("n3k_id, nombre").eq("tarjeta", t.tarjeta).limit(1);
  const ya = (existente ?? [])[0] as { nombre: string } | undefined;
  if (ya) return { error: `La tarjeta ${t.tarjeta} ya está asignada a ${ya.nombre}.` };
  const { data: enCola } = await admin.from("acc_cambios").select("id").eq("tipo", "nueva").in("estado", ACTIVOS).eq("datos->>tarjeta", String(t.tarjeta)).limit(1);
  if ((enCola ?? []).length > 0) return { error: `La tarjeta ${t.tarjeta} ya está en cola para crearse.` };

  const datos: DatosCambio = { tarjeta: t.tarjeta, nombre, grupo_id: grupoId, contacto_id: contactoId, agregar: v.puertas };
  const { error } = await admin.from("acc_cambios").insert({ tipo: "nueva", persona_id: null, datos, estado: "pendiente", creado_por: user.id });
  if (error) return { error: "No se pudo guardar la tarjeta nueva." };
  revalidatePath(RUTA);
  return {};
}

async function personaConTarjeta(admin: Admin, personaId: number): Promise<{ n3k_id: number; nombre: string; tarjeta: number } | { error: string }> {
  const { data } = await admin.from("acc_personas").select("n3k_id, nombre, tarjeta").eq("n3k_id", personaId).maybeSingle();
  const p = data as { n3k_id: number; nombre: string; tarjeta: number | null } | null;
  if (!p) return { error: "No se encontró la tarjeta." };
  if (p.tarjeta === null || p.tarjeta === undefined) return { error: "Esta persona no tiene número de tarjeta en N3000." };
  return { n3k_id: p.n3k_id, nombre: p.nombre, tarjeta: Number(p.tarjeta) };
}

const YA_PENDIENTE = "Esta tarjeta ya tiene un cambio en cola; espera a que el agente lo aplique.";

/**
 * Saves a person's doors: sends only what changed against what they hold
 * now. A door is removed only if the user unchecked it.
 */
export async function guardarPuertas(personaId: number, marcadas: PuertaMarcada[]): Promise<Resultado> {
  const { user, permisos } = await sesionAcceso();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const p = await personaConTarjeta(admin, Number(personaId));
  if ("error" in p) return p;
  if (await hayCambioActivo(admin, p.n3k_id)) return { error: YA_PENDIENTE };
  const actuales = await permisosDe(admin, p.n3k_id);
  const v = await validarPuertas(admin, marcadas, actuales);
  if ("error" in v) return v;
  const { agregar, quitar } = construirCambioPuertas(actuales, v.puertas);
  if (agregar.length === 0 && quitar.length === 0) return { error: "No hay cambios que guardar." };
  const datos: DatosCambio = { tarjeta: p.tarjeta, agregar, quitar };
  const { error } = await admin.from("acc_cambios").insert({ tipo: "puertas", persona_id: p.n3k_id, datos, estado: "pendiente", creado_por: user.id });
  if (error) return { error: "No se pudo guardar el cambio." };
  revalidatePath(RUTA);
  return {};
}

/** Withdraws every managed door the person holds (the card stays in N3000). */
export async function retirarAccesos(personaId: number, motivo: string): Promise<Resultado> {
  const { user, permisos } = await sesionAcceso();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const razon = limpiar(motivo, 500);
  if (!razon) return { error: "Escribe el motivo del retiro." };
  const admin = createAdminClient();
  const p = await personaConTarjeta(admin, Number(personaId));
  if ("error" in p) return p;
  if (await hayCambioActivo(admin, p.n3k_id)) return { error: YA_PENDIENTE };
  const actuales = await permisosDe(admin, p.n3k_id);
  if (actuales.length === 0) return { error: "Esta tarjeta no tiene puertas que retirar." };
  const datos: DatosCambio = { tarjeta: p.tarjeta, quitar: actuales.map((a) => a.puerta_id) };
  const { error } = await admin.from("acc_cambios").insert({ tipo: "retirar", persona_id: p.n3k_id, datos, estado: "pendiente", motivo: razon, creado_por: user.id });
  if (error) return { error: "No se pudo guardar el retiro." };
  revalidatePath(RUTA);
  return {};
}

/** Links a card to an Agenda person, or unlinks it (null). Either way it's a manual decision the name match won't undo. */
export async function vincularContacto(personaId: number, contactoId: string | null): Promise<Resultado> {
  const { user, permisos } = await sesionAcceso();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  if (contactoId) {
    const { data } = await admin.from("contacts").select("id, status").eq("id", contactoId).maybeSingle();
    if (!data || (data as { status: string }).status !== "active") return { error: "La persona elegida no está activa en la Agenda." };
  }
  const { data, error } = await admin.from("acc_personas").update({ contacto_id: contactoId, vinculo: "manual" }).eq("n3k_id", Number(personaId)).select("n3k_id");
  if (error) return { error: "No se pudo guardar el vínculo." };
  if (!data || data.length === 0) return { error: "No se encontró la tarjeta." };
  revalidatePath(RUTA);
  return {};
}

/** Sends a failed change to the agent again, as it was. */
export async function reintentarCambio(id: string): Promise<Resultado> {
  const { user, permisos } = await sesionAcceso();
  if (!user || !permisos.editar) return { error: SIN_PERMISO };
  const admin = createAdminClient();
  const { data } = await admin.from("acc_cambios").select("id, tipo, persona_id, datos, estado, created_at").eq("id", id).maybeSingle();
  const c = data as Pick<CambioRow, "id" | "tipo" | "persona_id" | "datos" | "estado" | "created_at"> | null;
  if (!c) return { error: "No se encontró el cambio." };
  if (c.estado !== "error") return { error: "Solo se reintentan los cambios con error." };

  // Re-sending an old change after a newer one would undo the newer one.
  const posteriores =
    c.persona_id !== null
      ? await admin.from("acc_cambios").select("id").eq("persona_id", c.persona_id).gt("created_at", c.created_at).limit(1)
      : await admin.from("acc_cambios").select("id").eq("datos->>tarjeta", String(c.datos?.tarjeta)).gt("created_at", c.created_at).limit(1);
  if ((posteriores.data ?? []).length > 0) return { error: "Esta tarjeta tiene un cambio más reciente; haz un cambio nuevo en lugar de reintentar." };
  if (c.persona_id !== null && (await hayCambioActivo(admin, c.persona_id))) return { error: YA_PENDIENTE };

  const { error } = await admin.from("acc_cambios").update({ estado: "pendiente", error: null, tomado_at: null }).eq("id", id).eq("estado", "error");
  if (error) return { error: "No se pudo reintentar el cambio." };
  revalidatePath(RUTA);
  return {};
}
