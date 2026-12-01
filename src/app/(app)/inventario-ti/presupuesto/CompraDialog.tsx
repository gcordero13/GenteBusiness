"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { MONEDAS, type Moneda } from "@/lib/inventario/costos";
import { MESES } from "@/lib/inventario/presupuesto";
import type { Empresa } from "@/lib/inventario/tipos";
import { guardarCapexItem, type CompraCruda, type DatosPresupuesto } from "./actions";

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

function Campo({ etiqueta, children, ancho }: { etiqueta: string; children: React.ReactNode; ancho?: boolean }) {
  return (
    <label className={ancho ? "space-y-1 sm:col-span-2" : "space-y-1"}>
      <span className="text-xs font-medium text-muted-foreground">{etiqueta}</span>
      {children}
    </label>
  );
}

const nombreModelo = (m: { nombre: string; fabricante: string | null }) => [m.fabricante, m.nombre].filter(Boolean).join(" ");

// A purchase TI plans for next year on top of the replacements (new hires,
// a new branch, a server…). Picking a catalog model is optional: it names the
// purchase and brings its category, so the same equipment is called the same.
export function CompraDialog({
  compra,
  anio,
  catalogos,
  empresas,
  onCerrar,
  onGuardado,
}: {
  compra: CompraCruda | null;
  /** The budget year the purchase belongs to. */
  anio: number;
  catalogos: Pick<DatosPresupuesto, "departamentos" | "categorias" | "modelos">;
  empresas: Empresa[];
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [f, setF] = useState({
    descripcion: compra?.descripcion ?? "",
    modeloId: compra?.modeloId ?? "",
    categoriaId: compra?.categoriaId ?? "",
    cantidad: String(compra?.cantidad ?? 1),
    costo: compra ? String(compra.costoUnitario) : "",
    moneda: (compra?.moneda ?? "DOP") as Moneda,
    empresaId: compra?.empresaId ?? "",
    departamentoId: compra?.departamentoId ?? "",
    mes: compra?.mes ? String(compra.mes) : "",
    notas: compra?.notas ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const poner = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((v) => ({ ...v, [k]: e.target.value }));

  // A department of another company would put the purchase in the wrong group.
  const deps = catalogos.departamentos.filter((d) => !f.empresaId || !d.empresaId || d.empresaId === f.empresaId);

  function elegirModelo(modeloId: string) {
    const m = catalogos.modelos.find((x) => x.id === modeloId);
    setF((v) => ({
      ...v,
      modeloId,
      categoriaId: m?.categoriaId ?? v.categoriaId,
      // Only fills an empty description: what TI typed stays.
      descripcion: v.descripcion.trim() || !m ? v.descripcion : nombreModelo(m),
    }));
  }

  function guardar() {
    setError(null);
    const cantidad = Number(f.cantidad);
    if (!Number.isInteger(cantidad) || cantidad < 1) return setError("La cantidad debe ser un número entero mayor que 0.");
    const costo = f.costo.trim() ? Number(f.costo.replace(/,/g, "")) : NaN;
    if (!Number.isFinite(costo) || costo < 0) return setError("Escribe el costo unitario.");
    if (!f.descripcion.trim() && !f.modeloId) return setError("Escribe qué se va a comprar o elige un modelo.");
    iniciar(async () => {
      const r = await guardarCapexItem({
        id: compra?.id,
        anio,
        origen: "planificada",
        descripcion: f.descripcion,
        categoriaId: f.categoriaId || null,
        modeloId: f.modeloId || null,
        cantidad,
        costoUnitario: costo,
        moneda: f.moneda,
        companyId: f.empresaId || null,
        departmentId: f.departamentoId || null,
        mes: f.mes ? Number(f.mes) : null,
        notas: f.notas,
      });
      if (r.error) return setError(r.error);
      mostrarGuardado(compra ? "Compra actualizada" : "Compra agregada");
      onGuardado();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{compra ? "Editar compra planificada" : `Agregar compra · CAPEX ${anio}`}</DialogTitle>
          <DialogDescription>Equipos que se comprarán en {anio} además de la reposición por vida útil.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Descripción" ancho>
            <input className={CAMPO} value={f.descripcion} onChange={poner("descripcion")} placeholder="Laptops para nuevos ingresos" />
          </Campo>
          <Campo etiqueta="Modelo (catálogo, opcional)">
            <select className={CAMPO} value={f.modeloId} onChange={(e) => elegirModelo(e.target.value)}>
              <option value="">Sin modelo</option>
              {catalogos.modelos.map((m) => (
                <option key={m.id} value={m.id}>
                  {nombreModelo(m)}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Categoría">
            <select className={CAMPO} value={f.categoriaId} onChange={poner("categoriaId")}>
              <option value="">Sin categoría</option>
              {catalogos.categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Cantidad">
            <input className={CAMPO} value={f.cantidad} onChange={poner("cantidad")} inputMode="numeric" />
          </Campo>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Campo etiqueta="Costo unitario">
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
          <Campo etiqueta="Empresa">
            <select
              className={CAMPO}
              value={f.empresaId}
              onChange={(e) => {
                const empresaId = e.target.value;
                setF((v) => {
                  const dep = catalogos.departamentos.find((d) => d.id === v.departamentoId);
                  const encaja = !dep || !empresaId || !dep.empresaId || dep.empresaId === empresaId;
                  return { ...v, empresaId, departamentoId: encaja ? v.departamentoId : "" };
                });
              }}
            >
              <option value="">Todas / general</option>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Departamento">
            <select className={CAMPO} value={f.departamentoId} onChange={poner("departamentoId")}>
              <option value="">General</option>
              {deps.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Mes estimado">
            <select className={CAMPO} value={f.mes} onChange={poner("mes")}>
              <option value="">Sin definir (cuenta en enero)</option>
              {MESES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Notas" ancho>
            <textarea className="min-h-16 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm" value={f.notas} onChange={poner("notas")} />
          </Campo>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={guardar} disabled={pendiente}>
            {pendiente ? "Guardando…" : "Guardar compra"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
