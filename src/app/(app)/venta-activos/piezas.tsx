"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { fecha, fechaDia, IconoActivo } from "../inventario-ti/piezas";

// Small shared pieces of the "Venta de activos" screens.

export const BOTON_PRIMARIO = "bg-[#036E6C] text-white hover:bg-[#036E6C]/90";
export const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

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
