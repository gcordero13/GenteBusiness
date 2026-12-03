"use client";

import { DoorClosed, DoorOpen, RefreshCw, Server, Users, Wifi } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgenteAcceso, ControladoraAcceso } from "@/lib/controlAcceso/vista";
import { Insignia } from "../inventario-ti/piezas";
import { TEAL_TEXTO, haceCuanto, nombreControladora, useMinuto } from "./piezas";

const FECHA_HORA = new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santo_Domingo" });
const cuando = (iso: string | null) => (iso ? FECHA_HORA.format(new Date(iso)) : "nunca");

const ESTADO_AGENTE = {
  conectado: { label: "Conectado", tono: "ok" },
  sin_respuesta: { label: "No responde", tono: "bad" },
  nunca: { label: "Sin conectar", tono: "grey" },
} as const;

const ESTADO_CONTROLADORA = {
  responde: { label: "Responde", punto: "bg-emerald-500", texto: "text-emerald-700 dark:text-emerald-300" },
  sin_respuesta: { label: "No responde", punto: "bg-red-500", texto: "text-red-700 dark:text-red-300" },
  otro: { label: "Sin datos", punto: "bg-zinc-400", texto: "text-muted-foreground" },
};

/** The 5 managed controllers and their doors, the last answer of each, and the agent. */
export function PuertasTab({ controladoras, agente }: { controladoras: ControladoraAcceso[]; agente: AgenteAcceso }) {
  const e = ESTADO_AGENTE[agente.estado];
  const minuto = useMinuto();
  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-2xl border bg-card px-4 py-3.5 shadow-sm" aria-label="Agente">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#0B2545]/10 text-[#0B2545] dark:bg-white/10 dark:text-white">
            <Server className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              Agente de control de acceso
              <Insignia tono={e.tono}>{e.label}</Insignia>
            </p>
            <p className="text-xs text-muted-foreground">En el servidor de N3000{agente.version ? ` · versión ${agente.version}` : ""}</p>
          </div>
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-xs sm:ml-auto">
          <div className="flex items-center gap-2">
            <Wifi className="size-4 text-muted-foreground" aria-hidden />
            <div>
              <dt className="text-muted-foreground">Última conexión</dt>
              <dd className="font-medium tabular-nums">{cuando(agente.ultimaConexionAt)}</dd>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <RefreshCw className="size-4 text-muted-foreground" aria-hidden />
            <div>
              <dt className="text-muted-foreground">Última lectura de N3000</dt>
              <dd className="font-medium tabular-nums">{cuando(agente.ultimoSnapshotAt)}</dd>
            </div>
          </div>
        </dl>
      </section>

      {controladoras.length === 0 ? (
        <p className="rounded-2xl border border-dashed bg-card px-4 py-12 text-center text-sm text-muted-foreground">El agente todavía no ha enviado las controladoras.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {controladoras.map((c) => {
            const est = c.estado === "responde" ? ESTADO_CONTROLADORA.responde : c.estado === "sin_respuesta" ? ESTADO_CONTROLADORA.sin_respuesta : ESTADO_CONTROLADORA.otro;
            const hace = haceCuanto(c.ultimaRespuestaAt, minuto);
            return (
              <section key={c.id} className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm" aria-label={nombreControladora(c)}>
                <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold">{nombreControladora(c)}</h3>
                    {c.zona && <p className="truncate text-xs text-muted-foreground">{c.zona}</p>}
                    <p className="mt-0.5 font-mono text-[11px] text-muted-foreground/80 tabular-nums">
                      SN {c.sn} · {c.ip ?? "sin IP"}
                    </p>
                  </div>
                  <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium", est.texto)}>
                    <span className="relative flex size-2" aria-hidden>
                      {c.estado === "responde" && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-50" />}
                      <span className={cn("relative inline-flex size-2 rounded-full", est.punto)} />
                    </span>
                    {est.label}
                  </span>
                </div>
                <ul className="grid flex-1 grid-cols-2 gap-2 px-4">
                  {c.puertas.map((p) => {
                    const Icono = p.habilitada ? DoorOpen : DoorClosed;
                    return (
                      <li
                        key={p.id}
                        className={cn("flex min-w-0 flex-col gap-2 rounded-xl border p-3", p.habilitada ? "bg-[#04B1AF]/[0.05]" : "border-dashed bg-muted/40 text-muted-foreground")}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className={cn("flex size-8 items-center justify-center rounded-lg", p.habilitada ? "bg-[#04B1AF]/15 " + TEAL_TEXTO : "bg-muted")} aria-hidden>
                            <Icono className="size-4" />
                          </span>
                          <span className="text-[11px] text-muted-foreground tabular-nums">Puerta {p.numero}</span>
                        </span>
                        <span className={cn("block truncate text-sm font-medium", !p.habilitada && "opacity-70")} title={p.nombre}>
                          {p.nombre}
                        </span>
                        {p.habilitada ? (
                          <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                            <Users className="size-3.5" aria-hidden />
                            {p.personas} {p.personas === 1 ? "persona" : "personas"}
                          </span>
                        ) : (
                          <span className="text-xs font-medium">Deshabilitada</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-3 border-t bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground" title={cuando(c.ultimaRespuestaAt)}>
                  Última respuesta: {hace ?? cuando(c.ultimaRespuestaAt)}
                </p>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
