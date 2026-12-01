"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Cloud, Globe, LifeBuoy, Mail, Package, Pencil, Phone, Plus, Search, Server, Settings2, ShieldCheck, Wifi, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { diasParaRenovar, mensualPesos, textoCosto } from "@/lib/inventario/costos";
import { DIAS_AVISO_RENOVACION, TIPOS_SERVICIO, kpisServicios, type Servicio, type TipoServicio } from "@/lib/inventario/servicios";
import { sinAcentos } from "@/lib/inventario/lista";
import { formatoRD } from "@/lib/inventario/valor";
import type { PropsPestanaCostos } from "../costos/props";
import { AjustesCostosDialog } from "../costos/AjustesCostosDialog";
import { fechaDia } from "../piezas";
import { cargarServicios, type DatosServicios } from "./actions";
import { ServicioDialog } from "./ServicioDialog";

// Servicios (user, 2026-12-01): domains, hosting, internet, cloud, support…
// with their fixed cost, so the monthly spending is contemplated and TI sees
// what renews soon. The data loads here with its own server action.

const ICONOS: Record<TipoServicio, LucideIcon> = {
  dominio: Globe,
  hosting: Server,
  correo: Mail,
  internet: Wifi,
  nube: Cloud,
  soporte: LifeBuoy,
  telefonia: Phone,
  seguridad: ShieldCheck,
  otro: Package,
};

const SELECT = "h-9 rounded-lg border border-input bg-background px-2 text-sm";

function Kpi({ titulo, valor, nota, alerta }: { titulo: string; valor: string | number; nota: string; alerta?: boolean }) {
  return (
    <div className={cn("rounded-xl border bg-card px-3.5 py-3 shadow-sm", alerta && "border-amber-300 dark:border-amber-800")}>
      <span className="block text-xs text-muted-foreground">{titulo}</span>
      <span className="block text-2xl font-semibold tabular-nums">{valor}</span>
      <span className="block truncate text-xs text-muted-foreground">{nota}</span>
    </div>
  );
}

function Renovacion({ s, hoy }: { s: Servicio; hoy: string }) {
  const dias = diasParaRenovar(s.renovacion, hoy);
  if (dias === null) return <span className="text-muted-foreground">—</span>;
  const tono = dias < 0 ? "text-red-600 dark:text-red-400" : dias <= DIAS_AVISO_RENOVACION ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground";
  const texto = dias < 0 ? `venció hace ${-dias} ${dias === -1 ? "día" : "días"}` : dias === 0 ? "hoy" : `en ${dias} ${dias === 1 ? "día" : "días"}`;
  return (
    <div className="space-y-0.5">
      <p className="whitespace-nowrap">{fechaDia(s.renovacion)}</p>
      <p className={cn("text-xs font-medium whitespace-nowrap", tono)}>{texto}</p>
      {s.renovacionAutomatica && (
        <span className="inline-flex rounded-full bg-[#04B1AF]/12 px-2 py-0.5 text-[11px] font-medium text-[#036E6C] dark:text-[#5fd6c6]">Automática</span>
      )}
    </div>
  );
}

export function ServiciosTab({ permisos, contactos, empresas }: PropsPestanaCostos) {
  const [datos, setDatos] = useState<DatosServicios | null | undefined>(undefined);
  const [q, setQ] = useState("");
  const [tipo, setTipo] = useState<"" | TipoServicio>("");
  const [empresaId, setEmpresaId] = useState("");
  const [inactivos, setInactivos] = useState(false);
  const [editando, setEditando] = useState<{ servicio: Servicio | null } | null>(null);
  const [ajustesAbierto, setAjustesAbierto] = useState(false);

  const recargar = useCallback(() => {
    return cargarServicios().then(setDatos);
  }, []);
  useEffect(() => {
    let vivo = true;
    cargarServicios().then((d) => vivo && setDatos(d));
    return () => {
      vivo = false;
    };
  }, []);

  const empresaDe = useMemo(() => new Map(empresas.map((e) => [e.id, e.nombre])), [empresas]);
  const contactoDe = useMemo(() => new Map(contactos.map((c) => [c.id, c.nombre])), [contactos]);
  const departamentoDe = useMemo(() => new Map((datos?.departamentos ?? []).map((d) => [d.id, d.nombre])), [datos]);

  const visibles = useMemo(() => {
    const t = sinAcentos(q.trim());
    return (datos?.servicios ?? []).filter(
      (s) =>
        (inactivos || s.activo) &&
        (!tipo || s.tipo === tipo) &&
        (!empresaId || s.empresaId === empresaId) &&
        (!t || sinAcentos(`${s.nombre} ${s.proveedor ?? ""} ${s.referencia ?? ""}`).includes(t)),
    );
  }, [datos, q, tipo, empresaId, inactivos]);

  if (datos === undefined) return <p className="text-sm text-muted-foreground">Cargando servicios…</p>;
  if (datos === null) return <p className="text-sm text-muted-foreground">No tienes acceso a los servicios.</p>;

  const { tasaUsd } = datos.ajustes;
  const k = kpisServicios(datos.servicios, tasaUsd, datos.hoy);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Kpi titulo="Servicios activos" valor={k.activos} nota={`${datos.servicios.length - k.activos} inactivos`} />
        <Kpi titulo="Costo mensual" valor={formatoRD(k.mensual)} nota={`RD$/mes · US$ a RD$ ${tasaUsd}`} />
        <Kpi titulo="Costo anual" valor={formatoRD(k.anual)} nota="Costo mensual × 12" />
        <Kpi titulo={`Por renovar (${DIAS_AVISO_RENOVACION} días)`} valor={k.porRenovar} nota="Incluye las vencidas" alerta={k.porRenovar > 0} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nombre, proveedor o referencia…"
            aria-label="Buscar servicios"
            className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
          />
        </label>
        <select aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value as "" | TipoServicio)} className={SELECT}>
          <option value="">Todos los tipos</option>
          {(Object.keys(TIPOS_SERVICIO) as TipoServicio[]).map((t) => (
            <option key={t} value={t}>
              {TIPOS_SERVICIO[t]}
            </option>
          ))}
        </select>
        <select aria-label="Empresa" value={empresaId} onChange={(e) => setEmpresaId(e.target.value)} className={SELECT}>
          <option value="">Todas las empresas</option>
          {empresas.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nombre}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <input type="checkbox" checked={inactivos} onChange={(e) => setInactivos(e.target.checked)} />
          Incluir inactivos
        </label>
        <span className="ml-auto flex flex-wrap gap-2">
          {permisos.administrar && (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setAjustesAbierto(true)}>
              <Settings2 className="size-4" aria-hidden />
              Tasa y ajuste
            </Button>
          )}
          {permisos.editar && (
            <Button size="sm" className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={() => setEditando({ servicio: null })}>
              <Plus className="size-4" aria-hidden />
              Nuevo servicio
            </Button>
          )}
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Servicio</th>
              <th className="px-3 py-2 font-medium">Proveedor</th>
              <th className="px-3 py-2 font-medium">Empresa / Departamento</th>
              <th className="px-3 py-2 font-medium">Costo</th>
              <th className="px-3 py-2 font-medium">Renovación</th>
              <th className="px-3 py-2 font-medium">Responsable</th>
              {permisos.editar && <th className="w-10 px-3 py-2" aria-label="Acciones" />}
            </tr>
          </thead>
          <tbody className="divide-y">
            {visibles.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                  {datos.servicios.length === 0 ? "Todavía no hay servicios registrados." : "Ningún servicio coincide con los filtros."}
                </td>
              </tr>
            )}
            {visibles.map((s) => {
              const Icono = ICONOS[s.tipo] ?? Package;
              // RD$ per month only adds information when the cost isn't already RD$ monthly.
              const equivalente = s.frecuencia !== "unico" && (s.moneda === "USD" || s.frecuencia === "anual");
              return (
                <tr key={s.id} className={cn("align-top", !s.activo && "opacity-60")}>
                  <td className="px-3 py-2.5">
                    <div className="flex items-start gap-2.5">
                      <span
                        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]"
                        title={TIPOS_SERVICIO[s.tipo]}
                      >
                        <Icono className="size-4" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium">
                          {s.nombre}
                          {!s.activo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(inactivo)</span>}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {TIPOS_SERVICIO[s.tipo]}
                          {s.referencia && ` · ${s.referencia}`}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">{s.proveedor ?? <span className="text-muted-foreground">—</span>}</td>
                  <td className="px-3 py-2.5">
                    <p>{(s.empresaId && empresaDe.get(s.empresaId)) || <span className="text-muted-foreground">—</span>}</p>
                    <p className="text-xs text-muted-foreground">{(s.departamentoId && departamentoDe.get(s.departamentoId)) || "General"}</p>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <p className="tabular-nums">{textoCosto(s.costo, s.moneda, s.frecuencia)}</p>
                    {equivalente && (
                      <p className="text-xs text-muted-foreground tabular-nums">≈ {formatoRD(mensualPesos(s.costo, s.moneda, s.frecuencia, tasaUsd))} / mes</p>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <Renovacion s={s} hoy={datos.hoy} />
                  </td>
                  <td className="px-3 py-2.5">{(s.responsableId && contactoDe.get(s.responsableId)) || <span className="text-muted-foreground">—</span>}</td>
                  {permisos.editar && (
                    <td className="px-3 py-2.5">
                      <Button type="button" size="icon-sm" variant="ghost" aria-label={`Editar ${s.nombre}`} title="Editar servicio" onClick={() => setEditando({ servicio: s })}>
                        <Pencil className="size-4" />
                      </Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editando && (
        <ServicioDialog
          servicio={editando.servicio}
          empresas={empresas}
          departamentos={datos.departamentos}
          contactos={contactos}
          puedeBorrar={permisos.administrar}
          onCerrar={() => setEditando(null)}
          onGuardado={recargar}
        />
      )}
      {ajustesAbierto && <AjustesCostosDialog ajustes={datos.ajustes} onCerrar={() => setAjustesAbierto(false)} onGuardado={recargar} />}
    </div>
  );
}
