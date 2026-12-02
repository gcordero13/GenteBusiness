"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { CONDICIONES, condicionesSolicitud, montosCuotas } from "@/lib/venta/reglas";
import type { PublicacionCatalogo } from "@/lib/venta/tipos";
import { Insignia, fechaDia } from "../inventario-ti/piezas";
import { solicitarCompra } from "./actions";
import { BOTON_PRIMARIO, FOCO, FotoVenta, ajusteFotos, plural } from "./piezas";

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
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 gap-5 p-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">Solicitar compra</DialogTitle>
          <DialogDescription>
            {p.modelo ?? p.nombre} · {formatoRD(p.precio)}
          </DialogDescription>
        </DialogHeader>

        {/* What they're asking for, at a glance: the same photo and badge as the catalog card. */}
        <div className="flex gap-3 rounded-2xl border bg-card p-2.5">
          <FotoVenta url={p.fotoUrl} icono={p.icono} nombre={p.modelo ?? p.nombre} ajuste={ajusteFotos(p)} className="size-20 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-1 py-0.5">
            <p className="leading-tight font-semibold">{p.modelo ?? p.nombre}</p>
            <p className="text-xs text-muted-foreground">{[p.categoria, p.anioCompra ? (p.origen === "articulo" ? `año ${p.anioCompra}` : `comprado en ${p.anioCompra}`) : null].filter(Boolean).join(" · ") || p.nombre}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Insignia tono={condicion.tono}>{condicion.label}</Insignia>
              <span className="text-sm font-bold tabular-nums">{formatoRD(p.precio)}</span>
            </div>
          </div>
        </div>
        {p.nota && <p className="-mt-2 text-sm text-muted-foreground">{p.nota}</p>}

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">
            ¿En cuántas cuotas quieres pagarlo?{" "}
            <span className="font-normal text-muted-foreground">· este artículo permite hasta {maximo}</span>
          </legend>
          <div className="grid grid-cols-3 gap-1.5 pt-1 sm:grid-cols-4">
            {Array.from({ length: maximo }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={cuotas === n}
                onClick={() => setCuotas(n)}
                className={cn(
                  "h-10 rounded-xl border text-[13px] transition-colors",
                  FOCO,
                  cuotas === n
                    ? "border-[#036E6C] bg-[#036E6C] font-semibold text-white shadow-sm dark:border-[#04B1AF] dark:bg-[#04B1AF]/25 dark:text-[#bff3ee]"
                    : "bg-card hover:border-[#04B1AF]/60 hover:bg-[#04B1AF]/6",
                )}
              >
                {n === 1 ? "1 pago" : `${n} cuotas`}
              </button>
            ))}
          </div>
        </fieldset>

        {/* Navy, like the sale panel and the acuse: the per-deduction amount is the number people decide on. */}
        <div className="flex items-center gap-3 rounded-2xl bg-gradient-to-br from-[#12264a] to-[#1c3a6b] px-4 py-3.5 text-white shadow-sm" aria-live="polite">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/12" aria-hidden>
            <Wallet className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium text-white/75">Descuento por nómina</p>
            <p className="text-3xl font-extrabold tracking-tight tabular-nums">{formatoRD(montos[0])}</p>
            {ultima !== montos[0] && <p className="text-xs text-white/80">la última de {formatoRD(ultima)}</p>}
            <p className="text-xs text-white/75">
              {cuotas === 1 ? "Un solo descuento" : `${cuotas} cuotas`} · total {formatoRD(p.precio)}
            </p>
          </div>
        </div>

        {p.interesados > 0 && (
          <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            <Users className="mt-px size-3.5 shrink-0" aria-hidden />
            <span>
              Ya hay {plural(p.interesados, "interesado", "interesados")}. Las solicitudes cierran el {fechaDia(p.cierraEl)}.
            </span>
          </p>
        )}

        <label
          className={cn(
            "flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm transition-colors",
            acepto ? "border-[#04B1AF]/60 bg-[#04B1AF]/8" : "bg-muted/40 hover:bg-muted/70",
          )}
        >
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[#04B1AF]" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} />
          <span>
            <span className="font-medium">Acepto las condiciones.</span> <span className="text-muted-foreground">{condicionesSolicitud(p.origen)}</span>
          </span>
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="h-10" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className={cn("h-10 px-5 font-semibold", BOTON_PRIMARIO)} disabled={!acepto || pendiente} onClick={enviar}>
            {pendiente ? "Enviando…" : "Enviar solicitud"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
