"use client";

import { useState, useTransition } from "react";
import { ChevronDown, Mail, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { COTIZACION_ABIERTA, ESTADOS_COTIZACION, transicionCotizacion, type Cotizacion, type EstadoCotizacion, type MonedaCotizacion } from "@/lib/inventario/impresoras";
import { fecha } from "../piezas";
import { cambiarEstadoCotizacion } from "./actions";
import { BOTON_PRIMARIO, CAMPO, Campo, InsigniaCotizacion } from "./piezas";

type Filtro = "abiertas" | "todas";

const DINERO = (monto: number, moneda: MonedaCotizacion | null) =>
  `${moneda === "USD" ? "US$" : "RD$"} ${new Intl.NumberFormat("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(monto)}`;

// Quotes sent to suppliers: enviada → cotizada (amount) → comprada /
// cancelada. Open ones first; their supplies show "En cotización".
export function CotizacionesVista({ cotizaciones, puedeEditar, onCambio }: { cotizaciones: Cotizacion[]; puedeEditar: boolean; onCambio: () => void }) {
  const abiertas = cotizaciones.filter((c) => COTIZACION_ABIERTA.includes(c.estado));
  const [filtro, setFiltro] = useState<Filtro>(abiertas.length > 0 ? "abiertas" : "todas");
  const [cambiando, setCambiando] = useState<Cotizacion | null>(null);
  const visibles = filtro === "abiertas" ? abiertas : cotizaciones;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Mostrar" className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
          {(
            [
              ["abiertas", `Abiertas ${abiertas.length}`],
              ["todas", `Todas ${cotizaciones.length}`],
            ] as const
          ).map(([f, texto]) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={filtro === f}
              onClick={() => setFiltro(f)}
              className={cn("h-7 rounded-md px-3 text-[13px]", filtro === f ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground")}
            >
              {texto}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Las cerradas más recientes se guardan como historial.</p>
      </div>

      {visibles.length === 0 ? (
        <p className="rounded-2xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
          {cotizaciones.length === 0 ? "Todavía no se ha enviado ninguna cotización. Elige el tóner bajo y pulsa “Enviar a cotizar”." : "No hay cotizaciones abiertas."}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {visibles.map((c) => (
            <FilaCotizacion key={c.id} c={c} puedeEditar={puedeEditar} onCambiar={() => setCambiando(c)} />
          ))}
        </ul>
      )}

      {cambiando && <EstadoCotizacionDialog cotizacion={cambiando} onCerrar={() => setCambiando(null)} onGuardado={onCambio} />}
    </div>
  );
}

function FilaCotizacion({ c, puedeEditar, onCambiar }: { c: Cotizacion; puedeEditar: boolean; onCambiar: () => void }) {
  const [verMensaje, setVerMensaje] = useState(false);
  const abierta = COTIZACION_ABIERTA.includes(c.estado);
  const Canal = c.canal === "whatsapp" ? MessageCircle : Mail;
  return (
    <li className={cn("rounded-2xl border bg-card p-3.5 shadow-xs sm:p-4", !abierta && "bg-card/60")}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl",
            c.canal === "whatsapp" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
          )}
          title={c.canal === "whatsapp" ? "Por WhatsApp" : "Por correo"}
        >
          <Canal className="size-4" aria-hidden />
          <span className="sr-only">{c.canal === "whatsapp" ? "Por WhatsApp" : "Por correo"}</span>
        </span>
        <div className="min-w-0 flex-1 basis-56">
          <p className="truncate font-semibold">{c.proveedor}</p>
          <p className="text-xs text-muted-foreground">
            {fecha(c.createdAt)}
            {c.creadoPor && ` · ${c.creadoPor}`}
            {` · ${c.items.length} ${c.items.length === 1 ? "suministro" : "suministros"}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {c.monto !== null && <span className="text-sm font-semibold tabular-nums">{DINERO(c.monto, c.moneda)}</span>}
          <InsigniaCotizacion estado={c.estado} />
        </div>
      </div>

      <ul className="mt-3 flex flex-wrap gap-1.5">
        {c.items.map((it) => (
          <li key={`${it.activo_id}:${it.suministro_indice}`} className="rounded-md bg-zinc-100 px-2 py-1 text-xs leading-4 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
            <span className="font-semibold">{it.cantidad} ×</span> {it.suministro} <span className="text-muted-foreground">· {it.impresora}</span>
          </li>
        ))}
      </ul>
      {c.notas && <p className="mt-2 text-xs text-muted-foreground">{c.notas}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground" aria-expanded={verMensaje} onClick={() => setVerMensaje((v) => !v)}>
          <ChevronDown className={cn("size-3.5 transition-transform", verMensaje && "rotate-180")} aria-hidden />
          {verMensaje ? "Ocultar mensaje" : "Ver mensaje"}
        </button>
        {puedeEditar && abierta && (
          <Button size="sm" variant="outline" className="ml-auto h-7" onClick={onCambiar}>
            Cambiar estado
          </Button>
        )}
      </div>
      {verMensaje && <pre className="mt-2 rounded-lg bg-muted/60 p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">{c.mensaje}</pre>}
    </li>
  );
}

const SIGUIENTES: EstadoCotizacion[] = ["cotizada", "comprada", "cancelada"];

function EstadoCotizacionDialog({ cotizacion, onCerrar, onGuardado }: { cotizacion: Cotizacion; onCerrar: () => void; onGuardado: () => void }) {
  const opciones = SIGUIENTES.filter((e) => transicionCotizacion(cotizacion.estado, e));
  const [estado, setEstado] = useState<EstadoCotizacion>(opciones[0] ?? "cotizada");
  const [monto, setMonto] = useState(cotizacion.monto !== null ? String(cotizacion.monto) : "");
  const [moneda, setMoneda] = useState<MonedaCotizacion>(cotizacion.moneda ?? "DOP");
  const [notas, setNotas] = useState(cotizacion.notas ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const conMonto = estado !== "cancelada";

  function guardar() {
    setError(null);
    const n = monto.trim() ? Number(monto.replace(/,/g, "")) : null;
    if (n !== null && (!Number.isFinite(n) || n < 0)) return setError("El monto no es válido.");
    iniciar(async () => {
      const r = await cambiarEstadoCotizacion(cotizacion.id, estado, conMonto ? n : undefined, conMonto && n !== null ? moneda : undefined, notas);
      if (r.error) return setError(r.error);
      mostrarGuardado(`Cotización ${ESTADOS_COTIZACION[estado].label.toLowerCase()}`);
      onGuardado();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 -translate-y-1/2 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cambiar estado</DialogTitle>
          <DialogDescription>
            {cotizacion.proveedor} · {fecha(cotizacion.createdAt)}
          </DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Nuevo estado" className="grid grid-cols-3 gap-2">
          {opciones.map((e) => (
            <button
              key={e}
              type="button"
              role="radio"
              aria-checked={estado === e}
              onClick={() => setEstado(e)}
              className={cn(
                "rounded-xl border-[1.5px] px-2 py-2.5 text-sm font-medium transition-colors",
                estado === e ? "border-[#04B1AF] bg-[#E6F7F7] text-[#03514F] dark:bg-[#04B1AF]/12 dark:text-[#5FD6D4]" : "hover:border-foreground/25",
              )}
            >
              {ESTADOS_COTIZACION[e].label}
            </button>
          ))}
        </div>
        {conMonto && (
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Campo etiqueta="Monto cotizado (opcional)">
              <input className={CAMPO} value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" placeholder="0.00" />
            </Campo>
            <Campo etiqueta="Moneda">
              <select className={CAMPO} value={moneda} onChange={(e) => setMoneda(e.target.value as MonedaCotizacion)}>
                <option value="DOP">RD$</option>
                <option value="USD">US$</option>
              </select>
            </Campo>
          </div>
        )}
        <Campo etiqueta="Notas">
          <textarea className="min-h-16 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm" value={notas} onChange={(e) => setNotas(e.target.value)} />
        </Campo>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className={BOTON_PRIMARIO} onClick={guardar} disabled={pendiente || opciones.length === 0}>
            {pendiente ? "Guardando…" : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
