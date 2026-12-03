import { COLORES_SUMINISTRO, ESTADOS_IMPRESORA, TIPOS_SUMINISTRO, type ColorSuministro, type EstadoImpresora, type TipoSuministro } from "./impresoras";

// The printer readings the agent posts (POST /api/inventario-ti/agente/
// impresoras/lecturas), checked before they touch the database. Anything
// without the contract's shape is refused with a 400 (null here); optional
// fields with unexpected values are tolerated (unknown type → "otro",
// unknown color → none, unknown state → "desconocido").

export interface SuministroLeido {
  indice: number;
  nombre: string;
  tipo: TipoSuministro;
  color: ColorSuministro | null;
  nivel: number | null;
  capacidad: number | null;
  porcentaje: number | null;
}

export interface LecturaImpresora {
  id: string;
  ok: boolean;
  error: string | null;
  leida_at: string | null;
  modelo: string | null;
  serie: string | null;
  contador_paginas: number | null;
  estado: EstadoImpresora;
  alertas: string[];
  suministros: SuministroLeido[];
}

type Obj = Record<string, unknown>;

/** At most this many readings per post (the agent sends one batch for all printers). */
export const MAX_LECTURAS = 500;
const MAX_SUMINISTROS = 40;
const MAX_ALERTAS = 20;

const esObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const entero = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Trimmed text cut to `max`, or null when empty / not text. */
function texto(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

/** An integer or null; undefined when it is something else (malformed). */
function enteroONulo(v: unknown): number | null | undefined {
  if (v === null || v === undefined) return null;
  return entero(v) ? v : undefined;
}

function leerSuministro(v: unknown): SuministroLeido | null {
  if (!esObj(v) || !entero(v.indice)) return null;
  const nivel = enteroONulo(v.nivel);
  const capacidad = enteroONulo(v.capacidad);
  const pct = v.porcentaje === null || v.porcentaje === undefined ? null : typeof v.porcentaje === "number" && Number.isFinite(v.porcentaje) ? v.porcentaje : undefined;
  if (nivel === undefined || capacidad === undefined || pct === undefined) return null;
  const tipo = TIPOS_SUMINISTRO.includes(v.tipo as TipoSuministro) ? (v.tipo as TipoSuministro) : "otro";
  const color = COLORES_SUMINISTRO.includes(v.color as ColorSuministro) ? (v.color as ColorSuministro) : null;
  return {
    indice: v.indice,
    nombre: texto(v.nombre, 200) ?? `Suministro ${v.indice}`,
    tipo,
    color,
    nivel,
    capacidad,
    porcentaje: pct === null ? null : Math.min(100, Math.max(0, Math.round(pct))),
  };
}

function leerLectura(v: unknown): LecturaImpresora | null {
  if (!esObj(v) || typeof v.id !== "string" || !UUID.test(v.id) || typeof v.ok !== "boolean") return null;
  if (v.leida_at !== undefined && v.leida_at !== null && typeof v.leida_at !== "string") return null;
  // An unreadable time counts as "now" (the server's clock) instead of losing the batch.
  const leidaTexto = texto(v.leida_at, 40);
  const leidaAt = leidaTexto !== null && !Number.isNaN(Date.parse(leidaTexto)) ? leidaTexto : null;
  const contadorLeido = enteroONulo(v.contador_paginas);
  if (contadorLeido === undefined) return null;
  // Some printers answer -1 / -2 when they don't count: no counter.
  const contador = contadorLeido !== null && contadorLeido < 0 ? null : contadorLeido;

  let alertas: string[] = [];
  if (v.alertas !== undefined && v.alertas !== null) {
    if (!Array.isArray(v.alertas)) return null;
    alertas = v.alertas.map((a) => texto(a, 120)).filter((a): a is string => a !== null).slice(0, MAX_ALERTAS);
  }

  const suministros: SuministroLeido[] = [];
  if (v.suministros !== undefined && v.suministros !== null) {
    if (!Array.isArray(v.suministros) || v.suministros.length > MAX_SUMINISTROS) return null;
    const vistos = new Set<number>();
    for (const s of v.suministros) {
      const leido = leerSuministro(s);
      if (!leido) return null;
      // One row per index (the table's key): the first one wins.
      if (vistos.has(leido.indice)) continue;
      vistos.add(leido.indice);
      suministros.push(leido);
    }
  }

  return {
    id: v.id.toLowerCase(),
    ok: v.ok,
    error: texto(v.error, 500),
    leida_at: leidaAt,
    modelo: texto(v.modelo, 200),
    serie: texto(v.serie, 100),
    contador_paginas: contador,
    estado: ESTADOS_IMPRESORA.includes(v.estado as EstadoImpresora) ? (v.estado as EstadoImpresora) : "desconocido",
    alertas,
    suministros,
  };
}

/** `{ lecturas: [...] }` → the readings, or null when the body is malformed. */
export function leerLecturas(body: unknown): LecturaImpresora[] | null {
  if (!esObj(body) || !Array.isArray(body.lecturas) || body.lecturas.length > MAX_LECTURAS) return null;
  const lecturas: LecturaImpresora[] = [];
  for (const l of body.lecturas) {
    const leida = leerLectura(l);
    if (!leida) return null;
    lecturas.push(leida);
  }
  return lecturas;
}

/** The moment a reading counts from: the agent's time, never later than now (clock skew). */
export function momentoLectura(leidaAt: string | null, ahora: Date = new Date()): string {
  const t = leidaAt ? Date.parse(leidaAt) : NaN;
  return Number.isNaN(t) || t > ahora.getTime() ? ahora.toISOString() : new Date(t).toISOString();
}

/** Dominican date (YYYY-MM-DD) of an instant: one trend row per printer per day. */
export function fechaRD(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date(iso));
}
