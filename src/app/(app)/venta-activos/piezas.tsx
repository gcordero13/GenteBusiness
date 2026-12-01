"use client";

import { useState } from "react";
import { CalendarClock, Check, Copy, Inbox, ShieldCheck, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { EstadoVenta, SorteoRegistro } from "@/lib/venta/tipos";
import { fecha, fechaDia, IconoActivo } from "../inventario-ti/piezas";

// Small shared pieces of the "Venta de activos" screens.

export const BOTON_PRIMARIO = "bg-[#036E6C] text-white hover:bg-[#036E6C]/90";
export const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

/** Keeps the address bar in step so a reload (or a shared link) opens the same thing. */
export function ponerEnUrl(cambios: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(cambios)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  window.history.replaceState(null, "", url);
}

/** "1 cuota" / "3 cuotas", "1 interesado" / "2 interesados"… */
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

const HOY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" });

/** Today as YYYY-MM-DD in Dominican time, so closing dates compare the way people read them. */
export const hoyRD = () => HOY.format(new Date());

/** YYYY-MM-DD plus whole days (UTC arithmetic so a time zone can't shift the day). */
export function sumarDias(dia: string, dias: number): string {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Some fields are plain days and others timestamps; a plain day read as a timestamp would show the day before. */
export const fechaFlexible = (valor: string | null) => (valor && valor.length === 10 ? fechaDia(valor) : fecha(valor));

/** Teal text that stays readable on the dark theme's cards. */
export const TEXTO_TEAL = "text-[#036E6C] dark:text-[#5fd6c6]";
/** Keyboard focus ring for the hand-made buttons (the ui Button brings its own). */
export const FOCO = "outline-none focus-visible:ring-2 focus-visible:ring-[#04B1AF]/70 focus-visible:ring-offset-1 focus-visible:ring-offset-background";

/**
 * The model's photo on a soft teal gradient, or the category icon while
 * there's no photo. `tamano` sizes the icon: the catalog's tall image area
 * wants a big one, list thumbnails a small one that fits.
 */
export function FotoVenta({
  url,
  icono,
  nombre,
  className,
  tamano = "md",
}: {
  url: string | null;
  icono: string;
  nombre: string;
  className?: string;
  tamano?: "sm" | "md" | "lg";
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-center overflow-hidden bg-gradient-to-br from-[#04B1AF]/18 via-[#04B1AF]/6 to-[#12264a]/5 dark:from-[#04B1AF]/20 dark:via-[#04B1AF]/8 dark:to-transparent",
        className,
      )}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase URL, not worth the image optimizer
        <img src={url} alt={`Foto de ${nombre}`} className={cn("h-full w-full object-contain drop-shadow-sm", tamano === "lg" ? "p-5" : "p-1.5")} />
      ) : (
        <IconoActivo
          icono={icono}
          className={cn(
            "bg-white/80 shadow-sm dark:bg-white/10",
            tamano === "lg" && "size-20 rounded-3xl [&_svg]:size-10",
            tamano === "md" && "size-12 rounded-xl [&_svg]:size-6",
            tamano === "sm" && "size-8 rounded-lg [&_svg]:size-4",
          )}
        />
      )}
    </div>
  );
}

/** Whole days from today (Dominican time) to a YYYY-MM-DD closing date; negative once it passed. */
export function diasParaCierre(cierraEl: string, hoy = hoyRD()): number {
  return Math.round((Date.parse(`${cierraEl}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000);
}

/** "Último día", "Quedan 9 días" or "Cerrada": the urgency people scan for, rather than a date. */
export function textoCierre(cierraEl: string, hoy = hoyRD()): string {
  const dias = diasParaCierre(cierraEl, hoy);
  if (dias < 0) return "Cerrada";
  if (dias === 0) return "Último día";
  if (dias === 1) return "Queda 1 día";
  return `Quedan ${dias} días`;
}

/** The closing chip on catalog cards and publications; amber when it's about to close. */
export function ChipCierre({ cierraEl, className }: { cierraEl: string; className?: string }) {
  const dias = diasParaCierre(cierraEl);
  return (
    <span
      title={`Las solicitudes cierran el ${fechaDia(cierraEl)}`}
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap shadow-sm",
        dias < 0
          ? "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          : dias <= 2
            ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
            : "bg-white/90 text-foreground dark:bg-zinc-900/90",
        className,
      )}
    >
      <CalendarClock className="size-3.5" aria-hidden />
      {textoCierre(cierraEl)}
    </span>
  );
}

// ── Sale progress (Mis compras, Ventas, the sale panel) ──────────────────

export const PASOS_VENTA = ["Adjudicada", "Aprobada", "Preparando", "Entregada", "En descuento"] as const;
export type EstadoPaso = "hecho" | "actual" | "rechazado" | "pendiente";

/**
 * Where a sale stands on the five-step path. A rejected sale stops at the
 * approval step, shown red, so the buyer sees where it ended instead of a
 * bar that silently never fills.
 */
export function pasosVenta(estado: EstadoVenta): { estado: EstadoPaso; label: string }[] {
  const hechos = { por_aprobar: 1, aprobada: 2, rechazada: 1, entregada: 4, en_descuento: 5 }[estado];
  const actual = estado === "rechazada" ? 1 : Math.min(hechos, PASOS_VENTA.length - 1);
  return PASOS_VENTA.map((label, i) => {
    if (estado === "rechazada" && i === 1) return { estado: "rechazado", label: "Rechazada" };
    if (i < hechos) return { estado: "hecho", label };
    if (i === actual) return { estado: "actual", label };
    return { estado: "pendiente", label };
  });
}

const SR_PASO: Record<EstadoPaso, string> = { hecho: "completado", actual: "en curso", rechazado: "detenida aquí", pendiente: "pendiente" };

/**
 * The sale's progress as an ordered list (screen readers announce "paso X
 * de 5" and the current one). `compacto` is the thin bar for table rows.
 */
export function PasosVenta({ estado, compacto = false, className }: { estado: EstadoVenta; compacto?: boolean; className?: string }) {
  const pasos = pasosVenta(estado);
  const actual = estado === "en_descuento" ? pasos.length - 1 : pasos.findIndex((p) => p.estado === "actual" || p.estado === "rechazado");

  if (compacto) {
    return (
      <ol aria-label="Progreso de la venta" className={cn("flex items-center gap-1", className)}>
        {pasos.map((p, i) => (
          <li
            key={p.label}
            aria-current={i === actual ? "step" : undefined}
            title={p.label}
            className={cn(
              "h-1.5 w-5 rounded-full",
              p.estado === "hecho" && "bg-[#04B1AF]",
              p.estado === "actual" && "bg-[#04B1AF]/35 ring-1 ring-[#04B1AF]",
              p.estado === "rechazado" && "bg-red-500",
              p.estado === "pendiente" && "bg-muted-foreground/20",
            )}
          >
            <span className="sr-only">
              {p.label} ({SR_PASO[p.estado]})
            </span>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <ol aria-label="Progreso de la venta" className={cn("flex items-start", className)}>
      {pasos.map((p, i) => (
        <li key={p.label} aria-current={i === actual ? "step" : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
          {/* Connector to the previous step, filled once this step was reached. */}
          {i > 0 && (
            <span
              aria-hidden
              className={cn(
                "absolute top-3.5 right-1/2 h-0.5 w-full -translate-y-1/2",
                p.estado === "hecho" || p.estado === "actual" ? "bg-[#04B1AF]" : p.estado === "rechazado" ? "bg-red-400" : "bg-border",
              )}
            />
          )}
          <span
            aria-hidden
            className={cn(
              "relative z-10 flex size-7 items-center justify-center rounded-full text-xs font-semibold",
              p.estado === "hecho" && "bg-[#04B1AF] text-white",
              p.estado === "actual" && "border-2 border-[#04B1AF] bg-card text-[#036E6C] ring-4 ring-[#04B1AF]/15 dark:text-[#5fd6c6]",
              p.estado === "rechazado" && "bg-red-600 text-white ring-4 ring-red-500/15",
              p.estado === "pendiente" && "border border-border bg-card text-muted-foreground",
            )}
          >
            {p.estado === "hecho" ? <Check className="size-4" strokeWidth={3} /> : p.estado === "rechazado" ? <X className="size-4" strokeWidth={3} /> : i + 1}
          </span>
          <span
            className={cn(
              "px-0.5 text-[11px] leading-tight",
              p.estado === "pendiente" ? "text-muted-foreground" : "font-medium",
              p.estado === "rechazado" && "text-red-700 dark:text-red-400",
              p.estado === "actual" && TEXTO_TEAL,
            )}
          >
            {p.label}
            <span className="sr-only"> ({SR_PASO[p.estado]})</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * An in-app confirmation (instead of window.confirm) so the explanation can
 * be a full sentence and the buttons say what they do.
 */
export function Confirmar({
  titulo,
  texto,
  confirmar,
  peligro = false,
  onConfirmar,
  onCerrar,
}: {
  titulo: string;
  texto: React.ReactNode;
  confirmar: string;
  peligro?: boolean;
  onConfirmar: () => Promise<void> | void;
  onCerrar: () => void;
}) {
  const [pendiente, setPendiente] = useState(false);
  async function aceptar() {
    setPendiente(true);
    try {
      await onConfirmar();
    } finally {
      setPendiente(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onCerrar()}>
      <DialogContent className="top-1/2 -translate-y-1/2 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription>{texto}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button
            type="button"
            className={peligro ? "bg-red-600 text-white hover:bg-red-700" : BOTON_PRIMARIO}
            onClick={aceptar}
            disabled={pendiente}
          >
            {pendiente ? "Procesando…" : confirmar}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** An empty list, said plainly, with an icon and an optional hint of what comes next. */
export function Vacio({ children, icono: Icono = Inbox, pista, accion }: { children: React.ReactNode; icono?: LucideIcon; pista?: React.ReactNode; accion?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed bg-card/70 px-4 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]" aria-hidden>
        <Icono className="size-6" />
      </span>
      <p className="text-sm font-medium">{children}</p>
      {pista && <p className="max-w-sm text-xs text-muted-foreground">{pista}</p>}
      {accion}
    </div>
  );
}

/** What anyone needs to re-run the raffle and check it was fair. */
export function BloqueSorteo({ sorteo }: { sorteo: SorteoRegistro }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(sorteo.semilla);
      setCopiado(true);
    } catch {
      // Clipboard blocked (insecure context / permissions): the seed is still selectable on screen.
    }
  }
  return (
    <details className="border-t px-4 py-2.5 text-sm">
      <summary className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#036E6C] dark:text-[#5fd6c6]">
        <ShieldCheck className="size-3.5" aria-hidden />
        Sorteo auditable
      </summary>
      <dl className="mt-2 grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Fecha</dt>
        <dd>{fecha(sorteo.realizadoAt)}</dd>
        <dt className="text-muted-foreground">Realizado por</dt>
        <dd>{sorteo.realizadoPor ?? "—"}</dd>
        <dt className="text-muted-foreground">Semilla</dt>
        <dd className="flex min-w-0 items-center gap-2">
          <code className="min-w-0 break-all rounded bg-muted px-1.5 py-0.5 font-mono select-all">{sorteo.semilla}</code>
          <button type="button" onClick={copiar} aria-label="Copiar semilla" className="shrink-0 rounded p-1 hover:bg-muted">
            <Copy className="size-3.5" aria-hidden />
          </button>
          {copiado && <span className="text-muted-foreground">Copiada</span>}
        </dd>
        <dt className="text-muted-foreground">Algoritmo</dt>
        <dd className="break-words">{sorteo.algoritmo}</dd>
        <dt className="text-muted-foreground">Participantes</dt>
        <dd>
          <ol className="list-decimal space-y-0.5 pl-4">
            {sorteo.participantes.map((x) => (
              <li key={x.solicitudId} className={cn(x.solicitudId === sorteo.ganadorSolicitudId && "font-semibold text-emerald-700 dark:text-emerald-400")}>
                {x.nombre} · {fecha(x.solicitadoAt)}
                {x.solicitudId === sorteo.ganadorSolicitudId && " · ganador"}
              </li>
            ))}
          </ol>
        </dd>
      </dl>
    </details>
  );
}
