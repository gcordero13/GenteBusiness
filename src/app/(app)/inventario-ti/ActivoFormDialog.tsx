"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { ESTADOS } from "@/lib/inventario/estados";
import type { Activo, Categoria, Empresa, EstadoActivo, Ubicacion } from "@/lib/inventario/tipos";
import { borrarActivo, guardarActivo } from "./actions";

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

function Campo({ etiqueta, children, ancho }: { etiqueta: string; children: React.ReactNode; ancho?: boolean }) {
  return (
    <label className={ancho ? "space-y-1 sm:col-span-2" : "space-y-1"}>
      <span className="text-xs font-medium text-muted-foreground">{etiqueta}</span>
      {children}
    </label>
  );
}

// New asset or edit one. The state of a held asset isn't editable here: it
// changes by retiring it (so its history and acts stay right).
export function ActivoFormDialog({
  activo,
  categorias,
  ubicaciones,
  empresas,
  puedeBorrar,
  onCerrar,
  onBorrado,
}: {
  activo: Activo | null;
  categorias: Categoria[];
  ubicaciones: Ubicacion[];
  empresas: Empresa[];
  puedeBorrar: boolean;
  onCerrar: () => void;
  onBorrado: () => void;
}) {
  const router = useRouter();
  const [f, setF] = useState({
    etiqueta: activo?.etiqueta ?? "",
    nombre: activo?.nombre ?? "",
    modelo: activo?.modelo ?? "",
    fabricante: activo?.fabricante ?? "",
    categoriaId: activo?.categoriaId ?? "",
    serie: activo?.serie ?? "",
    mac: activo?.mac ?? "",
    imei: activo?.imei ?? "",
    imei2: activo?.imei2 ?? "",
    empresaId: activo?.empresaId ?? "",
    ubicacionId: activo?.ubicacionId ?? ubicaciones.find((u) => u.esAlmacen)?.id ?? "",
    estado: (activo?.estado ?? "disponible") as EstadoActivo,
    fechaCompra: activo?.fechaCompra ?? "",
    costo: activo?.costo != null ? String(activo.costo) : "",
    garantiaMeses: activo?.garantiaMeses != null ? String(activo.garantiaMeses) : "",
    ordenCompra: activo?.ordenCompra ?? "",
    proveedor: activo?.proveedor ?? "",
    notas: activo?.notas ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const poner = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((v) => ({ ...v, [k]: e.target.value }));
  const asignado = activo?.estado === "asignado";
  const categoria = categorias.find((c) => c.id === f.categoriaId);

  function guardar() {
    setError(null);
    const costo = f.costo.trim() ? Number(f.costo.replace(/,/g, "")) : null;
    const garantiaMeses = f.garantiaMeses.trim() ? Number(f.garantiaMeses) : null;
    if (costo !== null && !Number.isFinite(costo)) return setError("El costo no es válido.");
    if (garantiaMeses !== null && !Number.isInteger(garantiaMeses)) return setError("La garantía debe ser un número de meses.");
    iniciar(async () => {
      const r = await guardarActivo({
        id: activo?.id,
        etiqueta: f.etiqueta,
        nombre: f.nombre,
        modelo: f.modelo,
        fabricante: f.fabricante,
        categoriaId: f.categoriaId || null,
        serie: f.serie,
        mac: f.mac,
        imei: f.imei,
        imei2: f.imei2,
        empresaId: f.empresaId || null,
        ubicacionId: f.ubicacionId || null,
        estado: asignado ? undefined : f.estado,
        fechaCompra: f.fechaCompra || null,
        costo,
        garantiaMeses,
        ordenCompra: f.ordenCompra,
        proveedor: f.proveedor,
        notas: f.notas,
      });
      if (r.error) return setError(r.error);
      mostrarGuardado(activo ? "Activo actualizado" : "Activo creado");
      router.refresh();
      onCerrar();
    });
  }

  function borrar() {
    if (!activo || !window.confirm(`¿Borrar ${activo.etiqueta}? Esta acción no se puede deshacer.`)) return;
    iniciar(async () => {
      const r = await borrarActivo(activo.id);
      if (r.error) return setError(r.error);
      mostrarGuardado("Activo borrado");
      router.refresh();
      onBorrado();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{activo ? `Editar ${activo.etiqueta}` : "Nuevo activo"}</DialogTitle>
          <DialogDescription>{activo ? "Cambia los datos del equipo." : "La etiqueta GSB se asigna sola si la dejas en blanco."}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Nombre *">
            <input className={CAMPO} value={f.nombre} onChange={poner("nombre")} placeholder="Laptop Ventas 03" required />
          </Campo>
          <Campo etiqueta="Etiqueta">
            <input className={`${CAMPO} font-mono uppercase`} value={f.etiqueta} onChange={poner("etiqueta")} placeholder="Automática (GSB-…)" />
          </Campo>
          <Campo etiqueta="Categoría">
            <select className={CAMPO} value={f.categoriaId} onChange={poner("categoriaId")}>
              <option value="">Sin categoría</option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
            {categoria && <span className="text-[11px] text-muted-foreground">Vida útil: {categoria.vidaUtilMeses} meses</span>}
          </Campo>
          <Campo etiqueta="Estado">
            {asignado ? (
              <p className="flex h-9 items-center text-sm text-muted-foreground">Asignado · se cambia al retirarlo</p>
            ) : (
              <select className={CAMPO} value={f.estado} onChange={poner("estado")}>
                {(Object.keys(ESTADOS) as EstadoActivo[])
                  .filter((e) => e !== "asignado")
                  .map((e) => (
                    <option key={e} value={e}>
                      {ESTADOS[e].label}
                    </option>
                  ))}
              </select>
            )}
          </Campo>
          <Campo etiqueta="Modelo">
            <input className={CAMPO} value={f.modelo} onChange={poner("modelo")} placeholder="Dell Latitude 5440" />
          </Campo>
          <Campo etiqueta="Fabricante">
            <input className={CAMPO} value={f.fabricante} onChange={poner("fabricante")} />
          </Campo>
          <Campo etiqueta="Número de serie">
            <input className={CAMPO} value={f.serie} onChange={poner("serie")} />
          </Campo>
          <Campo etiqueta="Dirección MAC">
            <input className={`${CAMPO} font-mono`} value={f.mac} onChange={poner("mac")} placeholder="A4:BB:6D:21:9C:04" />
          </Campo>
          <Campo etiqueta="IMEI">
            <input className={`${CAMPO} font-mono`} value={f.imei} onChange={poner("imei")} inputMode="numeric" />
          </Campo>
          <Campo etiqueta="IMEI 2">
            <input className={`${CAMPO} font-mono`} value={f.imei2} onChange={poner("imei2")} inputMode="numeric" />
          </Campo>
          <Campo etiqueta="Empresa">
            <select className={CAMPO} value={f.empresaId} onChange={poner("empresaId")}>
              <option value="">Sin empresa</option>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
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
          <Campo etiqueta="Fecha de compra">
            <input type="date" className={CAMPO} value={f.fechaCompra} onChange={poner("fechaCompra")} />
          </Campo>
          <Campo etiqueta="Costo (RD$)">
            <input className={CAMPO} value={f.costo} onChange={poner("costo")} inputMode="decimal" placeholder="58900" />
          </Campo>
          <Campo etiqueta="Garantía (meses)">
            <input className={CAMPO} value={f.garantiaMeses} onChange={poner("garantiaMeses")} inputMode="numeric" placeholder="36" />
          </Campo>
          <Campo etiqueta="Orden de compra">
            <input className={CAMPO} value={f.ordenCompra} onChange={poner("ordenCompra")} />
          </Campo>
          <Campo etiqueta="Proveedor" ancho>
            <input className={CAMPO} value={f.proveedor} onChange={poner("proveedor")} />
          </Campo>
          <Campo etiqueta="Notas" ancho>
            <textarea className="min-h-16 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm" value={f.notas} onChange={poner("notas")} />
          </Campo>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="gap-2 sm:justify-between">
          {activo && puedeBorrar && !asignado ? (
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
