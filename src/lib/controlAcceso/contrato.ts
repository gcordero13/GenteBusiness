import type { ControladoraN3k, FranjaN3k, GrupoN3k, PermisoPuerta, PersonaN3k, PuertaN3k, ResultadoAgente, SnapshotAgente } from "./tipos";

// Checks what the agent posts before it touches the database: anything that
// doesn't have the contract's shape is refused with a 400 (null here).

type Obj = Record<string, unknown>;

const esObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const entero = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);
const texto = (v: unknown): string | null => (typeof v === "string" ? v : null);
const enteroONulo = (v: unknown): number | null | undefined => (v === null || v === undefined ? null : entero(v) ? v : undefined);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function leerPermisos(v: unknown): PermisoPuerta[] | null {
  if (!Array.isArray(v)) return null;
  const permisos: PermisoPuerta[] = [];
  for (const p of v) {
    if (!esObj(p) || !entero(p.puerta_id)) return null;
    permisos.push({ puerta_id: p.puerta_id, franja_id: entero(p.franja_id) ? p.franja_id : 1 });
  }
  return permisos;
}

export function leerPersona(v: unknown): PersonaN3k | null {
  if (!esObj(v) || !entero(v.n3k_id)) return null;
  const tarjeta = enteroONulo(v.tarjeta);
  const grupo = enteroONulo(v.grupo_id);
  const permisos = v.permisos === undefined || v.permisos === null ? [] : leerPermisos(v.permisos);
  if (tarjeta === undefined || grupo === undefined || !permisos) return null;
  const consumerNo = v.consumer_no === null || v.consumer_no === undefined ? null : String(v.consumer_no);
  return {
    n3k_id: v.n3k_id,
    consumer_no: consumerNo,
    nombre: (texto(v.nombre) ?? "").trim(),
    tarjeta,
    grupo_id: grupo,
    vigente_desde: fecha(v.vigente_desde),
    vigente_hasta: fecha(v.vigente_hasta),
    permisos,
  };
}

/** "2026-12-02" (or a timestamp starting with it) → "2026-12-02"; anything else → null. */
function fecha(v: unknown): string | null {
  const t = texto(v);
  const m = t?.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function leerResultado(v: unknown): ResultadoAgente | null {
  if (!esObj(v) || typeof v.id !== "string" || !UUID.test(v.id) || typeof v.ok !== "boolean") return null;
  let persona: PersonaN3k | null = null;
  if (v.persona !== undefined && v.persona !== null) {
    persona = leerPersona(v.persona);
    if (!persona) return null;
  }
  const error = v.error === undefined || v.error === null ? null : String(v.error);
  return { id: v.id, ok: v.ok, error, persona };
}

function lista<T>(v: unknown, leer: (x: Obj) => T | null): T[] | null {
  if (!Array.isArray(v)) return null;
  const out: T[] = [];
  for (const x of v) {
    const r = esObj(x) ? leer(x) : null;
    if (!r) return null;
    out.push(r);
  }
  return out;
}

export function leerSnapshot(v: unknown): SnapshotAgente | null {
  if (!esObj(v)) return null;
  const controladoras = lista<ControladoraN3k>(v.controladoras, (c) => {
    if (!entero(c.n3k_id) || !entero(c.sn)) return null;
    const numero = enteroONulo(c.numero);
    if (numero === undefined) return null;
    return { n3k_id: c.n3k_id, numero, sn: c.sn, ip: texto(c.ip), zona: texto(c.zona), responde: c.responde === true };
  });
  const puertas = lista<PuertaN3k>(v.puertas, (p) => {
    if (!entero(p.n3k_id) || !entero(p.controladora_id) || !entero(p.numero) || p.numero < 1 || p.numero > 4) return null;
    return { n3k_id: p.n3k_id, controladora_id: p.controladora_id, numero: p.numero, nombre: (texto(p.nombre) ?? "").trim() || `Puerta ${p.numero}`, habilitada: p.habilitada !== false };
  });
  const catalogo = (x: Obj): FranjaN3k | GrupoN3k | null => (entero(x.n3k_id) ? { n3k_id: x.n3k_id, nombre: (texto(x.nombre) ?? "").trim() || `#${x.n3k_id}` } : null);
  const franjas = lista(v.franjas, catalogo);
  const grupos = lista(v.grupos, catalogo);
  const personas = lista(v.personas, (p) => leerPersona(p));
  if (!controladoras || !puertas || !franjas || !grupos || !personas) return null;
  return { version: String(v.version ?? "").slice(0, 40), controladoras, puertas, franjas, grupos, personas };
}
