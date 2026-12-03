"use client";

import { useSyncExternalStore } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  COLOR_HEX,
  COLOR_OTRO,
  ESTADOS_COTIZACION,
  conexionImpresora,
  estadoSuministro,
  haceTexto,
  type EstadoCotizacion,
  type Impresora,
  type Suministro,
} from "@/lib/inventario/impresoras";
import { Insignia } from "../piezas";

// Small shared pieces of the Impresoras tab.

export const TEAL_TEXTO = "text-[#036E6C] dark:text-[#5FD6D4]";
export const FOCO = "outline-none focus-visible:ring-2 focus-visible:ring-[#04B1AF]/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background";
export const CAMPO =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm focus-visible:border-[#04B1AF] focus-visible:ring-2 focus-visible:ring-[#04B1AF]/20 focus-visible:outline-none disabled:opacity-60";
export const BOTON_PRIMARIO = "bg-[#036E6C] text-white hover:bg-[#036E6C]/90";
const ROJO = "#DC2626";

/**
 * The current time in ms, refreshed every 30 s, for "hace 3 min" labels.
 * Null while server rendering and hydrating, so both renders match.
 */
export function useAhora(): number | null {
  const minuto = useSyncExternalStore(
    (avisar) => {
      const t = setInterval(avisar, 30_000);
      return () => clearInterval(t);
    },
    () => Math.floor(Date.now() / 30_000),
    () => null,
  );
  return minuto === null ? null : minuto * 30_000;
}

export const colorDe = (s: Pick<Suministro, "color">) => (s.color ? COLOR_HEX[s.color] : COLOR_OTRO);
/** Black (#111827) disappears on the dark theme: there it is drawn light gray. */
const NEGRO_OSCURO = "dark:bg-zinc-300!";

/** The colorant's round swatch (gray for drums, waste and others). */
export function Muestra({ suministro, className }: { suministro: Pick<Suministro, "color">; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20", suministro.color === "negro" && NEGRO_OSCURO, className)}
      style={{ backgroundColor: colorDe(suministro) }}
    />
  );
}

/** "En cotización" (an open quote covers the supply). */
export function ChipEnCotizacion() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-blue-100 px-1.5 py-px text-[11px] leading-4 font-semibold whitespace-nowrap text-blue-700 dark:bg-blue-950 dark:text-blue-300">
      En cotización
    </span>
  );
}

export function ChipBajo() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-red-100 px-1.5 py-px text-[11px] leading-4 font-semibold whitespace-nowrap text-red-700 dark:bg-red-950 dark:text-red-300">
      Bajo
    </span>
  );
}

/**
 * One supply: swatch, name, % and a bar (red at or under the threshold;
 * "Nivel desconocido" when the printer gives no percentage).
 */
export function BarraSuministro({
  suministro: s,
  umbral,
  enCotizacion,
  apagada,
  grande,
}: {
  suministro: Suministro;
  umbral: number;
  enCotizacion?: boolean;
  /** Last known values of a printer that doesn't answer: shown faded. */
  apagada?: boolean;
  grande?: boolean;
}) {
  const estado = estadoSuministro(s.porcentaje, umbral);
  const bajo = estado === "bajo";
  const pct = s.porcentaje ?? 0;
  return (
    <div className={cn("min-w-0", apagada && "opacity-55")}>
      <div className={cn("flex items-center gap-2", grande ? "text-sm" : "text-[13px]")}>
        <Muestra suministro={s} />
        <span className="min-w-0 flex-1 truncate" title={s.nombre}>
          {s.nombre}
        </span>
        {bajo && <ChipBajo />}
        {enCotizacion && <ChipEnCotizacion />}
        {estado === "desconocido" ? (
          <span className="shrink-0 text-xs text-muted-foreground italic">{s.nivel === -3 ? "Queda algo · nivel desconocido" : "Nivel desconocido"}</span>
        ) : (
          <span className={cn("w-10 shrink-0 text-right font-semibold tabular-nums", bajo && "text-red-600 dark:text-red-400")}>{pct} %</span>
        )}
      </div>
      <div
        className={cn("mt-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800", grande ? "h-2.5" : "h-2")}
        role="meter"
        aria-label={`${s.nombre}${estado === "desconocido" ? ": nivel desconocido" : `: ${pct} %`}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={estado === "desconocido" ? undefined : pct}
      >
        {estado === "desconocido" ? (
          <div className="h-full w-full bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(113,113,122,0.18)_6px_12px)]" />
        ) : (
          <div className={cn("h-full rounded-full transition-[width]", s.color === "negro" && !bajo && NEGRO_OSCURO)} style={{ width: `${Math.max(pct, pct > 0 ? 3 : 0)}%`, backgroundColor: bajo ? ROJO : colorDe(s) }} />
        )}
      </div>
    </div>
  );
}

const CONEXION = {
  en_linea: { texto: "En línea", caja: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300", punto: "bg-emerald-500" },
  fuera_de_linea: { texto: "No respondió", caja: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300", punto: "bg-amber-500" },
  sin_respuesta: { texto: "Sin respuesta", caja: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300", punto: "bg-red-500" },
  sin_leer: { texto: "Esperando lectura", caja: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300", punto: "bg-zinc-400" },
} as const;

/** The online / offline pill with "hace X min" (the last reading). */
export function PildoraConexion({ impresora, ahora }: { impresora: Impresora; ahora: number | null }) {
  const estado = conexionImpresora(impresora, ahora ?? 0);
  const c = CONEXION[estado];
  const hace = ahora === null ? null : haceTexto(estado === "sin_respuesta" ? impresora.ultimaRespuestaAt : impresora.ultimaLecturaAt, ahora);
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap", c.caja)}>
      <span className={cn("size-[7px] rounded-full", c.punto)} aria-hidden />
      {c.texto}
      {hace && <span className="font-medium opacity-80">· {hace}</span>}
    </span>
  );
}

export function InsigniaCotizacion({ estado }: { estado: EstadoCotizacion }) {
  const e = ESTADOS_COTIZACION[estado];
  return <Insignia tono={e.tono}>{e.label}</Insignia>;
}

const ACENTOS = {
  teal: { caja: "", icono: "bg-[#E6F7F7] text-[#036E6C] dark:bg-[#04B1AF]/15 dark:text-[#5FD6D4]", texto: "" },
  green: { caja: "", icono: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300", texto: "" },
  red: {
    caja: "border-red-200 bg-red-50 dark:border-red-900/70 dark:bg-red-950/30",
    icono: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300",
    texto: "text-red-800 dark:text-red-200",
  },
  blue: { caja: "", icono: "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300", texto: "" },
};

/** A KPI card (same look as Control de acceso's). */
export function Kpi({
  valor,
  unidad,
  etiqueta,
  icono: Icono,
  acento,
  activa,
  onClick,
}: {
  valor: number;
  unidad?: string;
  etiqueta: string;
  icono: LucideIcon;
  acento: keyof typeof ACENTOS;
  activa?: boolean;
  onClick?: () => void;
}) {
  const a = ACENTOS[acento];
  const clases = cn("flex items-center gap-3.5 rounded-2xl border bg-card px-3.5 py-3 text-left sm:px-[18px] sm:py-4", a.caja, activa && "border-[#04B1AF] ring-1 ring-[#04B1AF]");
  const cuerpo = (
    <>
      <span className={cn("hidden size-11 shrink-0 items-center justify-center rounded-xl sm:flex", a.icono)} aria-hidden>
        <Icono className="size-[22px]" strokeWidth={1.8} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className={cn("text-[22px] leading-tight font-bold tabular-nums sm:text-[26px]", a.texto)}>
          {valor}
          {unidad && <span className="text-sm font-medium text-muted-foreground"> {unidad}</span>}
        </span>
        <span className={cn("truncate text-xs text-muted-foreground sm:text-[13px]", a.texto)}>{etiqueta}</span>
      </span>
    </>
  );
  return onClick ? (
    <button type="button" aria-pressed={activa} onClick={onClick} className={cn(clases, "transition-all hover:-translate-y-px hover:shadow-md", FOCO, !activa && "hover:border-[#04B1AF]/50")}>
      {cuerpo}
    </button>
  ) : (
    <div className={clases}>{cuerpo}</div>
  );
}

/** A labelled form field. */
export function Campo({ etiqueta, children, ancho, ayuda }: { etiqueta: string; children: React.ReactNode; ancho?: boolean; ayuda?: string }) {
  return (
    <label className={cn("block min-w-0 space-y-1", ancho && "sm:col-span-2")}>
      <span className="text-xs font-medium text-muted-foreground">{etiqueta}</span>
      {children}
      {ayuda && <span className="block text-[11px] text-muted-foreground">{ayuda}</span>}
    </label>
  );
}

/** "18095551234" → "+1 809-555-1234" (other countries: "+" and the digits). */
export function formatoWhatsApp(d: string | null): string | null {
  if (!d) return null;
  const m = d.match(/^1(\d{3})(\d{3})(\d{4})$/);
  return m ? `+1 ${m[1]}-${m[2]}-${m[3]}` : `+${d}`;
}
