"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Check, ExternalLink } from "lucide-react";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import {
  ESTADOS_TAREA,
  NOMBRE_PROYECTO_OFFBOARDING,
  NUMEROS_PASO,
  TOTAL_PASOS,
  estadoTarea,
  motivoNoMarcar,
  pasosHechos,
  tareaVencida,
  textoPaso,
  type NumeroPaso,
  type TareaOffboarding,
} from "@/lib/inventario/offboarding";
import type { PermisosInventario } from "@/lib/inventario/tipos";
import { Avatar, fecha, fechaDia, Insignia, Panel } from "../piezas";
import { marcarPasoTarea } from "./actions";

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

// One offboarding task: who left, the five steps and the link to the same
// task in Proyectos. Steps stay locked until a technician is assigned (the
// server refuses them too).
export function TareaPanel({
  tarea: t,
  hoy,
  equiposPorRetirar,
  liberaLicencia,
  permisos,
  onCerrar,
  onCambio,
}: {
  tarea: TareaOffboarding;
  hoy: string;
  /** Assets the person still holds (the daily alert keeps going until it's 0). */
  equiposPorRetirar: number;
  /** "Liberar licencia de Office al completar el PST" is on. */
  liberaLicencia: boolean;
  permisos: PermisosInventario;
  onCerrar: () => void;
  onCambio: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const estado = estadoTarea(t.pasos);
  const hechos = pasosHechos(t.pasos);
  const vencida = tareaVencida(t.vence, hoy, t.pasos);
  const bloqueo = motivoNoMarcar({ puedeEditar: permisos.editar, asignado: t.asignadoId });

  function marcar(paso: NumeroPaso, hecho: boolean) {
    setError(null);
    iniciar(async () => {
      const r = await marcarPasoTarea(t.id, paso, hecho);
      if (r.error) return setError(r.error);
      mostrarGuardado(paso === 5 && liberaLicencia ? (hecho ? "Licencia liberada" : "Licencia restaurada") : "Paso guardado");
      await onCambio();
    });
  }

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta="Detalle de la tarea">
      <div className="border-b px-5 py-4 pr-12">
        <DialogTitle className="text-base font-semibold">{t.titulo}</DialogTitle>
        <DialogDescription className="text-xs">TSK · automática · {NOMBRE_PROYECTO_OFFBOARDING}</DialogDescription>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Insignia tono={ESTADOS_TAREA[estado].tono}>{ESTADOS_TAREA[estado].label}</Insignia>
          <span className="text-xs text-muted-foreground tabular-nums">
            {hechos}/{TOTAL_PASOS} pasos
          </span>
          {t.asignado ? <span className="text-xs text-muted-foreground">· Asignada a {t.asignado}</span> : <Insignia tono="warn">Sin asignar</Insignia>}
        </div>
      </div>

      <div className="space-y-5 px-5 py-4">
        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold">Persona</h3>
          <div className="flex items-center gap-3">
            <Avatar nombre={t.persona.nombre} />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{t.persona.nombre}</p>
              <p className="truncate text-xs text-muted-foreground">{t.persona.email ?? "Sin correo"}</p>
            </div>
            {t.persona.activo && <Insignia tono="info">Reactivada</Insignia>}
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-xl border p-3">
            <Dato etiqueta="Departamento">{t.persona.departamento ?? "—"}</Dato>
            <Dato etiqueta="Puesto">{t.persona.puesto ?? "—"}</Dato>
            <Dato etiqueta="Inactivo desde">{fecha(t.persona.inactivoDesde)}</Dato>
            <Dato etiqueta="Equipos por retirar">
              <span className={cn(equiposPorRetirar > 0 && "font-medium text-red-600")}>{equiposPorRetirar}</span>
            </Dato>
            <Dato etiqueta="Creada">{fecha(t.creadaAt)}</Dato>
            <Dato etiqueta="Vence">
              <span className={cn(vencida && "font-medium text-red-600")}>{fechaDia(t.vence)}</span>
            </Dato>
          </dl>
        </section>

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold">Pasos</h3>
          {bloqueo && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
              {bloqueo}
            </p>
          )}
          <ol className="divide-y rounded-xl border">
            {NUMEROS_PASO.map((n) => {
              const hecho = t.pasos[n];
              const texto = textoPaso(n, t.rutaRespaldo);
              return (
                <li key={n} className="flex items-start gap-3 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label={`Paso ${n}: ${texto}`}
                    checked={Boolean(hecho)}
                    disabled={Boolean(bloqueo) || pendiente}
                    onChange={(e) => marcar(n, e.target.checked)}
                    className="mt-0.5 size-4 shrink-0 accent-[#036E6C] disabled:cursor-not-allowed"
                  />
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm break-words", hecho && "text-muted-foreground line-through")}>
                      {n}. {texto}
                    </p>
                    {n === 5 && <p className="text-xs text-muted-foreground">Al marcarlo, la licencia deja de contar en el presupuesto.</p>}
                    {hecho && (
                      <p className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300">
                        <Check className="size-3" aria-hidden />
                        {[hecho.por ? t.nombres[hecho.por] : null, fecha(hecho.hechoAt)].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </section>

        {t.proyectoId && (
          <Link
            href={`/planificacion/proyectos/${t.proyectoId}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#036E6C] hover:underline dark:text-[#5fd6c6]"
          >
            <ExternalLink className="size-4" aria-hidden />
            Ver en Proyectos
          </Link>
        )}
      </div>
    </Panel>
  );
}
