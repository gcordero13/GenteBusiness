"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { textoCosto } from "@/lib/inventario/costos";
import type { Empresa } from "@/lib/inventario/tipos";
import { guardarLinea } from "./actions";
import { normalizarIccid, normalizarNumero, textoDatos, type Linea, type PlanLinea } from "./modelo";

// Create or edit a line's own data. Holder, device and state are changed
// from the drawer so each move gets its own history entry.

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

function Campo({ etiqueta, children, ayuda }: { etiqueta: string; children: React.ReactNode; ayuda?: string }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{etiqueta}</span>
      {children}
      {ayuda && <span className="block text-xs text-muted-foreground">{ayuda}</span>}
    </label>
  );
}

export function LineaFormDialog({
  linea,
  planes,
  operadores,
  empresas,
  onCerrar,
  onGuardada,
}: {
  linea: Linea | null;
  planes: PlanLinea[];
  operadores: string[];
  empresas: Empresa[];
  onCerrar: () => void;
  onGuardada: (id: string) => void;
}) {
  const [numero, setNumero] = useState(linea?.numero ?? "");
  const [iccid, setIccid] = useState(linea?.iccid ?? "");
  const [operador, setOperador] = useState(linea?.operador ?? operadores[0] ?? "");
  const [planId, setPlanId] = useState(linea?.planId ?? "");
  const [empresaId, setEmpresaId] = useState(linea?.empresaId ?? "");
  const [notas, setNotas] = useState(linea?.notas ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  const planesOperador = planes.filter((p) => p.operador === operador.trim() && (p.activo || p.id === linea?.planId));
  const numeroValido = normalizarNumero(numero) !== null;
  const iccidValido = !iccid.trim() || normalizarIccid(iccid) !== null;

  function guardar() {
    setError(null);
    iniciar(async () => {
      const r = await guardarLinea({
        id: linea?.id,
        numero,
        iccid: iccid.trim() || null,
        operador: operador.trim(),
        planId: planId || null,
        companyId: empresaId || null,
        notas: notas.trim() || null,
      });
      if (r.error || !r.id) {
        setError(r.error ?? "No se pudo guardar la línea.");
        return;
      }
      mostrarGuardado(linea ? "Línea guardada" : "Línea creada");
      onGuardada(r.id);
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 gap-4 overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{linea ? `Editar línea ${linea.numero}` : "Nueva línea"}</DialogTitle>
          <DialogDescription>El costo mensual de la línea es el precio de su plan.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Número" ayuda={numero && !numeroValido ? "Escribe un número válido, ej. 809-555-1234." : undefined}>
            <input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="809-555-1234" inputMode="tel" className={CAMPO} />
          </Campo>
          <Campo etiqueta="ICCID" ayuda={!iccidValido ? "Entre 18 y 22 dígitos (impreso en la SIM)." : "Opcional"}>
            <input value={iccid} onChange={(e) => setIccid(e.target.value)} placeholder="8918…" inputMode="numeric" className={CAMPO} />
          </Campo>
          <Campo etiqueta="Operador">
            <input
              value={operador}
              onChange={(e) => {
                setOperador(e.target.value);
                setPlanId("");
              }}
              list="lineas-operadores"
              placeholder="Claro, Altice, Viva…"
              className={CAMPO}
            />
            <datalist id="lineas-operadores">
              {operadores.map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
          </Campo>
          <Campo etiqueta="Plan">
            <select value={planId} onChange={(e) => setPlanId(e.target.value)} className={CAMPO} disabled={!operador.trim()}>
              <option value="">Sin plan</option>
              {planesOperador.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre} · {textoDatos(p)} · {textoCosto(p.precio, p.moneda, "mensual")}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Empresa">
            <select value={empresaId} onChange={(e) => setEmpresaId(e.target.value)} className={CAMPO}>
              <option value="">—</option>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <div className="sm:col-span-2">
            <Campo etiqueta="Notas">
              <textarea value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm" />
            </Campo>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button
            type="button"
            className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
            onClick={guardar}
            disabled={pendiente || !numeroValido || !iccidValido || !operador.trim()}
          >
            {pendiente ? "Guardando…" : linea ? "Guardar" : "Crear línea"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
