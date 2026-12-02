"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import type { EstadoCambio, PermisoPuerta } from "@/lib/controlAcceso/tipos";
import { ESTADOS_CAMBIO, type ControladoraAcceso } from "@/lib/controlAcceso/vista";
import { Insignia } from "../inventario-ti/piezas";
import { retirarAccesos } from "./actions";

// Small shared pieces of the Control de acceso screens.

/** "SBC · Controladora 8" (the zone's last part, as N3000 names them). */
export function nombreControladora(c: Pick<ControladoraAcceso, "zona" | "numero" | "id">): string {
  const zona = (c.zona ?? "").split("\\").filter(Boolean).pop();
  const numero = `Controladora ${c.numero ?? c.id}`;
  return zona ? `${zona} · ${numero}` : numero;
}

/** "COLABORADORES - TECNOLOGIA" → "TECNOLOGIA". */
export function nombreGrupo(nombre: string | null): string {
  return (nombre ?? "").replace(/^COLABORADORES\s*[-–]?\s*/i, "").trim() || (nombre ?? "");
}

export function InsigniaCambio({ estado }: { estado: EstadoCambio }) {
  const e = ESTADOS_CAMBIO[estado];
  return <Insignia tono={e.tono}>{e.label}</Insignia>;
}

export function ChipsPuertas({ permisos, nombrePuerta, max = 4 }: { permisos: PermisoPuerta[]; nombrePuerta: (id: number) => string; max?: number }) {
  if (permisos.length === 0) return <span className="text-xs text-muted-foreground">Sin puertas</span>;
  const visibles = permisos.slice(0, max);
  return (
    <span className="flex flex-wrap gap-1">
      {visibles.map((p) => (
        <span key={p.puerta_id} className="rounded-md bg-[#04B1AF]/12 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-[#036E6C] dark:text-[#5FD6D4]">
          {nombrePuerta(p.puerta_id)}
        </span>
      ))}
      {permisos.length > max && <span className="px-1 text-xs text-muted-foreground">+{permisos.length - max}</span>}
    </span>
  );
}

/**
 * The managed doors grouped by controller, as checkboxes, with the time
 * profile of each checked door. `marcadas` maps door → time profile.
 */
export function SelectorPuertas({
  controladoras,
  franjas,
  marcadas,
  onCambiar,
  deshabilitado = false,
  actuales,
}: {
  controladoras: ControladoraAcceso[];
  franjas: { id: number; nombre: string }[];
  marcadas: Map<number, number>;
  onCambiar: (m: Map<number, number>) => void;
  deshabilitado?: boolean;
  /** Doors held now: a disabled door can still be unchecked if held. */
  actuales?: Set<number>;
}) {
  function alternar(id: number) {
    const n = new Map(marcadas);
    if (n.has(id)) n.delete(id);
    else n.set(id, 1);
    onCambiar(n);
  }
  function franja(id: number, f: number) {
    const n = new Map(marcadas);
    n.set(id, f);
    onCambiar(n);
  }
  if (controladoras.length === 0) return <p className="text-sm text-muted-foreground">El agente todavía no ha enviado las controladoras.</p>;
  return (
    <div className="space-y-3">
      {controladoras.map((c) => (
        <fieldset key={c.id} className="rounded-xl border bg-card p-3">
          <legend className="px-1 text-xs font-semibold text-muted-foreground">{nombreControladora(c)}</legend>
          <div className="space-y-1.5">
            {c.puertas.map((p) => {
              const marcada = marcadas.has(p.id);
              const bloqueada = deshabilitado || (!p.habilitada && !actuales?.has(p.id));
              return (
                <div key={p.id} className={cn("flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-1.5", marcada && "bg-[#04B1AF]/6")}>
                  <label className={cn("flex items-center gap-2 text-sm", bloqueada && "opacity-60")}>
                    <input type="checkbox" checked={marcada} disabled={bloqueada} onChange={() => alternar(p.id)} className="size-4 accent-[#036E6C]" />
                    <span className="font-medium">{p.nombre}</span>
                    {!p.habilitada && <span className="text-xs text-muted-foreground">(deshabilitada)</span>}
                  </label>
                  {marcada && (
                    <select
                      aria-label={`Horario de ${p.nombre}`}
                      value={marcadas.get(p.id)}
                      disabled={deshabilitado}
                      onChange={(e) => franja(p.id, Number(e.target.value))}
                      className="h-8 rounded-lg border border-input bg-background px-2 text-xs disabled:opacity-60"
                    >
                      {franjas.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.nombre}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/** Confirms withdrawing every door of a card, with a required reason. */
export function RetirarAccesosDialog({
  persona,
  puertas,
  motivoInicial = "",
  onCerrar,
}: {
  persona: { id: number; nombre: string; tarjeta: number | null };
  puertas: string[];
  motivoInicial?: string;
  onCerrar: () => void;
}) {
  const router = useRouter();
  const [motivo, setMotivo] = useState(motivoInicial);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function confirmar() {
    setError(null);
    if (!motivo.trim()) return setError("Escribe el motivo del retiro.");
    iniciar(async () => {
      const r = await retirarAccesos(persona.id, motivo);
      if (r.error) return setError(r.error);
      mostrarGuardado("Retiro en cola");
      router.refresh();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 -translate-y-1/2 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Retirar todos los accesos</DialogTitle>
          <DialogDescription>
            {persona.nombre}
            {persona.tarjeta !== null ? ` · tarjeta ${persona.tarjeta}` : ""} dejará de abrir {puertas.length === 1 ? "esta puerta" : `estas ${puertas.length} puertas`}: {puertas.join(", ")}. La tarjeta sigue
            registrada en N3000.
          </DialogDescription>
        </DialogHeader>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Motivo (obligatorio)</span>
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500} className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className="bg-red-600 text-white hover:bg-red-600/90" onClick={confirmar} disabled={pendiente || !motivo.trim()}>
            {pendiente ? "Enviando…" : "Retirar accesos"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
