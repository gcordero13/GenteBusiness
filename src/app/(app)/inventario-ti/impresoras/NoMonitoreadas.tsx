"use client";

import { useState, useTransition } from "react";
import { ChevronRight, EyeOff, MapPin, Printer, RotateCcw, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import type { Impresora } from "@/lib/inventario/impresoras";
import { fecha } from "../piezas";
import { reactivarMonitoreo } from "./actions";
import { FOCO, TEAL_TEXTO } from "./piezas";

// "No monitoreadas" (user, 2026-12-03): the printers taken out of monitoring
// stay visible, collapsed under the grid, each with "Volver a monitorear".
// They don't count in the KPIs or the alerts.

/** "Volver a monitorear" with its pending state and error, shared by the card and the panel. */
export function useReactivar(activoId: string, onCambio: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  function reactivar() {
    setError(null);
    iniciar(async () => {
      const r = await reactivarMonitoreo(activoId);
      if (r.error) return setError(r.error);
      mostrarGuardado("Se vuelve a monitorear");
      onCambio();
    });
  }
  return { reactivar, pendiente, error };
}

/** "Sin monitorear desde el 2 dic 2026" or just "Sin monitorear". */
export const textoSinMonitoreo = (i: Pick<Impresora, "desactivadaAt">) => (i.desactivadaAt ? `Sin monitorear desde el ${fecha(i.desactivadaAt)}` : "Sin monitorear");

function TarjetaNoMonitoreada({ impresora: i, puedeEditar, onAbrir, onCambio }: { impresora: Impresora; puedeEditar: boolean; onAbrir: () => void; onCambio: () => void }) {
  const { reactivar, pendiente, error } = useReactivar(i.activoId, onCambio);
  const modelo = i.modelo ?? i.modeloReportado;
  return (
    <article aria-label={i.nombre} className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-dashed bg-muted/25 p-3.5">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden>
          <Printer className="size-4.5" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onAbrir} className={cn("block max-w-full truncate text-left text-sm font-semibold text-foreground/85 hover:underline", FOCO)}>
            {i.nombre}
          </button>
          <p className="truncate text-xs text-muted-foreground">{[modelo !== i.nombre ? modelo : null, i.etiqueta].filter(Boolean).join(" · ") || "—"}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
        <span className="font-mono text-[11.5px]">{i.ip}</span>
        {i.ubicacion ? (
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{i.ubicacion}</span>
          </span>
        ) : i.persona ? (
          <span className="inline-flex min-w-0 items-center gap-1">
            <User className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{i.persona}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 italic">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            Sin zona
          </span>
        )}
      </div>
      <div className="mt-auto flex items-center gap-2 border-t border-dashed pt-2.5">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs leading-tight text-muted-foreground" title={textoSinMonitoreo(i)}>
          <EyeOff className="size-3.5 shrink-0" aria-hidden />
          {/* The section already says "No monitoreadas": the card only needs the date. */}
          {i.desactivadaAt ? `Desde el ${fecha(i.desactivadaAt)}` : "Sin monitorear"}
        </span>
        {puedeEditar && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={cn("h-7 shrink-0 gap-1 border-[#04B1AF]/50 px-2.5 text-xs hover:bg-[#E6F7F7] dark:hover:bg-[#04B1AF]/15", TEAL_TEXTO)}
            onClick={reactivar}
            disabled={pendiente}
            aria-label={`Volver a monitorear ${i.nombre}`}
          >
            <RotateCcw className="size-3.5" aria-hidden />
            {pendiente ? "Activando…" : "Volver a monitorear"}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </article>
  );
}

/** The collapsible "No monitoreadas (N)" section under the printers grid. */
export function NoMonitoreadas({
  impresoras,
  puedeEditar,
  onAbrir,
  onCambio,
}: {
  impresoras: Impresora[];
  puedeEditar: boolean;
  onAbrir: (activoId: string) => void;
  onCambio: () => void;
}) {
  const [abierta, setAbierta] = useState(false);
  if (impresoras.length === 0) return null;
  return (
    <section aria-label="No monitoreadas" className="rounded-2xl border border-dashed bg-card/60">
      <button
        type="button"
        aria-expanded={abierta}
        onClick={() => setAbierta((v) => !v)}
        className={cn("flex w-full flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-2xl px-4 py-3 text-left hover:bg-muted/40", FOCO)}
      >
        <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", abierta && "rotate-90")} aria-hidden />
        <EyeOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="text-sm font-semibold">
          No monitoreadas <span className="font-normal text-muted-foreground tabular-nums">({impresoras.length})</span>
        </span>
        <span className="basis-full pl-[3.25rem] text-xs text-muted-foreground sm:basis-auto sm:pl-1">El agente no las lee ni cuentan en las alertas; siguen en el inventario.</span>
      </button>
      {abierta && (
        <div className="grid gap-3 border-t border-dashed p-3 md:grid-cols-2 xl:grid-cols-3">
          {impresoras.map((i) => (
            <TarjetaNoMonitoreada key={i.activoId} impresora={i} puedeEditar={puedeEditar} onAbrir={() => onAbrir(i.activoId)} onCambio={onCambio} />
          ))}
        </div>
      )}
    </section>
  );
}
