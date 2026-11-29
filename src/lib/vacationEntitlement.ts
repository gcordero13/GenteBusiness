// How many vacation days a person has, by the company's rule (given by the
// user 2026-11-29): vacations renew every year on the person's hire
// anniversary; from 1 to 4 years of service they get 14 working days, from
// 5 years on, 18 working days. Before the first anniversary there are none.

export const DIAS_1_A_4_ANIOS = 14;
export const DIAS_DESDE_5_ANIOS = 18;

function utc(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function iso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The anniversary of `hireIso` in `year` (Feb 29 falls on Mar 1 in other years). */
function aniversario(hireIso: string, year: number): string {
  const [, m, d] = hireIso.slice(0, 10).split("-").map(Number);
  return iso(Date.UTC(year, m - 1, d));
}

export function diasQueCorresponden(aniosServicio: number): number {
  if (aniosServicio >= 5) return DIAS_DESDE_5_ANIOS;
  if (aniosServicio >= 1) return DIAS_1_A_4_ANIOS;
  return 0;
}

export interface PeriodoVacaciones {
  /** Full years of service on `hoy`. */
  aniosServicio: number;
  /** The anniversary that opened this period (null before the first one). */
  desde: string | null;
  /** The next anniversary: when the next period starts. */
  hasta: string;
  /** Days this period gives (0 before the first anniversary). */
  corresponden: number;
  /** "2025-2026": the anniversary years this period runs between. */
  etiqueta: string | null;
}

export function periodoVacaciones(hireIso: string, hoyIso: string): PeriodoVacaciones {
  const hireYear = Number(hireIso.slice(0, 4));
  const hoyYear = Number(hoyIso.slice(0, 4));
  let ultimo = aniversario(hireIso, hoyYear);
  if (utc(ultimo) > utc(hoyIso)) ultimo = aniversario(hireIso, hoyYear - 1);
  const anios = Number(ultimo.slice(0, 4)) - hireYear;
  if (anios < 1) {
    return { aniosServicio: 0, desde: null, hasta: aniversario(hireIso, hireYear + 1), corresponden: 0, etiqueta: null };
  }
  const siguiente = aniversario(hireIso, Number(ultimo.slice(0, 4)) + 1);
  return {
    aniosServicio: anios,
    desde: ultimo,
    hasta: siguiente,
    corresponden: diasQueCorresponden(anios),
    etiqueta: `${ultimo.slice(0, 4)}-${siguiente.slice(0, 4)}`,
  };
}

export interface SolicitudParaSaldo {
  tipo: string;
  status: string;
  date_from: string;
  days_requested: number | null;
}

export interface SaldoVacaciones extends PeriodoVacaciones {
  /** Approved vacation days that start in this period. */
  tomados: number;
  /** Vacation days still being approved (jefe directo or RRHH). */
  enTramite: number;
  /** What's left: corresponden - tomados - enTramite (never below 0). */
  disponibles: number;
}

/** The person's own vacation requests against this period's days. */
export function saldoVacaciones(hireIso: string, hoyIso: string, propias: SolicitudParaSaldo[]): SaldoVacaciones {
  const periodo = periodoVacaciones(hireIso, hoyIso);
  const enPeriodo = propias.filter(
    (r) =>
      r.tipo === "vacaciones" &&
      periodo.desde !== null &&
      r.date_from >= periodo.desde &&
      r.date_from < periodo.hasta,
  );
  const suma = (estados: string[]) =>
    enPeriodo.filter((r) => estados.includes(r.status)).reduce((t, r) => t + (r.days_requested ?? 0), 0);
  const tomados = suma(["aprobado"]);
  const enTramite = suma(["pendiente_supervisor", "pendiente_rrhh"]);
  return { ...periodo, tomados, enTramite, disponibles: Math.max(0, periodo.corresponden - tomados - enTramite) };
}

/** Monday-to-Friday days between two dates, both included (holidays aren't known here). */
export function diasLaborables(desdeIso: string, hastaIso: string): number {
  const desde = utc(desdeIso);
  const hasta = utc(hastaIso);
  if (Number.isNaN(desde) || Number.isNaN(hasta) || hasta < desde) return 0;
  let dias = 0;
  for (let t = desde; t <= hasta; t += 24 * 60 * 60 * 1000) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) dias++;
  }
  return dias;
}

/** The first working day (Mon-Fri) after `hastaIso`: when the person comes back. */
export function fechaRegreso(hastaIso: string): string {
  let t = utc(hastaIso) + 24 * 60 * 60 * 1000;
  while ([0, 6].includes(new Date(t).getUTCDay())) t += 24 * 60 * 60 * 1000;
  return iso(t);
}
