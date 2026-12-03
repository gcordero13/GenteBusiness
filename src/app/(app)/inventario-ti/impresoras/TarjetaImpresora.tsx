"use client";

import { AlertTriangle, FileText, Globe, MapPin, Printer, Send, Truck, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { claveSuministro, conexionImpresora, estadoSuministro, formatoPaginas, haceTexto, type Impresora } from "@/lib/inventario/impresoras";
import { BarraSuministro, FOCO, PildoraConexion, TEAL_TEXTO } from "./piezas";

// One printer as a card: who / where, address, pages, a bar per supply and
// the alerts the printer itself reports.
export function TarjetaImpresora({
  impresora: i,
  ahora,
  abiertas,
  puedeCotizar,
  onAbrir,
  onCotizar,
}: {
  impresora: Impresora;
  ahora: number | null;
  /** Supplies (activo:indice) in an open quote. */
  abiertas: Set<string>;
  puedeCotizar: boolean;
  onAbrir: () => void;
  onCotizar: (claves: string[]) => void;
}) {
  const conexion = conexionImpresora(i, ahora ?? 0);
  const sinRespuesta = conexion === "sin_respuesta";
  const porCotizar = i.suministros.filter((s) => estadoSuministro(s.porcentaje, i.umbral) === "bajo" && !abiertas.has(claveSuministro(i.activoId, s.indice)));
  const hayBajo = i.suministros.some((s) => estadoSuministro(s.porcentaje, i.umbral) === "bajo");
  const paginas = formatoPaginas(i.contadorPaginas);
  const modelo = i.modelo ?? i.modeloReportado;
  const estado = i.activa ? (
    <PildoraConexion impresora={i} ahora={ahora} />
  ) : (
    <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-zinc-100 px-2.5 text-xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">No monitoreada</span>
  );

  return (
    <article
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border bg-card shadow-xs transition-shadow hover:shadow-md",
        sinRespuesta ? "border-red-200 dark:border-red-900/60" : hayBajo ? "border-amber-200 dark:border-amber-900/60" : "",
        !i.activa && "opacity-70",
      )}
      aria-label={i.nombre}
    >
      <div className="flex items-start gap-3 p-4 pb-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#E6F7F7] text-[#036E6C] dark:bg-[#04B1AF]/15 dark:text-[#5FD6D4]" aria-hidden>
          <Printer className="size-5" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onAbrir} className={cn("block max-w-full truncate text-left text-[15px] font-semibold hover:underline", FOCO)}>
            {i.nombre}
          </button>
          <p className="truncate text-xs text-muted-foreground">{[modelo !== i.nombre ? modelo : null, i.etiqueta].filter(Boolean).join(" · ") || "—"}</p>
          {/* Phones: the state goes under the name so the name isn't cut. */}
          <div className="mt-1.5 sm:hidden">{estado}</div>
        </div>
        <div className="hidden sm:block">{estado}</div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 px-4 text-xs text-muted-foreground">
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
        <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-foreground/80">
          <Globe className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          {i.ip}
        </span>
        {paginas && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <FileText className="size-3.5 shrink-0" aria-hidden />
            {paginas} págs.
          </span>
        )}
      </div>

      {sinRespuesta && i.activa && (
        <p className="mx-4 mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/40 dark:text-red-300">
          {i.ultimaRespuestaAt ? `Sin lectura correcta desde ${haceTexto(i.ultimaRespuestaAt, ahora ?? 0)}` : "Todavía no ha respondido al agente"}
          {i.error ? ` · ${i.error}` : ""}
        </p>
      )}

      <div className="flex flex-1 flex-col gap-3 px-4 pt-3.5 pb-4">
        {i.suministros.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
            {i.ultimaRespuestaAt ? "La impresora no informa sus suministros." : "Los niveles aparecen tras la primera lectura del agente."}
          </p>
        ) : (
          i.suministros.map((s) => (
            <BarraSuministro key={s.indice} suministro={s} umbral={i.umbral} enCotizacion={abiertas.has(claveSuministro(i.activoId, s.indice))} apagada={sinRespuesta} />
          ))
        )}
        {i.alertas.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {i.alertas.map((a) => (
              <span key={a} className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                <AlertTriangle className="size-3" aria-hidden />
                {a}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex min-h-12 items-center gap-2 border-t px-4 py-2">
        <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground">
          <Truck className="size-3.5 shrink-0" aria-hidden />
          <span className={cn("truncate", i.proveedor ? "text-foreground/80" : "italic")}>{i.proveedor ?? "Sin proveedor"}</span>
        </span>
        {puedeCotizar && porCotizar.length > 0 ? (
          <Button size="sm" variant="outline" className={cn("h-7 gap-1.5 border-[#04B1AF]/50", TEAL_TEXTO)} onClick={() => onCotizar(porCotizar.map((s) => claveSuministro(i.activoId, s.indice)))}>
            <Send className="size-3.5" aria-hidden />
            Enviar a cotizar
          </Button>
        ) : (
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onAbrir}>
            Detalles
          </Button>
        )}
      </div>
    </article>
  );
}
