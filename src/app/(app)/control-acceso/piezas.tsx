"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, CreditCard, DoorOpen, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { normalizarNombre } from "@/lib/controlAcceso/reglas";
import type { EstadoCambio, PermisoPuerta } from "@/lib/controlAcceso/tipos";
import { ESTADOS_CAMBIO, type ControladoraAcceso, type PersonaAcceso } from "@/lib/controlAcceso/vista";
import { Insignia, iniciales } from "../inventario-ti/piezas";
import { retirarAccesos } from "./actions";

// Small shared pieces of the Control de acceso screens.

/** Brand teal for text on light and dark backgrounds. */
export const TEAL_TEXTO = "text-[#036E6C] dark:text-[#5FD6D4]";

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

/** Same person written two ways ("PEDRO GOMEZ" / "Pedro Gómez"). */
export function mismoNombre(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizarNombre(a) === normalizarNombre(b);
}

/**
 * The current minute, for "hace 3 min" labels. Null while server rendering
 * and hydrating, so the server HTML and the first client render match.
 */
export function useMinuto(): number | null {
  return useSyncExternalStore(
    (avisar) => {
      const t = setInterval(avisar, 30_000);
      return () => clearInterval(t);
    },
    () => Math.floor(Date.now() / 60_000),
    () => null,
  );
}

/** "hace un momento" / "hace 12 min" / "hace 3 h" / "hace 2 días" (null without a clock yet). */
export function haceCuanto(iso: string | null, minuto: number | null): string | null {
  if (!iso || minuto === null) return null;
  const min = Math.max(0, minuto - Math.floor(Date.parse(iso) / 60_000));
  if (Number.isNaN(min)) return null;
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return `hace ${d} ${d === 1 ? "día" : "días"}`;
}

export function InsigniaCambio({ estado }: { estado: EstadoCambio }) {
  const e = ESTADOS_CAMBIO[estado];
  return <Insignia tono={e.tono}>{e.label}</Insignia>;
}

/** Pendiente / Aplicando / Error / Al día for a card. */
export function EstadoTarjeta({ persona }: { persona: Pick<PersonaAcceso, "cambioPendiente" | "ultimoError"> }) {
  if (persona.cambioPendiente) return <InsigniaCambio estado={persona.cambioPendiente.estado} />;
  if (persona.ultimoError) return <InsigniaCambio estado="error" />;
  return <Insignia tono="ok">Al día</Insignia>;
}

/** The card number as a small chip. */
export function ChipTarjeta({ tarjeta, className }: { tarjeta: number | null; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 rounded-lg bg-zinc-100 px-2 py-1 text-[13px] leading-4 font-semibold whitespace-nowrap text-zinc-700 tabular-nums dark:bg-zinc-800 dark:text-zinc-200",
        className,
      )}
    >
      <CreditCard className="size-3.5 opacity-70" aria-hidden />
      <span className="sr-only">Tarjeta </span>
      {tarjeta ?? "—"}
    </span>
  );
}

const PASTELES = [
  "bg-[#D9F2F1] text-[#036E6C] dark:bg-[#04B1AF]/20 dark:text-[#5FD6D4]",
  "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  "bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300",
  "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300",
  "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
];

/** The Agenda photo when there is one, otherwise the initials on a soft colored circle. */
export function AvatarPersona({ nombre, foto, className }: { nombre: string; foto?: string | null; className?: string }) {
  if (foto)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- Agenda photos live in Supabase storage; a plain thumbnail is enough.
      <img src={foto} alt="" loading="lazy" className={cn("size-[42px] shrink-0 rounded-full object-cover ring-1 ring-black/5 dark:ring-white/10", className)} />
    );
  const color = PASTELES[[...nombre].reduce((s, c) => s + c.charCodeAt(0), 0) % PASTELES.length];
  return (
    <span className={cn("flex size-[42px] shrink-0 items-center justify-center rounded-full text-sm font-bold", color, className)} aria-hidden>
      {iniciales(nombre)}
    </span>
  );
}

const CHIP = "rounded-md px-2 py-1 text-xs leading-4 font-medium whitespace-nowrap";

/**
 * The doors a card holds as chips; with a queued change, doors being added
 * show as green "+ Door" and doors being removed as red, struck through.
 */
export function ChipsPuertas({
  permisos,
  nombrePuerta,
  cambio,
  max = 4,
}: {
  permisos: PermisoPuerta[];
  nombrePuerta: (id: number) => string;
  cambio?: { agregar?: PermisoPuerta[]; quitar?: number[] } | null;
  max?: number;
}) {
  const quitar = new Set(cambio?.quitar ?? []);
  const tiene = new Set(permisos.map((p) => p.puerta_id));
  const cambios = [
    ...(cambio?.agregar ?? []).filter((a) => !tiene.has(a.puerta_id)).map((a) => ({ id: a.puerta_id, tipo: "agrega" as const })),
    ...permisos.filter((p) => quitar.has(p.puerta_id)).map((p) => ({ id: p.puerta_id, tipo: "quita" as const })),
  ];
  const quedan = permisos.filter((p) => !quitar.has(p.puerta_id)).map((p) => ({ id: p.puerta_id, tipo: "tiene" as const }));
  if (cambios.length + quedan.length === 0) return <span className="text-xs text-muted-foreground italic">Sin puertas</span>;
  // Queued changes are never hidden behind "+N".
  const sitio = Math.max(0, max - cambios.length);
  const visibles = [...quedan.slice(0, sitio), ...cambios];
  const ocultos = quedan.slice(sitio);
  return (
    <span className="flex flex-wrap gap-1.5">
      {visibles.map((c) => (
        <span
          key={`${c.tipo}${c.id}`}
          className={cn(
            CHIP,
            c.tipo === "tiene" && cn("bg-[#04B1AF]/10", TEAL_TEXTO),
            c.tipo === "agrega" && "bg-emerald-100 font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
            c.tipo === "quita" && "bg-red-50 text-red-700 line-through decoration-red-400/70 dark:bg-red-950/60 dark:text-red-300",
          )}
          title={c.tipo === "agrega" ? "Se agrega (en cola)" : c.tipo === "quita" ? "Se quita (en cola)" : undefined}
        >
          {c.tipo === "agrega" ? `+ ${nombrePuerta(c.id)}` : nombrePuerta(c.id)}
        </span>
      ))}
      {ocultos.length > 0 && (
        <span className="px-1 py-1 text-xs leading-4 text-muted-foreground tabular-nums" title={ocultos.map((c) => nombrePuerta(c.id)).join(", ")}>
          +{ocultos.length}
        </span>
      )}
    </span>
  );
}

/** A small "+ Tecnologia" / "− RRHH" chip (history, summaries). */
export function ChipCambio({ signo, children }: { signo: "+" | "−" | "→"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1",
        CHIP,
        signo === "+" && "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
        signo === "−" && "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300",
        signo === "→" && "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
      )}
    >
      <span className="font-bold" aria-hidden>
        {signo}
      </span>
      <span className={cn(signo === "−" && "line-through decoration-red-400/70")}>{children}</span>
    </span>
  );
}

/**
 * The visual chips of a change. Purely decorative: put the same change in
 * words (resumenCambio) next to it for screen readers.
 */
export function ChipsCambio({
  cambio,
  nombres,
  actuales = [],
}: {
  cambio: { agregar?: PermisoPuerta[]; quitar?: number[] };
  nombres: { puerta: (id: number) => string; franja: (id: number) => string };
  actuales?: PermisoPuerta[];
}) {
  const antes = new Set(actuales.map((p) => p.puerta_id));
  return (
    <span className="flex flex-wrap gap-1.5" aria-hidden>
      {(cambio.agregar ?? []).map((a) =>
        antes.has(a.puerta_id) ? (
          <ChipCambio key={`a${a.puerta_id}`} signo="→">
            {nombres.puerta(a.puerta_id)} · {nombres.franja(a.franja_id)}
          </ChipCambio>
        ) : (
          <ChipCambio key={`a${a.puerta_id}`} signo="+">
            {nombres.puerta(a.puerta_id)}
            {a.franja_id !== 1 ? ` · ${nombres.franja(a.franja_id)}` : ""}
          </ChipCambio>
        ),
      )}
      {(cambio.quitar ?? []).map((q) => (
        <ChipCambio key={`q${q}`} signo="−">
          {nombres.puerta(q)}
        </ChipCambio>
      ))}
    </span>
  );
}

/** A side panel (drawer) built on the dialog, wider than the inventory one for the door tiles. */
export function PanelLateral({ onCerrar, children, etiqueta }: { onCerrar: () => void; children: React.ReactNode; etiqueta: string }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent
        aria-label={etiqueta}
        className="top-0 right-0 left-auto flex h-dvh max-h-dvh w-full max-w-full translate-x-0 flex-col gap-0 overflow-y-auto rounded-none p-0 shadow-2xl sm:max-w-[560px] data-open:slide-in-from-right data-open:zoom-in-100"
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The managed doors grouped by controller, as tiles (real checkboxes), with
 * the time profile of each checked door. `marcadas` maps door → time profile.
 * With `actuales` (the doors held now) a tile also says what saving will do.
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
  /** Doors held now: a disabled door can still be unchecked if held; also marks what changes. */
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
  if (controladoras.length === 0)
    return <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">El agente todavía no ha enviado las controladoras.</p>;
  return (
    <div className="space-y-4">
      {controladoras.map((c) => (
        <fieldset key={c.id} className="min-w-0">
          <legend className="mb-2 px-0.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{nombreControladora(c)}</legend>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {c.puertas.map((p) => {
              const marcada = marcadas.has(p.id);
              const bloqueada = deshabilitado || (!p.habilitada && !actuales?.has(p.id));
              const nueva = actuales !== undefined && marcada && !actuales.has(p.id);
              const seQuita = actuales !== undefined && !marcada && actuales.has(p.id);
              const apagada = !p.habilitada && !marcada && !seQuita;
              return (
                <div
                  key={p.id}
                  className={cn(
                    "flex flex-col gap-2 rounded-xl border-[1.5px] p-3 transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-[#04B1AF]/50",
                    nueva
                      ? "border-emerald-500 bg-emerald-50 dark:border-emerald-600 dark:bg-emerald-950/40"
                      : marcada
                        ? "border-[#04B1AF] bg-[#E6F7F7] dark:bg-[#04B1AF]/12"
                        : seQuita
                          ? "border-dashed border-red-300 bg-red-50/50 dark:border-red-800 dark:bg-red-950/20"
                          : apagada
                            ? "border-border/60 bg-muted/50"
                            : "border-border bg-card hover:border-foreground/25",
                  )}
                >
                  <label className={cn("flex items-center justify-between gap-2", bloqueada ? "cursor-not-allowed" : "cursor-pointer")}>
                    <input type="checkbox" checked={marcada} disabled={bloqueada} onChange={() => alternar(p.id)} className="sr-only" />
                    <span
                      className={cn(
                        "flex min-w-0 items-center gap-2 text-sm",
                        nueva
                          ? "font-semibold text-emerald-800 dark:text-emerald-300"
                          : marcada
                            ? "font-semibold text-[#03514F] dark:text-[#5FD6D4]"
                            : seQuita
                              ? "font-medium text-red-700 line-through dark:text-red-300"
                              : apagada
                                ? "text-muted-foreground/70"
                                : "font-medium text-foreground/85",
                      )}
                    >
                      <DoorOpen className="size-[18px] shrink-0" aria-hidden />
                      <span className="line-clamp-2 leading-snug break-words">{p.nombre}</span>
                    </span>
                    {apagada ? (
                      <span className="shrink-0 text-[11px] text-muted-foreground/80">Deshabilitada</span>
                    ) : (
                      <span
                        className={cn(
                          "flex size-5 shrink-0 items-center justify-center rounded-[6px] border-[1.5px] text-white transition-colors",
                          nueva
                            ? "border-emerald-500 bg-emerald-500"
                            : marcada
                              ? "border-[#04B1AF] bg-[#04B1AF]"
                              : seQuita
                                ? "border-red-300 dark:border-red-800"
                                : "border-zinc-300 dark:border-zinc-600",
                          bloqueada && "opacity-60",
                        )}
                        aria-hidden
                      >
                        {marcada && <Check className="size-3" strokeWidth={3} />}
                      </span>
                    )}
                  </label>
                  {(marcada || seQuita) && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {marcada && (
                        <span className="relative inline-flex">
                          <select
                            aria-label={`Horario de ${p.nombre}`}
                            value={marcadas.get(p.id)}
                            disabled={deshabilitado}
                            onChange={(e) => franja(p.id, Number(e.target.value))}
                            className={cn(
                              "h-7 appearance-none rounded-md border bg-background pr-6 pl-2 text-xs focus-visible:ring-2 focus-visible:ring-[#04B1AF]/50 focus-visible:outline-none disabled:opacity-70",
                              nueva ? "border-emerald-200 text-emerald-800 dark:border-emerald-900 dark:text-emerald-300" : cn("border-[#B6E6E5] dark:border-[#04B1AF]/40", TEAL_TEXTO),
                            )}
                          >
                            {franjas.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.nombre}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="pointer-events-none absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2 opacity-60" aria-hidden />
                        </span>
                      )}
                      {nueva && <span className="text-xs text-emerald-700 dark:text-emerald-300">Nueva · se dará al guardar</span>}
                      {seQuita && <span className="text-xs text-red-700 dark:text-red-300">Se quitará al guardar</span>}
                    </div>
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
      <DialogContent className="top-1/2 -translate-y-1/2 gap-5 p-5 sm:max-w-md">
        <DialogHeader className="flex-row items-start gap-3 pr-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300" aria-hidden>
            <ShieldOff className="size-5" />
          </span>
          <div className="space-y-1">
            <DialogTitle>Retirar todos los accesos</DialogTitle>
            <DialogDescription>
              {persona.nombre}
              {persona.tarjeta !== null ? ` · tarjeta ${persona.tarjeta}` : ""} dejará de abrir {puertas.length === 1 ? "esta puerta" : `estas ${puertas.length} puertas`}: {puertas.join(", ")}. La tarjeta
              sigue registrada en N3000.
            </DialogDescription>
          </div>
        </DialogHeader>
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">Motivo (obligatorio)</span>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
            maxLength={500}
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-red-400 focus-visible:ring-2 focus-visible:ring-red-200 focus-visible:outline-none dark:focus-visible:ring-red-900"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="-mx-5 -mb-5 gap-2 px-5">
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
