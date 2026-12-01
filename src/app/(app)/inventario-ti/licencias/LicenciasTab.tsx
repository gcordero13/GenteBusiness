"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { costoLicencia, diasParaRenovar, textoCosto } from "@/lib/inventario/costos";
import { sinAcentos } from "@/lib/inventario/lista";
import { formatoRD } from "@/lib/inventario/valor";
import type { PropsPestanaCostos } from "../costos/props";
import { fechaDia, Insignia } from "../piezas";
import { cargarLicencias } from "./actions";
import { LicenciaFormDialog } from "./LicenciaFormDialog";
import { LicenciaPanel } from "./LicenciaPanel";
import {
  FAMILIAS,
  TIPOS_LICENCIA,
  enUso,
  mensualLicencia,
  resumenLicencias,
  usoPuestos,
  type DatosLicencias,
  type FamiliaLicencia,
  type Licencia,
} from "./modelo";

// The Licencias tab of the IT inventory (user, 2026-12-01): Office 365 and
// any other product with its fixed cost, so the monthly spending is in view,
// and the seats of people who left the company ("por liberar") stand out.

const TH = "px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground";
const TD = "px-3 py-2.5 align-middle text-sm";
const hoyRD = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
const numero = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

interface Filtros {
  q: string;
  familia: "" | FamiliaLicencia;
  soloPorLiberar: boolean;
}
const FILTROS_INICIALES: Filtros = { q: "", familia: "", soloPorLiberar: false };

export function LicenciasTab({ permisos, contactos, activos, empresas }: PropsPestanaCostos) {
  const [datos, setDatos] = useState<DatosLicencias | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_INICIALES);
  const [abiertaId, setAbiertaId] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<{ licencia: Licencia | null } | null>(null);

  const recargar = useCallback(async () => {
    try {
      const d = await cargarLicencias();
      if (!d) return setError("No tienes permiso para ver las licencias.");
      setDatos(d);
      setError(null);
    } catch {
      setError("No se pudieron cargar las licencias.");
    }
  }, []);

  useEffect(() => {
    // Each cost tab loads its own data when it's opened (see costos/props.ts).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void recargar();
  }, [recargar]);

  const hoy = hoyRD();
  const resumen = useMemo(() => (datos ? resumenLicencias(datos.licencias, datos.asignaciones, datos.tasaUsd) : null), [datos]);

  const visibles = useMemo(() => {
    if (!datos) return [];
    const q = sinAcentos(filtros.q.trim());
    return datos.licencias.filter((l) => {
      if (filtros.familia && l.familia !== filtros.familia) return false;
      if (filtros.soloPorLiberar && l.asignadas.porLiberar === 0) return false;
      if (!q) return true;
      if (sinAcentos(`${l.nombre} ${l.fabricante ?? ""} ${l.proveedor ?? ""}`).includes(q)) return true;
      // A person or account finds the products they hold.
      return datos.asignaciones.some(
        (a) => a.licenciaId === l.id && a.estado !== "liberada" && sinAcentos(`${a.persona ?? ""} ${a.cuenta ?? ""} ${a.activo ?? ""}`).includes(q),
      );
    });
  }, [datos, filtros]);

  if (error && !datos) {
    return (
      <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
        {error}
      </p>
    );
  }
  if (!datos || !resumen) return <p className="p-6 text-center text-sm text-muted-foreground">Cargando licencias…</p>;

  const poner = (cambio: Partial<Filtros>) => setFiltros((f) => ({ ...f, ...cambio }));
  const hayFiltros = JSON.stringify(filtros) !== JSON.stringify(FILTROS_INICIALES);
  const abierta = abiertaId ? (datos.licencias.find((l) => l.id === abiertaId) ?? null) : null;

  return (
    <div className="space-y-4">
      {resumen.porLiberar > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 dark:border-red-900/60 dark:bg-red-950/40">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white">
            <AlertTriangle className="size-4" aria-hidden />
          </span>
          <p className="min-w-56 flex-1 text-sm font-semibold">
            {resumen.porLiberar} {resumen.porLiberar === 1 ? "licencia de usuario inactivo por liberar" : "licencias de usuarios inactivos por liberar"}
            {resumen.ahorroMensual > 0 && <span className="font-normal text-muted-foreground"> · ahorro {formatoRD(resumen.ahorroMensual)} / mes</span>}
          </p>
          <Button size="sm" className="bg-red-600 text-white hover:bg-red-700" onClick={() => poner({ soloPorLiberar: true })}>
            Ver por liberar
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Kpi titulo="Licencias" valor={String(resumen.productos)} nota="productos activos" />
        <Kpi titulo="Puestos en uso" valor={`${resumen.enUso} / ${resumen.comprados}`} nota="asignados / comprados" />
        <Kpi
          titulo="Costo mensual"
          valor={formatoRD(resumen.costoMensual)}
          nota={resumen.hayUsd ? `US$ ${numero(resumen.usdMensual)} · tasa ${numero(datos.tasaUsd)}` : "en pesos por mes"}
        />
        <button
          type="button"
          aria-pressed={filtros.soloPorLiberar}
          onClick={() => poner({ soloPorLiberar: !filtros.soloPorLiberar })}
          className={cn(
            "rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm transition-colors hover:border-[#04B1AF]",
            filtros.soloPorLiberar && "border-[#04B1AF] ring-1 ring-[#04B1AF]",
          )}
        >
          <span className="block text-xs text-muted-foreground">Por liberar</span>
          <span data-testid="kpi-por-liberar" className={cn("block text-2xl font-semibold tabular-nums", resumen.porLiberar > 0 && "text-red-600")}>
            {resumen.porLiberar}
          </span>
          <span className="block truncate text-xs text-muted-foreground">de usuarios inactivos</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={filtros.q}
            onChange={(e) => poner({ q: e.target.value })}
            placeholder="Buscar producto, persona o cuenta…"
            aria-label="Buscar licencias"
            className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
          />
        </label>
        <select aria-label="Familia" value={filtros.familia} onChange={(e) => poner({ familia: e.target.value as Filtros["familia"] })} className="h-9 rounded-lg border border-input bg-background px-2 text-sm">
          <option value="">Todas las familias</option>
          {(Object.keys(FAMILIAS) as FamiliaLicencia[]).map((k) => (
            <option key={k} value={k}>
              {FAMILIAS[k]}
            </option>
          ))}
        </select>
        <label className="inline-flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={filtros.soloPorLiberar} onChange={(e) => poner({ soloPorLiberar: e.target.checked })} className="size-4 accent-[#036E6C]" />
          Solo por liberar
        </label>
        {hayFiltros && (
          <button type="button" onClick={() => setFiltros(FILTROS_INICIALES)} className="inline-flex items-center gap-1 text-sm font-medium text-[#036E6C] hover:underline">
            <X className="size-3.5" aria-hidden />
            Limpiar filtros
          </button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {visibles.length} {visibles.length === 1 ? "licencia" : "licencias"}
        </span>
        {permisos.editar && (
          <Button size="sm" className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={() => setFormulario({ licencia: null })}>
            <Plus className="size-4" />
            Nueva licencia
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
        <table className="w-full min-w-[900px] border-collapse">
          <thead className="border-b bg-muted/40">
            <tr>
              <th className={TH}>Licencia</th>
              <th className={TH}>Tipo</th>
              <th className={TH}>Puestos</th>
              <th className={TH}>Costo</th>
              <th className={TH}>Renovación</th>
              <th className={TH}>Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {visibles.length === 0 && (
              <tr>
                <td colSpan={6} className="p-10 text-center text-sm text-muted-foreground">
                  {datos.licencias.length === 0 ? "Todavía no hay licencias registradas." : "Ningún resultado con estos filtros."}
                </td>
              </tr>
            )}
            {visibles.map((l) => (
              <tr
                key={l.id}
                data-testid={`licencia-${l.id}`}
                tabIndex={0}
                onClick={() => setAbiertaId(l.id)}
                onKeyDown={(e) => e.key === "Enter" && setAbiertaId(l.id)}
                className={cn("cursor-pointer hover:bg-muted/40", !l.activa && "opacity-60")}
              >
                <td className={TD}>
                  <span className="block font-medium">{l.nombre}</span>
                  <span className="block text-xs text-muted-foreground">{[l.fabricante, l.familia === "office365" && "Office 365"].filter(Boolean).join(" · ") || "—"}</span>
                </td>
                <td className={TD}>{TIPOS_LICENCIA[l.tipo]}</td>
                <td className={TD}>
                  <Puestos licencia={l} />
                </td>
                <td className={TD}>
                  <span className="block whitespace-nowrap">{textoCosto(costoLicencia(l, enUso(l)), l.moneda, l.frecuencia)}</span>
                  {l.frecuencia !== "unico" && <span className="block text-xs whitespace-nowrap text-muted-foreground">≈ {formatoRD(mensualLicencia(l, datos.tasaUsd))} / mes</span>}
                </td>
                <td className={TD}>
                  <Renovacion fecha={l.renovacion} hoy={hoy} />
                </td>
                <td className={TD}>
                  {!l.activa ? (
                    <Insignia tono="grey">Inactiva</Insignia>
                  ) : l.asignadas.porLiberar > 0 ? (
                    <Insignia tono="bad">{l.asignadas.porLiberar} por liberar</Insignia>
                  ) : (
                    <Insignia tono="ok">Activa</Insignia>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {abierta && (
        <LicenciaPanel
          key={abierta.id}
          licencia={abierta}
          asignaciones={datos.asignaciones.filter((a) => a.licenciaId === abierta.id)}
          contactos={contactos}
          activos={activos}
          tasaUsd={datos.tasaUsd}
          permisos={permisos}
          onCerrar={() => setAbiertaId(null)}
          onEditar={() => {
            // One modal at a time: the form takes the drawer's place and gives it back on save.
            setAbiertaId(null);
            setFormulario({ licencia: abierta });
          }}
          onCambio={recargar}
        />
      )}
      {formulario && (
        <LicenciaFormDialog
          licencia={formulario.licencia}
          empresas={empresas}
          puedeBorrar={permisos.borrar}
          onCerrar={() => setFormulario(null)}
          onGuardada={(id) => {
            setFormulario(null);
            void recargar().then(() => setAbiertaId(id));
          }}
        />
      )}
    </div>
  );
}

function Kpi({ titulo, valor, nota }: { titulo: string; valor: string; nota: string }) {
  return (
    <div className="rounded-xl border bg-card px-3.5 py-3 shadow-sm">
      <span className="block text-xs text-muted-foreground">{titulo}</span>
      <span data-testid={`kpi-${sinAcentos(titulo).replace(/\s+/g, "-")}`} className="block text-2xl font-semibold tabular-nums">
        {valor}
      </span>
      <span className="block truncate text-xs text-muted-foreground">{nota}</span>
    </div>
  );
}

function Puestos({ licencia }: { licencia: Licencia }) {
  const u = usoPuestos(licencia);
  if (u.total === null) return <span className="text-xs text-muted-foreground">{u.usados} · sin límite</span>;
  const color = u.tono === "bad" ? "bg-red-600" : u.tono === "warn" ? "bg-amber-500" : "bg-[#04B1AF]";
  return (
    <span className="flex items-center gap-2 text-xs whitespace-nowrap">
      <span className="tabular-nums">
        {u.usados} / {u.total}
      </span>
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span data-testid="barra-puestos" data-tono={u.tono} className={cn("block h-full rounded-full", color)} style={{ width: `${u.pct}%` }} />
      </span>
      {u.agotada && <Insignia tono="bad">Agotada</Insignia>}
    </span>
  );
}

function Renovacion({ fecha, hoy }: { fecha: string | null; hoy: string }) {
  const dias = diasParaRenovar(fecha, hoy);
  if (dias === null) return <span className="text-muted-foreground">—</span>;
  const texto = dias < 0 ? `venció hace ${-dias} ${dias === -1 ? "día" : "días"}` : dias === 0 ? "hoy" : `en ${dias} ${dias === 1 ? "día" : "días"}`;
  return (
    <span className="block whitespace-nowrap">
      {fechaDia(fecha)}
      <span className={cn("block text-xs", dias < 0 ? "font-medium text-red-600" : dias <= 15 ? "font-medium text-amber-600" : "text-muted-foreground")}>{texto}</span>
    </span>
  );
}
