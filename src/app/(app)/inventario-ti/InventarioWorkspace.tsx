"use client";

import { useCallback, useMemo, useState } from "react";
import { AlertTriangle, Download, LogIn, Plus, ReceiptText, Search, Settings2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ESTADOS } from "@/lib/inventario/estados";
import { FILTROS_ACTIVOS_INICIALES, filasPersonas, filtrarActivos, kpis, sinAcentos, type FiltrosActivos, type KpiClave } from "@/lib/inventario/lista";
import { inactivosConEquipos, textoAlerta } from "@/lib/inventario/inactivos";
import { formatoRD } from "@/lib/inventario/valor";
import type { Activo, EstadoActivo } from "@/lib/inventario/tipos";
import type { DatosInventario } from "./actions";
import { TablaActas, TablaActivos, TablaPersonas } from "./Tablas";
import { ActivoDrawer } from "./ActivoDrawer";
import { PersonaDrawer } from "./PersonaDrawer";
import { ActivoFormDialog } from "./ActivoFormDialog";
import { EntregarDialog } from "./EntregarDialog";
import { RetirarDialog } from "./RetirarDialog";
import { LineasTab } from "./lineas/LineasTab";
import { LicenciasTab } from "./licencias/LicenciasTab";
import { ServiciosTab } from "./servicios/ServiciosTab";
import { PresupuestoTab } from "./presupuesto/PresupuestoTab";
import { TareasTab } from "./tareas/TareasTab";
import { StockTab } from "./stock/StockTab";
import { ImpresorasTab } from "./impresoras/ImpresorasTab";
import { PanelAlertas } from "./alertas/PanelAlertas";
import { BotonEscanear } from "./alertas/BotonEscanear";

export type Pestana =
  | "activos"
  | "personas"
  | "acuses"
  | "lineas"
  | "licencias"
  | "servicios"
  | "presupuesto"
  | "tareas"
  | "accesorios"
  | "consumibles"
  | "impresoras";

/** Keeps the address bar in step so a reload (or a shared link) opens the same thing. */
function ponerEnUrl(cambios: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(cambios)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  window.history.replaceState(null, "", url);
}

const KPI_LISTA: { clave: KpiClave | null; titulo: string }[] = [
  { clave: null, titulo: "Activos totales" },
  { clave: "asignados", titulo: "Asignados" },
  { clave: "disponibles", titulo: "Disponibles" },
  { clave: "porRetirar", titulo: "Por retirar" },
  { clave: "acusesPendientes", titulo: "Acuses pendientes" },
];

export function InventarioWorkspace({
  datos,
  tabInicial,
  activoInicial,
  personaInicial,
}: {
  datos: DatosInventario;
  tabInicial: Pestana;
  activoInicial: string | null;
  personaInicial: string | null;
}) {
  const { permisos, activos, contactos, actas, categorias, ubicaciones, empresas } = datos;
  const [tab, setTab] = useState<Pestana>(tabInicial);
  const [filtros, setFiltros] = useState<FiltrosActivos>(FILTROS_ACTIVOS_INICIALES);
  const [busquedaPersonas, setBusquedaPersonas] = useState("");
  const [activoId, setActivoId] = useState<string | null>(activoInicial);
  const [personaId, setPersonaId] = useState<string | null>(personaInicial);
  const [formulario, setFormulario] = useState<{ activo: Activo | null } | null>(null);
  const [entregar, setEntregar] = useState<{ contactoId?: string; activoIds?: string[] } | null>(null);
  const [retirar, setRetirar] = useState<{ contactoId: string; activoIds?: string[] } | null>(null);
  // Low toner checked in the Alertas panel, handed to the Impresoras tab's quote dialog.
  const [cotizar, setCotizar] = useState<string[] | null>(null);

  const contactoDe = useMemo(() => new Map(contactos.map((c) => [c.id, c])), [contactos]);
  const resumen = useMemo(() => kpis(activos, contactos), [activos, contactos]);
  const alertas = useMemo(() => inactivosConEquipos(contactos, activos), [contactos, activos]);
  const visibles = useMemo(() => filtrarActivos(activos, contactos, filtros), [activos, contactos, filtros]);
  const personas = useMemo(() => {
    const q = sinAcentos(busquedaPersonas.trim());
    return filasPersonas(contactos, activos).filter(
      (f) => !q || sinAcentos(`${f.contacto.nombre} ${f.contacto.departamento ?? ""} ${f.contacto.puesto ?? ""}`).includes(q),
    );
  }, [contactos, activos, busquedaPersonas]);
  const actasVisibles = useMemo(() => {
    const q = sinAcentos(busquedaPersonas.trim());
    return actas.filter((a) => !q || sinAcentos(`${a.numero} ${a.persona}`).includes(q));
  }, [actas, busquedaPersonas]);

  const limpiarCotizar = useCallback(() => setCotizar(null), []);

  const activo = activoId ? (activos.find((a) => a.id === activoId) ?? null) : null;
  const persona = personaId ? (contactoDe.get(personaId) ?? null) : null;

  function abrirActivo(id: string | null) {
    setActivoId(id);
    if (id) setPersonaId(null);
    ponerEnUrl({ activo: id, persona: null });
  }
  function abrirPersona(id: string | null) {
    setPersonaId(id);
    if (id) setActivoId(null);
    ponerEnUrl({ persona: id, activo: null });
  }
  function cambiarTab(t: Pestana) {
    setTab(t);
    ponerEnUrl({ tab: t === "activos" ? null : t });
  }
  const poner = (cambio: Partial<FiltrosActivos>) => setFiltros((f) => ({ ...f, ...cambio }));
  const hayFiltros = JSON.stringify(filtros) !== JSON.stringify(FILTROS_ACTIVOS_INICIALES);

  const valorKpi = (clave: KpiClave | null) =>
    clave === null ? resumen.totales : clave === "asignados" ? resumen.asignados : clave === "disponibles" ? resumen.disponibles : clave === "porRetirar" ? resumen.porRetirar : resumen.acusesPendientes;
  const notaKpi = (clave: KpiClave | null) =>
    clave === null
      ? formatoRD(resumen.costoTotal)
      : clave === "asignados"
        ? "a personas y puestos"
        : clave === "disponibles"
          ? "listos para entregar"
          : clave === "porRetirar"
            ? "de usuarios inactivos"
            : "equipos sin firmar";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Inventario de TI</h1>
          <p className="text-sm text-muted-foreground">Equipos de tecnología, a quién están asignados y sus acuses de recibo.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PanelAlertas
            permisos={permisos}
            onCambiarTab={(t) => cambiarTab(t)}
            onCotizar={(claves) => {
              setCotizar(claves);
              cambiarTab("impresoras");
            }}
          />
          <BotonEscanear activos={activos} onAbrir={(id) => abrirActivo(id)} />
          <a href="/inventario-ti/incidentes" className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted">
            <ReceiptText className="size-4" aria-hidden />
            Incidentes
          </a>
          <a href="/api/inventario-ti/export" className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted">
            <Download className="size-4" aria-hidden />
            Exportar CSV
          </a>
          {permisos.administrar && (
            <>
              <a href="/inventario-ti/importar" className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted">
                <Upload className="size-4" aria-hidden />
                Importar CSV
              </a>
              <a href="/inventario-ti/ajustes" className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted">
                <Settings2 className="size-4" aria-hidden />
                Ajustes
              </a>
            </>
          )}
          {permisos.crear && (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setFormulario({ activo: null })}>
              <Plus className="size-4" />
              Nuevo activo
            </Button>
          )}
          {permisos.editar && (
            <Button size="sm" className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={() => setEntregar({})}>
              <LogIn className="size-4" />
              Entregar equipo
            </Button>
          )}
        </div>
      </div>

      {alertas.length > 0 && (
        <div className="space-y-2">
          {alertas.map((a) => (
            <div key={a.contacto.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 dark:border-red-900/60 dark:bg-red-950/40">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white">
                <AlertTriangle className="size-4" aria-hidden />
              </span>
              <div className="min-w-56 flex-1 text-sm">
                <p className="font-semibold">{textoAlerta(a)}</p>
                <p className="text-xs text-muted-foreground">Recordatorio diario a TI a las 8:00 a. m. hasta que los equipos pasen a Disponible.</p>
              </div>
              {permisos.editar && (
                <Button size="sm" className="bg-red-600 text-white hover:bg-red-700" onClick={() => setRetirar({ contactoId: a.contacto.id })}>
                  Retirar equipos
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      <div role="tablist" aria-label="Secciones" className="flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-muted p-1">
        {(
          [
            { key: "activos", label: "Activos", n: activos.length },
            { key: "personas", label: "Personas", n: personas.length },
            { key: "acuses", label: "Acuses", n: actas.length },
            { key: "lineas", label: "Líneas", n: null },
            { key: "licencias", label: "Licencias", n: null },
            { key: "servicios", label: "Servicios", n: null },
            { key: "presupuesto", label: "Presupuesto", n: null },
            { key: "tareas", label: "Tareas", n: null },
            { key: "accesorios", label: "Accesorios", n: null },
            { key: "consumibles", label: "Consumibles", n: null },
            { key: "impresoras", label: "Impresoras", n: null },
          ] as const
        ).map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={tab === p.key}
            onClick={() => cambiarTab(p.key)}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors",
              tab === p.key ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
            )}
          >
            {p.label}
            {p.n !== null && <span className="tabular-nums opacity-70">{p.n}</span>}
          </button>
        ))}
      </div>

      {tab === "lineas" ? (
        <LineasTab permisos={permisos} contactos={contactos} activos={activos} empresas={empresas} />
      ) : tab === "licencias" ? (
        <LicenciasTab permisos={permisos} contactos={contactos} activos={activos} empresas={empresas} />
      ) : tab === "servicios" ? (
        <ServiciosTab permisos={permisos} contactos={contactos} activos={activos} empresas={empresas} />
      ) : tab === "presupuesto" ? (
        <PresupuestoTab permisos={permisos} contactos={contactos} activos={activos} empresas={empresas} />
      ) : tab === "tareas" ? (
        <TareasTab permisos={permisos} contactos={contactos} activos={activos} empresas={empresas} />
      ) : tab === "accesorios" ? (
        <StockTab tipo="accesorio" permisos={permisos} contactos={contactos} activos={activos} empresas={empresas} />
      ) : tab === "consumibles" ? (
        <StockTab tipo="consumible" permisos={permisos} contactos={contactos} activos={activos} empresas={empresas} />
      ) : tab === "impresoras" ? (
        <ImpresorasTab
          permisos={permisos}
          contactos={contactos}
          activos={activos}
          empresas={empresas}
          cotizarInicial={cotizar}
          onCotizarUsado={limpiarCotizar}
        />
      ) : tab === "activos" ? (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
            {KPI_LISTA.map((k) => {
              const activa = filtros.kpi === k.clave && k.clave !== null;
              return (
                <button
                  key={k.titulo}
                  type="button"
                  aria-pressed={activa}
                  onClick={() => poner({ kpi: k.clave === null || filtros.kpi === k.clave ? null : k.clave })}
                  className={cn(
                    "rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm transition-colors hover:border-[#04B1AF]",
                    activa && "border-[#04B1AF] ring-1 ring-[#04B1AF]",
                  )}
                >
                  <span className="block text-xs text-muted-foreground">{k.titulo}</span>
                  <span className="block text-2xl font-semibold tabular-nums">{valorKpi(k.clave)}</span>
                  <span className="block truncate text-xs text-muted-foreground">{notaKpi(k.clave)}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-60 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={filtros.q}
                onChange={(e) => poner({ q: e.target.value })}
                placeholder="Buscar por nombre, etiqueta, serie o persona…"
                aria-label="Buscar activos"
                className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
              />
            </label>
            <Filtro etiqueta="Empresa" valor={filtros.empresaId} onCambio={(v) => poner({ empresaId: v })} todas="Todas las empresas" opciones={empresas.map((e) => [e.id, e.nombre])} />
            <Filtro etiqueta="Ubicación" valor={filtros.ubicacionId} onCambio={(v) => poner({ ubicacionId: v })} todas="Todas las ubicaciones" opciones={ubicaciones.map((u) => [u.id, u.nombre])} />
            <Filtro etiqueta="Categoría" valor={filtros.categoriaId} onCambio={(v) => poner({ categoriaId: v })} todas="Todas las categorías" opciones={categorias.map((c) => [c.id, c.nombre])} />
            <Filtro
              etiqueta="Estado"
              valor={filtros.estado}
              onCambio={(v) => poner({ estado: v as "" | EstadoActivo })}
              todas="Todos los estados"
              opciones={(Object.keys(ESTADOS) as EstadoActivo[]).map((e) => [e, ESTADOS[e].label])}
            />
            {hayFiltros && (
              <button type="button" onClick={() => setFiltros(FILTROS_ACTIVOS_INICIALES)} className="inline-flex items-center gap-1 text-sm font-medium text-[#036E6C] hover:underline">
                <X className="size-3.5" aria-hidden />
                Limpiar filtros
              </button>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              {visibles.length} {visibles.length === 1 ? "resultado" : "resultados"}
            </span>
          </div>

          <TablaActivos activos={visibles} contactos={contactoDe} onAbrir={abrirActivo} />
        </>
      ) : (
        <>
          <label className="relative block max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={busquedaPersonas}
              onChange={(e) => setBusquedaPersonas(e.target.value)}
              placeholder={tab === "personas" ? "Buscar persona o departamento…" : "Buscar acuse o persona…"}
              aria-label={tab === "personas" ? "Buscar personas" : "Buscar acuses"}
              className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
            />
          </label>
          {tab === "personas" ? (
            <TablaPersonas filas={personas} puedeRetirar={permisos.editar} onAbrir={abrirPersona} onRetirar={(id) => setRetirar({ contactoId: id })} />
          ) : (
            <TablaActas actas={actasVisibles} />
          )}
        </>
      )}

      {activo && (
        <ActivoDrawer
          key={activo.id}
          activo={activo}
          contacto={activo.contactoId ? (contactoDe.get(activo.contactoId) ?? null) : null}
          permisos={permisos}
          onCerrar={() => abrirActivo(null)}
          onEditar={() => setFormulario({ activo })}
          onEntregar={() => setEntregar({ activoIds: [activo.id] })}
          onRecibir={() => activo.contactoId && setRetirar({ contactoId: activo.contactoId, activoIds: [activo.id] })}
          onVerPersona={(id) => abrirPersona(id)}
          fotoUrl={datos.modelos.find((m) => m.id === activo.modeloId)?.fotoUrl ?? null}
        />
      )}
      {persona && (
        <PersonaDrawer
          key={persona.id}
          contacto={persona}
          equipos={activos.filter((a) => a.contactoId === persona.id)}
          actas={actas.filter((a) => a.contactoId === persona.id)}
          permisos={permisos}
          onCerrar={() => abrirPersona(null)}
          onEntregar={() => setEntregar({ contactoId: persona.id })}
          onRetirar={() => setRetirar({ contactoId: persona.id })}
          onAbrirActivo={(id) => abrirActivo(id)}
        />
      )}
      {formulario && (
        <ActivoFormDialog
          activo={formulario.activo}
          modelos={datos.modelos}
          categorias={categorias}
          ubicaciones={ubicaciones}
          empresas={empresas}
          puedeBorrar={permisos.borrar}
          onCerrar={() => setFormulario(null)}
          onBorrado={() => abrirActivo(null)}
        />
      )}
      {entregar && (
        <EntregarDialog
          activos={activos}
          contactos={contactos}
          ubicaciones={ubicaciones}
          inicial={entregar}
          onCerrar={() => setEntregar(null)}
        />
      )}
      {retirar && contactoDe.get(retirar.contactoId) && (
        <RetirarDialog
          contacto={contactoDe.get(retirar.contactoId)!}
          equipos={activos.filter((a) => a.contactoId === retirar.contactoId)}
          preseleccion={retirar.activoIds}
          onCerrar={() => setRetirar(null)}
        />
      )}
    </div>
  );
}

function Filtro({
  etiqueta,
  valor,
  onCambio,
  todas,
  opciones,
}: {
  etiqueta: string;
  valor: string;
  onCambio: (v: string) => void;
  todas: string;
  opciones: [string, string][];
}) {
  return (
    <select aria-label={etiqueta} value={valor} onChange={(e) => onCambio(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-sm">
      <option value="">{todas}</option>
      {opciones.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}
