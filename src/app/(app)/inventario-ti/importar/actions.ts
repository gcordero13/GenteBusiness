"use server";

import { revalidatePath } from "next/cache";
import { sincronizarActas } from "../actions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { EstadoActivo } from "@/lib/inventario/tipos";
import type { FilaPlan } from "@/lib/inventario/snipeit";

// Server side of the Snipe-IT import (/inventario-ti/importar, Fase 1, user
// 2026-12-01). The browser already planned every row (src/lib/inventario/
// snipeit.ts) and showed it; this only executes the plan. The rows come from
// the client, so every value is validated again and the new/update decision
// is re-taken here against the current tags. Imported assignments get no act
// (acta_entrega_id null), which the app shows as "—".

type Admin = ReturnType<typeof createAdminClient>;

const MAX_FILAS = 5000;
const LOTE = 200;
// Updates go one request per asset (PostgREST has no bulk update by id), so a
// few run at a time to keep a 5000-row import fast without flooding the API.
const UPDATES_EN_PARALELO = 20;
const ESTADOS: EstadoActivo[] = ["disponible", "asignado", "pendiente", "en_reparacion", "danado", "robado", "archivado"];

const sinAcentos = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Same key the planner uses, so "Energia" in the file finds the seeded "Energía". */
const claveNombre = (s: string) =>
  sinAcentos(s)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Trimmed text or null, capped so a broken cell cannot carry a whole file. */
function texto(v: unknown, max = 500): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t ? t : null;
}

function iconoDeCategoria(nombre: string): string {
  const n = claveNombre(nombre);
  const hay = (re: RegExp) => re.test(n);
  if (hay(/laptop|notebook/)) return "laptop";
  // Mobile phones first: "smartphone" also contains "phone".
  if (hay(/celular|movil|smartphone/)) return "celular";
  if (hay(/telefono|phone/)) return "telefono";
  if (hay(/tablet/)) return "tablet";
  if (hay(/desktop|\bpcs?\b|\bcpus?\b/)) return "desktop";
  if (hay(/monitor/)) return "monitor";
  if (hay(/impresora|printer/)) return "impresora";
  if (hay(/\bred(es)?\b|switch|router|access point|network/)) return "red";
  if (hay(/\bups\b|energia/)) return "energia";
  if (hay(/\bgps\b/)) return "gps";
  return "otro";
}

/** In chunks, so long `in (...)` lists stay under the URL length limit. */
function trozos<T>(lista: T[], tamano: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) out.push(lista.slice(i, i + tamano));
  return out;
}

/** PostgREST returns at most 1000 rows per request. */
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

const mensajeEtiqueta = (m: string) => (m.includes("inv_activos_etiqueta_key") ? "Ya existe un equipo con esa etiqueta." : m);

/** Creates the catalog names nobody has yet and returns name key → id for all of them. */
async function asegurarCatalogo(
  admin: Admin,
  tabla: "inv_categorias" | "inv_ubicaciones",
  nombres: string[],
  extra: (nombre: string) => Record<string, unknown>,
): Promise<{ ids: Map<string, string>; error?: string }> {
  const leer = async () => {
    const { data, error } = await admin.from(tabla).select("id, nombre");
    return { filas: (data ?? []) as { id: string; nombre: string }[], error };
  };
  const antes = await leer();
  if (antes.error) return { ids: new Map(), error: antes.error.message };
  const conocidas = new Set(antes.filas.map((f) => claveNombre(f.nombre)));
  const crear: string[] = [];
  for (const n of nombres) {
    const k = claveNombre(n);
    if (!k || conocidas.has(k)) continue;
    conocidas.add(k);
    crear.push(n);
  }
  if (crear.length > 0) {
    // Another import may have created the same name meanwhile: ignore it.
    const { error } = await admin
      .from(tabla)
      .upsert(crear.map((nombre) => ({ nombre, ...extra(nombre) })), { onConflict: "nombre", ignoreDuplicates: true });
    if (error) return { ids: new Map(), error: error.message };
  }
  const despues = crear.length > 0 ? await leer() : antes;
  if (despues.error) return { ids: new Map(), error: despues.error.message };
  return { ids: new Map(despues.filas.map((f) => [claveNombre(f.nombre), f.id])) };
}

/** Same key as the unique index of inv_modelos: name + manufacturer, ignoring case. */
const claveModelo = (nombre: string, fabricante: string | null) => `${nombre.trim().toLowerCase()}|${(fabricante ?? "").trim().toLowerCase()}`;

/**
 * The catalog model of each (model, manufacturer) the file brings, creating
 * the ones that don't exist yet (with the row's category), so imported assets
 * are standardised like the ones created by hand. Returns key → model.
 */
async function asegurarModelos(
  admin: Admin,
  pedidos: { nombre: string; fabricante: string | null; categoriaId: string | null }[],
): Promise<{ modelos: Map<string, { id: string; nombre: string }>; error?: string }> {
  const leer = async () => {
    const filas = await todas<{ id: string; nombre: string; fabricante: string | null }>((d, h) =>
      admin.from("inv_modelos").select("id, nombre, fabricante").order("id").range(d, h),
    );
    return new Map(filas.map((f) => [claveModelo(f.nombre, f.fabricante), { id: f.id, nombre: f.nombre }]));
  };
  try {
    const conocidos = await leer();
    const crear = new Map<string, { nombre: string; fabricante: string | null; categoria_id: string | null }>();
    for (const p of pedidos) {
      const k = claveModelo(p.nombre, p.fabricante);
      if (!conocidos.has(k) && !crear.has(k)) crear.set(k, { nombre: p.nombre, fabricante: p.fabricante, categoria_id: p.categoriaId });
    }
    if (crear.size === 0) return { modelos: conocidos };
    for (const lote of trozos([...crear.values()], LOTE)) {
      const { error } = await admin.from("inv_modelos").insert(lote);
      // The unique index is on an expression, so there's no upsert target:
      // when the batch fails (someone created one of them meanwhile), go row
      // by row and skip the duplicates. A model that still fails leaves its
      // assets with the text model only, as before the catalog existed.
      if (error) for (const fila of lote) await admin.from("inv_modelos").insert(fila);
    }
    return { modelos: await leer() };
  } catch (e) {
    return { modelos: new Map(), error: e instanceof Error ? e.message : "No se pudieron leer los modelos." };
  }
}

interface Existente {
  id: string;
  etiqueta: string;
  contacto_id: string | null;
  puesto: string | null;
  estado: EstadoActivo;
}

export async function importarActivos(
  filas: FilaPlan[],
  nuevas: { categorias: string[]; ubicaciones: string[] },
): Promise<{ error?: string; creados?: number; actualizados?: number }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: permisos } = await supabase.rpc("get_my_module_permissions", { p_module_key: "inventario_ti" });
  if (!user || !permisos?.[0]?.can_manage) return { error: "No tienes permiso para importar." };
  if (!Array.isArray(filas) || filas.length === 0) return { error: "No hay filas para importar." };
  if (filas.length > MAX_FILAS) return { error: `Se pueden importar hasta ${MAX_FILAS} filas a la vez; divide el archivo.` };

  const admin = createAdminClient();
  const validas = filas.filter((f) => f && f.accion !== "omitir" && (texto(f.nombre) || texto(f.etiqueta)));
  if (validas.length === 0) return { error: "No hay filas para importar." };

  // 1. Catalogs: the names the plan listed plus any the rows bring (the plan
  // came from the browser, so the rows are the source of truth).
  const nombresCat = [...(nuevas?.categorias ?? []), ...validas.map((f) => texto(f.categoria, 120))].filter((n): n is string => Boolean(n));
  const nombresUbi = [...(nuevas?.ubicaciones ?? []), ...validas.map((f) => texto(f.ubicacion, 120))].filter((n): n is string => Boolean(n));
  const cats = await asegurarCatalogo(admin, "inv_categorias", nombresCat, (n) => ({ vida_util_meses: 36, icono: iconoDeCategoria(n) }));
  if (cats.error) return { error: `No se pudieron crear las categorías: ${cats.error}` };
  const ubis = await asegurarCatalogo(admin, "inv_ubicaciones", nombresUbi, () => ({}));
  if (ubis.error) return { error: `No se pudieron crear las ubicaciones: ${ubis.error}` };
  const pedidosModelo = validas.flatMap((f) => {
    const nombre = texto(f.modelo, 200);
    const cat = texto(f.categoria, 120);
    return nombre ? [{ nombre, fabricante: texto(f.fabricante, 200), categoriaId: (cat && cats.ids.get(claveNombre(cat))) || null }] : [];
  });
  const mods = await asegurarModelos(admin, pedidosModelo);
  if (mods.error) return { error: `No se pudieron crear los modelos: ${mods.error}` };

  // 2. What exists now: assets by tag, valid contacts and companies, so a
  // stale or tampered id becomes "no holder" instead of failing a whole batch.
  let existentes: Existente[];
  try {
    existentes = await todas<Existente>((d, h) =>
      admin.from("inv_activos").select("id, etiqueta, contacto_id, puesto, estado").order("id").range(d, h),
    );
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo leer el inventario." };
  }
  const porEtiqueta = new Map(existentes.map((a) => [a.etiqueta.trim().toLowerCase(), a]));

  const idsContacto = [...new Set(validas.map((f) => f.contactoId).filter((id): id is string => typeof id === "string" && id !== ""))];
  const contactosValidos = new Set<string>();
  for (const t of trozos(idsContacto, LOTE)) {
    const { data } = await admin.from("contacts").select("id").in("id", t);
    for (const c of (data ?? []) as { id: string }[]) contactosValidos.add(c.id);
  }
  const { data: emps } = await admin.from("companies").select("id");
  const empresasValidas = new Set(((emps ?? []) as { id: string }[]).map((e) => e.id));

  // 3. Each row as table columns, only with the values it actually brings.
  const ahora = new Date().toISOString();
  const nuevasFilas: { numero: number; etiqueta: string | null; registro: Record<string, unknown> }[] = [];
  const updates: { numero: number; id: string; registro: Record<string, unknown>; contactoId: string | null }[] = [];

  for (const f of validas) {
    const datos: Record<string, unknown> = {};
    const poner = (col: string, v: unknown) => {
      if (v !== null && v !== undefined) datos[col] = v;
    };
    poner("modelo", texto(f.modelo, 200));
    poner("fabricante", texto(f.fabricante, 200));
    const modeloTexto = texto(f.modelo, 200);
    const modelo = modeloTexto ? mods.modelos.get(claveModelo(modeloTexto, texto(f.fabricante, 200))) : undefined;
    if (modelo) {
      // The catalog's spelling wins, so "latitude 5440" joins "Latitude 5440".
      datos.modelo_id = modelo.id;
      datos.modelo = modelo.nombre;
    }
    poner("serie", texto(f.serie, 200));
    poner("mac", texto(f.mac, 100)?.toUpperCase());
    poner("imei", texto(f.imei, 100));
    poner("imei2", texto(f.imei2, 100));
    poner("orden_compra", texto(f.ordenCompra, 200));
    poner("proveedor", texto(f.proveedor, 200));
    poner("notas", texto(f.notas, 4000));
    const cat = texto(f.categoria, 120);
    if (cat) poner("categoria_id", cats.ids.get(claveNombre(cat)));
    const ubi = texto(f.ubicacion, 120);
    if (ubi) poner("ubicacion_id", ubis.ids.get(claveNombre(ubi)));
    if (f.empresaId && empresasValidas.has(f.empresaId)) datos.company_id = f.empresaId;
    if (typeof f.fechaCompra === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.fechaCompra)) datos.fecha_compra = f.fechaCompra;
    if (typeof f.costo === "number" && Number.isFinite(f.costo) && f.costo >= 0) datos.costo = f.costo;
    if (typeof f.garantiaMeses === "number" && Number.isInteger(f.garantiaMeses) && f.garantiaMeses >= 0) {
      datos.garantia_meses = f.garantiaMeses;
    }

    const estadoFila: EstadoActivo = ESTADOS.includes(f.estado) ? f.estado : "pendiente";
    const contactoId = f.contactoId && contactosValidos.has(f.contactoId) ? f.contactoId : null;
    // "Asignado" with nobody to hold it would be a lie in the app.
    const asignado = estadoFila === "asignado" && contactoId !== null;
    const estado: EstadoActivo = estadoFila === "asignado" && !asignado ? "disponible" : estadoFila;

    const etiqueta = texto(f.etiqueta, 60)?.toUpperCase() ?? null;
    const nombre = texto(f.nombre, 300);
    const existente = etiqueta ? porEtiqueta.get(etiqueta.toLowerCase()) : undefined;

    if (existente) {
      if (nombre) datos.nombre = nombre;
      // The holder of an asset changes only through acts (entregar/retirar),
      // so an asset someone already holds keeps its state and holder; a free
      // one takes the file's state and, when it brings one, its holder.
      // On sale or sold: Venta de activos owns its state (2026-12-01).
      const libre = !existente.contacto_id && !existente.puesto && existente.estado !== "publicado" && existente.estado !== "vendido";
      let nuevoTitular: string | null = null;
      if (libre) {
        if (asignado) {
          datos.estado = "asignado";
          datos.contacto_id = contactoId;
          datos.asignado_at = ahora;
          nuevoTitular = contactoId;
        } else {
          datos.estado = estado;
        }
      }
      datos.updated_at = ahora;
      updates.push({ numero: f.numero, id: existente.id, registro: datos, contactoId: nuevoTitular });
    } else {
      datos.nombre = nombre ?? etiqueta;
      datos.estado = estado;
      datos.created_by = user.id;
      if (etiqueta) datos.etiqueta = etiqueta;
      if (asignado) {
        datos.contacto_id = contactoId;
        datos.asignado_at = ahora;
      }
      nuevasFilas.push({ numero: f.numero, etiqueta, registro: datos });
    }
  }

  const fallos: string[] = [];
  const creadosRows: { id: string; contacto_id: string | null }[] = [];

  // 4. Inserts. Tagged rows go first: an untagged row takes the next GSB tag
  // from the sequence, which could otherwise land on a tag a later row brings.
  const ordenadas = [...nuevasFilas.filter((n) => n.etiqueta), ...nuevasFilas.filter((n) => !n.etiqueta)];
  const insertar = (registros: Record<string, unknown>[]) =>
    admin
      .from("inv_activos")
      // Missing columns take their default (the GSB tag) instead of null.
      .insert(registros, { defaultToNull: false })
      .select("id, contacto_id");

  for (const lote of trozos(ordenadas, LOTE)) {
    const { data, error } = await insertar(lote.map((n) => n.registro));
    if (!error) {
      creadosRows.push(...((data ?? []) as { id: string; contacto_id: string | null }[]));
      continue;
    }
    // One bad row fails the whole batch: retry the batch row by row so only
    // that row is lost and the import reports which one it was.
    for (const n of lote) {
      let res = await insertar([n.registro]);
      // A sequence tag that collides with an imported one: nextval already
      // moved on, so trying again gets a fresh tag.
      for (let intento = 0; res.error && !n.etiqueta && res.error.message.includes("inv_activos_etiqueta_key") && intento < 5; intento++) {
        res = await insertar([n.registro]);
      }
      if (res.error) fallos.push(`Fila ${n.numero}${n.etiqueta ? ` (${n.etiqueta})` : ""}: ${mensajeEtiqueta(res.error.message)}`);
      else creadosRows.push(...((res.data ?? []) as { id: string; contacto_id: string | null }[]));
    }
  }

  // 5. Updates of assets that already existed (matched by tag).
  const actualizados: { id: string; contactoId: string | null }[] = [];
  for (const grupo of trozos(updates, UPDATES_EN_PARALELO)) {
    const resultados = await Promise.all(grupo.map((u) => admin.from("inv_activos").update(u.registro).eq("id", u.id)));
    resultados.forEach(({ error }, i) => {
      const u = grupo[i];
      if (error) fallos.push(`Fila ${u.numero}: ${mensajeEtiqueta(error.message)}`);
      else actualizados.push({ id: u.id, contactoId: u.contactoId });
    });
  }

  // 6. Assignment history: one open record per newly held asset, unless the
  // asset already has an open one for the same person (a leftover).
  const asignaciones = [
    ...creadosRows.filter((r) => r.contacto_id).map((r) => ({ activoId: r.id, contactoId: r.contacto_id! })),
    ...actualizados.filter((u) => u.contactoId).map((u) => ({ activoId: u.id, contactoId: u.contactoId! })),
  ];
  const abiertas = new Set<string>();
  const idsActualizadosConTitular = actualizados.filter((u) => u.contactoId).map((u) => u.id);
  for (const t of trozos(idsActualizadosConTitular, LOTE)) {
    const { data } = await admin.from("inv_asignaciones").select("activo_id, contacto_id").in("activo_id", t).is("hasta", null);
    for (const a of (data ?? []) as { activo_id: string; contacto_id: string | null }[]) abiertas.add(`${a.activo_id}:${a.contacto_id}`);
  }
  const porInsertar = asignaciones.filter((a) => !abiertas.has(`${a.activoId}:${a.contactoId}`));
  for (const lote of trozos(porInsertar, LOTE)) {
    const { error } = await admin
      .from("inv_asignaciones")
      .insert(lote.map((a) => ({ activo_id: a.activoId, contacto_id: a.contactoId, desde: ahora, registrado_por: user.id })));
    if (error) fallos.push(`Historial de asignaciones: ${error.message}`);
  }

  // 7. Audit log.
  const eventos = [
    ...creadosRows.map((r) => ({ activo_id: r.id, tipo: "importado", detalle: "Importado de Snipe-IT", app_user_id: user.id })),
    ...actualizados.map((u) => ({ activo_id: u.id, tipo: "importado", detalle: "Actualizado desde Snipe-IT", app_user_id: user.id })),
  ];
  for (const lote of trozos(eventos, LOTE)) await admin.from("inv_eventos").insert(lote);

  // 8. Everything a person holds goes on their single delivery act (pending
  // their signature); nobody is emailed — TI sends it when it's time.
  const titulares = [...new Set(asignaciones.map((a) => a.contactoId))];
  if (titulares.length) {
    const r = await sincronizarActas(titulares);
    if (r.error) fallos.push(`Acuses: ${r.error}`);
  }

  revalidatePath("/inventario-ti");

  const resultado = { creados: creadosRows.length, actualizados: actualizados.length };
  if (fallos.length > 0) {
    const lista = fallos.slice(0, 5).join(" · ");
    const mas = fallos.length > 5 ? ` · y ${fallos.length - 5} más` : "";
    return {
      ...resultado,
      error: `Se importaron ${resultado.creados} y se actualizaron ${resultado.actualizados}, pero ${fallos.length} ${fallos.length === 1 ? "fila falló" : "filas fallaron"}: ${lista}${mas}`,
    };
  }
  return resultado;
}
