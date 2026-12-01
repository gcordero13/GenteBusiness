"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { textoCosto, type Moneda } from "@/lib/inventario/costos";
import { borrarPlan, guardarPlan } from "./actions";
import { textoDatos, type PlanLinea } from "./modelo";

// The editable catalog of line plans ("Administrar"). A plan's price is the
// fixed monthly cost of every line on it, so editing it moves the budget.

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

type Voz = "ilimitados" | "sin_voz" | "cantidad" | "desconocido";

interface Borrador {
  id?: string;
  operador: string;
  nombre: string;
  datosGb: string;
  voz: Voz;
  minutos: string;
  precio: string;
  moneda: Moneda;
  activo: boolean;
}

const VACIO: Borrador = { operador: "", nombre: "", datosGb: "", voz: "cantidad", minutos: "", precio: "", moneda: "DOP", activo: true };

function aBorrador(p: PlanLinea): Borrador {
  return {
    id: p.id,
    operador: p.operador,
    nombre: p.nombre,
    datosGb: p.datosGb == null ? "" : String(p.datosGb),
    voz: p.minutos == null ? "desconocido" : p.minutos === -1 ? "ilimitados" : p.minutos === 0 ? "sin_voz" : "cantidad",
    minutos: p.minutos != null && p.minutos > 0 ? String(p.minutos) : "",
    precio: String(p.precio),
    moneda: p.moneda,
    activo: p.activo,
  };
}

function Campo({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{etiqueta}</span>
      {children}
    </label>
  );
}

export function PlanesDialog({
  planes,
  operadores,
  onCerrar,
  onCambio,
}: {
  planes: PlanLinea[];
  operadores: string[];
  onCerrar: () => void;
  onCambio: () => Promise<void> | void;
}) {
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const poner = (c: Partial<Borrador>) => setBorrador((b) => (b ? { ...b, ...c } : b));

  function guardar() {
    if (!borrador) return;
    const datosGb = borrador.datosGb.trim() === "" ? null : Number(borrador.datosGb);
    const minutos = borrador.voz === "ilimitados" ? -1 : borrador.voz === "sin_voz" ? 0 : borrador.voz === "desconocido" ? null : Number(borrador.minutos);
    if (borrador.voz === "cantidad" && !(Number.isInteger(minutos) && (minutos ?? 0) > 0)) {
      setError("Indica los minutos del plan.");
      return;
    }
    setError(null);
    iniciar(async () => {
      const r = await guardarPlan({
        id: borrador.id,
        operador: borrador.operador,
        nombre: borrador.nombre,
        datosGb,
        minutos,
        precio: Number(borrador.precio),
        moneda: borrador.moneda,
        activo: borrador.activo,
      });
      if (r.error) {
        setError(r.error);
        return;
      }
      mostrarGuardado("Plan guardado");
      setBorrador(null);
      await onCambio();
    });
  }

  function borrar(p: PlanLinea) {
    setError(null);
    iniciar(async () => {
      const r = await borrarPlan(p.id);
      if (r.error) {
        setError(r.error);
        return;
      }
      mostrarGuardado("Plan borrado");
      await onCambio();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 gap-4 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Planes de líneas</DialogTitle>
          <DialogDescription>El precio del plan es el costo fijo mensual de cada línea que lo tiene.</DialogDescription>
        </DialogHeader>

        {borrador ? (
          <div className="space-y-3 rounded-xl border bg-muted/30 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Operador">
                <input value={borrador.operador} onChange={(e) => poner({ operador: e.target.value })} list="planes-operadores" placeholder="Claro, Altice, Viva…" className={CAMPO} />
                <datalist id="planes-operadores">
                  {operadores.map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
              </Campo>
              <Campo etiqueta="Nombre del plan">
                <input value={borrador.nombre} onChange={(e) => poner({ nombre: e.target.value })} placeholder="Ej. Flota 10 GB" className={CAMPO} />
              </Campo>
              <Campo etiqueta="Datos (GB por mes)">
                <input type="number" min={0} step="0.5" value={borrador.datosGb} onChange={(e) => poner({ datosGb: e.target.value })} placeholder="Vacío = no indicado" className={CAMPO} />
              </Campo>
              <Campo etiqueta="Minutos">
                <span className="flex gap-2">
                  <select value={borrador.voz} onChange={(e) => poner({ voz: e.target.value as Voz })} className={CAMPO} aria-label="Tipo de minutos">
                    <option value="cantidad">Cantidad</option>
                    <option value="ilimitados">Ilimitados</option>
                    <option value="sin_voz">Sin voz (solo datos)</option>
                    <option value="desconocido">No indicado</option>
                  </select>
                  {borrador.voz === "cantidad" && (
                    <input type="number" min={1} step={1} value={borrador.minutos} onChange={(e) => poner({ minutos: e.target.value })} aria-label="Cantidad de minutos" className={`${CAMPO} w-28`} />
                  )}
                </span>
              </Campo>
              <Campo etiqueta="Precio mensual">
                <span className="flex gap-2">
                  <select value={borrador.moneda} onChange={(e) => poner({ moneda: e.target.value as Moneda })} className={`${CAMPO} w-24`} aria-label="Moneda">
                    <option value="DOP">RD$</option>
                    <option value="USD">US$</option>
                  </select>
                  <input type="number" min={0} step="0.01" value={borrador.precio} onChange={(e) => poner({ precio: e.target.value })} className={CAMPO} aria-label="Precio" />
                </span>
              </Campo>
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input type="checkbox" checked={borrador.activo} onChange={(e) => poner({ activo: e.target.checked })} className="size-4 accent-[#04B1AF]" />
                Se ofrece (aparece al elegir plan)
              </label>
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setBorrador(null)} disabled={pendiente}>
                Cancelar
              </Button>
              <Button
                size="sm"
                className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
                onClick={guardar}
                disabled={pendiente || !borrador.operador.trim() || !borrador.nombre.trim() || borrador.precio.trim() === ""}
              >
                {pendiente ? "Guardando…" : "Guardar plan"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex justify-between gap-2">
            {error ? (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            ) : (
              <span />
            )}
            <Button size="sm" className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={() => setBorrador(VACIO)}>
              <Plus className="size-4" />
              Nuevo plan
            </Button>
          </div>
        )}

        <ul className="divide-y rounded-xl border">
          {planes.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">Todavía no hay planes. Crea el primero.</li>}
          {planes.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {p.operador} · {p.nombre}
                  {!p.activo && <span className="ml-2 text-xs font-normal text-muted-foreground">(ya no se ofrece)</span>}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {textoDatos(p)} · {textoCosto(p.precio, p.moneda, "mensual")} · {p.lineas} {p.lineas === 1 ? "línea" : "líneas"}
                </span>
              </span>
              <Button size="icon-sm" variant="ghost" aria-label={`Editar ${p.nombre}`} onClick={() => setBorrador(aBorrador(p))} disabled={pendiente}>
                <Pencil className="size-4" />
              </Button>
              {p.lineas === 0 && (
                <Button size="icon-sm" variant="ghost" aria-label={`Borrar ${p.nombre}`} onClick={() => borrar(p)} disabled={pendiente} className="text-red-600 hover:text-red-700">
                  <Trash2 className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
