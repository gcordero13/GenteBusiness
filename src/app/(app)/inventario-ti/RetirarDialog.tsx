"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { DESTINOS_RETIRO } from "@/lib/inventario/estados";
import { esTelefonoIp } from "@/lib/inventario/lista";
import type { Activo, Contacto } from "@/lib/inventario/tipos";
import { retirarEquipos, type RetirarInput } from "./actions";
import { IconoActivo, Insignia } from "./piezas";

type Preset = "sinIp" | "todos" | "manual";

// Check-in: the equipment goes back to IT (or to repair / archive) with a
// return act. IP phones stay on the desk by default: they belong to the seat.
export function RetirarDialog({
  contacto,
  equipos,
  preseleccion,
  onCerrar,
}: {
  contacto: Contacto;
  equipos: Activo[];
  preseleccion?: string[];
  onCerrar: () => void;
}) {
  const router = useRouter();
  const sinIp = equipos.filter((e) => !esTelefonoIp(e)).map((e) => e.id);
  const [preset, setPreset] = useState<Preset>(preseleccion?.length ? "manual" : "sinIp");
  const [elegidos, setElegidos] = useState<string[]>(preseleccion?.length ? preseleccion : sinIp.length ? sinIp : equipos.map((e) => e.id));
  const [destino, setDestino] = useState<RetirarInput["destino"]>("disponible");
  const [generarActa, setGenerarActa] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function aplicar(p: Preset) {
    setPreset(p);
    if (p === "sinIp") setElegidos(sinIp);
    if (p === "todos") setElegidos(equipos.map((e) => e.id));
  }

  function alternar(id: string) {
    setPreset("manual");
    setElegidos((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  }

  function retirar() {
    setError(null);
    iniciar(async () => {
      const r = await retirarEquipos({ contactoId: contacto.id, activoIds: elegidos, destino, generarActa });
      if (r.error) return setError(r.error);
      const etiqueta = DESTINOS_RETIRO.find((d) => d.estado === destino)?.label ?? destino;
      const cerrada = !contacto.activo && elegidos.length + (r.alPuesto ?? 0) >= equipos.length;
      mostrarGuardado(`${elegidos.length} ${elegidos.length === 1 ? "equipo pasó" : "equipos pasaron"} a ${etiqueta}${cerrada ? " · alerta cerrada" : ""}`);
      router.refresh();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 gap-4 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Retirar equipos · {contacto.nombre}</DialogTitle>
          <DialogDescription>Los equipos vuelven a TI y se desvinculan de la persona.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2">
          {(
            [
              ["sinIp", "Todo excepto teléfonos IP"],
              ["todos", "Todos los equipos"],
              ["manual", "Elegir manualmente"],
            ] as [Preset, string][]
          ).map(([p, l]) => (
            <button
              key={p}
              type="button"
              aria-pressed={preset === p}
              onClick={() => aplicar(p)}
              className={cn(
                "rounded-full border px-3 py-1 text-[13px]",
                preset === p ? "border-[#04B1AF] bg-[#04B1AF]/12 font-medium text-[#036E6C] dark:text-[#5fd6c6]" : "hover:bg-muted",
              )}
            >
              {l}
            </button>
          ))}
        </div>

        <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
          {equipos.map((e) => {
            const on = elegidos.includes(e.id);
            const ip = esTelefonoIp(e);
            return (
              <li key={e.id}>
                <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2", on && "border-[#04B1AF] bg-[#04B1AF]/8")}>
                  <input type="checkbox" className="size-4 accent-[#04B1AF]" checked={on} onChange={() => alternar(e.id)} />
                  <IconoActivo icono={e.icono} />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium">{e.nombre}</span>
                      {ip && <Insignia tono="info">Teléfono IP</Insignia>}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {e.etiqueta}
                      {ip && !on && !contacto.activo && ` · se queda en el puesto${contacto.extension ? ` (ext. ${contacto.extension})` : ""}`}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Los equipos retirados pasan a</span>
            <select
              className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
              value={destino}
              onChange={(e) => setDestino(e.target.value as RetirarInput["destino"])}
            >
              {DESTINOS_RETIRO.map((d) => (
                <option key={d.estado} value={d.estado}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" className="size-4 accent-[#04B1AF]" checked={generarActa} onChange={(e) => setGenerarActa(e.target.checked)} />
            Generar acuse de devolución
          </label>
        </div>

        {!contacto.activo && (
          <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            Los teléfonos IP no marcados se desvinculan del usuario y quedan asignados a la extensión del puesto para el próximo ocupante.
          </p>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" disabled={elegidos.length === 0 || pendiente} onClick={retirar}>
            {pendiente ? "Retirando…" : `Retirar ${elegidos.length} ${elegidos.length === 1 ? "equipo" : "equipos"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
