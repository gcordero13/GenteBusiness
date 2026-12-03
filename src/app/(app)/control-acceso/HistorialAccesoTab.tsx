"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, DoorOpen, History, RotateCcw, Search, ShieldOff, UserRound, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { normalizarNombre, resumenCambio } from "@/lib/controlAcceso/reglas";
import type { EstadoCambio, TipoCambio } from "@/lib/controlAcceso/tipos";
import { ESTADOS_CAMBIO, TIPOS_CAMBIO, type FilaHistorialAcceso } from "@/lib/controlAcceso/vista";
import { reintentarCambio } from "./actions";
import { ChipTarjeta, ChipsCambio, InsigniaCambio, useMinuto } from "./piezas";

const ZONA = "America/Santo_Domingo";
const FECHA_HORA = new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeStyle: "short", timeZone: ZONA });
const HORA = new Intl.DateTimeFormat("es-DO", { hour: "2-digit", minute: "2-digit", timeZone: ZONA });
const DIA = new Intl.DateTimeFormat("es-DO", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: ZONA });
const CLAVE_DIA = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: ZONA });

const ICONO_TIPO: Record<TipoCambio, LucideIcon> = { nueva: CreditCard, puertas: DoorOpen, retirar: ShieldOff };
const PUNTO_ESTADO: Record<EstadoCambio, string> = {
  pendiente: "bg-amber-100 text-amber-700 ring-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-900",
  aplicando: "bg-blue-100 text-blue-700 ring-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:ring-blue-900",
  aplicado: "bg-emerald-100 text-emerald-700 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900",
  error: "bg-red-100 text-red-600 ring-red-200 dark:bg-red-950 dark:text-red-300 dark:ring-red-900",
};

/** Every change: who, when, what, and how it went; failed ones can be retried. */
export function HistorialAccesoTab({
  historial,
  nombrePuerta,
  nombreFranja,
  puedeEditar,
  onAbrirPersona,
}: {
  historial: FilaHistorialAcceso[];
  nombrePuerta: (id: number) => string;
  nombreFranja: (id: number) => string;
  puedeEditar: boolean;
  onAbrirPersona: (id: number) => void;
}) {
  const router = useRouter();
  const minuto = useMinuto();
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState<EstadoCambio | "">("");
  const [error, setError] = useState<string | null>(null);
  const [reintentando, setReintentando] = useState<string | null>(null);
  const [, iniciar] = useTransition();
  const nombres = { puerta: nombrePuerta, franja: nombreFranja };

  const visibles = useMemo(() => {
    const palabras = normalizarNombre(q).split(" ").filter(Boolean);
    return historial.filter((f) => {
      if (estado && f.estado !== estado) return false;
      if (palabras.length === 0) return true;
      const t = normalizarNombre(`${f.tarjeta ?? ""} ${f.nombre} ${f.creadoPor ?? ""} ${f.motivo ?? ""}`);
      return palabras.every((w) => t.includes(w));
    });
  }, [historial, q, estado]);

  // Grouped by day (Dominican time), newest first as loaded.
  const dias = useMemo(() => {
    const out: { clave: string; filas: FilaHistorialAcceso[] }[] = [];
    for (const f of visibles) {
      const clave = CLAVE_DIA.format(new Date(f.createdAt));
      const ultimo = out[out.length - 1];
      if (ultimo?.clave === clave) ultimo.filas.push(f);
      else out.push({ clave, filas: [f] });
    }
    return out;
  }, [visibles]);

  function etiquetaDia(clave: string, iso: string): string {
    if (minuto !== null) {
      const hoy = CLAVE_DIA.format(new Date(minuto * 60_000));
      const ayer = CLAVE_DIA.format(new Date((minuto - 24 * 60) * 60_000));
      if (clave === hoy) return "Hoy";
      if (clave === ayer) return "Ayer";
    }
    const d = DIA.format(new Date(iso));
    return d.charAt(0).toUpperCase() + d.slice(1);
  }

  function reintentar(id: string) {
    setError(null);
    setReintentando(id);
    iniciar(async () => {
      const r = await reintentarCambio(id);
      setReintentando(null);
      if (r.error) return setError(r.error);
      mostrarGuardado("Reintento en cola");
      router.refresh();
    });
  }

  const control =
    "h-10 rounded-xl border border-input bg-card px-3 text-sm shadow-sm focus-visible:border-[#04B1AF] focus-visible:ring-3 focus-visible:ring-[#04B1AF]/20 focus-visible:outline-none";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-[1_1_16rem] sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar tarjeta, nombre o quién lo hizo…" aria-label="Buscar en el historial" className={`${control} w-full pl-9`} />
        </label>
        <select aria-label="Estado" value={estado} onChange={(e) => setEstado(e.target.value as EstadoCambio | "")} className={control}>
          <option value="">Todos los estados</option>
          {(Object.keys(ESTADOS_CAMBIO) as EstadoCambio[]).map((k) => (
            <option key={k} value={k}>
              {ESTADOS_CAMBIO[k].label}
            </option>
          ))}
        </select>
        <span className="ml-auto text-xs text-muted-foreground">Últimos {historial.length} cambios</span>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {visibles.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border bg-card px-4 py-12 text-center text-sm text-muted-foreground shadow-sm">
          <History className="size-5 opacity-60" aria-hidden />
          {historial.length === 0 ? "Todavía no se ha hecho ningún cambio desde el portal." : "Ningún cambio coincide con la búsqueda."}
        </div>
      ) : (
        <section aria-label="Historial de cambios" className="space-y-5">
          {dias.map((d) => (
            <div key={d.clave} className="space-y-2">
              <h3 className="px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{etiquetaDia(d.clave, d.filas[0].createdAt)}</h3>
              <ol className="relative overflow-hidden rounded-2xl border bg-card shadow-sm">
                {d.filas.map((f, i) => {
                  const Icono = ICONO_TIPO[f.tipo];
                  const texto = resumenCambio(f, nombres);
                  return (
                    <li key={f.id} className="relative flex gap-3 px-4 py-3.5 sm:gap-4">
                      {/* Timeline rail */}
                      {d.filas.length > 1 && (
                        <span className={cn("absolute left-[34px] w-px bg-border sm:left-[36px]", i === 0 ? "top-9 bottom-0" : i === d.filas.length - 1 ? "top-0 h-9" : "inset-y-0")} aria-hidden />
                      )}
                      <span className={cn("relative z-[1] mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full ring-4 ring-card sm:size-10", PUNTO_ESTADO[f.estado])} aria-hidden>
                        <Icono className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              {f.personaId !== null ? (
                                <button type="button" onClick={() => onAbrirPersona(f.personaId!)} className="text-left text-sm font-semibold hover:underline">
                                  {f.nombre || "—"}
                                </button>
                              ) : (
                                <span className="text-sm font-semibold">{f.nombre || "—"}</span>
                              )}
                              <ChipTarjeta tarjeta={f.tarjeta} className="py-0" />
                            </p>
                            <p className="text-xs text-muted-foreground">
                              <span className="font-medium text-foreground/80">{TIPOS_CAMBIO[f.tipo]}</span>
                              <span aria-hidden> · </span>
                              <time dateTime={f.createdAt} title={FECHA_HORA.format(new Date(f.createdAt))} className="tabular-nums">
                                {HORA.format(new Date(f.createdAt))}
                              </time>
                              {f.creadoPor && (
                                <>
                                  <span aria-hidden> · </span>
                                  <span className="inline-flex items-center gap-1">
                                    <UserRound className="size-3" aria-hidden />
                                    {f.creadoPor}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <InsigniaCambio estado={f.estado} />
                          </div>
                        </div>
                        {texto ? (
                          <>
                            <span className="sr-only">{texto}</span>
                            <ChipsCambio cambio={f} nombres={nombres} />
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                        {f.motivo && <p className="text-xs text-muted-foreground italic">Motivo: {f.motivo}</p>}
                        {f.error && (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                            <span className="min-w-0 flex-1">{f.error}</span>
                            {f.intentos > 1 && <span className="text-red-700/70 tabular-nums dark:text-red-300/70">{f.intentos} intentos</span>}
                            {f.estado === "error" && puedeEditar && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => reintentar(f.id)}
                                disabled={reintentando !== null}
                                className="h-7 gap-1 border-red-200 bg-background text-red-700 hover:bg-red-100 dark:border-red-900 dark:text-red-300"
                              >
                                <RotateCcw className="size-3.5" aria-hidden />
                                {reintentando === f.id ? "Reintentando…" : "Reintentar"}
                              </Button>
                            )}
                          </div>
                        )}
                        {!f.error && f.estado === "error" && puedeEditar && (
                          <Button type="button" size="sm" variant="outline" onClick={() => reintentar(f.id)} disabled={reintentando !== null} className="h-7 gap-1">
                            <RotateCcw className="size-3.5" aria-hidden />
                            {reintentando === f.id ? "Reintentando…" : "Reintentar"}
                          </Button>
                        )}
                        {f.estado === "aplicado" && f.aplicadoAt && (
                          <p className="text-[11px] text-muted-foreground tabular-nums">Aplicado el {FECHA_HORA.format(new Date(f.aplicadoAt))}</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
