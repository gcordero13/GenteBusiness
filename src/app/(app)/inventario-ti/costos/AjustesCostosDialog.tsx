"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import type { AjustesCostos } from "@/lib/inventario/servicios";
import { guardarAjustesCostos } from "./actions";

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

// The USD rate and next year's adjustment are shared by every cost tab and
// the budget, so they're edited in one place ("Administrar" only).
export function AjustesCostosDialog({
  ajustes,
  onCerrar,
  onGuardado,
}: {
  ajustes: AjustesCostos;
  onCerrar: () => void;
  onGuardado: (a: AjustesCostos) => void;
}) {
  const [tasa, setTasa] = useState(String(ajustes.tasaUsd));
  const [ajuste, setAjuste] = useState(String(ajustes.ajustePct));
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function guardar() {
    setError(null);
    const nuevos = { tasaUsd: Number(tasa.replace(/,/g, "")), ajustePct: Number(ajuste.replace(/,/g, "")) };
    if (!Number.isFinite(nuevos.tasaUsd) || nuevos.tasaUsd <= 0) return setError("La tasa del dólar debe ser mayor que 0.");
    if (!Number.isFinite(nuevos.ajustePct)) return setError("El ajuste no es válido.");
    iniciar(async () => {
      const r = await guardarAjustesCostos(nuevos);
      if (r.error) return setError(r.error);
      mostrarGuardado("Tasa y ajuste guardados");
      onGuardado(nuevos);
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 -translate-y-1/2 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Tasa y ajuste</DialogTitle>
          <DialogDescription>Se usan para llevar los costos en dólares a pesos y proyectar el presupuesto del próximo año.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Tasa US$ (RD$ por dólar)</span>
            <input className={CAMPO} value={tasa} onChange={(e) => setTasa(e.target.value)} inputMode="decimal" />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Ajuste próximo año (%)</span>
            <input className={CAMPO} value={ajuste} onChange={(e) => setAjuste(e.target.value)} inputMode="decimal" />
          </label>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={guardar} disabled={pendiente}>
            {pendiente ? "Guardando…" : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
