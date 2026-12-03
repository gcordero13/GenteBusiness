"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, ExternalLink, EyeOff, Pencil, Printer, RotateCcw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import {
  ETIQUETA_ESTADO_IMPRESORA,
  claveSuministro,
  estadoSuministro,
  formatoPaginas,
  haceTexto,
  type CambioToner,
  type Cotizacion,
  type EstadoImpresora,
  type Impresora,
  type TonerStock,
} from "@/lib/inventario/impresoras";
import { suministroConStock } from "@/lib/inventario/impresorasStock";
import type { ModeloConocido } from "@/lib/inventario/tonerModelo";
import { Panel, fecha } from "../piezas";
import { quitarMonitoreo } from "./actions";
import { BOTON_PRIMARIO, BarraSuministro, InsigniaCotizacion, PildoraConexion, TEAL_TEXTO } from "./piezas";
import { textoSinMonitoreo, useReactivar } from "./NoMonitoreadas";
import { HistorialCambios, SuministroAlmacen } from "./TonerAlmacen";

// A printer's side panel: every field, the supplies in detail with their
// warehouse toner, the cartridge changes, its open quotes and the actions
// (edit, send to quote, stop monitoring).
export function ImpresoraPanel({
  impresora: i,
  cotizaciones,
  stock = [],
  modelos = [],
  cambios = [],
  abiertas,
  ahora,
  puedeEditar,
  onCerrar,
  onEditar,
  onCotizar,
  onCambio,
}: {
  impresora: Impresora;
  cotizaciones: Cotizacion[];
  /** Warehouse consumables the supplies can be linked to. */
  stock?: TonerStock[];
  /** The models of the monitored printers (to register a consumable for this one). */
  modelos?: ModeloConocido[];
  /** Cartridge changes (all printers; the panel shows this one's). */
  cambios?: CambioToner[];
  abiertas: Set<string>;
  ahora: number | null;
  puedeEditar: boolean;
  onCerrar: () => void;
  onEditar: () => void;
  onCotizar: (claves: string[]) => void;
  onCambio: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  // An unmonitored printer's last levels are stale: nothing to quote from here.
  const bajos = i.activa ? i.suministros.filter((s) => estadoSuministro(s.porcentaje, i.umbral) === "bajo" && !abiertas.has(claveSuministro(i.activoId, s.indice))) : [];
  const reactivacion = useReactivar(i.activoId, onCambio);
  const ocupado = pendiente || reactivacion.pendiente;
  const susCotizaciones = cotizaciones.filter((c) => c.items.some((it) => it.activo_id === i.activoId)).slice(0, 5);
  const ms = ahora ?? 0;

  function quitar() {
    if (!window.confirm(`¿Dejar de monitorear ${i.nombre}? Sigue en el inventario y se conservan sus lecturas.`)) return;
    setError(null);
    iniciar(async () => {
      const r = await quitarMonitoreo(i.activoId);
      if (r.error) return setError(r.error);
      mostrarGuardado("Ya no se monitorea");
      onCambio();
      onCerrar();
    });
  }

  const datos: [string, React.ReactNode][] = [
    ["IP", <span key="ip" className="font-mono">{i.ip}</span>],
    ["Zona", i.ubicacion ?? "—"],
    ["Responsable", i.persona ?? "—"],
    ["Proveedor", i.proveedor ?? "—"],
    ["Alerta en", `${i.umbral} %`],
    ["Páginas", formatoPaginas(i.contadorPaginas) ?? "—"],
    ["Estado", i.estado ? (ETIQUETA_ESTADO_IMPRESORA[i.estado as EstadoImpresora] ?? i.estado) : "—"],
    ["Comunidad SNMP", <span key="c" className="font-mono">{i.comunidad}</span>],
    ["Modelo informado", i.modeloReportado ?? "—"],
    ["Serie informada", i.serieReportada ?? "—"],
    ["Última lectura", i.ultimaLecturaAt ? `${fecha(i.ultimaLecturaAt)} · ${haceTexto(i.ultimaLecturaAt, ms)}` : "Todavía no"],
    ["Última respuesta", i.ultimaRespuestaAt ? `${fecha(i.ultimaRespuestaAt)} · ${haceTexto(i.ultimaRespuestaAt, ms)}` : "Todavía no"],
  ];

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta={i.nombre}>
      <div className="flex items-start gap-3 border-b bg-popover py-4 pr-12 pl-5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#E6F7F7] text-[#036E6C] dark:bg-[#04B1AF]/15 dark:text-[#5FD6D4]" aria-hidden>
          <Printer className="size-5" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="truncate text-lg leading-tight font-semibold">{i.nombre}</h2>
          <p className="truncate text-xs text-muted-foreground">{[i.modelo ?? i.modeloReportado, i.fabricante, i.etiqueta].filter(Boolean).join(" · ")}</p>
          {i.activa ? (
            <PildoraConexion impresora={i} ahora={ahora} />
          ) : (
            <span className="inline-flex h-6 items-center rounded-full bg-zinc-100 px-2.5 text-xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">No monitoreada</span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-5 px-5 py-4">
        {!i.activa && (
          <div className="flex gap-2.5 rounded-lg border border-dashed bg-muted/40 px-3 py-2.5 text-sm">
            <EyeOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{textoSinMonitoreo(i)}</span>
              <span className="block text-xs text-muted-foreground">
                El agente no la lee y no cuenta en las alertas. Los niveles son los de la última lectura.
                {puedeEditar && " Al volver a monitorearla el agente la lee enseguida."}
              </span>
            </span>
          </div>
        )}
        {i.error && i.activa && (
          <p className="flex gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-300">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {i.error}
          </p>
        )}

        <section className="space-y-3">
          <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Suministros</h3>
          {i.suministros.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin datos todavía.</p>
          ) : (
            i.suministros.map((s) => (
              <div key={s.indice}>
                <BarraSuministro suministro={s} umbral={i.umbral} grande enCotizacion={abiertas.has(claveSuministro(i.activoId, s.indice))} />
                {s.nivel !== null && s.capacidad !== null && s.capacidad > 0 && s.nivel >= 0 && (
                  <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                    Nivel {s.nivel} de {s.capacidad}
                  </p>
                )}
                {suministroConStock(s) && <SuministroAlmacen impresora={i} suministro={s} stock={stock} modelos={modelos} puedeEditar={puedeEditar} onCambio={onCambio} />}
              </div>
            ))
          )}
          {i.alertas.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {i.alertas.map((a) => (
                <span key={a} className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  <AlertTriangle className="size-3" aria-hidden />
                  {a}
                </span>
              ))}
            </div>
          )}
          {puedeEditar && bajos.length > 0 && (
            <Button size="sm" className="w-full gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={() => onCotizar(bajos.map((s) => claveSuministro(i.activoId, s.indice)))}>
              <Send className="size-4" aria-hidden />
              Enviar a cotizar ({bajos.length})
            </Button>
          )}
        </section>

        <HistorialCambios impresora={i} cambios={cambios} stock={stock} puedeEditar={puedeEditar} onCambio={onCambio} />

        <section>
          <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Datos</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {datos.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        {susCotizaciones.length > 0 && (
          <section>
            <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Cotizaciones</h3>
            <ul className="divide-y rounded-xl border">
              {susCotizaciones.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.proveedor}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {fecha(c.createdAt)} ·{" "}
                      {c.items
                        .filter((it) => it.activo_id === i.activoId)
                        .map((it) => it.suministro)
                        .join(", ")}
                    </span>
                  </span>
                  <InsigniaCotizacion estado={c.estado} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {(error ?? reactivacion.error) && (
          <p role="alert" className="text-sm text-red-600">
            {error ?? reactivacion.error}
          </p>
        )}
      </div>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-popover px-5 py-3">
        <a href={`/inventario-ti?activo=${i.activoId}`} className={cn("inline-flex items-center gap-1 text-sm font-medium hover:underline", TEAL_TEXTO)}>
          <ExternalLink className="size-3.5" aria-hidden />
          Ver en el inventario
        </a>
        {puedeEditar && (
          <span className="ml-auto flex gap-2">
            {i.activa ? (
              <Button size="sm" variant="ghost" className="text-red-600 hover:text-red-700" onClick={quitar} disabled={ocupado}>
                Dejar de monitorear
              </Button>
            ) : (
              <Button size="sm" className={cn("gap-1.5", BOTON_PRIMARIO)} onClick={reactivacion.reactivar} disabled={ocupado}>
                <RotateCcw className="size-3.5" aria-hidden />
                {reactivacion.pendiente ? "Activando…" : "Volver a monitorear"}
              </Button>
            )}
            <Button size="sm" variant="outline" className="gap-1.5" onClick={onEditar} disabled={ocupado}>
              <Pencil className="size-3.5" aria-hidden />
              Editar
            </Button>
          </span>
        )}
      </div>
    </Panel>
  );
}
