"use client";

import { useState } from "react";
import { Eye, HandCoins, Hourglass, Inbox, PackageCheck, PackagePlus, Receipt, Settings2, Store, Tag, User, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import type { DatosVenta } from "@/lib/venta/tipos";
import { Catalogo, MisCompras } from "./Catalogo";
import { Solicitudes } from "./Solicitudes";
import { Publicar } from "./Publicar";
import { Ventas } from "./Ventas";
import { FOCO, plural, ponerEnUrl } from "./piezas";

export type PestanaColaborador = "catalogo" | "mis-compras";
export type PestanaAdmin = "solicitudes" | "publicar" | "ventas" | "vista";
export type Pestana = PestanaColaborador | PestanaAdmin;

const PESTANAS_ADMIN: PestanaAdmin[] = ["solicitudes", "publicar", "ventas", "vista"];

const esAdmin = (t: Pestana): t is PestanaAdmin => (PESTANAS_ADMIN as string[]).includes(t);

/**
 * Venta de activos (Fases A–C, user 2026-12-01). Everyone sees the catalog and
 * their own purchases; TI, approvers and publishers of free articles also get
 * the administration side (a publisher's limited to what they published),
 * which opens by default since that's what they come here for.
 */
export function VentaWorkspace({
  datos,
  tabInicial,
  publicacionInicial = null,
  activoInicial = null,
  ventaInicial = null,
}: {
  datos: DatosVenta;
  tabInicial: Pestana | null;
  publicacionInicial?: string | null;
  activoInicial?: string | null;
  /** `?venta=`: the sale whose panel opens on arrival (links from notifications). */
  ventaInicial?: string | null;
}) {
  const { admin } = datos;
  const [tab, setTab] = useState<Pestana>(() => {
    if (tabInicial && (!esAdmin(tabInicial) || admin)) return tabInicial;
    return admin ? "solicitudes" : "catalogo";
  });
  const [resaltada, setResaltada] = useState<string | null>(publicacionInicial);
  const vista = esAdmin(tab) ? "admin" : "colaborador";

  function cambiarTab(t: Pestana, publicacion: string | null = null) {
    setTab(t);
    setResaltada(publicacion);
    // The default tab of each side stays out of the URL; ?activo= and ?venta= only make sense on their own tab.
    ponerEnUrl({ tab: t === (admin ? "solicitudes" : "catalogo") ? null : t, publicacion, activo: null, venta: null });
  }

  const anio = new Date().getFullYear();
  const abiertas = admin?.publicaciones.filter((p) => p.estado === "abierta") ?? [];
  const solicitudesActivas = abiertas.reduce((s, p) => s + p.solicitudes.filter((x) => x.estado === "activa").length, 0);

  const pestanas: { key: Pestana; label: string; n?: number; icono: LucideIcon }[] =
    vista === "admin" && admin
      ? [
          { key: "solicitudes", label: "Solicitudes", n: solicitudesActivas, icono: Inbox },
          // The count is the inventory waiting to be published, which only TI sees.
          { key: "publicar", label: "Publicar", n: datos.permisos.gestionar ? admin.elegibles.length : undefined, icono: PackagePlus },
          { key: "ventas", label: "Ventas", n: admin.ventas.length, icono: HandCoins },
          { key: "vista", label: "Vista del catálogo", n: datos.catalogo.length, icono: Eye },
        ]
      : [
          { key: "catalogo", label: "Catálogo", n: datos.catalogo.length, icono: Store },
          { key: "mis-compras", label: "Mis compras", n: datos.misSolicitudes.length + datos.misCompras.length, icono: Receipt },
        ];

  return (
    <div className="space-y-5">
      {vista === "admin" && admin && (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Kpi icono={Tag} acento="teal" titulo="Publicados ahora" valor={String(admin.kpis.publicados)} nota={`${plural(admin.kpis.solicitudes, "solicitud recibida", "solicitudes recibidas")}`} />
          <Kpi icono={Hourglass} acento="amber" titulo="Por aprobar" valor={String(admin.kpis.porAprobar)} nota="ventas adjudicadas" />
          <Kpi icono={PackageCheck} acento="emerald" titulo={`Vendidos en ${anio}`} valor={String(admin.kpis.vendidosAnio)} nota="entregados" />
          <Kpi icono={Wallet} acento="navy" titulo={`Recuperado en ${anio}`} valor={formatoRD(admin.kpis.recuperadoAnio)} nota="por descuento de nómina" />
        </div>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Pill segmented control; scrolls sideways on a phone instead of widening the page. */}
        <div role="tablist" aria-label="Secciones" className="flex max-w-full flex-wrap gap-1 rounded-2xl border bg-card p-1 shadow-sm sm:w-fit sm:flex-nowrap sm:overflow-x-auto sm:rounded-full">
          {pestanas.map((p) => {
            const activa = tab === p.key;
            return (
              <button
                key={p.key}
                type="button"
                role="tab"
                id={`tab-${p.key}`}
                aria-selected={activa}
                onClick={() => cambiarTab(p.key)}
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm whitespace-nowrap transition-colors",
                  FOCO,
                  activa ? "bg-[#036E6C] font-semibold text-white shadow-sm" : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <p.icono className="size-4" aria-hidden />
                {p.label}
                {p.n !== undefined && (
                  <span
                    className={cn(
                      "min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold tabular-nums",
                      activa ? "bg-white/20 text-white" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {p.n}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {admin && (
          <div role="radiogroup" aria-label="Vista" className="flex w-fit shrink-0 gap-0.5 rounded-full bg-muted p-1">
            {(
              [
                ["colaborador", "Vista colaborador", User],
                ["admin", "Vista administración", Settings2],
              ] as const
            ).map(([clave, label, Icono]) => (
              <button
                key={clave}
                type="button"
                role="radio"
                aria-checked={vista === clave}
                onClick={() => vista !== clave && cambiarTab(clave === "admin" ? "solicitudes" : "catalogo")}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors",
                  FOCO,
                  vista === clave ? "bg-background font-semibold text-foreground shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                <Icono className="size-3.5" aria-hidden />
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "catalogo" && <Catalogo publicaciones={datos.catalogo} esColaborador={datos.esColaborador} />}
        {tab === "mis-compras" && <MisCompras solicitudes={datos.misSolicitudes} compras={datos.misCompras} />}
        {admin && tab === "solicitudes" && <Solicitudes publicaciones={admin.publicaciones} resaltada={resaltada} categorias={admin.categorias} />}
        {admin && tab === "publicar" && (
          <Publicar
            elegibles={admin.elegibles}
            ajustes={admin.ajustes}
            resaltado={activoInicial}
            puedeInventario={datos.permisos.gestionar}
            categorias={admin.categorias}
            empresas={admin.empresas}
            onVerCatalogo={() => cambiarTab("vista")}
          />
        )}
        {admin && tab === "ventas" && <Ventas ventas={admin.ventas} ventaInicial={ventaInicial} />}
        {admin && tab === "vista" && (
          <Catalogo publicaciones={datos.catalogo} esColaborador={false} modo="admin" onVerSolicitudes={(id) => cambiarTab("solicitudes", id)} />
        )}
      </div>
    </div>
  );
}

const ACENTOS = {
  teal: { icono: "bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]", barra: "bg-[#04B1AF]" },
  amber: { icono: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300", barra: "bg-amber-400" },
  emerald: { icono: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300", barra: "bg-emerald-500" },
  navy: { icono: "bg-[#12264a]/10 text-[#12264a] dark:bg-white/10 dark:text-white", barra: "bg-[#12264a] dark:bg-white/60" },
};

function Kpi({ titulo, valor, nota, icono: Icono, acento }: { titulo: string; valor: string; nota: string; icono: LucideIcon; acento: keyof typeof ACENTOS }) {
  const a = ACENTOS[acento];
  return (
    <div className="relative overflow-hidden rounded-2xl border bg-card px-4 py-3.5 shadow-sm">
      {/* A thin colored edge ties each figure to its color without shouting. */}
      <span className={cn("absolute inset-x-0 top-0 h-0.5", a.barra)} aria-hidden />
      <div className="flex items-start justify-between gap-2">
        <span className="block text-xs font-medium text-muted-foreground">{titulo}</span>
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-xl", a.icono)} aria-hidden>
          <Icono className="size-4" />
        </span>
      </div>
      <span className="-mt-1 block truncate text-2xl font-bold tracking-tight tabular-nums">{valor}</span>
      <span className="block truncate text-xs text-muted-foreground">{nota}</span>
    </div>
  );
}
