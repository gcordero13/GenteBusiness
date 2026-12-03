"use server";

import { estadoStock } from "@/lib/inventario/stock";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { mensualPesos, type Frecuencia, type Moneda } from "@/lib/inventario/costos";
import { TIPOS_INCIDENTE } from "@/lib/inventario/incidentes";
import { DIAS_AVISO_RENOVACION, TIPOS_SERVICIO, type TipoServicio } from "@/lib/inventario/servicios";
import { formatoRD } from "@/lib/inventario/valor";
import type { TipoIncidente } from "@/lib/inventario/tipos";
import { clavesEnCotizacion, detalleSinRespuesta, detalleTonerBajo, impresoraSinRespuesta, suministrosBajos } from "@/lib/inventario/impresoras";
import { leerCotizacionesAbiertas, leerImpresoras } from "@/lib/inventario/impresorasServidor";
import { detalleAcuse, detalleRetiro, diasEntre, textoVence, type Alerta } from "./modelo";

// Alerts panel of the IT inventory (user, 2026-12-01): everything TI has to
// act on, in one list. Read with the service role after checking the module's
// flags, same gates as the bell (inventario_resumen_campana): Editar sees the
// operational alerts, Autorizar the payroll charges. Every source is read on
// its own and fails silently, so a missing migration (or the tasks / stock
// tables still being built) never empties the whole panel.

type Admin = ReturnType<typeof createAdminClient>;
const TASA_POR_DEFECTO = 63.5;
// One source can't flood the panel; the tabs have the full lists.
const MAX_POR_FUENTE = 50;

async function permisos() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" });
  const f = data?.[0];
  return { ver: Boolean(f?.can_view), editar: Boolean(f?.can_edit), autorizar: Boolean(f?.can_authorize) };
}

const hoyRD = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
const nombre = (c: { first_name?: string | null; last_name?: string | null } | null | undefined) =>
  c ? `${c.first_name ?? ""} ${c.last_name ?? ""}`.replace(/\s+/g, " ").trim() || "—" : "—";

/** Embedded one-to-one rows come back as an object, sometimes as a one-item array. */
function uno<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

/** Runs one source; any failure (missing table, column, network) just leaves it out. */
async function fuente(leer: () => Promise<Alerta[]>): Promise<Alerta[]> {
  try {
    return (await leer()).slice(0, MAX_POR_FUENTE);
  } catch {
    return [];
  }
}

export async function cargarAlertas(): Promise<Alerta[]> {
  const p = await permisos();
  if (!p.ver || (!p.editar && !p.autorizar)) return [];
  const admin = createAdminClient();
  const hoy = hoyRD();

  const listas = await Promise.all([
    p.editar ? fuente(() => retiros(admin, hoy)) : [],
    p.editar ? fuente(() => acuses(admin)) : [],
    p.editar ? fuente(() => licenciasPorLiberar(admin)) : [],
    p.editar ? fuente(() => renovaciones(admin, hoy)) : [],
    p.autorizar ? fuente(() => cobros(admin)) : [],
    p.editar ? fuente(() => tareasSinAsignar(admin)) : [],
    p.editar ? fuente(() => stockBajo(admin)) : [],
    p.editar ? fuente(() => impresoras(admin)) : [],
    p.editar ? fuente(() => salidasSinExistencia(admin)) : [],
  ]);
  return listas.flat();
}

// ── Sources ─────────────────────────────────────────────────────────────

/** Inactive people still holding equipment (the same people as the red banners). */
async function retiros(admin: Admin, hoy: string): Promise<Alerta[]> {
  const { data, error } = await admin
    .from("inv_activos")
    .select("contacto_id, contacts!inner(first_name, last_name, status, deactivated_at)")
    .not("contacto_id", "is", null)
    .neq("contacts.status", "active")
    .limit(2000);
  if (error) throw error;
  type Fila = { contacto_id: string; contacts: { first_name: string; last_name: string; deactivated_at: string | null } | null };
  const porPersona = new Map<string, { nombre: string; desde: string | null; equipos: number }>();
  for (const f of (data ?? []) as unknown as Fila[]) {
    const c = uno(f.contacts);
    const actual = porPersona.get(f.contacto_id) ?? { nombre: nombre(c), desde: c?.deactivated_at ?? null, equipos: 0 };
    actual.equipos++;
    porPersona.set(f.contacto_id, actual);
  }
  return [...porPersona.entries()]
    .map(([id, x]) => ({ id, ...x, dias: x.desde ? Math.max(0, diasEntre(x.desde.slice(0, 10), hoy)) : null }))
    // Longest overdue first, like the banners.
    .sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0) || a.nombre.localeCompare(b.nombre, "es"))
    .map((x) => ({
      id: `retirar:${x.id}`,
      tipo: "retirar" as const,
      titulo: `Retirar equipos de ${x.nombre}`,
      detalle: detalleRetiro(x.dias, x.equipos),
      destino: { tipo: "tab" as const, tab: "personas" as const },
      urgente: true,
    }));
}

/** Delivery acts still waiting for the person's signature. */
async function acuses(admin: Admin): Promise<Alerta[]> {
  const { data, error } = await admin
    .from("inv_actas")
    .select("id, numero, contacts(first_name, last_name), inv_acta_items(firmado_at)")
    .eq("estado", "pendiente")
    .eq("tipo", "entrega")
    .order("actualizado_at", { ascending: true })
    .limit(MAX_POR_FUENTE);
  if (error) throw error;
  type Fila = { id: string; numero: string; contacts: { first_name: string; last_name: string } | null; inv_acta_items: { firmado_at: string | null }[] | null };
  return ((data ?? []) as unknown as Fila[]).flatMap((a) => {
    const sinFirmar = (a.inv_acta_items ?? []).filter((i) => !i.firmado_at).length;
    if (sinFirmar === 0) return [];
    return [
      {
        id: `acuse:${a.id}`,
        tipo: "acuse" as const,
        titulo: `Acuse pendiente · ${nombre(uno(a.contacts))}`,
        detalle: `${detalleAcuse(sinFirmar)} · ${a.numero}`,
        destino: { tipo: "url" as const, href: `/acuses/${a.id}` },
        urgente: false,
      },
    ];
  });
}

async function tasaUsd(admin: Admin): Promise<number> {
  const { data } = await admin.from("inv_costos_ajustes").select("tasa_usd").maybeSingle();
  return Number((data as { tasa_usd: number | string } | null)?.tasa_usd ?? TASA_POR_DEFECTO) || TASA_POR_DEFECTO;
}

/** Seats of people who left (Office 365 or any other product): money until released. */
async function licenciasPorLiberar(admin: Admin): Promise<Alerta[]> {
  const [{ data, error }, tasa] = await Promise.all([
    admin
      .from("inv_licencia_asignaciones")
      .select("id, inv_licencias(nombre, costo, costo_base, moneda, frecuencia, activa), contacts(first_name, last_name)")
      .eq("estado", "por_liberar")
      .limit(MAX_POR_FUENTE),
    tasaUsd(admin),
  ]);
  if (error) throw error;
  type Fila = {
    id: string;
    inv_licencias: { nombre: string; costo: number | string; costo_base: string; moneda: Moneda; frecuencia: Frecuencia; activa: boolean } | null;
    contacts: { first_name: string; last_name: string } | null;
  };
  return ((data ?? []) as unknown as Fila[]).map((a) => {
    const l = uno(a.inv_licencias);
    // Only per-seat pricing saves money when a seat is freed (same rule as the Licencias KPI).
    const ahorro = l && l.activa && l.costo_base === "por_puesto" ? mensualPesos(Number(l.costo), l.moneda, l.frecuencia, tasa) : 0;
    return {
      id: `licencia:${a.id}`,
      tipo: "licencia" as const,
      titulo: `Licencia por liberar · ${nombre(uno(a.contacts))}`,
      detalle: [l?.nombre, "Usuario inactivo", ahorro > 0 && `${formatoRD(ahorro)}/mes`].filter(Boolean).join(" · "),
      destino: { tipo: "tab" as const, tab: "licencias" as const },
      urgente: true,
    };
  });
}

/** Licenses and services renewing within 15 days or already past (same window as the bell and the daily email). */
async function renovaciones(admin: Admin, hoy: string): Promise<Alerta[]> {
  const limite = new Date(Date.parse(`${hoy}T00:00:00Z`) + DIAS_AVISO_RENOVACION * 86_400_000).toISOString().slice(0, 10);
  const [lic, ser] = await Promise.all([
    admin.from("inv_licencias").select("id, nombre, renovacion").eq("activa", true).not("renovacion", "is", null).lte("renovacion", limite).order("renovacion"),
    admin.from("inv_servicios").select("id, nombre, tipo, renovacion").eq("activo", true).not("renovacion", "is", null).lte("renovacion", limite).order("renovacion"),
  ]);
  const filas: { id: string; nombre: string; renovacion: string; etiqueta: string; tab: "licencias" | "servicios" }[] = [
    ...(lic.error ? [] : ((lic.data ?? []) as { id: string; nombre: string; renovacion: string }[]).map((l) => ({ ...l, etiqueta: "Licencia", tab: "licencias" as const }))),
    ...(ser.error
      ? []
      : ((ser.data ?? []) as { id: string; nombre: string; tipo: TipoServicio; renovacion: string }[]).map((s) => ({
          ...s,
          etiqueta: `Servicio · ${TIPOS_SERVICIO[s.tipo] ?? "Otro"}`,
          tab: "servicios" as const,
        }))),
  ];
  return filas
    .sort((a, b) => a.renovacion.localeCompare(b.renovacion))
    .map((r) => {
      const dias = diasEntre(hoy, r.renovacion);
      return {
        id: `renovacion:${r.tab}:${r.id}`,
        tipo: "renovacion" as const,
        titulo: `Renovación · ${r.nombre}`,
        detalle: `${r.etiqueta} · ${textoVence(dias)}`,
        destino: { tipo: "tab" as const, tab: r.tab },
        urgente: dias < 0,
      };
    });
}

/** Payroll charges sent to Recursos Humanos, for whoever authorizes them. */
async function cobros(admin: Admin): Promise<Alerta[]> {
  const { data, error } = await admin
    .from("inv_incidentes")
    .select("id, numero, tipo, total, cuotas, contacts(first_name, last_name)")
    .eq("estado", "rrhh")
    .order("enviado_at", { ascending: true })
    .limit(MAX_POR_FUENTE);
  if (error) throw error;
  type Fila = { id: string; numero: string; tipo: TipoIncidente; total: number | string; cuotas: number; contacts: { first_name: string; last_name: string } | null };
  return ((data ?? []) as unknown as Fila[]).map((i) => {
    const total = Number(i.total);
    const c = uno(i.contacts);
    return {
      id: `cobro:${i.id}`,
      tipo: "cobro" as const,
      titulo: `Cobro por aprobar · ${i.numero}`,
      detalle: [
        TIPOS_INCIDENTE[i.tipo]?.label,
        c && nombre(c),
        total > 0 ? `${formatoRD(total)} en ${i.cuotas} ${i.cuotas === 1 ? "descuento" : "cuotas"}` : "Sin cobro",
      ]
        .filter(Boolean)
        .join(" · "),
      destino: { tipo: "url" as const, href: "/inventario-ti/incidentes" },
      urgente: false,
    };
  });
}

// Offboarding tasks (inv_offboarding_tareas): open ones nobody was assigned to yet.
async function tareasSinAsignar(admin: Admin): Promise<Alerta[]> {
  const { data, error } = await admin
    .from("inv_offboarding_tareas")
    .select("id, contacto_id, vence")
    .is("asignado", null)
    .is("completada_at", null)
    .order("vence")
    .limit(50);
  if (error || !data?.length) return [];
  const filas = data as { id: string; contacto_id: string; vence: string }[];
  const { data: cs } = await admin.from("contacts").select("id, first_name, last_name").in("id", [...new Set(filas.map((f) => f.contacto_id))]);
  const persona = new Map(((cs ?? []) as { id: string; first_name: string; last_name: string }[]).map((c) => [c.id, nombre(c)]));
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
  return filas.map((f) => ({
    id: `tarea:${f.id}`,
    tipo: "tarea" as const,
    titulo: `Tarea PST sin asignar · ${persona.get(f.contacto_id) ?? "Colaborador"}`,
    detalle: f.vence < hoy ? `Vencida el ${f.vence} · sin responsable` : `Vence el ${f.vence} · sin responsable`,
    destino: { tipo: "tab" as const, tab: "tareas" as const },
    urgente: f.vence < hoy,
  }));
}

// Accessories and consumables (inv_stock_items) at or under their minimum,
// with the same rule as the Accesorios / Consumibles tabs (estadoStock:
// available = total − units people hold, for accessories).
async function stockBajo(admin: Admin): Promise<Alerta[]> {
  const [{ data: items, error }, { data: asig }] = await Promise.all([
    admin.from("inv_stock_items").select("id, tipo, nombre, total, minimo").eq("activo", true).limit(1000),
    admin.from("inv_stock_asignaciones").select("item_id, cantidad").is("devuelto_at", null),
  ]);
  if (error || !items?.length) return [];
  const asignados = new Map<string, number>();
  for (const a of (asig ?? []) as { item_id: string; cantidad: number }[]) asignados.set(a.item_id, (asignados.get(a.item_id) ?? 0) + a.cantidad);
  return (items as { id: string; tipo: "accesorio" | "consumible"; nombre: string; total: number; minimo: number }[]).flatMap((it) => {
    const e = estadoStock(it, it.tipo === "accesorio" ? (asignados.get(it.id) ?? 0) : 0);
    if (e.nivel === "ok") return [];
    return [
      {
        id: `stock:${it.id}`,
        tipo: "stock" as const,
        titulo: `${e.label} · ${it.nombre}`,
        detalle: `${e.disponibles <= 0 ? "Sin unidades disponibles" : `Quedan ${e.disponibles}`} · mínimo ${it.minimo}`,
        destino: { tipo: "tab" as const, tab: it.tipo === "consumible" ? ("consumibles" as const) : ("accesorios" as const) },
        urgente: e.nivel === "agotado",
      },
    ];
  });
}

// Impresoras (2026-12-02): supplies at or under the printer's threshold (the
// ones already in an open quote say "En cotización" and can't be picked
// again) and printers without a successful reading for more than 24 h.
async function impresoras(admin: Admin): Promise<Alerta[]> {
  const [lista, abiertas] = await Promise.all([leerImpresoras(admin, { soloActivas: true }), leerCotizacionesAbiertas(admin)]);
  if (lista.length === 0) return [];
  const ahora = Date.now();
  const toner = suministrosBajos(lista, clavesEnCotizacion(abiertas)).map(
    (b): Alerta => ({
      id: `toner:${b.clave}`,
      tipo: "toner",
      titulo: `Tóner bajo · ${b.impresora}`,
      detalle: detalleTonerBajo(b),
      destino: { tipo: "tab", tab: "impresoras" },
      urgente: !b.enCotizacion && b.porcentaje <= 5,
      ...(b.enCotizacion ? {} : { cotizar: b.clave }),
    }),
  );
  const sinRespuesta = lista
    .filter((i) => impresoraSinRespuesta(i.ultimaRespuestaAt, ahora, i.createdAt))
    .map(
      (i): Alerta => ({
        id: `impresora:${i.activoId}`,
        tipo: "impresora",
        titulo: `Sin respuesta · ${i.nombre}`,
        detalle: detalleSinRespuesta(i, ahora),
        destino: { tipo: "tab", tab: "impresoras" },
        urgente: false,
      }),
    );
  return [...toner, ...sinRespuesta];
}

// Impresoras + almacén (2026-12-03): a cartridge change whose exit found no
// units in the warehouse (or no linked item). The Impresoras tab has the
// "Registrar entrada" button that records the entry that was missing.
async function salidasSinExistencia(admin: Admin): Promise<Alerta[]> {
  const { data, error } = await admin
    .from("inv_impresora_cambios")
    .select("id, activo_id, suministro, detectado_at, stock_item_id")
    .eq("sin_existencia", true)
    .is("regularizado_at", null)
    .order("detectado_at", { ascending: false })
    .limit(MAX_POR_FUENTE);
  if (error) throw error;
  const filas = (data ?? []) as { id: string; activo_id: string; suministro: string; detectado_at: string; stock_item_id: string | null }[];
  if (filas.length === 0) return [];
  const { data: activos } = await admin.from("inv_activos").select("id, nombre").in("id", [...new Set(filas.map((f) => f.activo_id))]);
  const nombreDe = new Map(((activos ?? []) as { id: string; nombre: string }[]).map((a) => [a.id, a.nombre]));
  const dia = new Intl.DateTimeFormat("es-DO", { timeZone: "America/Santo_Domingo", day: "numeric", month: "short" });
  return filas.map(
    (f): Alerta => ({
      id: `sin_existencia:${f.id}`,
      tipo: "sin_existencia",
      titulo: `Salida sin existencia · ${nombreDe.get(f.activo_id) ?? "Impresora"}`,
      detalle: `${f.suministro} · cambio del ${dia.format(new Date(f.detectado_at))} · ${f.stock_item_id ? "no había unidades en el almacén" : "sin tóner del almacén vinculado"}`,
      destino: { tipo: "tab", tab: "impresoras" },
      urgente: false,
      accion: "Registrar entrada",
    }),
  );
}
