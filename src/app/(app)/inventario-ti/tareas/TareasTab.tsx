"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { Lock, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import {
  ESTADOS_TAREA,
  NOMBRE_PROYECTO_OFFBOARDING,
  TOTAL_PASOS,
  diasParaVencer,
  estadoTarea,
  pasosHechos,
  tareaVencida,
  type Automatizaciones,
  type DatosTareas,
  type TareaOffboarding,
  type Tecnico,
} from "@/lib/inventario/offboarding";
import type { PropsPestanaCostos } from "../costos/props";
import { fecha, fechaDia, Insignia } from "../piezas";
import { asignarTarea, cargarTareas, guardarAutomatizaciones } from "./actions";
import { TareaPanel } from "./TareaPanel";

// The Tareas tab of the IT inventory (user, 2026-12-01): the offboarding
// tasks created automatically when someone is deactivated (respaldo PST of
// the mailbox, release of the Office 365 license), the switches that control
// those automations, and who works each task. Superusuarios ("Administrar")
// assign and change the automations; técnicos ("Editar") tick the steps.

const TH = "px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground";
const TD = "px-3 py-2.5 align-middle text-sm";
const NOTA_BLOQUEO = "Solo los superusuarios pueden cambiar automatizaciones y asignar tareas.";

const INTERRUPTORES: { clave: keyof Omit<Automatizaciones, "rutaRespaldo">; titulo: string; nota: string }[] = [
  { clave: "crearTareaPst", titulo: "Crear respaldo PST del buzón", nota: "Crea la tarea «Respaldo PST» con sus 5 pasos, vence en 3 días." },
  { clave: "alertaDiariaRetiro", titulo: "Alertar retiro de equipos (diario)", nota: "Correo de las 8:00 a. m. a TI hasta que se retiren todos sus equipos." },
  { clave: "liberarLicenciaAlCompletar", titulo: "Liberar licencia de Office al completar el PST", nota: "El paso 5 libera su licencia de Microsoft 365 y deja de contar en el presupuesto." },
];

export function TareasTab({ permisos, activos }: PropsPestanaCostos) {
  const [datos, setDatos] = useState<DatosTareas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abiertaId, setAbiertaId] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    try {
      const d = await cargarTareas();
      if (!d) return setError("No tienes permiso para ver las tareas.");
      setDatos(d);
      setError(null);
    } catch {
      setError("No se pudieron cargar las tareas.");
    }
  }, []);

  useEffect(() => {
    // Each tab loads its own data when it's opened (see costos/props.ts).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void recargar();
  }, [recargar]);

  const ordenadas = useMemo(() => {
    if (!datos) return [];
    // Open work first, the most urgent on top; finished tasks at the bottom.
    return [...datos.tareas].sort((a, b) => {
      const fa = estadoTarea(a.pasos) === "completada" ? 1 : 0;
      const fb = estadoTarea(b.pasos) === "completada" ? 1 : 0;
      return fa - fb || a.vence.localeCompare(b.vence) || b.creadaAt.localeCompare(a.creadaAt);
    });
  }, [datos]);

  if (error && !datos) {
    return (
      <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
        {error}
      </p>
    );
  }
  if (!datos) return <p className="p-6 text-center text-sm text-muted-foreground">Cargando tareas…</p>;

  const cuenta = { pendiente: 0, en_progreso: 0, completada: 0, sinAsignar: 0 };
  for (const t of datos.tareas) {
    const e = estadoTarea(t.pasos);
    cuenta[e] += 1;
    if (e !== "completada" && !t.asignadoId) cuenta.sinAsignar += 1;
  }
  const abierta = abiertaId ? (datos.tareas.find((t) => t.id === abiertaId) ?? null) : null;

  return (
    <div className="space-y-4">
      <PanelAutomatizaciones automatizaciones={datos.automatizaciones} puedeCambiar={permisos.administrar} onCambio={recargar} />

      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Kpi id="pendientes" titulo="Pendientes" valor={cuenta.pendiente} nota="sin pasos marcados" />
        <Kpi id="en-progreso" titulo="En progreso" valor={cuenta.en_progreso} nota="con pasos marcados" />
        <Kpi id="completadas" titulo="Completadas" valor={cuenta.completada} nota="los 5 pasos" />
        <Kpi id="sin-asignar" titulo="Sin asignar" valor={cuenta.sinAsignar} nota="esperan un técnico" alerta={cuenta.sinAsignar > 0} />
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
        <table className="w-full min-w-[960px] border-collapse">
          <thead className="border-b bg-muted/40">
            <tr>
              <th className={TH}>Tarea</th>
              <th className={TH}>Proyecto</th>
              <th className={TH}>Creada</th>
              <th className={TH}>Vence</th>
              <th className={TH}>Asignada a</th>
              <th className={TH}>Progreso</th>
              <th className={TH}>Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {ordenadas.length === 0 && (
              <tr>
                <td colSpan={7} className="p-10 text-center text-sm text-muted-foreground">
                  No hay tareas. Se crean solas al inactivar a una persona en la Agenda.
                </td>
              </tr>
            )}
            {ordenadas.map((t) => (
              <FilaTarea
                key={t.id}
                tarea={t}
                hoy={datos.hoy}
                tecnicos={datos.tecnicos}
                puedeAsignar={permisos.administrar}
                onAbrir={() => setAbiertaId(t.id)}
                onError={setError}
                onCambio={recargar}
              />
            ))}
          </tbody>
        </table>
      </div>

      {abierta && (
        <TareaPanel
          key={abierta.id}
          tarea={abierta}
          hoy={datos.hoy}
          equiposPorRetirar={activos.filter((a) => a.contactoId === abierta.contactoId).length}
          liberaLicencia={datos.automatizaciones.liberarLicenciaAlCompletar}
          permisos={permisos}
          onCerrar={() => setAbiertaId(null)}
          onCambio={recargar}
        />
      )}
    </div>
  );
}

function FilaTarea({
  tarea: t,
  hoy,
  tecnicos,
  puedeAsignar,
  onAbrir,
  onError,
  onCambio,
}: {
  tarea: TareaOffboarding;
  hoy: string;
  tecnicos: Tecnico[];
  puedeAsignar: boolean;
  onAbrir: () => void;
  onError: (e: string | null) => void;
  onCambio: () => Promise<void>;
}) {
  const [pendiente, iniciar] = useTransition();
  const estado = estadoTarea(t.pasos);
  const hechos = pasosHechos(t.pasos);
  const vencida = tareaVencida(t.vence, hoy, t.pasos);
  const dias = diasParaVencer(t.vence, hoy);
  // Someone who lost "Editar" can still be shown as the current assignee.
  const opciones = t.asignadoId && !tecnicos.some((x) => x.id === t.asignadoId) ? [...tecnicos, { id: t.asignadoId, nombre: t.asignado ?? "Usuario" }] : tecnicos;

  function asignar(valor: string) {
    onError(null);
    iniciar(async () => {
      const r = await asignarTarea(t.id, valor || null);
      if (r.error) return onError(r.error);
      mostrarGuardado(valor ? "Tarea asignada" : "Tarea sin asignar");
      await onCambio();
    });
  }

  return (
    <tr
      data-testid={`tarea-${t.id}`}
      tabIndex={0}
      onClick={onAbrir}
      onKeyDown={(e) => e.target === e.currentTarget && e.key === "Enter" && onAbrir()}
      className="cursor-pointer hover:bg-muted/40"
    >
      <td className={TD}>
        <span className="block font-medium">{t.titulo}</span>
        <span className="block text-xs text-muted-foreground">TSK · automática</span>
      </td>
      <td className={cn(TD, "whitespace-nowrap")}>{NOMBRE_PROYECTO_OFFBOARDING}</td>
      <td className={cn(TD, "whitespace-nowrap")}>{fecha(t.creadaAt)}</td>
      <td className={TD}>
        <span className={cn("block whitespace-nowrap", vencida && "font-medium text-red-600")} data-vencida={vencida || undefined}>
          {fechaDia(t.vence)}
        </span>
        {estado !== "completada" && (
          <span className={cn("block text-xs whitespace-nowrap", vencida ? "font-medium text-red-600" : "text-muted-foreground")}>
            {dias < 0 ? `venció hace ${-dias} ${dias === -1 ? "día" : "días"}` : dias === 0 ? "vence hoy" : `en ${dias} ${dias === 1 ? "día" : "días"}`}
          </span>
        )}
      </td>
      <td className={TD} onClick={(e) => puedeAsignar && e.stopPropagation()}>
        {puedeAsignar ? (
          <select
            aria-label={`Asignar ${t.titulo}`}
            value={t.asignadoId ?? ""}
            disabled={pendiente}
            onChange={(e) => asignar(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            className={cn("h-8 max-w-48 rounded-lg border border-input bg-background px-2 text-sm", !t.asignadoId && "border-amber-300 text-amber-800 dark:text-amber-300")}
          >
            <option value="">Sin asignar</option>
            {opciones.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nombre}
              </option>
            ))}
          </select>
        ) : t.asignado ? (
          <span className="whitespace-nowrap">{t.asignado}</span>
        ) : (
          <Insignia tono="warn">Sin asignar</Insignia>
        )}
      </td>
      <td className={TD}>
        <span className="flex items-center gap-2 text-xs whitespace-nowrap">
          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className={cn("block h-full rounded-full", estado === "completada" ? "bg-emerald-500" : "bg-[#04B1AF]")} style={{ width: `${(hechos / TOTAL_PASOS) * 100}%` }} />
          </span>
          <span className="tabular-nums" data-testid={`progreso-${t.id}`}>
            {hechos}/{TOTAL_PASOS}
          </span>
        </span>
      </td>
      <td className={TD}>
        <Insignia tono={ESTADOS_TAREA[estado].tono}>{ESTADOS_TAREA[estado].label}</Insignia>
      </td>
    </tr>
  );
}

function PanelAutomatizaciones({
  automatizaciones,
  puedeCambiar,
  onCambio,
}: {
  automatizaciones: Automatizaciones;
  puedeCambiar: boolean;
  onCambio: () => Promise<void>;
}) {
  const [valores, setValores] = useState(automatizaciones);
  const [ruta, setRuta] = useState(automatizaciones.rutaRespaldo);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function guardar(nuevos: Automatizaciones, aviso: string) {
    setError(null);
    const antes = valores;
    // Optimistic: the switch moves at once and goes back if the save fails.
    setValores(nuevos);
    iniciar(async () => {
      const r = await guardarAutomatizaciones(nuevos);
      if (r.error) {
        setValores(antes);
        return setError(r.error);
      }
      mostrarGuardado(aviso);
      await onCambio();
    });
  }

  const rutaCambiada = ruta.trim() !== valores.rutaRespaldo;

  return (
    <section aria-label="Automatizaciones" className="rounded-2xl border bg-card p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]">
          <Workflow className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Automatizaciones · proyecto {NOMBRE_PROYECTO_OFFBOARDING}</h2>
          <p className="text-xs text-muted-foreground">Se ejecutan al inactivar un usuario en el módulo Usuarios. Las tareas también aparecen en Proyectos.</p>
        </div>
      </div>

      <ul className="mt-3 grid gap-2 lg:grid-cols-3">
        {INTERRUPTORES.map((i) => (
          <li key={i.clave} className="flex items-start gap-3 rounded-xl border px-3 py-2.5">
            <Interruptor
              etiqueta={i.titulo}
              activo={valores[i.clave]}
              deshabilitado={!puedeCambiar || pendiente}
              onCambiar={(v) => guardar({ ...valores, [i.clave]: v }, v ? "Automatización activada" : "Automatización desactivada")}
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{i.titulo}</span>
              <span className="block text-xs text-muted-foreground">{i.nota}</span>
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-64 flex-1 sm:max-w-md">
          <span className="mb-1 block text-xs text-muted-foreground">Ruta de respaldo (se le agrega el año)</span>
          <input
            value={ruta}
            onChange={(e) => setRuta(e.target.value)}
            disabled={!puedeCambiar || pendiente}
            aria-label="Ruta de respaldo"
            className="h-9 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-sm disabled:opacity-60"
          />
        </label>
        {puedeCambiar && rutaCambiada && (
          <Button size="sm" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" disabled={pendiente} onClick={() => guardar({ ...valores, rutaRespaldo: ruta.trim() }, "Ruta guardada")}>
            Guardar ruta
          </Button>
        )}
      </div>

      {!puedeCambiar && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3.5" aria-hidden />
          {NOTA_BLOQUEO}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}

function Interruptor({ etiqueta, activo, deshabilitado, onCambiar }: { etiqueta: string; activo: boolean; deshabilitado: boolean; onCambiar: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      aria-label={etiqueta}
      disabled={deshabilitado}
      onClick={() => onCambiar(!activo)}
      className={cn(
        "relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        activo ? "bg-[#04B1AF]" : "bg-zinc-300 dark:bg-zinc-600",
      )}
    >
      <span className={cn("inline-block size-4 rounded-full bg-white shadow transition-transform", activo ? "translate-x-4.5" : "translate-x-0.5")} />
    </button>
  );
}

function Kpi({ id, titulo, valor, nota, alerta }: { id: string; titulo: string; valor: number; nota: string; alerta?: boolean }) {
  return (
    <div className={cn("rounded-xl border bg-card px-3.5 py-3 shadow-sm", alerta && "border-amber-300 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30")}>
      <span className="block text-xs text-muted-foreground">{titulo}</span>
      <span data-testid={`kpi-${id}`} className={cn("block text-2xl font-semibold tabular-nums", alerta && "text-amber-700 dark:text-amber-300")}>
        {valor}
      </span>
      <span className="block truncate text-xs text-muted-foreground">{nota}</span>
    </div>
  );
}
