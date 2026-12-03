"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { MONEDAS, type Moneda } from "@/lib/inventario/costos";
import { TIPOS_STOCK, type ItemStock, type TipoStock } from "@/lib/inventario/stock";
import { claveModelo, colorDeTexto, sugerirModelos, tipoDeTexto, type ModeloConocido } from "@/lib/inventario/tonerModelo";
import { borrarItem, guardarItem } from "./actions";
import { CamposToner, type ValorToner } from "./CamposToner";

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

// Suggestions only: categories are free text so TI can add its own.
const CATEGORIAS: Record<TipoStock, string[]> = {
  accesorio: ["Mouse", "Teclado", "Headset", "Dock", "Cargador", "Cable", "Adaptador", "Webcam"],
  consumible: ["Tóner", "Tinta", "Papel térmico", "Etiquetas", "Cinta", "Baterías"],
};

const EJEMPLO: Record<TipoStock, { nombre: string; modelo: string; compatible: string }> = {
  accesorio: { nombre: "Mouse inalámbrico", modelo: "Logitech M185", compatible: "" },
  consumible: { nombre: "Tóner HP 58A", modelo: "CF258A", compatible: "HP LaserJet M404" },
};

function Campo({ etiqueta, children, ancho }: { etiqueta: string; children: React.ReactNode; ancho?: boolean }) {
  return (
    <label className={ancho ? "space-y-1 sm:col-span-2" : "space-y-1"}>
      <span className="text-xs font-medium text-muted-foreground">{etiqueta}</span>
      {children}
    </label>
  );
}

// New accessory / consumable or edit one. The stock itself isn't edited here
// once created: it moves through Entrada, Salida, Asignar or an Ajuste so the
// history always explains the number.
//
// Consumables (tóner por modelo, 2026-12-03) also say which printer models
// they fit, their color and type; a hand-typed "Compatible con" suggests the
// model the monitored printers report.
export function StockItemDialog({
  tipo,
  item,
  ubicaciones,
  puedeBorrar,
  modelos = [],
  destacarModelos,
  onCerrar,
  onGuardado,
}: {
  tipo: TipoStock;
  item: ItemStock | null;
  ubicaciones: { id: string; nombre: string }[];
  puedeBorrar: boolean;
  /** Consumables: the models of the monitored printers. */
  modelos?: ModeloConocido[];
  /** Opened from "No coincide con ninguna impresora": the models stand out. */
  destacarModelos?: boolean;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [f, setF] = useState({
    nombre: item?.nombre ?? "",
    categoria: item?.categoria ?? "",
    modelo: item?.modelo ?? "",
    compatibleCon: item?.compatibleCon ?? "",
    unidad: item?.unidad ?? "unidad",
    total: "",
    minimo: item ? String(item.minimo) : "",
    costoUnitario: item?.costoUnitario != null ? String(item.costoUnitario) : "",
    moneda: (item?.moneda ?? "DOP") as Moneda,
    ubicacionId: item?.ubicacionId ?? "",
    proveedor: item?.proveedor ?? "",
    notas: item?.notas ?? "",
    activo: item?.activo ?? true,
  });
  // A saved consumable without color or type takes the one its name or category says (shown, saved only with Guardar).
  const [toner, setToner] = useState<ValorToner>(() => ({
    modelos: item?.modelosImpresora ?? [],
    color: item?.colorToner ?? (item ? (colorDeTexto(item.nombre) ?? "") : ""),
    tipo: item?.tipoSuministro ?? (item ? (tipoDeTexto(`${item.categoria ?? ""} ${item.nombre}`) ?? "") : ""),
  }));
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const esConsumible = tipo === "consumible";
  // While none of its models is a monitored printer's: what "Compatible con" (else the name) probably means.
  const conocidas = new Set(modelos.map((m) => m.clave));
  const sinCoincidir = !toner.modelos.some((m) => conocidas.has(claveModelo(m)));
  const sugerencia = sinCoincidir
    ? [f.compatibleCon, f.nombre].map((texto) => ({ texto, modelos: sugerirModelos(texto, modelos) })).find((x) => x.modelos.length > 0)
    : undefined;
  const poner = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((v) => ({ ...v, [k]: e.target.value }));
  const t = TIPOS_STOCK[tipo];
  const ej = EJEMPLO[tipo];

  function guardar() {
    setError(null);
    const total = f.total.trim() ? Number(f.total) : 0;
    const minimo = f.minimo.trim() ? Number(f.minimo) : 0;
    const costo = f.costoUnitario.trim() ? Number(f.costoUnitario.replace(/,/g, "")) : null;
    if (!item && (!Number.isInteger(total) || total < 0)) return setError("La cantidad inicial debe ser un número entero.");
    if (!Number.isInteger(minimo) || minimo < 0) return setError("El mínimo debe ser un número entero.");
    if (costo !== null && (!Number.isFinite(costo) || costo < 0)) return setError("El costo unitario no es válido.");
    iniciar(async () => {
      const r = await guardarItem({
        id: item?.id,
        tipo,
        ...f,
        total,
        minimo,
        costoUnitario: costo,
        ...(esConsumible ? { modelosImpresora: toner.modelos, colorToner: toner.color, tipoSuministro: toner.tipo } : {}),
      });
      if (r.error) return setError(r.error);
      mostrarGuardado(item ? `${t.singular} actualizado` : `${t.singular} creado`);
      onGuardado();
      onCerrar();
    });
  }

  function borrar() {
    if (!item || !window.confirm(`¿Borrar ${item.nombre}? Si tiene movimientos solo se marcará como inactivo.`)) return;
    iniciar(async () => {
      const r = await borrarItem(item.id);
      if (r.error) return setError(r.error);
      mostrarGuardado(r.desactivado ? "Tiene historial: quedó inactivo" : `${t.singular} borrado`);
      onGuardado();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{item ? `Editar ${item.nombre}` : t.nuevo}</DialogTitle>
          <DialogDescription>
            {tipo === "accesorio"
              ? "Se controla por cantidad: el total incluye las unidades asignadas a personas."
              : "Se controla por cantidad: cada salida descuenta de lo disponible."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Nombre *">
            <input className={CAMPO} value={f.nombre} onChange={poner("nombre")} placeholder={ej.nombre} />
          </Campo>
          <Campo etiqueta="Categoría">
            <input className={CAMPO} value={f.categoria} onChange={poner("categoria")} list={`categorias-${tipo}`} />
            <datalist id={`categorias-${tipo}`}>
              {CATEGORIAS[tipo].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Campo>
          <Campo etiqueta="Modelo">
            <input className={CAMPO} value={f.modelo} onChange={poner("modelo")} placeholder={ej.modelo} />
          </Campo>
          <Campo etiqueta="Compatible con">
            <input className={CAMPO} value={f.compatibleCon} onChange={poner("compatibleCon")} placeholder={ej.compatible || "Opcional"} />
          </Campo>
          {esConsumible && (
            <CamposToner
              conocidos={modelos}
              valor={toner}
              onCambio={setToner}
              sugerencias={sugerencia?.modelos}
              origenSugerencia={sugerencia?.texto}
              destacar={destacarModelos}
              disabled={pendiente}
            />
          )}
          {!item && (
            <Campo etiqueta={tipo === "accesorio" ? "Cantidad total (incluye las asignadas)" : "Cantidad disponible"}>
              <input className={CAMPO} value={f.total} onChange={poner("total")} inputMode="numeric" placeholder="0" />
            </Campo>
          )}
          <Campo etiqueta="Mínimo">
            <input className={CAMPO} value={f.minimo} onChange={poner("minimo")} inputMode="numeric" placeholder="0" />
          </Campo>
          <Campo etiqueta="Unidad">
            <input className={CAMPO} value={f.unidad} onChange={poner("unidad")} placeholder="unidad, caja, rollo…" />
          </Campo>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Campo etiqueta="Costo unitario">
              <input className={CAMPO} value={f.costoUnitario} onChange={poner("costoUnitario")} inputMode="decimal" placeholder="Opcional" />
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
          <Campo etiqueta="Ubicación">
            <select className={CAMPO} value={f.ubicacionId} onChange={poner("ubicacionId")}>
              <option value="">Sin ubicación</option>
              {ubicaciones.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Proveedor">
            <input className={CAMPO} value={f.proveedor} onChange={poner("proveedor")} />
          </Campo>
          {item && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" checked={f.activo} onChange={(e) => setF((v) => ({ ...v, activo: e.target.checked }))} />
              Activo
            </label>
          )}
          <Campo etiqueta="Notas" ancho>
            <textarea className="min-h-16 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm" value={f.notas} onChange={poner("notas")} />
          </Campo>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="gap-2 sm:justify-between">
          {item && puedeBorrar ? (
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
              {pendiente ? "Guardando…" : "Guardar"}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
