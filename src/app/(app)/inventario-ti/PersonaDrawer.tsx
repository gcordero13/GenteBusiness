"use client";

import { AlertTriangle, FileText, LogIn, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { haceDias } from "@/lib/inventario/inactivos";
import { esTelefonoIp } from "@/lib/inventario/lista";
import type { Activo, ActaResumen, Contacto, PermisosInventario } from "@/lib/inventario/tipos";
import { Avatar, diasDesde, fecha, IconoActivo, Insignia, InsigniaAcuse, Panel } from "./piezas";
import { LicenciasPersona } from "./licencias/LicenciasPersona";
import { AccesoriosPersona } from "./stock/AccesoriosPersona";

export function PersonaDrawer({
  contacto: c,
  equipos,
  actas,
  permisos,
  onCerrar,
  onEntregar,
  onRetirar,
  onAbrirActivo,
}: {
  contacto: Contacto;
  equipos: Activo[];
  actas: ActaResumen[];
  permisos: PermisosInventario;
  onCerrar: () => void;
  onEntregar: () => void;
  onRetirar: () => void;
  onAbrirActivo: (id: string) => void;
}) {
  const dias = diasDesde(c.inactivoDesde);
  const ultimaEntrega = actas.find((a) => a.tipo === "entrega");

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta="Detalle de la persona">
      <div className="flex items-start gap-3 border-b px-5 py-4 pr-12">
        <Avatar nombre={c.nombre} className="size-10 text-sm" />
        <div className="min-w-0">
          <DialogTitle className="text-base font-semibold">{c.nombre}</DialogTitle>
          <DialogDescription className="text-xs">
            {[c.puesto, c.departamento, c.empresa, c.extension && `Ext. ${c.extension}`].filter(Boolean).join(" · ") || "Sin datos en la Agenda"}
          </DialogDescription>
        </div>
      </div>

      <div className="space-y-5 px-5 py-4">
        {!c.activo && (
          <div className="flex gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm dark:border-red-900/60 dark:bg-red-950/40">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden />
            <div>
              <p className="font-semibold">Usuario inactivo {c.inactivoDesde ? `desde ${fecha(c.inactivoDesde)} (${haceDias(dias)})` : ""}</p>
              <p className="text-xs text-muted-foreground">
                {equipos.length > 0
                  ? "Las alertas seguirán llegando cada día hasta retirar sus equipos."
                  : "Sin equipos pendientes. Alerta cerrada."}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {permisos.editar && equipos.length > 0 && (
            <Button size="sm" variant={c.activo ? "outline" : "default"} className={c.activo ? "gap-1.5" : "gap-1.5 bg-red-600 text-white hover:bg-red-700"} onClick={onRetirar}>
              <LogOut className="size-4" />
              Retirar equipos
            </Button>
          )}
          {permisos.editar && c.activo && (
            <Button size="sm" className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={onEntregar}>
              <LogIn className="size-4" />
              Entregar equipo
            </Button>
          )}
          {ultimaEntrega && (
            <a href={`/acuses/${ultimaEntrega.id}`} className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[0.8rem] font-medium hover:bg-muted">
              <FileText className="size-4" aria-hidden />
              Acuse de entrega
            </a>
          )}
        </div>

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold">Equipos asignados ({equipos.length})</h3>
          {equipos.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tiene equipos asignados.</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {equipos.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => onAbrirActivo(e.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50">
                    <IconoActivo icono={e.icono} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium">
                        <span className="truncate">{e.nombre}</span>
                        {esTelefonoIp(e) && <Insignia tono="info">Teléfono IP</Insignia>}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {e.etiqueta}
                        {e.modelo && ` · ${e.modelo}`}
                      </span>
                    </span>
                    <InsigniaAcuse acuse={e.acuse} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <AccesoriosPersona contactoId={c.id} />

        <LicenciasPersona contactoId={c.id} />

        {actas.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold">Acuses</h3>
            <ul className="space-y-1.5 text-sm">
              {actas.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2">
                  <a href={`/acuses/${a.id}`} className="font-mono text-xs text-[#036E6C] hover:underline">
                    {a.numero}
                  </a>
                  <span className="text-xs text-muted-foreground">
                    {a.tipo === "entrega" ? "Entrega" : "Devolución"} · {fecha(a.fecha)}
                  </span>
                  {a.estado === "firmado" ? <Insignia tono="ok">Firmado</Insignia> : <Insignia tono="warn">Pendiente</Insignia>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Panel>
  );
}
