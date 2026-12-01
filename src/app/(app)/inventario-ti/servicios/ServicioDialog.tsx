"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { FRECUENCIAS, MONEDAS, type Frecuencia, type Moneda } from "@/lib/inventario/costos";
import { TIPOS_SERVICIO, type Departamento, type Servicio, type TipoServicio } from "@/lib/inventario/servicios";
import type { Contacto, Empresa } from "@/lib/inventario/tipos";
import { borrarServicio, guardarServicio } from "./actions";

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

function Campo({ etiqueta, children, ancho }: { etiqueta: string; children: React.ReactNode; ancho?: boolean }) {
  return (
    <label className={ancho ? "space-y-1 sm:col-span-2" : "space-y-1"}>
      <span className="text-xs font-medium text-muted-foreground">{etiqueta}</span>
      {children}
    </label>
  );
}

// New service or edit one. Deleting is for "Administrar"; everyone else who
// edits unticks "Activo" so it stops counting in the costs but stays on record.
export function ServicioDialog({
  servicio,
  empresas,
  departamentos,
  contactos,
  puedeBorrar,
  onCerrar,
  onGuardado,
}: {
  servicio: Servicio | null;
  empresas: Empresa[];
  departamentos: Departamento[];
  contactos: Contacto[];
  puedeBorrar: boolean;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [f, setF] = useState({
    nombre: servicio?.nombre ?? "",
    tipo: (servicio?.tipo ?? "otro") as TipoServicio,
    proveedor: servicio?.proveedor ?? "",
    empresaId: servicio?.empresaId ?? "",
    departamentoId: servicio?.departamentoId ?? "",
    responsableId: servicio?.responsableId ?? "",
    costo: servicio ? String(servicio.costo) : "",
    moneda: (servicio?.moneda ?? "DOP") as Moneda,
    frecuencia: (servicio?.frecuencia ?? "mensual") as Frecuencia,
    renovacion: servicio?.renovacion ?? "",
    renovacionAutomatica: servicio?.renovacionAutomatica ?? true,
    referencia: servicio?.referencia ?? "",
    notas: servicio?.notas ?? "",
    activo: servicio?.activo ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const poner = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((v) => ({ ...v, [k]: e.target.value }));

  // A department of another company would make the budget lie; departments
  // without a company fit any.
  const deps = departamentos.filter((d) => !f.empresaId || !d.empresaId || d.empresaId === f.empresaId);
  // Only active people can be put in charge; the current one stays listed even if deactivated since.
  const responsables = contactos.filter((c) => c.activo || c.id === servicio?.responsableId);

  function guardar() {
    setError(null);
    const costo = f.costo.trim() ? Number(f.costo.replace(/,/g, "")) : 0;
    if (!Number.isFinite(costo) || costo < 0) return setError("El costo no es válido.");
    iniciar(async () => {
      const r = await guardarServicio({ id: servicio?.id, ...f, costo });
      if (r.error) return setError(r.error);
      mostrarGuardado(servicio ? "Servicio actualizado" : "Servicio creado");
      onGuardado();
      onCerrar();
    });
  }

  function borrar() {
    if (!servicio || !window.confirm(`¿Borrar ${servicio.nombre}? Esta acción no se puede deshacer.`)) return;
    iniciar(async () => {
      const r = await borrarServicio(servicio.id);
      if (r.error) return setError(r.error);
      mostrarGuardado("Servicio borrado");
      onGuardado();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{servicio ? `Editar ${servicio.nombre}` : "Nuevo servicio"}</DialogTitle>
          <DialogDescription>El costo fijo del servicio se suma al gasto mensual y al presupuesto. No se registran pagos.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Nombre *">
            <input className={CAMPO} value={f.nombre} onChange={poner("nombre")} placeholder="Dominio gentesb.com" />
          </Campo>
          <Campo etiqueta="Tipo">
            <select className={CAMPO} value={f.tipo} onChange={poner("tipo")}>
              {(Object.keys(TIPOS_SERVICIO) as TipoServicio[]).map((t) => (
                <option key={t} value={t}>
                  {TIPOS_SERVICIO[t]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Proveedor">
            <input className={CAMPO} value={f.proveedor} onChange={poner("proveedor")} placeholder="Claro, GoDaddy, Microsoft…" />
          </Campo>
          <Campo etiqueta="Referencia (cuenta, contrato o dominio)">
            <input className={CAMPO} value={f.referencia} onChange={poner("referencia")} />
          </Campo>
          <Campo etiqueta="Empresa">
            <select
              className={CAMPO}
              value={f.empresaId}
              onChange={(e) => {
                const empresaId = e.target.value;
                setF((v) => {
                  const dep = departamentos.find((d) => d.id === v.departamentoId);
                  const encaja = !dep || !empresaId || !dep.empresaId || dep.empresaId === empresaId;
                  return { ...v, empresaId, departamentoId: encaja ? v.departamentoId : "" };
                });
              }}
            >
              <option value="">Sin empresa</option>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Departamento">
            <select className={CAMPO} value={f.departamentoId} onChange={poner("departamentoId")}>
              <option value="">General (toda la empresa)</option>
              {deps.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Responsable">
            <select className={CAMPO} value={f.responsableId} onChange={poner("responsableId")}>
              <option value="">Sin responsable</option>
              {responsables.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                  {c.activo ? "" : " (inactivo)"}
                </option>
              ))}
            </select>
          </Campo>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Campo etiqueta="Costo">
              <input className={CAMPO} value={f.costo} onChange={poner("costo")} inputMode="decimal" placeholder="0" />
            </Campo>
            <Campo etiqueta="Moneda">
              <select className={CAMPO} value={f.moneda} onChange={poner("moneda")}>
                {(Object.keys(MONEDAS) as Moneda[]).map((m) => (
                  <option key={m} value={m}>
                    {MONEDAS[m]}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          <Campo etiqueta="Frecuencia">
            <select className={CAMPO} value={f.frecuencia} onChange={poner("frecuencia")}>
              {(Object.keys(FRECUENCIAS) as Frecuencia[]).map((fr) => (
                <option key={fr} value={fr}>
                  {FRECUENCIAS[fr]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Renovación">
            <input type="date" className={CAMPO} value={f.renovacion} onChange={poner("renovacion")} />
          </Campo>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={f.renovacionAutomatica} onChange={(e) => setF((v) => ({ ...v, renovacionAutomatica: e.target.checked }))} />
            Renovación automática
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={f.activo} onChange={(e) => setF((v) => ({ ...v, activo: e.target.checked }))} />
            Activo (cuenta en los costos)
          </label>
          <Campo etiqueta="Notas" ancho>
            <textarea className="min-h-16 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm" value={f.notas} onChange={poner("notas")} />
          </Campo>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="gap-2 sm:justify-between">
          {servicio && puedeBorrar ? (
            <Button type="button" variant="ghost" className="text-red-600 hover:text-red-700" onClick={borrar} disabled={pendiente}>
              Borrar
            </Button>
          ) : (
            <span />
          )}
          <span className="flex gap-2">
            <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
              Cancelar
            </Button>
            <Button type="button" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={guardar} disabled={pendiente || !f.nombre.trim()}>
              {pendiente ? "Guardando…" : "Guardar servicio"}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
