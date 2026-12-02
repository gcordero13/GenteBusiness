"use client";

import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { formatoRD } from "@/lib/inventario/valor";
import { montosCuotas } from "@/lib/venta/reglas";
import type { VentaDetalle } from "@/lib/venta/tipos";
import { FirmaPad, type FirmaPadHandle } from "../acuses/[id]/FirmaPad";
import { entregarVenta } from "./ventaActions";
import { BOTON_PRIMARIO, FotoVenta, plural } from "./piezas";

// Delivery (Fase B, user 2026-12-01): the buyer signs on TI's screen when
// receiving the equipment. That one signature both acknowledges receipt and
// authorizes the payroll deduction, so the dialog says so before they sign.
export function EntregarVentaDialog({ venta: v, onCerrar, onEntregada }: { venta: VentaDetalle; onCerrar: () => void; onEntregada: () => void }) {
  const padRef = useRef<FirmaPadHandle>(null);
  const [tieneTrazos, setTieneTrazos] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const montos = montosCuotas(v.precio, v.cuotas);

  function limpiar() {
    padRef.current?.limpiar();
    setError(null);
  }

  function confirmar() {
    const png = padRef.current?.aPng();
    if (!png) return setError("El colaborador debe firmar en el recuadro antes de confirmar.");
    setError(null);
    iniciar(async () => {
      const r = await entregarVenta(v.id, png);
      if (r.error) return setError(r.error);
      mostrarGuardado("Venta entregada · descuento enviado a RRHH");
      onEntregada();
    });
  }

  const filas: [string, React.ReactNode][] = [
    // A free article has no asset tag or model: its title says what it is.
    v.origen === "articulo" ? ["Artículo", v.nombre] : ["Equipo", `${v.nombre} · ${v.etiqueta ?? "—"}${v.modelo ? ` · ${v.modelo}` : ""}`],
    ["Comprador", v.comprador],
    ["Total", formatoRD(v.precio)],
    ["Cuotas", `${plural(v.cuotas, "cuota", "cuotas")} de ${formatoRD(montos[0])}`],
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 gap-4 overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">{v.origen === "articulo" ? "Entregar artículo" : "Entregar equipo"}</DialogTitle>
          <DialogDescription>
            {v.numero} · se genera el acuse de venta y Recursos Humanos recibe la orden de descuento.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-3 rounded-2xl border bg-card p-2.5">
          <FotoVenta url={v.fotoUrl} icono="otro" nombre={v.modelo ?? v.nombre} ajuste={v.origen === "articulo" ? "cover" : "contain"} className="size-14 shrink-0 rounded-xl" />
          <div className="min-w-0 text-sm">
            <p className="truncate font-semibold">{v.modelo ?? v.nombre}</p>
            <p className="text-xs text-muted-foreground">
              {v.numero} · {v.comprador}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-2xl border bg-muted/30 px-4 py-3 text-sm">
          {filas.map(([k, val]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 break-words font-medium">{val}</dd>
            </div>
          ))}
        </dl>

        <div className="space-y-1.5">
          <p className="text-sm font-semibold">Firma del colaborador</p>
          <FirmaPad
            ref={padRef}
            onCambio={setTieneTrazos}
            etiqueta={`Firma de ${v.comprador}`}
            className="border border-dashed border-[#04B1AF]/70"
          />
          <p className="text-xs text-muted-foreground">
            Al firmar, {v.comprador} recibe el equipo y autoriza el descuento por nómina.
          </p>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={limpiar} disabled={pendiente || !tieneTrazos}>
            Limpiar
          </Button>
          <Button type="button" className={BOTON_PRIMARIO} onClick={confirmar} disabled={!tieneTrazos || pendiente}>
            {pendiente ? "Entregando…" : "Confirmar entrega"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
