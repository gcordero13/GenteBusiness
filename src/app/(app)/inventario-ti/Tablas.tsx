"use client";

import { FileText, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { garantia } from "@/lib/inventario/valor";
import { haceDias } from "@/lib/inventario/inactivos";
import type { Activo, ActaResumen, Contacto } from "@/lib/inventario/tipos";
import { Avatar, diasDesde, fecha, IconoActivo, Insignia, InsigniaAcuse, InsigniaEstado } from "./piezas";

// The three lists of the inventory: assets, people and acts.

const TH = "px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground";
const TD = "px-3 py-2.5 align-middle text-sm";

function Vacio({ columnas }: { columnas: number }) {
  return (
    <tr>
      <td colSpan={columnas} className="p-10 text-center text-sm text-muted-foreground">
        Ningún resultado con estos filtros.
      </td>
    </tr>
  );
}

function Contenedor({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
      <table className="w-full min-w-[900px] border-collapse">{children}</table>
    </div>
  );
}

function BarraGarantia({ activo }: { activo: Activo }) {
  if (activo.estado === "archivado") return <span className="text-muted-foreground">—</span>;
  const g = garantia(activo.fechaCompra, activo.garantiaMeses);
  if (!g) return <span className="text-muted-foreground">—</span>;
  const color = g.tono === "ok" ? "bg-emerald-600" : g.tono === "warn" ? "bg-amber-500" : "bg-red-600";
  return (
    <span className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span className={cn("block h-full rounded-full", color)} style={{ width: `${g.pct}%` }} />
      </span>
      {g.texto}
    </span>
  );
}

export function TablaActivos({
  activos,
  contactos,
  onAbrir,
}: {
  activos: Activo[];
  contactos: Map<string, Contacto>;
  onAbrir: (id: string) => void;
}) {
  return (
    <Contenedor>
      <thead className="border-b bg-muted/40">
        <tr>
          <th className={TH}>Activo</th>
          <th className={TH}>Etiqueta</th>
          <th className={TH}>Estado</th>
          <th className={TH}>Asignado a</th>
          <th className={TH}>Acuse</th>
          <th className={TH}>Ubicación</th>
          <th className={TH}>Garantía</th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {activos.length === 0 && <Vacio columnas={7} />}
        {activos.map((a) => {
          const persona = a.contactoId ? contactos.get(a.contactoId) : undefined;
          const detalle = [a.modelo, a.mac, a.imei && `IMEI ${a.imei}`].filter(Boolean).join(" · ");
          return (
            <tr
              key={a.id}
              tabIndex={0}
              onClick={() => onAbrir(a.id)}
              onKeyDown={(e) => e.key === "Enter" && onAbrir(a.id)}
              className="cursor-pointer transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
            >
              <td className={TD}>
                <span className="flex min-w-0 items-center gap-2.5">
                  <IconoActivo icono={a.icono} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{a.nombre}</span>
                    {detalle && <span className="block truncate text-xs text-muted-foreground">{detalle}</span>}
                  </span>
                </span>
              </td>
              <td className={cn(TD, "font-mono text-xs")}>{a.etiqueta}</td>
              <td className={TD}>
                <InsigniaEstado estado={a.estado} />
              </td>
              <td className={TD}>
                {persona ? (
                  <span className="flex items-center gap-2">
                    <Avatar nombre={persona.nombre} />
                    <span className="truncate">{persona.nombre}</span>
                    {!persona.activo && <Insignia tono="bad">Inactivo</Insignia>}
                  </span>
                ) : a.puesto ? (
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <MapPin className="size-3.5" aria-hidden />
                    {a.puesto}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
              <td className={TD}>
                <InsigniaAcuse acuse={a.acuse} />
              </td>
              <td className={TD}>
                <span className="block">{a.ubicacion ?? "—"}</span>
                {a.empresa && <span className="block text-xs text-muted-foreground">{a.empresa}</span>}
              </td>
              <td className={TD}>
                <BarraGarantia activo={a} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </Contenedor>
  );
}

export interface FilaPersonaVista {
  contacto: Contacto;
  equipos: Activo[];
  acusePendiente: boolean;
}

export function TablaPersonas({
  filas,
  puedeRetirar,
  onAbrir,
  onRetirar,
}: {
  filas: FilaPersonaVista[];
  puedeRetirar: boolean;
  onAbrir: (id: string) => void;
  onRetirar: (id: string) => void;
}) {
  return (
    <Contenedor>
      <thead className="border-b bg-muted/40">
        <tr>
          <th className={TH}>Persona</th>
          <th className={TH}>Departamento</th>
          <th className={TH}>Extensión</th>
          <th className={TH}>Estado</th>
          <th className={TH}>Equipos asignados</th>
          <th className={TH}>Acuse</th>
          <th className={TH}>
            <span className="sr-only">Acciones</span>
          </th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {filas.length === 0 && <Vacio columnas={7} />}
        {filas.map(({ contacto: c, equipos, acusePendiente }) => {
          const dias = diasDesde(c.inactivoDesde);
          return (
            <tr
              key={c.id}
              tabIndex={0}
              onClick={() => onAbrir(c.id)}
              onKeyDown={(e) => e.key === "Enter" && onAbrir(c.id)}
              className="cursor-pointer transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
            >
              <td className={TD}>
                <span className="flex items-center gap-2.5">
                  <Avatar nombre={c.nombre} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{c.nombre}</span>
                    {c.puesto && <span className="block truncate text-xs text-muted-foreground">{c.puesto}</span>}
                  </span>
                </span>
              </td>
              <td className={TD}>
                <span className="block">{c.departamento ?? "—"}</span>
                {c.empresa && <span className="block text-xs text-muted-foreground">{c.empresa}</span>}
              </td>
              <td className={cn(TD, "tabular-nums")}>{c.extension ?? "—"}</td>
              <td className={TD}>
                {c.activo ? <Insignia tono="ok">Activo</Insignia> : <Insignia tono="bad">Inactivo {haceDias(dias)}</Insignia>}
              </td>
              <td className={TD}>
                {equipos.length === 0 ? (
                  <span className="text-muted-foreground">—</span>
                ) : (
                  <span className="flex items-center gap-1">
                    {equipos.slice(0, 5).map((e) => (
                      <IconoActivo key={e.id} icono={e.icono} className="size-7" />
                    ))}
                    <span className="ml-1 text-xs text-muted-foreground tabular-nums">{equipos.length}</span>
                  </span>
                )}
              </td>
              <td className={TD}>{equipos.length === 0 ? <span className="text-muted-foreground">—</span> : <InsigniaAcuse acuse={acusePendiente ? "pendiente" : "firmado"} />}</td>
              <td className={cn(TD, "text-right")}>
                {puedeRetirar && !c.activo && equipos.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRetirar(c.id);
                    }}
                    className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    Retirar
                  </button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </Contenedor>
  );
}

export function TablaActas({ actas }: { actas: ActaResumen[] }) {
  return (
    <Contenedor>
      <thead className="border-b bg-muted/40">
        <tr>
          <th className={TH}>Acuse</th>
          <th className={TH}>Tipo</th>
          <th className={TH}>Persona</th>
          <th className={TH}>Equipos</th>
          <th className={TH}>Fecha</th>
          <th className={TH}>Estado</th>
          <th className={TH}>
            <span className="sr-only">Ver</span>
          </th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {actas.length === 0 && <Vacio columnas={7} />}
        {actas.map((a) => (
          <tr key={a.id} className="hover:bg-muted/40">
            <td className={cn(TD, "font-mono text-xs")}>{a.numero}</td>
            <td className={TD}>{a.tipo === "entrega" ? "Entrega" : "Devolución"}</td>
            <td className={TD}>
              <span className="flex items-center gap-2">
                <Avatar nombre={a.persona} />
                {a.persona}
              </span>
            </td>
            <td className={cn(TD, "tabular-nums")}>{a.equipos}</td>
            <td className={TD}>{fecha(a.fecha)}</td>
            <td className={TD}>{a.estado === "firmado" ? <Insignia tono="ok">Firmado</Insignia> : <Insignia tono="warn">Pendiente de firma</Insignia>}</td>
            <td className={cn(TD, "text-right")}>
              <a href={`/acuses/${a.id}`} className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted">
                <FileText className="size-3.5" aria-hidden />
                Ver acuse
              </a>
            </td>
          </tr>
        ))}
      </tbody>
    </Contenedor>
  );
}
