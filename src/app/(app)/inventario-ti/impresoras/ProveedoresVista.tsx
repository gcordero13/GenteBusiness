"use client";

import { useState, useTransition } from "react";
import { Mail, MessageCircle, Pencil, Plus, Printer, Truck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { correoValido, normalizarWhatsApp, whatsappValido, type Impresora, type Proveedor } from "@/lib/inventario/impresoras";
import { crearProveedor, desactivarProveedor, editarProveedor } from "./actions";
import { BOTON_PRIMARIO, CAMPO, Campo, formatoWhatsApp } from "./piezas";

// Suppliers of toner / ink (one per printer). Without WhatsApp or email the
// matching quote button is disabled.
export function ProveedoresVista({
  proveedores,
  impresoras,
  puedeEditar,
  onCambio,
}: {
  proveedores: Proveedor[];
  impresoras: Impresora[];
  puedeEditar: boolean;
  onCambio: () => void;
}) {
  const [inactivos, setInactivos] = useState(false);
  const [editando, setEditando] = useState<{ proveedor: Proveedor | null } | null>(null);
  const visibles = proveedores.filter((p) => inactivos || p.activo);
  const usoDe = (id: string) => impresoras.filter((i) => i.activa && i.proveedorId === id).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground">Cada impresora tiene un proveedor; a él se le envían las cotizaciones de su tóner o tinta.</p>
        <label className="ml-auto flex items-center gap-1.5 text-sm text-muted-foreground">
          <input type="checkbox" checked={inactivos} onChange={(e) => setInactivos(e.target.checked)} className="accent-[#036E6C]" />
          Ver desactivados
        </label>
        {puedeEditar && (
          <Button size="sm" className={cn("gap-1.5", BOTON_PRIMARIO)} onClick={() => setEditando({ proveedor: null })}>
            <Plus className="size-4" aria-hidden />
            Nuevo proveedor
          </Button>
        )}
      </div>

      {visibles.length === 0 ? (
        <p className="rounded-2xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
          {proveedores.length === 0 ? "Todavía no hay proveedores. Crea el primero para poder enviar el tóner a cotizar." : "No hay proveedores activos."}
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visibles.map((p) => {
            const uso = usoDe(p.id);
            return (
              <li key={p.id} className={cn("flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs", !p.activo && "opacity-60")}>
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300" aria-hidden>
                    <Truck className="size-5" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {p.nombre}
                      {!p.activo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(desactivado)</span>}
                    </p>
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Printer className="size-3.5" aria-hidden />
                      {uso === 0 ? "Sin impresoras" : uso === 1 ? "1 impresora" : `${uso} impresoras`}
                    </p>
                  </div>
                  {puedeEditar && (
                    <Button size="icon-sm" variant="ghost" aria-label={`Editar ${p.nombre}`} onClick={() => setEditando({ proveedor: p })}>
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                  )}
                </div>
                <dl className="space-y-1.5 text-sm">
                  <Dato icono={UserRound} etiqueta="Contacto" valor={p.contacto} />
                  <Dato icono={MessageCircle} etiqueta="WhatsApp" valor={formatoWhatsApp(p.whatsapp)} />
                  <Dato icono={Mail} etiqueta="Correo" valor={p.correo} />
                </dl>
                {p.notas && <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{p.notas}</p>}
              </li>
            );
          })}
        </ul>
      )}

      {editando && <ProveedorDialog proveedor={editando.proveedor} onCerrar={() => setEditando(null)} onGuardado={() => onCambio()} />}
    </div>
  );
}

function Dato({ icono: Icono, etiqueta, valor }: { icono: typeof Mail; etiqueta: string; valor: string | null }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Icono className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <dt className="sr-only">{etiqueta}</dt>
      <dd className={cn("min-w-0 truncate", !valor && "text-muted-foreground italic")}>{valor ?? (etiqueta === "WhatsApp" ? "Sin WhatsApp" : `Sin ${etiqueta.toLowerCase()}`)}</dd>
    </div>
  );
}

/** New supplier or edit one (also reactivates / deactivates). */
export function ProveedorDialog({
  proveedor,
  onCerrar,
  onGuardado,
}: {
  proveedor: Proveedor | null;
  onCerrar: () => void;
  onGuardado: (p: { id: string; nombre: string }) => void;
}) {
  const [f, setF] = useState({
    nombre: proveedor?.nombre ?? "",
    contacto: proveedor?.contacto ?? "",
    whatsapp: proveedor?.whatsapp ?? "",
    correo: proveedor?.correo ?? "",
    notas: proveedor?.notas ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const poner = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  const whatsapp = normalizarWhatsApp(f.whatsapp);
  const whatsappMal = !!whatsapp && !whatsappValido(whatsapp);
  const correoMal = !!f.correo.trim() && !correoValido(f.correo);

  function guardar() {
    setError(null);
    if (!f.nombre.trim()) return setError("Escribe el nombre del proveedor.");
    if (whatsappMal) return setError("El WhatsApp debe tener entre 8 y 15 dígitos con el código de país.");
    if (correoMal) return setError("El correo no es válido.");
    iniciar(async () => {
      const r: { error?: string; id?: string } = proveedor ? await editarProveedor(proveedor.id, f) : await crearProveedor(f);
      if (r.error) return setError(r.error);
      mostrarGuardado(proveedor ? "Proveedor actualizado" : "Proveedor creado");
      onGuardado({ id: proveedor?.id ?? r.id ?? "", nombre: f.nombre.trim() });
      onCerrar();
    });
  }

  function alternarActivo() {
    if (!proveedor) return;
    iniciar(async () => {
      const r = proveedor.activo ? await desactivarProveedor(proveedor.id) : await editarProveedor(proveedor.id, { ...f, activo: true });
      if (r.error) return setError(r.error);
      mostrarGuardado(proveedor.activo ? "Proveedor desactivado" : "Proveedor activado");
      onGuardado({ id: proveedor.id, nombre: proveedor.nombre });
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{proveedor ? `Editar ${proveedor.nombre}` : "Nuevo proveedor"}</DialogTitle>
          <DialogDescription>Con WhatsApp y correo se le puede enviar la cotización por cualquiera de los dos.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Nombre *" ancho>
            <input className={CAMPO} value={f.nombre} onChange={poner("nombre")} placeholder="Ej. Suplidora de Tóner RD" autoFocus />
          </Campo>
          <Campo etiqueta="Persona de contacto">
            <input className={CAMPO} value={f.contacto} onChange={poner("contacto")} placeholder="Opcional" />
          </Campo>
          <Campo etiqueta="WhatsApp" ayuda={whatsapp && !whatsappMal ? `Se abrirá wa.me/${whatsapp}` : "Con código de país, ej. 1 809 555 1234"}>
            <input className={cn(CAMPO, whatsappMal && "border-red-400")} value={f.whatsapp} onChange={poner("whatsapp")} inputMode="tel" placeholder="809 555 1234" />
          </Campo>
          <Campo etiqueta="Correo" ancho>
            <input className={cn(CAMPO, correoMal && "border-red-400")} value={f.correo} onChange={poner("correo")} type="email" placeholder="ventas@proveedor.com" />
          </Campo>
          <Campo etiqueta="Notas" ancho>
            <textarea className="min-h-16 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm" value={f.notas} onChange={poner("notas")} />
          </Campo>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          {proveedor ? (
            <Button type="button" variant="ghost" className={proveedor.activo ? "text-red-600 hover:text-red-700" : ""} onClick={alternarActivo} disabled={pendiente}>
              {proveedor.activo ? "Desactivar" : "Activar"}
            </Button>
          ) : (
            <span />
          )}
          <span className="flex gap-2">
            <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
              Cancelar
            </Button>
            <Button type="button" className={BOTON_PRIMARIO} onClick={guardar} disabled={pendiente || !f.nombre.trim()}>
              {pendiente ? "Guardando…" : "Guardar"}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
