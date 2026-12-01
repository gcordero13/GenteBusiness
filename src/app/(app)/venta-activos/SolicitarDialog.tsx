"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { CONDICIONES, CONDICIONES_SOLICITUD, montosCuotas } from "@/lib/venta/reglas";
import type { PublicacionCatalogo } from "@/lib/venta/tipos";
import { Insignia, fechaDia } from "../inventario-ti/piezas";
import { solicitarCompra } from "./actions";
import { BOTON_PRIMARIO, plural } from "./piezas";

// "Me interesa" (user's mockup, 2026-12-01): the employee picks how many
// payroll installments — only up to what THIS item allows — sees the amount
// per deduction and accepts the conditions before the request goes out.
export function SolicitarDialog({ publicacion, onCerrar }: { publicacion: PublicacionCatalogo; onCerrar: () => void }) {
  const router = useRouter();
  const p = publicacion;
  const maximo = Math.max(1, p.cuotasMax);
  const [cuotas, setCuotas] = useState(Math.min(3, maximo));
  const [acepto, setAcepto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  const montos = montosCuotas(p.precio, cuotas);
  const ultima = montos[montos.length - 1];
  const condicion = CONDICIONES[p.condicion];

  function enviar() {
    setError(null);
    iniciar(async () => {
      const r = await solicitarCompra(p.id, cuotas, true);
      if (r.error) return setError(r.error);
      router.refresh();
      onCerrar();
      mostrarGuardado("Solicitud enviada · te avisaremos al cierre");
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 gap-4 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Solicitar compra</DialogTitle>
          <DialogDescription>
            {p.modelo ?? p.nombre} · {formatoRD(p.precio)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-start gap-2 text-sm">
          <Insignia tono={condicion.tono}>{condicion.label}</Insignia>
          {p.nota && <p className="min-w-0 flex-1 text-muted-foreground">{p.nota}</p>}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">
            ¿En cuántas cuotas quieres pagarlo?{" "}
            <span className="font-normal text-muted-foreground">· este artículo permite hasta {maximo}</span>
          </legend>
          <div className="flex flex-wrap gap-2 pt-1">
            {Array.from({ length: maximo }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={cuotas === n}
                onClick={() => setCuotas(n)}
                className={cn(
                  "rounded-full border px-3 py-1 text-[13px]",
                  cuotas === n ? "border-[#04B1AF] bg-[#04B1AF]/12 font-medium text-[#036E6C] dark:text-[#5fd6c6]" : "hover:bg-muted",
                )}
              >
                {n === 1 ? "1 pago" : `${n} cuotas`}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="rounded-xl border border-[#04B1AF]/40 bg-[#04B1AF]/8 px-4 py-3" aria-live="polite">
          <p className="text-xs font-medium text-[#036E6C] dark:text-[#5fd6c6]">Descuento por nómina</p>
          <p className="text-2xl font-semibold tabular-nums">
            {formatoRD(montos[0])}
            {ultima !== montos[0] && <span className="ml-2 text-sm font-normal text-muted-foreground">la última de {formatoRD(ultima)}</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {cuotas === 1 ? "Un solo descuento" : `${cuotas} cuotas`} · total {formatoRD(p.precio)}
          </p>
        </div>

        {p.interesados > 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            Ya hay {plural(p.interesados, "interesado", "interesados")}. Las solicitudes cierran el {fechaDia(p.cierraEl)}.
          </p>
        )}

        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[#04B1AF]" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} />
          <span>
            <span className="font-medium">Acepto las condiciones.</span> <span className="text-muted-foreground">{CONDICIONES_SOLICITUD}</span>
          </span>
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className={BOTON_PRIMARIO} disabled={!acepto || pendiente} onClick={enviar}>
            {pendiente ? "Enviando…" : "Enviar solicitud"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
