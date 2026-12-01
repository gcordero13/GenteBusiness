"use client";

import { useState } from "react";
import { Copy, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { SorteoRegistro } from "@/lib/venta/tipos";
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

/** The model's photo on a soft teal gradient, or the category icon while there's no photo. */
export function FotoVenta({ url, icono, nombre, className }: { url: string | null; icono: string; nombre: string; className?: string }) {
  return (
    <div className={cn("flex items-center justify-center overflow-hidden bg-gradient-to-br from-[#04B1AF]/15 via-[#04B1AF]/5 to-transparent", className)}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase URL, not worth the image optimizer
        <img src={url} alt={`Foto de ${nombre}`} className="h-full w-full object-contain p-2" />
      ) : (
        <IconoActivo icono={icono} className="size-12 rounded-xl bg-white/70 dark:bg-white/10 [&_svg]:size-6" />
      )}
    </div>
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

/** An empty list, said plainly. */
export function Vacio({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed bg-card px-4 py-8 text-center text-sm text-muted-foreground">{children}</p>;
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
