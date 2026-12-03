"use client";

import { useState, useTransition } from "react";
import { Droplets, MapPin, Pencil, Plus, Printer, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { conexionImpresora, estadoSuministro, type Impresora, type Zona } from "@/lib/inventario/impresoras";
import { agruparPorZona } from "@/lib/inventario/impresorasStock";
import { guardarZonaImpresoras } from "./actions";
import { BOTON_PRIMARIO, CAMPO, Campo, FOCO, TEAL_TEXTO } from "./piezas";

// Zones of the Impresoras tab (user, 2026-12-03): each zone with its
// printers and how many have a responsible person; "Editar" creates and
// renames zones here (deleting them stays in Ajustes).
export function ZonasVista({
  zonas,
  impresoras,
  ahora,
  puedeEditar,
  onAbrir,
  onCambio,
}: {
  zonas: Zona[];
  impresoras: Impresora[];
  ahora: number | null;
  puedeEditar: boolean;
  onAbrir: (activoId: string) => void;
  onCambio: () => void;
}) {
  const [editando, setEditando] = useState<{ zona: Zona | null } | null>(null);
  const activas = impresoras.filter((i) => i.activa);
  const grupos = agruparPorZona(activas, zonas, { vacias: true });
  const conPersona = activas.filter((i) => i.contactoId).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">
          Dónde está cada impresora. {conPersona > 0 && `${conPersona === 1 ? "1 impresora está asignada" : `${conPersona} impresoras están asignadas`} a una persona.`}
        </p>
        {puedeEditar && (
          <Button size="sm" className={cn("gap-1.5", BOTON_PRIMARIO)} onClick={() => setEditando({ zona: null })}>
            <Plus className="size-4" aria-hidden />
            Nueva zona
          </Button>
        )}
      </div>

      {grupos.length === 0 ? (
        <p className="rounded-2xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">Todavía no hay zonas. Crea la primera para ubicar las impresoras.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {grupos.map((g) => {
            const bajos = g.impresoras.filter((i) => i.suministros.some((s) => estadoSuministro(s.porcentaje, i.umbral) === "bajo")).length;
            return (
              <li key={g.zona?.id ?? "sin-zona"} className={cn("flex flex-col rounded-2xl border bg-card shadow-xs", !g.zona && "border-dashed")} aria-label={g.zona?.nombre ?? "Sin zona"}>
                <div className="flex items-start gap-3 p-4 pb-3">
                  <span
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-xl",
                      g.zona ? "bg-[#E6F7F7] text-[#036E6C] dark:bg-[#04B1AF]/15 dark:text-[#5FD6D4]" : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
                    )}
                    aria-hidden
                  >
                    <MapPin className="size-5" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold">{g.zona?.nombre ?? "Sin zona"}</p>
                    <p className="truncate text-xs text-muted-foreground">{g.zona ? g.zona.descripcion || "Sin descripción" : "Impresoras sin zona asignada"}</p>
                  </div>
                  {puedeEditar && g.zona && (
                    <Button size="icon-xs" variant="ghost" aria-label={`Editar ${g.zona.nombre}`} onClick={() => setEditando({ zona: g.zona })}>
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                  )}
                </div>
                <p className="flex flex-wrap gap-x-3 gap-y-1 px-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Printer className="size-3.5" aria-hidden />
                    {g.impresoras.length === 1 ? "1 impresora" : `${g.impresoras.length} impresoras`}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <User className="size-3.5" aria-hidden />
                    {g.conPersona === 1 ? "1 con responsable" : `${g.conPersona} con responsable`}
                  </span>
                  {bajos > 0 && <span className="font-medium text-red-600 dark:text-red-400">{bajos === 1 ? "1 con tóner bajo" : `${bajos} con tóner bajo`}</span>}
                </p>
                <div className="flex-1 px-4 pt-2.5 pb-3">
                  {g.impresoras.length === 0 ? (
                    <p className="rounded-lg border border-dashed px-3 py-3 text-center text-xs text-muted-foreground">Sin impresoras en esta zona.</p>
                  ) : (
                    <ul className="divide-y rounded-lg border">
                      {g.impresoras.map((i) => {
                        const c = conexionImpresora(i, ahora ?? 0);
                        const bajo = i.suministros.some((s) => estadoSuministro(s.porcentaje, i.umbral) === "bajo");
                        return (
                          <li key={i.activoId}>
                            <button type="button" onClick={() => onAbrir(i.activoId)} className={cn("flex w-full items-center gap-2 px-2.5 py-2 text-left text-sm hover:bg-muted/50", FOCO)}>
                              <span
                                className={cn("size-[7px] shrink-0 rounded-full", c === "en_linea" ? "bg-emerald-500" : c === "sin_leer" ? "bg-zinc-400" : c === "fuera_de_linea" ? "bg-amber-500" : "bg-red-500")}
                                aria-hidden
                              />
                              <span className="min-w-0 flex-1 truncate font-medium">{i.nombre}</span>
                              {i.persona && (
                                <span className="hidden max-w-[40%] items-center gap-1 truncate text-xs text-muted-foreground sm:inline-flex">
                                  <User className="size-3 shrink-0" aria-hidden />
                                  <span className="truncate">{i.persona}</span>
                                </span>
                              )}
                              {bajo && <Droplets className="size-3.5 shrink-0 text-red-600 dark:text-red-400" aria-label="Tóner bajo" />}
                              <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{i.ip}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className={cn("text-xs text-muted-foreground")}>
        Para borrar una zona o marcar el almacén ve a <span className={TEAL_TEXTO}>Ajustes del inventario</span>.
      </p>

      {editando && <ZonaDialog zona={editando.zona} onCerrar={() => setEditando(null)} onGuardado={() => onCambio()} />}
    </div>
  );
}

/** Create or rename a zone (nombre and an optional description). */
export function ZonaDialog({ zona, onCerrar, onGuardado }: { zona: Zona | null; onCerrar: () => void; onGuardado: (z: Zona) => void }) {
  const [nombre, setNombre] = useState(zona?.nombre ?? "");
  const [descripcion, setDescripcion] = useState(zona?.descripcion ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function guardar() {
    setError(null);
    if (!nombre.trim()) return setError("Escribe el nombre de la zona.");
    iniciar(async () => {
      const r = await guardarZonaImpresoras({ id: zona?.id, nombre, descripcion });
      if (r.error || !r.id) return setError(r.error ?? "No se pudo guardar la zona.");
      mostrarGuardado(zona ? "Zona actualizada" : "Zona creada");
      onGuardado({ id: r.id, nombre: nombre.trim(), descripcion: descripcion.trim() || null });
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{zona ? `Editar ${zona.nombre}` : "Nueva zona"}</DialogTitle>
          <DialogDescription>Las zonas también son las ubicaciones del inventario.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Campo etiqueta="Nombre *">
            <input
              className={CAMPO}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") guardar();
              }}
              placeholder="Ej. Contabilidad"
              maxLength={80}
              autoFocus
            />
          </Campo>
          <Campo etiqueta="Descripción">
            <input className={CAMPO} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Ej. Piso 2, junto a RRHH" maxLength={200} />
          </Campo>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className={BOTON_PRIMARIO} onClick={guardar} disabled={pendiente || !nombre.trim()}>
            {pendiente ? "Guardando…" : zona ? "Guardar" : "Crear zona"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
