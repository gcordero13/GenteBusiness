"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ListChecks, MapPin, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { textoCosto } from "@/lib/inventario/costos";
import { formatoRD } from "@/lib/inventario/valor";
import type { PropsPestanaCostos } from "../costos/props";
import { Avatar, Insignia } from "../piezas";
import { cargarLineas, type DatosLineas } from "./actions";
import {
  ESTADOS_LINEA,
  FILTROS_LINEAS_INICIALES,
  filtrarLineas,
  formatoGb,
  resumenLineas,
  textoDatos,
  type EstadoLinea,
  type FiltrosLineas,
  type Linea,
} from "./modelo";
import { LineaDrawer } from "./LineaDrawer";
import { LineaFormDialog } from "./LineaFormDialog";
import { PlanesDialog } from "./PlanesDialog";

// Líneas (SIM) tab of the IT inventory (user, 2026-12-01). It loads its own
// data so the main inventory load doesn't grow; after every change it simply
// reloads, which keeps the KPIs, the plan cards and the drawer in step.

const TH = "px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground";
const TD = "px-3 py-2.5 align-middle text-sm";

export function LineasTab({ permisos, contactos, activos, empresas }: PropsPestanaCostos) {
  const [datos, setDatos] = useState<DatosLineas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtros, setFiltros] = useState<FiltrosLineas>(FILTROS_LINEAS_INICIALES);
  const [abiertaId, setAbiertaId] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<{ linea: Linea | null } | null>(null);
  const [planes, setPlanes] = useState(false);

  const recargar = useCallback(async () => {
    try {
      const d = await cargarLineas();
      if (!d) setError("No tienes permiso para ver las líneas.");
      else {
        setDatos(d);
        setError(null);
      }
    } catch {
      setError("No se pudieron cargar las líneas. Intenta de nuevo.");
    }
  }, []);

  useEffect(() => {
    let vigente = true;
    cargarLineas()
      .then((d) => {
        if (!vigente) return;
        if (d) setDatos(d);
        else setError("No tienes permiso para ver las líneas.");
      })
      .catch(() => vigente && setError("No se pudieron cargar las líneas. Intenta de nuevo."));
    return () => {
      vigente = false;
    };
  }, []);

  const lineas = useMemo(() => datos?.lineas ?? [], [datos]);
  const resumen = useMemo(() => resumenLineas(lineas, datos?.tasaUsd ?? 0), [lineas, datos?.tasaUsd]);
  const visibles = useMemo(() => filtrarLineas(lineas, filtros), [lineas, filtros]);
  const operadores = useMemo(() => [...new Set([...lineas.map((l) => l.operador), ...(datos?.planes ?? []).map((p) => p.operador)])].sort(), [lineas, datos?.planes]);
  const contactoDe = useMemo(() => new Map(contactos.map((c) => [c.id, c])), [contactos]);
  // Plans still offered, plus retired ones that some line still has.
  const tarjetas = useMemo(() => (datos?.planes ?? []).filter((p) => p.activo || p.lineas > 0), [datos?.planes]);

  if (error && !datos) {
    return (
      <div className="rounded-2xl border bg-card p-8 text-center text-sm">
        <p className="text-muted-foreground">{error}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={recargar}>
          Reintentar
        </Button>
      </div>
    );
  }
  if (!datos) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando líneas…</p>;

  const abierta = abiertaId ? (lineas.find((l) => l.id === abiertaId) ?? null) : null;
  const poner = (cambio: Partial<FiltrosLineas>) => setFiltros((f) => ({ ...f, ...cambio }));
  const hayFiltros = JSON.stringify(filtros) !== JSON.stringify(FILTROS_LINEAS_INICIALES);

  const kpis: { titulo: string; valor: string; nota: string }[] = [
    { titulo: "Líneas activas", valor: String(resumen.activas), nota: `${resumen.disponibles} ${resumen.disponibles === 1 ? "disponible" : "disponibles"}` },
    { titulo: "Costo mensual", valor: formatoRD(resumen.costoMensual), nota: "planes de las líneas activas" },
    { titulo: "Datos contratados", valor: formatoGb(resumen.datosGb), nota: "por mes" },
    { titulo: "Equipos con línea", valor: String(resumen.equipos), nota: "teléfonos, tablets y GPS" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Líneas móviles (SIM): su plan, quién las tiene y en qué equipo están.</p>
        <div className="flex flex-wrap gap-2">
          {permisos.administrar && (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setPlanes(true)}>
              <ListChecks className="size-4" />
              Planes
            </Button>
          )}
          {permisos.editar && (
            <Button size="sm" className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={() => setFormulario({ linea: null })}>
              <Plus className="size-4" />
              Nueva línea
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.titulo} className="rounded-xl border bg-card px-3.5 py-3 shadow-sm">
            <span className="block text-xs text-muted-foreground">{k.titulo}</span>
            <span className="block text-2xl font-semibold tabular-nums" data-testid={`kpi-${k.titulo}`}>
              {k.valor}
            </span>
            <span className="block truncate text-xs text-muted-foreground">{k.nota}</span>
          </div>
        ))}
      </div>

      {tarjetas.length > 0 && (
        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {tarjetas.map((p) => {
            const activa = filtros.planId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={activa}
                onClick={() => poner({ planId: activa ? "" : p.id })}
                className={cn(
                  "min-w-52 shrink-0 rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm transition-colors hover:border-[#04B1AF]",
                  activa && "border-[#04B1AF] ring-1 ring-[#04B1AF]",
                  !p.activo && "opacity-70",
                )}
              >
                <span className="block truncate text-xs text-muted-foreground">
                  {p.operador}
                  {!p.activo && " · ya no se ofrece"}
                </span>
                <span className="block truncate font-semibold">{p.nombre}</span>
                <span className="block text-xs text-muted-foreground">{textoDatos(p)}</span>
                <span className="mt-1.5 flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-[#036E6C] dark:text-[#5fd6c6]">{textoCosto(p.precio, p.moneda, "mensual")}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {p.lineas} {p.lineas === 1 ? "línea" : "líneas"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={filtros.q}
            onChange={(e) => poner({ q: e.target.value })}
            placeholder="Buscar por número, ICCID, persona o equipo…"
            aria-label="Buscar líneas"
            className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
          />
        </label>
        <select
          aria-label="Estado"
          value={filtros.estado}
          onChange={(e) => poner({ estado: e.target.value as "" | EstadoLinea })}
          className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
        >
          <option value="">Todos los estados</option>
          {(Object.keys(ESTADOS_LINEA) as EstadoLinea[]).map((e) => (
            <option key={e} value={e}>
              {ESTADOS_LINEA[e].label}
            </option>
          ))}
        </select>
        <select aria-label="Operador" value={filtros.operador} onChange={(e) => poner({ operador: e.target.value })} className="h-9 rounded-lg border border-input bg-background px-2 text-sm">
          <option value="">Todos los operadores</option>
          {operadores.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        {hayFiltros && (
          <button type="button" onClick={() => setFiltros(FILTROS_LINEAS_INICIALES)} className="inline-flex items-center gap-1 text-sm font-medium text-[#036E6C] hover:underline">
            <X className="size-3.5" aria-hidden />
            Limpiar filtros
          </button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {visibles.length} {visibles.length === 1 ? "resultado" : "resultados"}
        </span>
      </div>

      <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
        <table className="w-full min-w-[960px] border-collapse">
          <thead className="border-b bg-muted/40">
            <tr>
              <th className={TH}>Línea</th>
              <th className={TH}>Plan</th>
              <th className={TH}>Datos y minutos</th>
              <th className={TH}>Costo mensual</th>
              <th className={TH}>Asignada a</th>
              <th className={TH}>Instalada en</th>
              <th className={TH}>Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {visibles.length === 0 && (
              <tr>
                <td colSpan={7} className="p-10 text-center text-sm text-muted-foreground">
                  {lineas.length === 0 ? "Todavía no hay líneas registradas." : "Ningún resultado con estos filtros."}
                </td>
              </tr>
            )}
            {visibles.map((l) => {
              const persona = l.contactoId ? contactoDe.get(l.contactoId) : undefined;
              return (
                <tr
                  key={l.id}
                  tabIndex={0}
                  onClick={() => setAbiertaId(l.id)}
                  onKeyDown={(e) => e.key === "Enter" && setAbiertaId(l.id)}
                  className="cursor-pointer transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                >
                  <td className={TD}>
                    <span className="block font-medium tabular-nums">{l.numero}</span>
                    {l.iccid && <span className="block font-mono text-xs text-muted-foreground">ICCID {l.iccid}</span>}
                  </td>
                  <td className={TD}>
                    <span className="block">{l.plan?.nombre ?? "Sin plan"}</span>
                    <span className="block text-xs text-muted-foreground">{l.operador}</span>
                  </td>
                  <td className={cn(TD, "text-muted-foreground")}>{textoDatos(l.plan)}</td>
                  <td className={cn(TD, "tabular-nums")}>{l.plan ? textoCosto(l.plan.precio, l.plan.moneda, "mensual") : "—"}</td>
                  <td className={TD}>
                    {l.persona ? (
                      <span className="flex items-center gap-2">
                        <Avatar nombre={l.persona} />
                        <span className="truncate">{l.persona}</span>
                        {persona && !persona.activo && <Insignia tono="bad">Inactivo</Insignia>}
                      </span>
                    ) : l.puesto ? (
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <MapPin className="size-3.5" aria-hidden />
                        {l.puesto}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className={TD}>
                    {l.activo ? (
                      <>
                        <span className="block truncate">{l.activo.nombre}</span>
                        <span className="block text-xs text-muted-foreground">{l.activo.imei ? `IMEI ${l.activo.imei}` : l.activo.etiqueta}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className={TD}>
                    <Insignia tono={ESTADOS_LINEA[l.estado].tono}>{ESTADOS_LINEA[l.estado].label}</Insignia>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {abierta && (
        <LineaDrawer
          key={abierta.id}
          linea={abierta}
          planes={datos.planes}
          tasaUsd={datos.tasaUsd}
          contactos={contactos}
          activos={activos}
          empresas={empresas}
          permisos={permisos}
          onCerrar={() => setAbiertaId(null)}
          onEditar={() => setFormulario({ linea: abierta })}
          onCambio={recargar}
        />
      )}
      {formulario && (
        <LineaFormDialog
          linea={formulario.linea}
          planes={datos.planes}
          operadores={operadores}
          empresas={empresas}
          onCerrar={() => setFormulario(null)}
          onGuardada={async (id) => {
            setFormulario(null);
            await recargar();
            setAbiertaId(id);
          }}
        />
      )}
      {planes && <PlanesDialog planes={datos.planes} operadores={operadores} onCerrar={() => setPlanes(false)} onCambio={recargar} />}
    </div>
  );
}
