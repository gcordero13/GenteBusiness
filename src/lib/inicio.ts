// Pure rules of the home page (Inicio redesign approved by the user,
// 2026-11-28): greeting, date, this week's arrivals, the congratulation
// links and the counts behind the notifications bell.
import type { DailyArrivalWithSchedule } from "./attendance";

const ZONA = "America/Santo_Domingo";
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** "Buenos días" until noon, "Buenas tardes" until 7 p. m., then "Buenas noches" (Dominican time). */
export function saludoSegunHora(now: Date = new Date()): string {
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: ZONA, hour: "numeric", hourCycle: "h23" }).format(now));
  if (hora < 12) return "Buenos días";
  if (hora < 19) return "Buenas tardes";
  return "Buenas noches";
}

/** "Viernes 28 de noviembre", from a business-day date (UTC midnight, as getBusinessToday gives). */
export function fechaLarga(dia: Date): string {
  return `${DIAS[dia.getUTCDay()]} ${dia.getUTCDate()} de ${MESES[dia.getUTCMonth()]}`;
}

/** "Lun 1 dic": the next time `birthDate` (YYYY-MM-DD) comes around, from `hoy` on. */
export function fechaCumpleCorta(birthDate: string, hoy: Date): string {
  const [, mes, dia] = birthDate.split("-").map(Number);
  let fecha = new Date(Date.UTC(hoy.getUTCFullYear(), mes - 1, dia));
  if (fecha.getTime() < hoy.getTime()) fecha = new Date(Date.UTC(hoy.getUTCFullYear() + 1, mes - 1, dia));
  return `${DIAS_CORTOS[fecha.getUTCDay()]} ${dia} ${MESES[mes - 1].slice(0, 3)}`;
}

/** One line of the bell's "Pendientes": a count that links to its module. */
export interface PendienteInicio {
  clave: string;
  titulo: string;
  n: number;
  nota: string | null;
  /** Shown in orange (e.g. overdue tasks). */
  alerta: boolean;
  href: string;
}

/** One line of the bell's "Avisos" (a birthday today, a new tutorial). */
export interface AvisoInicio {
  clave: string;
  texto: string;
  href: string;
}

/** First name of "Ana María Pérez" style full names: the first word. */
export function primerNombre(nombreCompleto: string): string {
  return nombreCompleto.trim().split(/\s+/)[0] ?? "";
}

export type EstadoDia = "a_tiempo" | "tarde" | "sin_registro";

export interface DiaSemana {
  dateIso: string;
  etiqueta: string;
  /** "7:42", or null when there's no punch that day. */
  hora: string | null;
  estado: EstadoDia;
  /** Minutes late, only when `estado` is "tarde". */
  minutosTarde: number | null;
}

/**
 * Monday to today of the current week, only the days the person's schedule
 * covers: when they arrived and whether it was on time (within the
 * schedule's tolerance) or late.
 */
export function semanaAsistencia(
  llegadas: DailyArrivalWithSchedule[],
  hoy: Date,
  diasDelHorario: number[],
  toleranciaMinutos: number,
): DiaSemana[] {
  const porFecha = new Map(llegadas.map((l) => [l.dateIso, l]));
  const delHorario = new Set(diasDelHorario);
  const desdeLunes = (hoy.getUTCDay() + 6) % 7;
  const hoyIso = hoy.toISOString().slice(0, 10);
  const dias: DiaSemana[] = [];
  for (let i = desdeLunes; i >= 0; i--) {
    const d = new Date(hoy.getTime() - i * 24 * 60 * 60 * 1000);
    if (!delHorario.has(d.getUTCDay())) continue;
    const dateIso = d.toISOString().slice(0, 10);
    const llegada = porFecha.get(dateIso);
    const tarde = llegada?.minutesEarly != null && llegada.minutesEarly < -toleranciaMinutos;
    dias.push({
      dateIso,
      etiqueta: dateIso === hoyIso ? "Hoy" : DIAS_CORTOS[d.getUTCDay()],
      hora: llegada ? horaCorta(llegada.arrivalMinutes) : null,
      estado: !llegada ? "sin_registro" : tarde ? "tarde" : "a_tiempo",
      minutosTarde: tarde ? -(llegada!.minutesEarly as number) : null,
    });
  }
  return dias;
}

function horaCorta(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")}`;
}

/** WhatsApp chat with a ready birthday message; Dominican 10-digit numbers get the country code 1. */
export function felicitarPorWhatsapp(telefono: string, nombreCompleto: string): string {
  let digitos = telefono.replace(/\D/g, "");
  if (digitos.length === 10) digitos = `1${digitos}`;
  const texto = `¡Feliz cumpleaños, ${primerNombre(nombreCompleto)}! Que tengas un excelente día.`;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(texto)}`;
}

/** New email to the person with the subject and a short message already written. */
export function felicitarPorCorreo(email: string, nombreCompleto: string): string {
  const asunto = encodeURIComponent("¡Feliz cumpleaños!");
  const cuerpo = encodeURIComponent(`¡Feliz cumpleaños, ${primerNombre(nombreCompleto)}! Que tengas un excelente día.`);
  return `mailto:${email}?subject=${asunto}&body=${cuerpo}`;
}

export interface TareaAsignada {
  due_date: string | null;
  percent_complete: number | null;
  estado_kind: string | null;
}

/** Open tasks assigned to me (not completed or cancelled, under 100 %) and how many are past due. */
export function tareasPendientes(tareas: TareaAsignada[], hoyIso: string): { abiertas: number; vencidas: number } {
  const abiertas = tareas.filter(
    (t) => t.estado_kind !== "completado" && t.estado_kind !== "cancelado" && (t.percent_complete ?? 0) < 100,
  );
  return { abiertas: abiertas.length, vencidas: abiertas.filter((t) => t.due_date && t.due_date < hoyIso).length };
}
