"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Droplets, FileText, LayoutList, MapPin, Plus, Printer, Search, Send, Wifi, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { sinAcentos } from "@/lib/inventario/lista";
import { clavesEnCotizacion, conexionImpresora, estadoSuministro, resumenImpresoras, suministrosBajos, type DatosImpresoras, type Impresora } from "@/lib/inventario/impresoras";
import { agruparPorZona, salidasSinExistencia } from "@/lib/inventario/impresorasStock";
import { modelosConocidos } from "@/lib/inventario/tonerModelo";
import type { PropsPestanaCostos } from "../costos/props";
import { cargarImpresoras } from "./actions";
import { CotizacionesVista } from "./CotizacionesVista";
import { CotizarDialog } from "./CotizarDialog";
import { ImpresoraDialog } from "./ImpresoraDialog";
import { ImpresoraPanel } from "./ImpresoraPanel";
import { NoMonitoreadas } from "./NoMonitoreadas";
import { BOTON_PRIMARIO, CAMPO, ChipEnCotizacion, FOCO, Kpi, Muestra, useAhora } from "./piezas";
import { ProveedoresVista } from "./ProveedoresVista";
import { TarjetaImpresora } from "./TarjetaImpresora";
import { SalidasSinExistencia } from "./TonerAlmacen";
import { ZonasVista } from "./ZonasVista";

type Vista = "impresoras" | "zonas" | "cotizaciones" | "proveedores";
/** Zone filter: "" all, a zone id, or SIN_ZONA. */
const SIN_ZONA = "__sin_zona";
type Filtro = "" | "bajo" | "en_linea";

/** While something waits for the agent's first reading, reload every 60 s. */
const REFRESCO_MS = 60_000;

// Impresoras (user, 2026-12-02; spec 2026-12-02-impresoras-toner-design):
// the printers' toner / ink levels read by the agent on SVRVM, the alerts
// when something runs out and "Enviar a cotizar" to each printer's supplier
// by WhatsApp or email. `cotizarInicial` comes from the inventory's Alertas
// panel (low toner checked there): the quote dialog opens with them.
export function ImpresorasTab({
  permisos,
  cotizarInicial,
  onCotizarUsado,
}: PropsPestanaCostos & { cotizarInicial?: string[] | null; onCotizarUsado?: () => void }) {
  const [datos, setDatos] = useState<DatosImpresoras | null | undefined>(undefined);
  const [vista, setVista] = useState<Vista>("impresoras");
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("");
  const [zona, setZona] = useState("");
  const [agrupar, setAgrupar] = useState(false);
  const [panelId, setPanelId] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<{ impresora: Impresora | null } | null>(null);
  const [cotizar, setCotizar] = useState<string[] | null>(null);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const ahora = useAhora();

  const recargar = useCallback(() => {
    cargarImpresoras()
      .then(setDatos)
      .catch(() => setDatos((d) => d ?? null));
  }, []);
  useEffect(() => {
    let vivo = true;
    cargarImpresoras()
      .then((d) => vivo && setDatos(d))
      .catch(() => vivo && setDatos(null));
    return () => {
      vivo = false;
    };
  }, []);

  const esperando = !!datos?.impresoras.some((i) => i.activa && !i.ultimaLecturaAt);
  useEffect(() => {
    if (!esperando) return;
    const t = setInterval(recargar, REFRESCO_MS);
    return () => clearInterval(t);
  }, [esperando, recargar]);

  const abiertas = useMemo(() => clavesEnCotizacion(datos?.cotizaciones ?? []), [datos]);
  // The models of the monitored printers, for the consumables registered from a printer.
  const modelos = useMemo(() => modelosConocidos(datos?.impresoras ?? []), [datos]);
  const bajos = useMemo(() => suministrosBajos(datos?.impresoras ?? [], abiertas), [datos, abiertas]);
  const resumen = useMemo(() => (datos ? resumenImpresoras(datos.impresoras, datos.cotizaciones, ahora ?? 0) : null), [datos, ahora]);
  // Search and zone apply to the monitored printers and to "No monitoreadas".
  const buscadas = useMemo(() => {
    const t = sinAcentos(q.trim());
    return (datos?.impresoras ?? [])
      .filter((i) => !t || sinAcentos(`${i.nombre} ${i.modelo ?? ""} ${i.ip} ${i.ubicacion ?? ""} ${i.persona ?? ""} ${i.proveedor ?? ""}`).includes(t))
      .filter((i) => !zona || (zona === SIN_ZONA ? !i.ubicacionId : i.ubicacionId === zona));
  }, [datos, q, zona]);
  const inactivas = useMemo(() => buscadas.filter((i) => !i.activa), [buscadas]);
  const visibles = useMemo(() => {
    return buscadas
      .filter((i) => i.activa)
      .filter((i) =>
        filtro === "bajo"
          ? i.suministros.some((s) => estadoSuministro(s.porcentaje, i.umbral) === "bajo")
          : filtro === "en_linea"
            ? conexionImpresora(i, ahora ?? 0) === "en_linea"
            : true,
      );
  }, [buscadas, filtro, ahora]);
  const pendientes = useMemo(() => salidasSinExistencia(datos?.cambios ?? []), [datos]);

  if (datos === undefined) return <p className="text-sm text-muted-foreground">Cargando impresoras…</p>;
  if (datos === null) return <p className="text-sm text-muted-foreground">No tienes acceso a las impresoras.</p>;

  const puedeEditar = permisos.editar && datos.permisos.editar;
  const panel = panelId ? datos.impresoras.find((i) => i.activoId === panelId) : undefined;
  const porCotizar = bajos.filter((b) => !b.enCotizacion);
  const elegidas = [...marcadas].filter((c) => porCotizar.some((b) => b.clave === c));
  const r = resumen!;
  // Low toner checked in the Alertas panel opens the dialog until it's closed.
  const claves = cotizar ?? (cotizarInicial?.length ? cotizarInicial : null);

  function marcar(clave: string) {
    setMarcadas((m) => {
      const sig = new Set(m);
      if (sig.has(clave)) sig.delete(clave);
      else sig.add(clave);
      return sig;
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Kpi valor={r.monitoreadas} etiqueta="Impresoras monitoreadas" icono={Printer} acento="teal" />
        <Kpi
          valor={r.enLinea}
          unidad={`de ${r.monitoreadas}`}
          etiqueta={r.sinRespuesta > 0 ? `En línea · ${r.sinRespuesta} sin respuesta` : "En línea"}
          icono={Wifi}
          acento="green"
          activa={filtro === "en_linea"}
          onClick={() => {
            setVista("impresoras");
            setFiltro((f) => (f === "en_linea" ? "" : "en_linea"));
          }}
        />
        <Kpi
          valor={r.tonerBajo}
          etiqueta={r.porCotizar < r.tonerBajo ? `Tóner bajo · ${r.porCotizar} sin cotizar` : "Tóner bajo"}
          icono={Droplets}
          acento={r.porCotizar > 0 ? "red" : "teal"}
          activa={filtro === "bajo"}
          onClick={() => {
            setVista("impresoras");
            setFiltro((f) => (f === "bajo" ? "" : "bajo"));
          }}
        />
        <Kpi valor={r.cotizacionesAbiertas} etiqueta="Cotizaciones abiertas" icono={FileText} acento="blue" onClick={() => setVista("cotizaciones")} activa={vista === "cotizaciones"} />
      </div>

      {porCotizar.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-red-200 bg-card dark:border-red-900/60" aria-label="Tóner bajo">
          <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-red-100 bg-red-50/70 px-4 py-2.5 dark:border-red-900/40 dark:bg-red-950/30">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300" aria-hidden>
              <Droplets className="size-4" />
            </span>
            <span className="min-w-0 flex-1 basis-48">
              <span className="block text-sm font-semibold text-red-900 dark:text-red-200">
                {porCotizar.length === 1 ? "1 suministro bajo sin cotizar" : `${porCotizar.length} suministros bajos sin cotizar`}
              </span>
              <span className="block text-xs text-red-800/80 dark:text-red-300/80">{puedeEditar ? "Márcalos y envíalos a cotizar a su proveedor." : "TI los envía a cotizar a su proveedor."}</span>
            </span>
            {puedeEditar && (
              <span className="flex w-full items-center justify-end gap-3 sm:w-auto">
                <button
                  type="button"
                  className="text-xs font-medium text-red-800 hover:underline dark:text-red-300"
                  onClick={() => setMarcadas(elegidas.length === porCotizar.length ? new Set() : new Set(porCotizar.map((b) => b.clave)))}
                >
                  {elegidas.length === porCotizar.length ? "Quitar todos" : "Marcar todos"}
                </button>
                <Button size="sm" className={cn("gap-1.5", BOTON_PRIMARIO)} disabled={elegidas.length === 0} onClick={() => setCotizar(elegidas)}>
                  <Send className="size-3.5" aria-hidden />
                  Enviar a cotizar{elegidas.length > 0 ? ` (${elegidas.length})` : ""}
                </Button>
              </span>
            )}
          </header>
          <ul className="grid divide-y sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-3">
            {porCotizar.map((b) => {
              const contenido = (
                <>
                  <Muestra suministro={b} className="size-3" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{b.suministro}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[b.impresora, b.zona].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="shrink-0 text-sm font-bold text-red-600 tabular-nums dark:text-red-400">{b.porcentaje} %</span>
                </>
              );
              return (
                <li key={b.clave} className="sm:border-b sm:border-red-100/70 dark:sm:border-red-900/30">
                  {puedeEditar ? (
                    <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                      <input type="checkbox" className="size-4 shrink-0 accent-[#036E6C]" checked={marcadas.has(b.clave)} onChange={() => marcar(b.clave)} aria-label={`${b.suministro} de ${b.impresora}`} />
                      {contenido}
                    </label>
                  ) : (
                    <div className="flex items-center gap-3 px-4 py-2.5">{contenido}</div>
                  )}
                </li>
              );
            })}
          </ul>
          {bajos.length > porCotizar.length && (
            <p className="flex flex-wrap items-center gap-1.5 border-t px-4 py-2 text-xs text-muted-foreground">
              <ChipEnCotizacion />
              {bajos.length - porCotizar.length === 1 ? "1 suministro bajo ya está en una cotización abierta." : `${bajos.length - porCotizar.length} suministros bajos ya están en cotizaciones abiertas.`}
            </p>
          )}
        </section>
      )}

      <SalidasSinExistencia pendientes={pendientes} impresoras={datos.impresoras} stock={datos.stock} puedeEditar={puedeEditar} onAbrir={setPanelId} onCambio={recargar} />

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Impresoras" className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-muted p-1">
          {(
            [
              ["impresoras", "Impresoras", r.monitoreadas],
              ["zonas", "Zonas", datos.ubicaciones.length],
              ["cotizaciones", "Cotizaciones", datos.cotizaciones.length],
              ["proveedores", "Proveedores", datos.proveedores.filter((p) => p.activo).length],
            ] as const
          ).map(([v, texto, n]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={vista === v}
              onClick={() => setVista(v)}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors",
                vista === v ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
                FOCO,
              )}
            >
              {texto}
              <span className="tabular-nums opacity-70">{n}</span>
            </button>
          ))}
        </div>
        {vista === "impresoras" && (
          <>
            <label className="relative min-w-0 flex-1 basis-56 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar por nombre, IP, zona o persona…"
                aria-label="Buscar impresoras"
                className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
              />
            </label>
            <label className="relative min-w-0 basis-40">
              <MapPin className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <select className={cn(CAMPO, "pl-8")} value={zona} onChange={(e) => setZona(e.target.value)} aria-label="Filtrar por zona">
                <option value="">Todas las zonas</option>
                {datos.ubicaciones.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre}
                  </option>
                ))}
                <option value={SIN_ZONA}>Sin zona</option>
              </select>
            </label>
            <Button type="button" size="sm" variant="outline" aria-pressed={agrupar} className={cn("h-9 gap-1.5", agrupar && "border-[#04B1AF] bg-[#E6F7F7] text-[#036E6C] dark:bg-[#04B1AF]/15 dark:text-[#5FD6D4]")} onClick={() => setAgrupar((v) => !v)}>
              <LayoutList className="size-4" aria-hidden />
              Agrupar por zona
            </Button>
            {filtro && (
              <button type="button" onClick={() => setFiltro("")} className="inline-flex items-center gap-1 text-sm font-medium text-[#036E6C] hover:underline dark:text-[#5FD6D4]">
                <X className="size-3.5" aria-hidden />
                {filtro === "bajo" ? "Solo con tóner bajo" : "Solo en línea"}
              </button>
            )}
            {puedeEditar && (
              <Button size="sm" className={cn("ml-auto gap-1.5", BOTON_PRIMARIO)} onClick={() => setFormulario({ impresora: null })}>
                <Plus className="size-4" aria-hidden />
                Nueva impresora
              </Button>
            )}
          </>
        )}
      </div>

      {vista === "impresoras" ? (
        visibles.length === 0 ? (
          <div className="rounded-2xl border border-dashed px-4 py-12 text-center">
            <Printer className="mx-auto mb-2 size-8 text-muted-foreground/60" aria-hidden />
            <p className="text-sm text-muted-foreground">
              {r.monitoreadas === 0
                ? "Todavía no hay impresoras monitoreadas. Agrega una con su IP y el agente del servidor leerá su nivel de tóner."
                : inactivas.length > 0 && !filtro
                  ? "Ninguna impresora monitoreada coincide con la búsqueda."
                  : "Ninguna impresora coincide con la búsqueda."}
            </p>
          </div>
        ) : agrupar ? (
          <div className="space-y-5">
            {agruparPorZona(visibles, datos.ubicaciones).map((g) => (
              <section key={g.zona?.id ?? SIN_ZONA} aria-label={g.zona?.nombre ?? "Sin zona"} className="space-y-2.5">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <MapPin className="size-4 text-[#036E6C] dark:text-[#5FD6D4]" aria-hidden />
                  {g.zona?.nombre ?? "Sin zona"}
                  <span className="font-normal text-muted-foreground tabular-nums">· {g.impresoras.length}</span>
                  {g.zona?.descripcion && <span className="truncate text-xs font-normal text-muted-foreground">{g.zona.descripcion}</span>}
                </h3>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {g.impresoras.map((i) => (
                    <TarjetaImpresora key={i.activoId} impresora={i} ahora={ahora} abiertas={abiertas} puedeCotizar={puedeEditar} onAbrir={() => setPanelId(i.activoId)} onCotizar={setCotizar} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visibles.map((i) => (
              <TarjetaImpresora key={i.activoId} impresora={i} ahora={ahora} abiertas={abiertas} puedeCotizar={puedeEditar} onAbrir={() => setPanelId(i.activoId)} onCotizar={setCotizar} />
            ))}
          </div>
        )
      ) : vista === "zonas" ? (
        <ZonasVista zonas={datos.ubicaciones} impresoras={datos.impresoras} ahora={ahora} puedeEditar={puedeEditar} onAbrir={setPanelId} onCambio={recargar} />
      ) : vista === "cotizaciones" ? (
        <CotizacionesVista cotizaciones={datos.cotizaciones} puedeEditar={puedeEditar} onCambio={recargar} />
      ) : (
        <ProveedoresVista proveedores={datos.proveedores} impresoras={datos.impresoras} puedeEditar={puedeEditar} onCambio={recargar} />
      )}

      {vista === "impresoras" && !filtro && <NoMonitoreadas impresoras={inactivas} puedeEditar={puedeEditar} onAbrir={setPanelId} onCambio={recargar} />}

      {panel && (
        <ImpresoraPanel
          key={panel.activoId}
          impresora={panel}
          cotizaciones={datos.cotizaciones}
          stock={datos.stock}
          modelos={modelos}
          cambios={datos.cambios}
          abiertas={abiertas}
          ahora={ahora}
          puedeEditar={puedeEditar}
          onCerrar={() => setPanelId(null)}
          onEditar={() => {
            // One dialog at a time: the form replaces the panel.
            setPanelId(null);
            setFormulario({ impresora: panel });
          }}
          onCotizar={(claves) => {
            setPanelId(null);
            setCotizar(claves);
          }}
          onCambio={recargar}
        />
      )}
      {formulario && <ImpresoraDialog datos={datos} impresora={formulario.impresora} onCerrar={() => setFormulario(null)} onGuardado={recargar} />}
      {claves && (
        <CotizarDialog
          datos={datos}
          claves={claves}
          onCerrar={() => {
            setCotizar(null);
            setMarcadas(new Set());
            onCotizarUsado?.();
          }}
          onEnviado={recargar}
        />
      )}
    </div>
  );
}
