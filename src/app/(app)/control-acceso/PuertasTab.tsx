"use client";

import { DoorOpen, Server } from "lucide-react";
import type { AgenteAcceso, ControladoraAcceso } from "@/lib/controlAcceso/vista";
import { Insignia } from "../inventario-ti/piezas";
import { nombreControladora } from "./piezas";

const FECHA_HORA = new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santo_Domingo" });
const cuando = (iso: string | null) => (iso ? FECHA_HORA.format(new Date(iso)) : "nunca");

const ESTADO_AGENTE = {
  conectado: { label: "Conectado", tono: "ok" },
  sin_respuesta: { label: "No responde", tono: "bad" },
  nunca: { label: "Sin conectar", tono: "grey" },
} as const;

/** The 5 managed controllers and their doors, the last answer of each, and the agent. */
export function PuertasTab({ controladoras, agente }: { controladoras: ControladoraAcceso[]; agente: AgenteAcceso }) {
  const e = ESTADO_AGENTE[agente.estado];
  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-card px-4 py-3 shadow-sm" aria-label="Agente">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5FD6D4]">
            <Server className="size-4" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold">Agente de control de acceso</p>
            <p className="text-xs text-muted-foreground">En el servidor de N3000{agente.version ? ` · versión ${agente.version}` : ""}</p>
          </div>
        </div>
        <Insignia tono={e.tono}>{e.label}</Insignia>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
          <div>
            <dt className="text-muted-foreground">Última conexión</dt>
            <dd className="font-medium tabular-nums">{cuando(agente.ultimaConexionAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Última lectura de N3000</dt>
            <dd className="font-medium tabular-nums">{cuando(agente.ultimoSnapshotAt)}</dd>
          </div>
        </dl>
      </section>

      {controladoras.length === 0 ? (
        <p className="rounded-xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">El agente todavía no ha enviado las controladoras.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {controladoras.map((c) => (
            <section key={c.id} className="space-y-3 rounded-xl border bg-card p-4 shadow-sm" aria-label={nombreControladora(c)}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold">{nombreControladora(c)}</h3>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    SN {c.sn} · {c.ip ?? "sin IP"}
                  </p>
                  {c.zona && <p className="truncate text-xs text-muted-foreground">{c.zona}</p>}
                </div>
                <Insignia tono={c.estado === "responde" ? "ok" : c.estado === "sin_respuesta" ? "bad" : "grey"}>
                  {c.estado === "responde" ? "Responde" : c.estado === "sin_respuesta" ? "No responde" : "Sin datos"}
                </Insignia>
              </div>
              <p className="text-xs text-muted-foreground">Última respuesta: {cuando(c.ultimaRespuestaAt)}</p>
              <ul className="divide-y rounded-lg border">
                {c.puertas.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <DoorOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="flex-1 truncate">
                      <span className="text-muted-foreground tabular-nums">{p.numero}.</span> {p.nombre}
                    </span>
                    {!p.habilitada && <Insignia tono="grey">Deshabilitada</Insignia>}
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {p.personas} {p.personas === 1 ? "persona" : "personas"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
