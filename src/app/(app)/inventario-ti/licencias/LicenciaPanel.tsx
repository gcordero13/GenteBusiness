"use client";

import { useMemo, useState, useTransition } from "react";
import { Monitor, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { costoLicencia, FRECUENCIAS, textoCosto } from "@/lib/inventario/costos";
import { sinAcentos } from "@/lib/inventario/lista";
import { formatoRD } from "@/lib/inventario/valor";
import type { Activo, Contacto, PermisosInventario } from "@/lib/inventario/tipos";
import { Avatar, fechaDia, Insignia, Panel } from "../piezas";
import { asignarLicencia, editarCuenta, liberarAsignacion, reactivarAsignacion } from "./actions";
import { COSTOS_BASE, FAMILIAS, TIPOS_LICENCIA, enUso, mensualLicencia, type AsignacionLicencia, type EstadoAsignacion, type Licencia } from "./modelo";

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";
const ORDEN: Record<EstadoAsignacion, number> = { por_liberar: 0, activa: 1, liberada: 2 };
/** Assets that can still hold a per-device license (not sold, archived or lost). */
const ESTADOS_EQUIPO = new Set(["asignado", "disponible", "en_reparacion", "pendiente"]);

export function InsigniaAsignacion({ estado }: { estado: EstadoAsignacion }) {
  if (estado === "activa") return <Insignia tono="ok">Activa</Insignia>;
  if (estado === "por_liberar") return <Insignia tono="bad">Usuario inactivo · liberar</Insignia>;
  return <Insignia tono="grey">Liberada</Insignia>;
}

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

// One license: its details, who holds its seats and the actions on them.
export function LicenciaPanel({
  licencia: l,
  asignaciones,
  contactos,
  activos,
  tasaUsd,
  permisos,
  onCerrar,
  onEditar,
  onCambio,
}: {
  licencia: Licencia;
  asignaciones: AsignacionLicencia[];
  contactos: Contacto[];
  activos: Activo[];
  tasaUsd: number;
  permisos: PermisosInventario;
  onCerrar: () => void;
  onEditar: () => void;
  /** Something changed: reload the tab's data. */
  onCambio: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const [asignando, setAsignando] = useState(false);
  const [editandoCuenta, setEditandoCuenta] = useState<{ id: string; valor: string } | null>(null);
  const lista = useMemo(() => [...asignaciones].sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado]), [asignaciones]);
  const libres = l.puestos === null ? null : l.puestos - enUso(l);
  const porEquipo = l.tipo === "por_equipo";

  function correr(accion: () => Promise<{ error?: string }>, aviso: string, despues?: () => void) {
    setError(null);
    iniciar(async () => {
      const r = await accion();
      if (r.error) return setError(r.error);
      mostrarGuardado(aviso);
      despues?.();
      await onCambio();
    });
  }

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta="Detalle de la licencia">
      <div className="border-b px-5 py-4 pr-12">
        <DialogTitle className="text-base font-semibold">{l.nombre}</DialogTitle>
        <DialogDescription className="text-xs">
          {[l.fabricante, TIPOS_LICENCIA[l.tipo], FAMILIAS[l.familia], !l.activa && "Inactiva"].filter(Boolean).join(" · ")}
        </DialogDescription>
      </div>

      <div className="space-y-5 px-5 py-4">
        {permisos.editar && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="gap-1.5" onClick={onEditar}>
              <Pencil className="size-4" />
              Editar
            </Button>
            {l.activa && (
              <Button
                size="sm"
                className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
                onClick={() => setAsignando((v) => !v)}
                aria-expanded={asignando}
                // A full license needs a seat freed (or more bought) first; the server refuses it too.
                disabled={libres !== null && libres <= 0}
                title={libres !== null && libres <= 0 ? "No quedan puestos disponibles" : undefined}
              >
                <Plus className="size-4" />
                Asignar
              </Button>
            )}
          </div>
        )}

        <dl className="grid grid-cols-2 gap-3 rounded-xl border p-3">
          <Dato etiqueta="Costo">
            {textoCosto(costoLicencia(l, enUso(l)), l.moneda, l.frecuencia)}
            {l.frecuencia !== "unico" && <span className="block text-xs text-muted-foreground">≈ {formatoRD(mensualLicencia(l, tasaUsd))} / mes</span>}
          </Dato>
          <Dato etiqueta="Base">
            {COSTOS_BASE[l.costoBase]}
            {l.costoBase === "por_puesto" && <span className="block text-xs text-muted-foreground">{textoCosto(l.costo, l.moneda, l.frecuencia)} c/u</span>}
          </Dato>
          <Dato etiqueta="Puestos">
            {l.puestos === null ? `${enUso(l)} en uso · sin límite` : `${enUso(l)} de ${l.puestos} · ${libres! > 0 ? `${libres} libres` : "Agotada"}`}
          </Dato>
          <Dato etiqueta="Renovación">
            {fechaDia(l.renovacion)}
            <span className="block text-xs text-muted-foreground">{FRECUENCIAS[l.frecuencia]}</span>
          </Dato>
          <Dato etiqueta="Proveedor">{l.proveedor ?? "—"}</Dato>
          <Dato etiqueta="Empresa">{l.empresa ?? "—"}</Dato>
          {l.notas && (
            <div className="col-span-2">
              <dt className="text-xs text-muted-foreground">Notas</dt>
              <dd className="text-sm whitespace-pre-line">{l.notas}</dd>
            </div>
          )}
        </dl>

        {asignando && (
          <FormAsignar
            licencia={l}
            porEquipo={porEquipo}
            contactos={contactos}
            activos={activos}
            ocupados={new Set(asignaciones.filter((a) => a.estado !== "liberada").map((a) => (porEquipo ? a.activoId : a.contactoId) ?? ""))}
            pendiente={pendiente}
            onAsignar={(destino) => correr(() => asignarLicencia(l.id, destino), "Licencia asignada", () => setAsignando(false))}
          />
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold">Asignaciones ({asignaciones.filter((a) => a.estado !== "liberada").length})</h3>
          {lista.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nadie tiene esta licencia todavía.</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {lista.map((a) => {
                const nombre = a.persona ?? a.activo ?? "Sin asignar";
                const editando = editandoCuenta?.id === a.id;
                return (
                  <li key={a.id} data-testid={`asignacion-${a.id}`} className="space-y-2 px-3 py-2.5">
                    <div className="flex items-start gap-3">
                      {a.persona ? (
                        <Avatar nombre={a.persona} />
                      ) : (
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#04B1AF]/12 text-[#036E6C]">
                          <Monitor className="size-3.5" aria-hidden />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{nombre}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[a.departamento, a.persona && a.activo, a.cuenta].filter(Boolean).join(" · ") || "Sin cuenta"}
                        </p>
                      </div>
                      <InsigniaAsignacion estado={a.estado} />
                    </div>
                    {editando ? (
                      <div className="flex gap-2 pl-10">
                        <input
                          aria-label="Cuenta"
                          className={CAMPO}
                          value={editandoCuenta.valor}
                          onChange={(e) => setEditandoCuenta({ id: a.id, valor: e.target.value })}
                          placeholder="usuario@empresa.com"
                        />
                        <Button size="sm" disabled={pendiente} onClick={() => correr(() => editarCuenta(a.id, editandoCuenta.valor), "Cuenta guardada", () => setEditandoCuenta(null))}>
                          Guardar
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditandoCuenta(null)}>
                          Cancelar
                        </Button>
                      </div>
                    ) : (
                      permisos.editar && (
                        <div className="flex flex-wrap gap-1.5 pl-10">
                          {a.estado !== "liberada" && (
                            <Button
                              size="sm"
                              variant={a.estado === "por_liberar" ? "default" : "outline"}
                              className={a.estado === "por_liberar" ? "bg-red-600 text-white hover:bg-red-700" : undefined}
                              disabled={pendiente}
                              onClick={() => correr(() => liberarAsignacion(a.id), "Licencia liberada")}
                            >
                              Liberar
                            </Button>
                          )}
                          {/* Back to active only while the person is still in the Agenda (e.g. a seat released by mistake). */}
                          {l.activa && a.estado !== "activa" && a.personaActiva !== false && (
                            <Button size="sm" variant="outline" disabled={pendiente} onClick={() => correr(() => reactivarAsignacion(a.id), "Licencia reactivada")}>
                              Reactivar
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => setEditandoCuenta({ id: a.id, valor: a.cuenta ?? "" })}>
                            Editar cuenta
                          </Button>
                        </div>
                      )
                    )}
                    {a.estado === "liberada" && a.liberadaAt && <p className="pl-10 text-xs text-muted-foreground">Liberada el {fechaDia(a.liberadaAt.slice(0, 10))}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Panel>
  );
}

function FormAsignar({
  licencia,
  porEquipo,
  contactos,
  activos,
  ocupados,
  pendiente,
  onAsignar,
}: {
  licencia: Licencia;
  porEquipo: boolean;
  contactos: Contacto[];
  activos: Activo[];
  /** People (or devices) that already hold a seat. */
  ocupados: Set<string>;
  pendiente: boolean;
  onAsignar: (destino: { contactoId?: string; activoId?: string; cuenta: string }) => void;
}) {
  const [q, setQ] = useState("");
  const [contactoId, setContactoId] = useState("");
  const [activoId, setActivoId] = useState("");
  const [cuenta, setCuenta] = useState("");

  // Only active people can receive a seat (the server checks it too).
  const candidatos = useMemo(() => {
    const t = sinAcentos(q.trim());
    if (!t) return [];
    return contactos
      .filter((c) => c.activo && !ocupados.has(c.id) && sinAcentos(`${c.nombre} ${c.email ?? ""} ${c.departamento ?? ""}`).includes(t))
      .slice(0, 8);
  }, [contactos, ocupados, q]);
  const equipos = useMemo(() => activos.filter((a) => ESTADOS_EQUIPO.has(a.estado) && !ocupados.has(a.id)), [activos, ocupados]);
  const elegido = contactos.find((c) => c.id === contactoId) ?? null;

  function elegir(c: Contacto) {
    setContactoId(c.id);
    setQ(c.nombre);
    // Office 365: the account is the person's mailbox in the Agenda.
    if (licencia.familia === "office365" && c.email) setCuenta(c.email);
  }

  const listo = porEquipo ? !!activoId : !!elegido;
  return (
    <section className="space-y-2 rounded-xl border border-[#04B1AF]/40 bg-[#04B1AF]/5 p-3">
      <h3 className="text-[13px] font-semibold">Asignar puesto</h3>
      {porEquipo ? (
        <select aria-label="Equipo" className={CAMPO} value={activoId} onChange={(e) => setActivoId(e.target.value)}>
          <option value="">Elige el equipo…</option>
          {equipos.map((a) => (
            <option key={a.id} value={a.id}>
              {a.etiqueta} · {a.nombre}
              {a.persona ? ` (${a.persona})` : ""}
            </option>
          ))}
        </select>
      ) : (
        <div className="space-y-1">
          <input
            type="search"
            aria-label="Buscar persona"
            className={CAMPO}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setContactoId("");
            }}
            placeholder="Buscar persona activa…"
          />
          {!elegido && candidatos.length > 0 && (
            <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border bg-background">
              {candidatos.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => elegir(c)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm hover:bg-muted">
                    <Avatar nombre={c.nombre} className="size-6 text-[9px]" />
                    <span className="min-w-0 flex-1 truncate">
                      {c.nombre}
                      {c.departamento && <span className="text-xs text-muted-foreground"> · {c.departamento}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <input aria-label="Cuenta" className={CAMPO} value={cuenta} onChange={(e) => setCuenta(e.target.value)} placeholder={licencia.familia === "office365" ? "Cuenta de Microsoft 365" : "Cuenta o usuario (opcional)"} />
      <div className="flex justify-end">
        <Button
          size="sm"
          className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
          disabled={!listo || pendiente}
          onClick={() => onAsignar(porEquipo ? { activoId, cuenta } : { contactoId, cuenta })}
        >
          Confirmar asignación
        </Button>
      </div>
    </section>
  );
}
