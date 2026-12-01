"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { FRECUENCIAS, MONEDAS, type Frecuencia, type Moneda } from "@/lib/inventario/costos";
import type { Empresa } from "@/lib/inventario/tipos";
import { borrarLicencia, guardarLicencia } from "./actions";
import { COSTOS_BASE, FAMILIAS, TIPOS_LICENCIA, type CostoBase, type FamiliaLicencia, type Licencia, type TipoLicencia } from "./modelo";

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

function Campo({ etiqueta, children, ancho }: { etiqueta: string; children: React.ReactNode; ancho?: boolean }) {
  return (
    <label className={ancho ? "space-y-1 sm:col-span-2" : "space-y-1"}>
      <span className="text-xs font-medium text-muted-foreground">{etiqueta}</span>
      {children}
    </label>
  );
}

// New license or edit one: the product, how its seats are counted and its
// fixed cost (amount, currency and how often it's paid).
export function LicenciaFormDialog({
  licencia,
  empresas,
  puedeBorrar,
  onCerrar,
  onGuardada,
}: {
  licencia: Licencia | null;
  empresas: Empresa[];
  puedeBorrar: boolean;
  onCerrar: () => void;
  /** id = the saved license; null when it was deleted. */
  onGuardada: (id: string | null) => void;
}) {
  const [f, setF] = useState({
    nombre: licencia?.nombre ?? "",
    fabricante: licencia?.fabricante ?? "",
    familia: (licencia?.familia ?? "otra") as FamiliaLicencia,
    tipo: (licencia?.tipo ?? "por_usuario") as TipoLicencia,
    puestos: licencia?.puestos != null ? String(licencia.puestos) : "",
    costo: licencia ? String(licencia.costo) : "",
    costoBase: (licencia?.costoBase ?? "por_puesto") as CostoBase,
    moneda: (licencia?.moneda ?? "USD") as Moneda,
    frecuencia: (licencia?.frecuencia ?? "mensual") as Frecuencia,
    renovacion: licencia?.renovacion ?? "",
    proveedor: licencia?.proveedor ?? "",
    companyId: licencia?.companyId ?? "",
    notas: licencia?.notas ?? "",
    activa: licencia?.activa ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const poner = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((v) => ({ ...v, [k]: e.target.value }));

  function elegirFamilia(e: React.ChangeEvent<HTMLSelectElement>) {
    const familia = e.target.value as FamiliaLicencia;
    // Office 365 is always Microsoft's: save typing it.
    setF((v) => ({ ...v, familia, fabricante: familia === "office365" && !v.fabricante.trim() ? "Microsoft" : v.fabricante }));
  }

  function guardar() {
    setError(null);
    const costo = f.costo.trim() ? Number(f.costo.replace(/,/g, "")) : 0;
    const puestos = f.puestos.trim() ? Number(f.puestos) : null;
    if (!f.nombre.trim()) return setError("Escribe el nombre de la licencia.");
    if (!Number.isFinite(costo) || costo < 0) return setError("El costo no es válido.");
    if (puestos !== null && (!Number.isInteger(puestos) || puestos < 0)) return setError("Los puestos deben ser un número entero.");
    iniciar(async () => {
      const r = await guardarLicencia({
        id: licencia?.id,
        nombre: f.nombre,
        fabricante: f.fabricante,
        familia: f.familia,
        tipo: f.tipo,
        puestos,
        costo,
        costoBase: f.costoBase,
        moneda: f.moneda,
        frecuencia: f.frecuencia,
        renovacion: f.renovacion || null,
        proveedor: f.proveedor,
        companyId: f.companyId || null,
        notas: f.notas,
        activa: f.activa,
      });
      if (r.error || !r.id) return setError(r.error ?? "No se pudo guardar la licencia.");
      mostrarGuardado(licencia ? "Licencia actualizada" : "Licencia creada");
      onGuardada(r.id);
    });
  }

  function borrar() {
    if (!licencia || !window.confirm(`¿Borrar la licencia ${licencia.nombre}? Esta acción no se puede deshacer.`)) return;
    iniciar(async () => {
      const r = await borrarLicencia(licencia.id);
      if (r.error) return setError(r.error);
      mostrarGuardado("Licencia borrada");
      onGuardada(null);
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{licencia ? "Editar licencia" : "Nueva licencia"}</DialogTitle>
          <DialogDescription>El producto, sus puestos y su costo fijo para contemplarlo en el presupuesto.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Nombre" ancho>
            <input className={CAMPO} value={f.nombre} onChange={poner("nombre")} placeholder="Microsoft 365 Business Standard, Typeform, Adobe…" />
          </Campo>
          <Campo etiqueta="Fabricante">
            <input className={CAMPO} value={f.fabricante} onChange={poner("fabricante")} />
          </Campo>
          <Campo etiqueta="Familia">
            <select className={CAMPO} value={f.familia} onChange={elegirFamilia}>
              {(Object.keys(FAMILIAS) as FamiliaLicencia[]).map((k) => (
                <option key={k} value={k}>
                  {FAMILIAS[k]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Tipo">
            <select className={CAMPO} value={f.tipo} onChange={poner("tipo")}>
              {(Object.keys(TIPOS_LICENCIA) as TipoLicencia[]).map((k) => (
                <option key={k} value={k}>
                  {TIPOS_LICENCIA[k]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Puestos comprados">
            <input className={CAMPO} type="number" min={0} step={1} inputMode="numeric" value={f.puestos} onChange={poner("puestos")} placeholder="Sin límite" />
          </Campo>
          <Campo etiqueta="Costo">
            <input className={CAMPO} inputMode="decimal" value={f.costo} onChange={poner("costo")} placeholder="0.00" />
          </Campo>
          <Campo etiqueta="Costo base">
            <select className={CAMPO} value={f.costoBase} onChange={poner("costoBase")}>
              {(Object.keys(COSTOS_BASE) as CostoBase[]).map((k) => (
                <option key={k} value={k}>
                  {COSTOS_BASE[k]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Moneda">
            <select className={CAMPO} value={f.moneda} onChange={poner("moneda")}>
              {(Object.keys(MONEDAS) as Moneda[]).map((k) => (
                <option key={k} value={k}>
                  {MONEDAS[k]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Frecuencia">
            <select className={CAMPO} value={f.frecuencia} onChange={poner("frecuencia")}>
              {(Object.keys(FRECUENCIAS) as Frecuencia[]).map((k) => (
                <option key={k} value={k}>
                  {FRECUENCIAS[k]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Renovación">
            <input className={CAMPO} type="date" value={f.renovacion} onChange={poner("renovacion")} />
          </Campo>
          <Campo etiqueta="Proveedor">
            <input className={CAMPO} value={f.proveedor} onChange={poner("proveedor")} />
          </Campo>
          <Campo etiqueta="Empresa">
            <select className={CAMPO} value={f.companyId} onChange={poner("companyId")}>
              <option value="">—</option>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Notas" ancho>
            <textarea className="min-h-16 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm" value={f.notas} onChange={poner("notas")} />
          </Campo>
          {licencia && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={f.activa} onChange={(e) => setF((v) => ({ ...v, activa: e.target.checked }))} className="size-4 accent-[#036E6C]" />
              Licencia activa (las inactivas no suman al costo)
            </label>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          {licencia && puedeBorrar ? (
            <Button variant="outline" className="text-red-600" disabled={pendiente} onClick={borrar}>
              Borrar
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onCerrar} disabled={pendiente}>
              Cancelar
            </Button>
            <Button className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={guardar} disabled={pendiente}>
              {pendiente ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
