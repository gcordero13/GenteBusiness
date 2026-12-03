"use client";

import { useId } from "react";
import { Lightbulb, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { COLORES_SUMINISTRO, ETIQUETA_COLOR, type ColorSuministro } from "@/lib/inventario/impresoras";
import { ETIQUETA_CARTUCHO, TIPOS_CARTUCHO, claveModelo, opcionesModelos, textoImpresoras, type ModeloConocido, type TipoCartucho } from "@/lib/inventario/tonerModelo";
import { Muestra } from "../impresoras/piezas";

// Tóner por modelo (user, 2026-12-03): the printer fields of a consumable —
// the printer models it fits (the models the monitored printers report, plus
// the ones already saved), its color and its type. Shared by the consumable
// form and "Registrar tóner en almacén" in the printer's panel.

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

export interface ValorToner {
  /** Model keys (claveModelo). */
  modelos: string[];
  color: ColorSuministro | "";
  tipo: TipoCartucho | "";
}

export function CamposToner({
  conocidos,
  valor,
  onCambio,
  sugerencias = [],
  origenSugerencia,
  destacar,
  disabled,
}: {
  /** The models of the monitored printers. */
  conocidos: ModeloConocido[];
  valor: ValorToner;
  onCambio: (v: ValorToner) => void;
  /** Known models a hand-typed text probably means (offered while none is chosen). */
  sugerencias?: ModeloConocido[];
  /** The text the suggestions come from ("RICO IM 300"). */
  origenSugerencia?: string | null;
  /** Opened from "No coincide con ninguna impresora": the models stand out. */
  destacar?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const opciones = opcionesModelos(conocidos, valor.modelos);
  const elegidos = new Set(valor.modelos.map(claveModelo));
  const ofrecer = sugerencias.filter((m) => !elegidos.has(m.clave));
  const alternar = (clave: string) =>
    onCambio({ ...valor, modelos: elegidos.has(clave) ? valor.modelos.filter((m) => claveModelo(m) !== clave) : [...valor.modelos, clave] });

  return (
    <div className={cn("space-y-3 rounded-xl border p-3 sm:col-span-2", destacar ? "border-amber-300 bg-amber-50/40 dark:border-amber-800 dark:bg-amber-950/15" : "bg-muted/20")}>
      <fieldset className="space-y-2" aria-describedby={`${id}-ayuda`}>
        <legend className="text-xs font-medium text-muted-foreground">Modelos de impresora compatibles</legend>
        <p id={`${id}-ayuda`} className="-mt-1 text-[11px] text-muted-foreground">
          Todas las impresoras de estos modelos lo usan para el cartucho de su color. Para una impresora distinta usa “Asignar a impresora”.
        </p>
        {ofrecer.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#E6F7F7] px-2.5 py-2 text-xs dark:bg-[#04B1AF]/15">
            <Lightbulb className="size-3.5 shrink-0 text-[#036E6C] dark:text-[#5FD6D4]" aria-hidden />
            <span className="text-foreground/80">{origenSugerencia ? <>Según “{origenSugerencia}”, parece ser:</> : "Parece ser:"}</span>
            {ofrecer.map((m) => (
              <button
                key={m.clave}
                type="button"
                className="inline-flex items-center gap-1 rounded-full border border-[#04B1AF]/50 bg-background px-2 py-0.5 font-medium text-[#036E6C] hover:bg-[#04B1AF]/10 dark:text-[#5FD6D4]"
                onClick={() => alternar(m.clave)}
                disabled={disabled}
                aria-label={`Usar ${m.etiqueta}`}
              >
                <Plus className="size-3" aria-hidden />
                {m.etiqueta}
                <span className="font-normal text-muted-foreground">· {textoImpresoras(m.impresoras)}</span>
              </button>
            ))}
          </div>
        )}
        {opciones.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay impresoras monitoreadas. Agrégalas en la pestaña Impresoras.</p>
        ) : (
          <ul className="max-h-44 divide-y overflow-y-auto rounded-lg border bg-background">
            {opciones.map((m) => (
              <li key={m.clave}>
                <label className={cn("flex cursor-pointer items-center gap-2.5 px-2.5 py-1.5 text-sm hover:bg-muted/40", elegidos.has(m.clave) && "bg-[#E6F7F7]/70 dark:bg-[#04B1AF]/10")}>
                  <input type="checkbox" className="size-4 shrink-0 accent-[#036E6C]" checked={elegidos.has(m.clave)} onChange={() => alternar(m.clave)} disabled={disabled} />
                  <span className="min-w-0 flex-1 truncate font-medium">{m.etiqueta}</span>
                  <span className={cn("shrink-0 text-xs", m.impresoras > 0 ? "text-muted-foreground" : "text-amber-700 dark:text-amber-400")}>
                    {m.impresoras > 0 ? textoImpresoras(m.impresoras) : "Sin impresoras monitoreadas"}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1">
          <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            Color
            {valor.color && <Muestra suministro={{ color: valor.color }} />}
          </span>
          <select className={CAMPO} value={valor.color} onChange={(e) => onCambio({ ...valor, color: e.target.value as ValorToner["color"] })} disabled={disabled}>
            <option value="">— Sin color</option>
            {COLORES_SUMINISTRO.map((c) => (
              <option key={c} value={c}>
                {ETIQUETA_COLOR[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Tipo</span>
          <select className={CAMPO} value={valor.tipo} onChange={(e) => onCambio({ ...valor, tipo: e.target.value as ValorToner["tipo"] })} disabled={disabled}>
            <option value="">— Sin indicar</option>
            {TIPOS_CARTUCHO.map((t) => (
              <option key={t} value={t}>
                {ETIQUETA_CARTUCHO[t]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {valor.modelos.length > 0 && !valor.color && !valor.tipo && (
        <p className="text-[11px] text-amber-700 dark:text-amber-400">Elige el color (o el tipo, si es monocromático) para saber qué cartucho reemplaza.</p>
      )}
    </div>
  );
}
