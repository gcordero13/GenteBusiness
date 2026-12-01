"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import type { DatosVenta } from "@/lib/venta/tipos";
import { Catalogo, MisCompras } from "./Catalogo";
import { Solicitudes } from "./Solicitudes";
import { Publicar } from "./Publicar";
import { Ventas } from "./Ventas";
import { plural } from "./piezas";

export type PestanaColaborador = "catalogo" | "mis-compras";
export type PestanaAdmin = "solicitudes" | "publicar" | "ventas" | "vista";
export type Pestana = PestanaColaborador | PestanaAdmin;

const PESTANAS_ADMIN: PestanaAdmin[] = ["solicitudes", "publicar", "ventas", "vista"];

/** Keeps the address bar in step so a reload (or a shared link) opens the same thing. */
function ponerEnUrl(cambios: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(cambios)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  window.history.replaceState(null, "", url);
}

const esAdmin = (t: Pestana): t is PestanaAdmin => (PESTANAS_ADMIN as string[]).includes(t);

/**
 * Venta de activos (Fase A, user 2026-12-01). Everyone sees the catalog and
 * their own purchases; TI and approvers also get the administration side,
 * which opens by default since that's what they come here for.
 */
export function VentaWorkspace({
  datos,
  tabInicial,
  publicacionInicial = null,
  activoInicial = null,
}: {
  datos: DatosVenta;
  tabInicial: Pestana | null;
  publicacionInicial?: string | null;
  activoInicial?: string | null;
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
    // The default tab of each side stays out of the URL; ?activo= only made sense on arrival.
    ponerEnUrl({ tab: t === (admin ? "solicitudes" : "catalogo") ? null : t, publicacion, activo: null });
  }

  const anio = new Date().getFullYear();
  const abiertas = admin?.publicaciones.filter((p) => p.estado === "abierta") ?? [];
  const solicitudesActivas = abiertas.reduce((s, p) => s + p.solicitudes.filter((x) => x.estado === "activa").length, 0);

  return (
    <div className="space-y-4">
      {admin && (
        <div role="radiogroup" aria-label="Vista" className="flex w-fit gap-0.5 rounded-xl border bg-card p-1 shadow-sm">
          {(
            [
              ["colaborador", "Vista colaborador"],
              ["admin", "Vista administración"],
            ] as const
          ).map(([clave, label]) => (
            <button
              key={clave}
              type="button"
              role="radio"
              aria-checked={vista === clave}
              onClick={() => vista !== clave && cambiarTab(clave === "admin" ? "solicitudes" : "catalogo")}
              className={cn(
                "inline-flex h-8 items-center rounded-lg px-3 text-sm transition-colors",
                vista === clave ? "bg-[#036E6C] font-semibold text-white" : "font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {vista === "admin" && admin && (
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <Kpi titulo="Publicados ahora" valor={String(admin.kpis.publicados)} nota={`${plural(admin.kpis.solicitudes, "solicitud recibida", "solicitudes recibidas")}`} />
          <Kpi titulo="Por aprobar" valor={String(admin.kpis.porAprobar)} nota="ventas adjudicadas" />
          <Kpi titulo={`Vendidos en ${anio}`} valor={String(admin.kpis.vendidosAnio)} nota="equipos entregados" />
          <Kpi titulo={`Recuperado en ${anio}`} valor={formatoRD(admin.kpis.recuperadoAnio)} nota="por descuento de nómina" />
        </div>
      )}

      <div role="tablist" aria-label="Secciones" className="flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-muted p-1 sm:w-fit">
        {(vista === "admin" && admin
          ? [
              { key: "solicitudes", label: "Solicitudes", n: solicitudesActivas },
              { key: "publicar", label: "Publicar equipos", n: admin.elegibles.length },
              { key: "ventas", label: "Ventas", n: admin.ventas.length },
              { key: "vista", label: "Vista del catálogo", n: datos.catalogo.length },
            ]
          : [
              { key: "catalogo", label: "Catálogo", n: datos.catalogo.length },
              { key: "mis-compras", label: "Mis compras", n: datos.misSolicitudes.length + datos.misCompras.length },
            ]
        ).map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            id={`tab-${p.key}`}
            aria-selected={tab === p.key}
            onClick={() => cambiarTab(p.key as Pestana)}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm whitespace-nowrap transition-colors",
              tab === p.key ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
            )}
          >
            {p.label}
            <span className="tabular-nums opacity-70">{p.n}</span>
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "catalogo" && <Catalogo publicaciones={datos.catalogo} esColaborador={datos.esColaborador} />}
        {tab === "mis-compras" && <MisCompras solicitudes={datos.misSolicitudes} compras={datos.misCompras} />}
        {admin && tab === "solicitudes" && <Solicitudes publicaciones={admin.publicaciones} resaltada={resaltada} />}
        {admin && tab === "publicar" && <Publicar elegibles={admin.elegibles} ajustes={admin.ajustes} resaltado={activoInicial} />}
        {admin && tab === "ventas" && <Ventas ventas={admin.ventas} />}
        {admin && tab === "vista" && (
          <Catalogo publicaciones={datos.catalogo} esColaborador={false} modo="admin" onVerSolicitudes={(id) => cambiarTab("solicitudes", id)} />
        )}
      </div>
    </div>
  );
}

function Kpi({ titulo, valor, nota }: { titulo: string; valor: string; nota: string }) {
  return (
    <div className="rounded-xl border bg-card px-3.5 py-3 shadow-sm">
      <span className="block text-xs text-muted-foreground">{titulo}</span>
      <span className="block truncate text-2xl font-semibold tabular-nums">{valor}</span>
      <span className="block truncate text-xs text-muted-foreground">{nota}</span>
    </div>
  );
}
