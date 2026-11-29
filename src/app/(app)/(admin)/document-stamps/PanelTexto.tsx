"use client";

import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Trash2, Type, Underline } from "lucide-react";
import { cn } from "@/lib/utils";
import { FUENTES, TAMANO_MAX, TAMANO_MIN, limitarTamano, type AlineacionTexto, type EstiloTexto } from "./textoPdf";

function Alternar({
  activo,
  onClick,
  etiqueta,
  children,
}: {
  activo: boolean;
  onClick: () => void;
  etiqueta: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      aria-label={etiqueta}
      title={etiqueta}
      onClick={onClick}
      className={cn(
        "flex size-8 items-center justify-center rounded-md border transition-colors",
        activo ? "border-[#036E6C] bg-[#036E6C] text-white" : "bg-background text-foreground/80 hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

const ALINEACIONES: { value: AlineacionTexto; etiqueta: string; icon: typeof AlignLeft }[] = [
  { value: "left", etiqueta: "Alinear a la izquierda", icon: AlignLeft },
  { value: "center", etiqueta: "Centrar", icon: AlignCenter },
  { value: "right", etiqueta: "Alinear a la derecha", icon: AlignRight },
];

// The text editor beside the open PDF (asked by the user 2026-11-29): every
// change shows on the page right away.
export function PanelTexto({
  estilo,
  onChange,
  onEliminar,
}: {
  estilo: EstiloTexto | null;
  onChange: (cambio: Partial<EstiloTexto>) => void;
  onEliminar: () => void;
}) {
  if (!estilo) {
    return (
      <div className="space-y-2 rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground">
        <p className="flex items-center gap-2 font-semibold text-foreground">
          <Type className="size-4" />
          Texto
        </p>
        <p>Pulsa <strong>Texto</strong> para agregar uno, o toca un texto del PDF para editarlo aquí.</p>
        <p>Con doble clic sobre un texto escribes directo en el documento.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Type className="size-4" />
        Texto
      </p>

      <label className="block space-y-1">
        <span className="block text-xs font-semibold text-muted-foreground">Contenido</span>
        <textarea
          value={estilo.contenido}
          onChange={(e) => onChange({ contenido: e.target.value })}
          rows={4}
          placeholder="Escribe aquí"
          className="w-full resize-y rounded-md border border-input bg-background p-2 text-sm"
        />
      </label>

      <label className="block space-y-1">
        <span className="block text-xs font-semibold text-muted-foreground">Fuente</span>
        <select
          value={estilo.fuente}
          onChange={(e) => onChange({ fuente: e.target.value as EstiloTexto["fuente"] })}
          className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
        >
          {FUENTES.map((f) => (
            <option key={f.value} value={f.value} style={{ fontFamily: f.value }}>
              {f.label}
            </option>
          ))}
        </select>
      </label>

      <div className="space-y-1">
        <span className="block text-xs font-semibold text-muted-foreground">Tamaño</span>
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={TAMANO_MIN}
            max={72}
            value={Math.min(estilo.tamano, 72)}
            onChange={(e) => onChange({ tamano: limitarTamano(Number(e.target.value)) })}
            aria-label="Tamaño del texto"
            className="flex-1 accent-[#036E6C]"
          />
          <input
            type="number"
            min={TAMANO_MIN}
            max={TAMANO_MAX}
            value={estilo.tamano}
            onChange={(e) => onChange({ tamano: limitarTamano(Number(e.target.value)) })}
            aria-label="Tamaño exacto"
            className="h-9 w-16 rounded-md border border-input bg-background px-2 text-sm"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <Alternar activo={estilo.negrita} onClick={() => onChange({ negrita: !estilo.negrita })} etiqueta="Negrita">
          <Bold className="size-4" />
        </Alternar>
        <Alternar activo={estilo.cursiva} onClick={() => onChange({ cursiva: !estilo.cursiva })} etiqueta="Cursiva">
          <Italic className="size-4" />
        </Alternar>
        <Alternar activo={estilo.subrayado} onClick={() => onChange({ subrayado: !estilo.subrayado })} etiqueta="Subrayado">
          <Underline className="size-4" />
        </Alternar>
        <span className="mx-0.5 h-6 w-px bg-border" />
        {ALINEACIONES.map((a) => (
          <Alternar key={a.value} activo={estilo.alineacion === a.value} onClick={() => onChange({ alineacion: a.value })} etiqueta={a.etiqueta}>
            <a.icon className="size-4" />
          </Alternar>
        ))}
      </div>

      <label className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground">Color</span>
        <input
          type="color"
          value={estilo.color}
          onChange={(e) => onChange({ color: e.target.value })}
          className="h-9 w-16 cursor-pointer rounded-md border border-input bg-background p-1"
        />
      </label>

      <button
        type="button"
        onClick={onEliminar}
        className="flex w-full items-center justify-center gap-1.5 rounded-md border border-red-200 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
      >
        <Trash2 className="size-4" />
        Quitar este texto
      </button>
    </div>
  );
}
