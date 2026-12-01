"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { MapPin, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { aPesos, textoCosto } from "@/lib/inventario/costos";
import { sinAcentos } from "@/lib/inventario/lista";
import { formatoRD } from "@/lib/inventario/valor";
import type { Activo, Contacto, Empresa, PermisosInventario } from "@/lib/inventario/tipos";
import { Avatar, fecha, IconoActivo, Insignia, Panel } from "../piezas";
import { asignarLinea, cambiarEstadoLinea, cambiarPlan, historialLinea, instalarLinea, type DestinoLinea } from "./actions";
import { ESTADOS_LINEA, esEquipoMovil, textoDatos, type EstadoLinea, type EventoLinea, type Linea, type PlanLinea } from "./modelo";

// The side panel of one line: its data, the moves TI makes on it (assign,
// install in a device, change plan, state) and its history.

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";
// Devices a SIM can't go into any more (the server refuses them too).
const NO_INSTALABLES = new Set(["archivado", "vendido", "robado"]);

function Seccion({ titulo, children, accion }: { titulo: string; children: React.ReactNode; accion?: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold">{titulo}</h3>
        {accion}
      </div>
      {children}
    </section>
  );
}

function Opcion({ activa, onClick, children }: { activa: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      onClick={onClick}
      className={cn("rounded-full border px-3 py-1 text-[13px]", activa ? "border-[#04B1AF] bg-[#04B1AF]/12 font-medium text-[#036E6C] dark:text-[#5fd6c6]" : "hover:bg-muted")}
    >
      {children}
    </button>
  );
}

const textoEquipo = (a: Pick<Activo, "nombre" | "etiqueta" | "imei">) => [a.nombre, a.etiqueta, a.imei && `IMEI ${a.imei}`].filter(Boolean).join(" · ");

export function LineaDrawer({
  linea,
  planes,
  tasaUsd,
  contactos,
  activos,
  empresas,
  permisos,
  onCerrar,
  onEditar,
  onCambio,
}: {
  linea: Linea;
  planes: PlanLinea[];
  tasaUsd: number;
  contactos: Contacto[];
  activos: Activo[];
  empresas: Empresa[];
  permisos: PermisosInventario;
  onCerrar: () => void;
  onEditar: () => void;
  /** Reloads the tab after a change. */
  onCambio: () => Promise<void> | void;
}) {
  const [historial, setHistorial] = useState<EventoLinea[] | null>(null);
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState<"asignar" | "instalar" | "plan" | null>(null);
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);

  // Assign form
  const [destino, setDestino] = useState<DestinoLinea["tipo"]>(linea.puesto ? "puesto" : "persona");
  const [busqueda, setBusqueda] = useState("");
  const [contactoId, setContactoId] = useState<string | null>(null);
  const [puesto, setPuesto] = useState(linea.puesto ?? "");
  // Install form
  const [activoId, setActivoId] = useState(linea.activo?.id ?? "");
  // Plan form
  const [planId, setPlanId] = useState(linea.planId ?? "");

  useEffect(() => {
    let vigente = true;
    historialLinea(linea.id).then((h) => vigente && setHistorial(h));
    return () => {
      vigente = false;
    };
  }, [linea.id, linea.actualizadaAt]);

  // Only active people can receive a line; the list shows the best matches.
  const candidatos = useMemo(() => {
    const q = sinAcentos(busqueda.trim());
    if (!q) return [];
    return contactos.filter((c) => c.activo && sinAcentos(`${c.nombre} ${c.departamento ?? ""} ${c.puesto ?? ""}`).includes(q)).slice(0, 8);
  }, [contactos, busqueda]);
  const elegido = contactoId ? contactos.find((c) => c.id === contactoId) : undefined;

  const equipos = useMemo(() => {
    const posibles = activos.filter((a) => !NO_INSTALABLES.has(a.estado) || a.id === linea.activo?.id);
    const orden = (xs: Activo[]) => [...xs].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    return { moviles: orden(posibles.filter(esEquipoMovil)), otros: orden(posibles.filter((a) => !esEquipoMovil(a))) };
  }, [activos, linea.activo?.id]);

  // A SIM belongs to its operator: only that operator's plans are offered.
  const planesOperador = planes.filter((p) => p.operador === linea.operador && (p.activo || p.id === linea.planId));
  const empresa = linea.empresaId ? empresas.find((e) => e.id === linea.empresaId)?.nombre : null;

  function ejecutar(accion: () => Promise<{ error?: string }>, mensaje: string, despues?: () => void) {
    setError(null);
    iniciar(async () => {
      const r = await accion();
      if (r.error) {
        setError(r.error);
        return;
      }
      mostrarGuardado(mensaje);
      despues?.();
      await onCambio();
    });
  }

  function guardarAsignacion() {
    const d: DestinoLinea | null =
      destino === "persona" ? (contactoId ? { tipo: "persona", contactoId } : null) : destino === "puesto" ? { tipo: "puesto", puesto } : { tipo: "ninguno" };
    if (!d) {
      setError("Elige la persona.");
      return;
    }
    ejecutar(() => asignarLinea(linea.id, d), d.tipo === "ninguno" ? "Línea liberada" : "Línea asignada", () => setEditando(null));
  }

  function elegirEstado(e: EstadoLinea) {
    if (e === linea.estado) return;
    if (e === "cancelada" && !confirmarCancelar) {
      setConfirmarCancelar(true);
      return;
    }
    setConfirmarCancelar(false);
    ejecutar(() => cambiarEstadoLinea(linea.id, e), "Estado actualizado");
  }

  const costo = linea.plan ? textoCosto(linea.plan.precio, linea.plan.moneda, "mensual") : "—";
  const costoPesos = linea.plan?.moneda === "USD" ? ` (${formatoRD(aPesos(linea.plan.precio, "USD", tasaUsd))})` : "";
  const datos: [string, React.ReactNode][] = [
    ["ICCID", linea.iccid ? <span className="font-mono text-xs">{linea.iccid}</span> : "—"],
    ["Operador", linea.operador],
    ["Plan", linea.plan?.nombre ?? "Sin plan"],
    ["Datos y minutos", textoDatos(linea.plan)],
    ["Costo mensual", `${costo}${costoPesos}`],
    ["Empresa", empresa ?? "—"],
    ...(linea.notas ? ([["Notas", <span key="n" className="whitespace-pre-wrap">{linea.notas}</span>]] as [string, React.ReactNode][]) : []),
  ];

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta="Detalle de la línea">
      <div className="flex items-start gap-3 border-b px-5 py-4 pr-12">
        <IconoActivo icono="celular" className="size-10" />
        <div className="min-w-0 space-y-1">
          <DialogTitle className="text-base font-semibold tabular-nums">{linea.numero}</DialogTitle>
          <DialogDescription className="text-xs">{[linea.operador, linea.plan?.nombre].filter(Boolean).join(" · ")}</DialogDescription>
          <Insignia tono={ESTADOS_LINEA[linea.estado].tono}>{ESTADOS_LINEA[linea.estado].label}</Insignia>
        </div>
      </div>

      <div className="space-y-5 px-5 py-4">
        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}

        {permisos.editar && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="gap-1.5" onClick={onEditar}>
              <Pencil className="size-4" />
              Editar
            </Button>
          </div>
        )}

        <Seccion titulo="Datos">
          <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
            {datos.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </Seccion>

        <Seccion
          titulo="Asignada a"
          accion={
            permisos.editar &&
            linea.estado !== "cancelada" &&
            editando !== "asignar" && (
              <button type="button" className="text-xs font-medium text-[#036E6C] hover:underline" onClick={() => setEditando("asignar")}>
                Asignar
              </button>
            )
          }
        >
          {linea.persona ? (
            <span className="flex items-center gap-2 text-sm">
              <Avatar nombre={linea.persona} />
              <span className="font-medium">{linea.persona}</span>
            </span>
          ) : linea.puesto ? (
            <span className="flex items-center gap-1.5 text-sm">
              <MapPin className="size-3.5 text-muted-foreground" aria-hidden />
              {linea.puesto}
            </span>
          ) : (
            <p className="text-sm text-muted-foreground">Sin asignar.</p>
          )}
          {editando === "asignar" && (
            <div className="space-y-2.5 rounded-xl border bg-muted/30 p-3">
              <div className="flex flex-wrap gap-1.5">
                <Opcion activa={destino === "persona"} onClick={() => setDestino("persona")}>
                  Persona
                </Opcion>
                <Opcion activa={destino === "puesto"} onClick={() => setDestino("puesto")}>
                  Puesto
                </Opcion>
                <Opcion activa={destino === "ninguno"} onClick={() => setDestino("ninguno")}>
                  Nadie
                </Opcion>
              </div>
              {destino === "persona" &&
                (elegido ? (
                  <span className="flex items-center gap-2 text-sm">
                    <Avatar nombre={elegido.nombre} />
                    <span className="font-medium">{elegido.nombre}</span>
                    <button type="button" className="text-xs text-[#036E6C] hover:underline" onClick={() => setContactoId(null)}>
                      Cambiar
                    </button>
                  </span>
                ) : (
                  <div className="space-y-1">
                    <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar persona activa…" aria-label="Buscar persona" className={CAMPO} />
                    {candidatos.length > 0 && (
                      <ul className="max-h-56 overflow-y-auto rounded-lg border bg-background">
                        {candidatos.map((c) => (
                          <li key={c.id}>
                            <button type="button" className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm hover:bg-muted" onClick={() => setContactoId(c.id)}>
                              <Avatar nombre={c.nombre} className="size-6" />
                              <span className="min-w-0">
                                <span className="block truncate">{c.nombre}</span>
                                {(c.departamento || c.puesto) && <span className="block truncate text-xs text-muted-foreground">{c.departamento ?? c.puesto}</span>}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {busqueda.trim() && candidatos.length === 0 && <p className="text-xs text-muted-foreground">Ninguna persona activa coincide.</p>}
                  </div>
                ))}
              {destino === "puesto" && <input value={puesto} onChange={(e) => setPuesto(e.target.value)} placeholder="Ej. Recepción · Ext. 100" aria-label="Puesto" className={CAMPO} />}
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setEditando(null)} disabled={pendiente}>
                  Cancelar
                </Button>
                <Button size="sm" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={guardarAsignacion} disabled={pendiente}>
                  Guardar asignación
                </Button>
              </div>
            </div>
          )}
        </Seccion>

        <Seccion
          titulo="Instalada en"
          accion={
            permisos.editar &&
            linea.estado !== "cancelada" &&
            editando !== "instalar" && (
              <button type="button" className="text-xs font-medium text-[#036E6C] hover:underline" onClick={() => setEditando("instalar")}>
                Instalar en…
              </button>
            )
          }
        >
          {linea.activo ? (
            <span className="block text-sm">
              <span className="font-medium">{linea.activo.nombre}</span>
              <span className="block text-xs text-muted-foreground">{[linea.activo.etiqueta, linea.activo.imei && `IMEI ${linea.activo.imei}`].filter(Boolean).join(" · ")}</span>
            </span>
          ) : (
            <p className="text-sm text-muted-foreground">No está en ningún equipo.</p>
          )}
          {editando === "instalar" && (
            <div className="space-y-2.5 rounded-xl border bg-muted/30 p-3">
              <select aria-label="Equipo" value={activoId} onChange={(e) => setActivoId(e.target.value)} className={CAMPO}>
                <option value="">Ningún equipo</option>
                <optgroup label="Celulares, tablets y GPS">
                  {equipos.moviles.map((a) => (
                    <option key={a.id} value={a.id}>
                      {textoEquipo(a)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Otros equipos">
                  {equipos.otros.map((a) => (
                    <option key={a.id} value={a.id}>
                      {textoEquipo(a)}
                    </option>
                  ))}
                </optgroup>
              </select>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setEditando(null)} disabled={pendiente}>
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
                  disabled={pendiente}
                  onClick={() => ejecutar(() => instalarLinea(linea.id, activoId || null), activoId ? "Línea instalada" : "Línea retirada del equipo", () => setEditando(null))}
                >
                  {activoId ? "Instalar" : "Retirar del equipo"}
                </Button>
              </div>
            </div>
          )}
        </Seccion>

        {permisos.editar && linea.estado !== "cancelada" && (
          <Seccion
            titulo="Plan"
            accion={
              editando !== "plan" && (
                <button type="button" className="text-xs font-medium text-[#036E6C] hover:underline" onClick={() => setEditando("plan")}>
                  Cambiar plan
                </button>
              )
            }
          >
            {editando === "plan" ? (
              <div className="space-y-2.5 rounded-xl border bg-muted/30 p-3">
                <select aria-label="Plan nuevo" value={planId} onChange={(e) => setPlanId(e.target.value)} className={CAMPO}>
                  <option value="" disabled>
                    Elige un plan de {linea.operador}
                  </option>
                  {planesOperador.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} · {textoDatos(p)} · {textoCosto(p.precio, p.moneda, "mensual")}
                    </option>
                  ))}
                </select>
                {planesOperador.length === 0 && <p className="text-xs text-muted-foreground">No hay planes de {linea.operador} en el catálogo.</p>}
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setEditando(null)} disabled={pendiente}>
                    Cancelar
                  </Button>
                  <Button
                    size="sm"
                    className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
                    disabled={pendiente || !planId || planId === linea.planId}
                    onClick={() => ejecutar(() => cambiarPlan(linea.id, planId), "Plan cambiado", () => setEditando(null))}
                  >
                    Guardar plan
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm">{linea.plan ? `${linea.plan.nombre} · ${costo}` : "Sin plan."}</p>
            )}
          </Seccion>
        )}

        {permisos.editar && (
          <Seccion titulo="Estado">
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(ESTADOS_LINEA) as EstadoLinea[]).map((e) => (
                <Opcion key={e} activa={linea.estado === e} onClick={() => !pendiente && elegirEstado(e)}>
                  {ESTADOS_LINEA[e].label}
                </Opcion>
              ))}
            </div>
            {confirmarCancelar && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm dark:border-red-900 dark:bg-red-950/40">
                <span className="flex-1">¿Cancelar la línea? Se quitará de la persona y del equipo.</span>
                <Button size="sm" variant="ghost" onClick={() => setConfirmarCancelar(false)}>
                  No
                </Button>
                <Button size="sm" className="bg-red-600 text-white hover:bg-red-700" disabled={pendiente} onClick={() => elegirEstado("cancelada")}>
                  Sí, cancelar
                </Button>
              </div>
            )}
          </Seccion>
        )}

        <Seccion titulo="Historial">
          {!historial ? (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          ) : historial.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin movimientos.</p>
          ) : (
            <ul className="space-y-1.5 text-xs text-muted-foreground">
              {historial.map((h) => (
                <li key={h.id}>
                  <span className="font-medium text-foreground">{h.detalle ?? h.tipo}</span> · {fecha(h.fecha)}
                  {h.quien && ` · ${h.quien}`}
                </li>
              ))}
            </ul>
          )}
        </Seccion>
      </div>
    </Panel>
  );
}
