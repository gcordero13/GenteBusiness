"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, ExternalLink, FileText, Info, Printer, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ESTADOS_CARNET, fotoBajaResolucion, fotoImprimible, MOTIVOS_CARNET, type MotivoCarnet } from "@/lib/carnet/datos";
import { ALTO, ANCHO, MARGEN_SEGURO, RANURA } from "@/lib/carnet/geometria";
import { motivoSugerido } from "@/lib/carnet/lista";
import { estaListo, nivelMaximo, resumenRevision, revisarCarnet, type NivelRevision, type PuntoRevision } from "@/lib/carnet/revision";
import { Insignia } from "../inventario-ti/piezas";
import type { EmpresaCarnetizacion, PersonaCarnetizacion } from "./actions";
import { CarnetPreview, escenaCarnet } from "./CarnetPreview";

/** Same cap as the PDF route: a bigger batch is refused there, so it's stopped here first. */
export const MAX_CARNETS = 200;

/** The PDF request for a set of people; without `registrar` it's only a preview (nothing is logged). */
export function urlPdfCarnets(ids: string[]): string {
  return `/api/carnetizacion/pdf?ids=${encodeURIComponent(ids.join(","))}`;
}

function fechaHoy(): string {
  return new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
}

/** ISO/IEC 7810 ID-1 corner radius: the PDF page is square, the punched card isn't. */
const RADIO_ESQUINA = 3.18;
const ZOOMS = [1, 1.5, 2] as const;
type Zoom = (typeof ZOOMS)[number] | "ajustar";
type Capas = { corte: boolean; segura: boolean; ranura: boolean };

const TONO_ESTADO = { neutral: "grey", ok: "ok", warn: "warn" } as const;
const COLOR_CAPA = { corte: "#e11d48", segura: "#2563eb", ranura: "#334155" } as const;

/** Phones get the card fitted to the screen; mm sizes would overflow at 150 %. */
function esTelefono(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 639px)").matches;
}

function esCampo(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

/**
 * Photo pixel sizes measured in the browser (the server never decodes them
 * for the list), so a soft photo can be flagged before it's printed.
 */
function useFotosChicas(urls: string[]): Map<string, { ancho: number; alto: number }> {
  const [chicas, setChicas] = useState(() => new Map<string, { ancho: number; alto: number }>());
  const clave = [...new Set(urls)].join("\n");
  useEffect(() => {
    let vigente = true;
    for (const url of clave ? clave.split("\n") : []) {
      const img = new Image();
      img.onload = () => {
        if (!vigente || !fotoBajaResolucion(img.naturalWidth, img.naturalHeight)) return;
        setChicas((m) => new Map(m).set(url, { ancho: img.naturalWidth, alto: img.naturalHeight }));
      };
      img.src = url;
    }
    return () => {
      vigente = false;
    };
  }, [clave]);
  return chicas;
}

interface Tarjeta {
  persona: PersonaCarnetizacion;
  nombre: string;
  empresa: EmpresaCarnetizacion | null;
  empresaNombre: string;
  puntos: PuntoRevision[];
}

/**
 * The step before printing badges: every card at real size (CSS mm) with the
 * cut line, safe zone and lanyard slot as optional guides, a per-card review
 * of what may print wrong, the exact PDF the card printer will get, and the
 * reason for the emission. Printing is never blocked by the review: Gestión
 * Humana decides.
 */
export function VistaPreviaImpresion({
  personas,
  empresas,
  puedeEditar,
  onCerrar,
  onImpreso,
  onAbrirPersona,
}: {
  personas: PersonaCarnetizacion[];
  empresas: EmpresaCarnetizacion[];
  puedeEditar: boolean;
  onCerrar: () => void;
  onImpreso: (n: number) => void;
  /** Opens a person's panel to fix what the review found. */
  onAbrirPersona: (id: string) => void;
}) {
  const uid = useId();
  const [pestana, setPestana] = useState<"carnets" | "pdf">("carnets");
  // The PDF is generated on the server: only asked for once its tab is opened, then kept.
  const [pdfPedido, setPdfPedido] = useState(false);
  const [pdfCargado, setPdfCargado] = useState(false);
  const [vista, setVista] = useState<"todos" | "uno">(() => (personas.length === 1 ? "uno" : "todos"));
  const [zoom, setZoom] = useState<Zoom>(() => (esTelefono() ? "ajustar" : 1.5));
  const [capas, setCapas] = useState<Capas>({ corte: true, segura: false, ranura: false });
  const [soloAvisos, setSoloAvisos] = useState(false);
  const [indice, setIndice] = useState(0);
  const [motivo, setMotivo] = useState<MotivoCarnet | "">(() => motivoSugerido(personas.map((p) => p.estado)));
  const [notas, setNotas] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [descarga, setDescarga] = useState<string | null>(null);
  const tabCarnets = useRef<HTMLButtonElement>(null);

  const n = personas.length;
  const ids = useMemo(() => personas.map((p) => p.id), [personas]);
  const demasiados = n > MAX_CARNETS;
  const empresaDe = useMemo(() => new Map(empresas.map((e) => [e.id, e])), [empresas]);
  const fotosChicas = useFotosChicas(personas.map((p) => p.datos.fotoUrl).filter((u): u is string => Boolean(u && fotoImprimible(u))));

  const tarjetas: Tarjeta[] = useMemo(
    () =>
      personas.map((p) => {
        const empresa = p.contacto.empresaId ? (empresaDe.get(p.contacto.empresaId) ?? null) : null;
        const empresaNombre = empresa?.nombre ?? p.contacto.empresa ?? "Sánchez Business & Corp";
        const escena = escenaCarnet({ texto: p.datos, fotoUrl: p.datos.fotoUrl, empresa: empresaNombre, marca: p.marca, opcion: p.opcion, logo: empresa?.logo ?? null });
        const fotoChica = p.datos.fotoUrl ? (fotosChicas.get(p.datos.fotoUrl) ?? null) : null;
        return { persona: p, nombre: `${p.datos.nombre} ${p.datos.apellidos}`.trim(), empresa, empresaNombre, puntos: revisarCarnet({ datos: p.datos, escena, fotoChica }) };
      }),
    [personas, empresaDe, fotosChicas],
  );
  const resumen = resumenRevision(tarjetas.map((t) => t.puntos));
  const visibles = soloAvisos ? tarjetas.filter((t) => !estaListo(t.puntos)) : tarjetas;
  const actual = Math.min(indice, Math.max(0, visibles.length - 1));
  const ancho = zoom === "ajustar" ? "100%" : `${Math.round(ANCHO * zoom * 100) / 100}mm`;

  function mover(delta: number) {
    setIndice(Math.max(0, Math.min(visibles.length - 1, actual + delta)));
  }

  function verPdf() {
    setPestana("pdf");
    setPdfPedido(true);
  }

  function imprimirPrueba() {
    if (demasiados) {
      setError(`Máximo ${MAX_CARNETS} carnets por lote.`);
      return;
    }
    // Plain GET without registrar: the route only renders, nothing goes to the Historial.
    window.open(urlPdfCarnets(ids), "_blank", "noopener");
  }

  /**
   * Generates and logs the badges. The tab is opened right away (inside the
   * click, so pop-up blockers allow it) and gets the PDF when it's ready;
   * errors come back here instead of a blank tab.
   */
  async function imprimirYRegistrar() {
    if (demasiados) {
      setError(`Máximo ${MAX_CARNETS} carnets por lote.`);
      return;
    }
    if (!motivo) {
      setError("Elige el motivo de la emisión.");
      return;
    }
    setError(null);
    setEnviando(true);
    const ventana = window.open("", "_blank");
    if (ventana) {
      ventana.document.title = "Generando carnets…";
      ventana.document.body.style.font = "16px system-ui, sans-serif";
      ventana.document.body.textContent = `Generando ${n === 1 ? "el carnet" : `${n} carnets`}…`;
    }
    try {
      const datos = new FormData();
      datos.set("ids", ids.join(","));
      datos.set("motivo", motivo);
      datos.set("notas", notas);
      datos.set("registrar", "1");
      const res = await fetch("/api/carnetizacion/pdf", { method: "POST", body: datos });
      if (!res.ok) {
        const cuerpo = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(cuerpo?.error ?? "No se pudieron generar los carnets.");
      }
      const url = URL.createObjectURL(await res.blob());
      if (ventana) ventana.location.href = url;
      // Also offered as a download with a proper file name (the viewer tab shows a generic one).
      setDescarga(url);
      onImpreso(n);
    } catch (e) {
      ventana?.close();
      setError(e instanceof Error ? e.message : "No se pudieron generar los carnets.");
    } finally {
      setEnviando(false);
    }
  }

  function teclas(e: React.KeyboardEvent) {
    if (pestana !== "carnets" || vista !== "uno" || esCampo(e.target)) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      mover(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      mover(1);
    }
  }

  const titulo = n === 1 ? `Carnet de ${tarjetas[0]?.nombre ?? ""}` : `${n} carnets`;

  return (
    <Dialog open onOpenChange={(o) => !o && !enviando && onCerrar()}>
      <DialogContent
        showCloseButton={false}
        initialFocus={tabCarnets}
        onKeyDown={teclas}
        className="top-0 flex h-dvh max-h-dvh w-full max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:top-[2.5vh] sm:h-[95vh] sm:max-h-[95vh] sm:max-w-[min(1280px,calc(100%-3rem))] sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b px-4 pt-3.5 pb-3 sm:px-6">
          <span className="mt-0.5 hidden size-9 shrink-0 items-center justify-center rounded-xl bg-[#04B1AF]/12 text-[#036E6C] sm:flex dark:text-[#5FD6D4]">
            <Printer className="size-[18px]" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-lg leading-tight font-semibold">Vista previa de impresión</DialogTitle>
            <DialogDescription className="mt-0.5 truncate">
              {titulo} · CR80, {ANCHO} × {ALTO} mm
            </DialogDescription>
          </div>
          <Button variant="ghost" size="icon" onClick={onCerrar} disabled={enviando} aria-label="Cerrar vista previa" className="-mr-1.5 shrink-0">
            <X className="size-5" aria-hidden />
          </Button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2.5 sm:px-6">
          <div role="tablist" aria-label="Vista" className="flex shrink-0 gap-0.5 rounded-lg bg-muted p-0.5">
            {(
              [
                { k: "carnets", label: "Carnets", ref: tabCarnets },
                { k: "pdf", label: "Como PDF", ref: undefined },
              ] as const
            ).map((t) => (
              <button
                key={t.k}
                ref={t.ref}
                type="button"
                role="tab"
                id={`${uid}-tab-${t.k}`}
                aria-controls={`${uid}-panel-${t.k}`}
                aria-selected={pestana === t.k}
                onClick={() => (t.k === "pdf" ? verPdf() : setPestana("carnets"))}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-sm transition-colors",
                  pestana === t.k ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                {t.k === "pdf" && <FileText className="size-3.5" aria-hidden />}
                {t.label}
              </button>
            ))}
          </div>

          {pestana === "carnets" && (
            <>
              {n > 1 && (
                <Segmentos
                  etiqueta="Mostrar"
                  valor={vista}
                  opciones={[
                    { v: "todos", label: "Todos" },
                    { v: "uno", label: "Uno por uno" },
                  ]}
                  onCambio={setVista}
                />
              )}
              <Segmentos
                etiqueta="Zoom"
                valor={zoom}
                opciones={[{ v: "ajustar" as Zoom, label: "Ajustar" }, ...ZOOMS.map((z) => ({ v: z as Zoom, label: `${z * 100} %` }))]}
                onCambio={setZoom}
              />
              <fieldset className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
                <legend className="sr-only">Guías de impresión</legend>
                <Guia etiqueta="Línea de corte" color={COLOR_CAPA.corte} activa={capas.corte} onCambio={(v) => setCapas((c) => ({ ...c, corte: v }))} />
                <Guia etiqueta={`Zona segura (${MARGEN_SEGURO} mm)`} color={COLOR_CAPA.segura} activa={capas.segura} onCambio={(v) => setCapas((c) => ({ ...c, segura: v }))} />
                <Guia etiqueta="Ranura del cordón" color="currentColor" rayada activa={capas.ranura} onCambio={(v) => setCapas((c) => ({ ...c, ranura: v }))} />
              </fieldset>
            </>
          )}
        </div>

        {/* Body */}
        <div className="relative min-h-0 flex-1 overflow-auto bg-zinc-100 dark:bg-zinc-900/70">
          <div role="tabpanel" id={`${uid}-panel-carnets`} aria-labelledby={`${uid}-tab-carnets`} hidden={pestana !== "carnets"} className="px-4 py-4 sm:px-6 sm:py-5">
            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <p className="flex items-center gap-1.5 font-medium" aria-live="polite">
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-4" aria-hidden />
                  {resumen.listos} {resumen.listos === 1 ? "listo" : "listos"}
                </span>
                <span className="text-muted-foreground" aria-hidden>
                  ·
                </span>
                <span className={cn("inline-flex items-center gap-1", resumen.conAvisos > 0 ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
                  <AlertTriangle className="size-4" aria-hidden />
                  {resumen.conAvisos} con avisos
                </span>
                {resumen.bloqueos > 0 && (
                  <span className="font-normal text-red-700 dark:text-red-300">({resumen.bloqueos} sin foto)</span>
                )}
              </p>
              {resumen.conAvisos > 0 && n > 1 && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-muted-foreground">
                  <input type="checkbox" checked={soloAvisos} onChange={(e) => setSoloAvisos(e.target.checked)} className="size-4 accent-[#036E6C]" />
                  Solo con avisos
                </label>
              )}
              <p className="text-xs text-muted-foreground sm:ml-auto">100 % ≈ tamaño real en pantalla. Los avisos no impiden imprimir.</p>
            </div>

            {visibles.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">Ningún carnet tiene avisos.</p>
            ) : vista === "todos" ? (
              <ul
                aria-label="Carnets a imprimir"
                className={cn(zoom === "ajustar" ? "grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-4 gap-y-6" : "flex flex-wrap justify-center gap-x-8 gap-y-8")}
              >
                {visibles.map((t) => (
                  <li key={t.persona.id} className={cn("min-w-0", zoom === "ajustar" && "flex justify-center")}>
                    <TarjetaImpresion tarjeta={t} ancho={ancho} capas={capas} onAbrirPersona={onAbrirPersona} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-center gap-4">
                <div className={cn("flex items-center gap-3", visibles.length < 2 && "hidden")}>
                  <Button variant="outline" size="icon" onClick={() => mover(-1)} disabled={actual === 0} aria-label="Carnet anterior">
                    <ChevronLeft className="size-4" aria-hidden />
                  </Button>
                  <span className="min-w-16 text-center text-sm font-medium tabular-nums" aria-live="polite">
                    {actual + 1} de {visibles.length}
                  </span>
                  <Button variant="outline" size="icon" onClick={() => mover(1)} disabled={actual >= visibles.length - 1} aria-label="Carnet siguiente">
                    <ChevronRight className="size-4" aria-hidden />
                  </Button>
                </div>
                <div className={cn("w-full", zoom === "ajustar" ? "flex max-w-[20rem] justify-center" : "flex justify-center")}>
                  <TarjetaImpresion key={visibles[actual].persona.id} tarjeta={visibles[actual]} ancho={ancho} capas={capas} onAbrirPersona={onAbrirPersona} grande />
                </div>
                {visibles.length > 1 && <p className="hidden text-xs text-muted-foreground sm:block">Usa las flechas ← → del teclado para pasar de carnet.</p>}
              </div>
            )}
          </div>

          <div role="tabpanel" id={`${uid}-panel-pdf`} aria-labelledby={`${uid}-tab-pdf`} hidden={pestana !== "pdf"} className="h-full px-4 py-4 sm:px-6 sm:py-5">
            <div className="flex h-full min-h-[420px] flex-col gap-3">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-xl border border-[#04B1AF]/30 bg-[#04B1AF]/8 px-3.5 py-2.5 text-sm text-[#036E6C] dark:text-[#5FD6D4]">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p className="min-w-0 flex-1">
                  Este es el archivo exacto que recibe la impresora. Imprime al <strong>100 % / tamaño real</strong>, sin ajustar a la página, en la impresora de carnets (CR80).
                </p>
                {!demasiados && (
                  <a href={urlPdfCarnets(ids)} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline">
                    Abrir en otra pestaña
                    <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                )}
              </div>
              {demasiados ? (
                <p className="rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  Son {n} carnets: el máximo por lote es {MAX_CARNETS}. Quita algunos de la selección.
                </p>
              ) : (
                pdfPedido && (
                  <div className="relative min-h-0 flex-1">
                    {/* A big batch takes a few seconds to render on the server. */}
                    {!pdfCargado && (
                      <p className="absolute inset-0 flex items-center justify-center gap-2 rounded-xl border bg-background text-sm text-muted-foreground" role="status">
                        <span className="size-4 animate-spin rounded-full border-2 border-[#04B1AF] border-t-transparent" aria-hidden />
                        Generando el PDF{n > 1 ? ` de ${n} carnets` : ""}…
                      </p>
                    )}
                    <iframe
                      title="PDF de los carnets"
                      src={urlPdfCarnets(ids)}
                      onLoad={() => setPdfCargado(true)}
                      className={cn("size-full rounded-xl border bg-white shadow-sm", !pdfCargado && "opacity-0")}
                    />
                  </div>
                )
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t bg-background px-4 py-3 sm:px-6">
          {descarga ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <p className="flex flex-1 items-start gap-2 text-sm">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                <span>
                  <span className="font-medium">{n === 1 ? "Carnet listo." : `${n} carnets listos.`}</span> Se abrieron en otra pestaña y quedaron registrados en el Historial.
                </span>
              </p>
              <div className="flex gap-2">
                <a href={descarga} download={`carnets-${fechaHoy()}.pdf`} className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted sm:flex-none">
                  Descargar PDF
                </a>
                <Button onClick={onCerrar} className="flex-1 sm:flex-none">
                  Listo
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-col gap-2 lg:flex-row lg:items-end">
                {puedeEditar && (
                  <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-[14rem_1fr]">
                    <label className="block min-w-0 space-y-1">
                      <span className="text-xs font-medium text-muted-foreground">Motivo</span>
                      <select
                        value={motivo}
                        onChange={(e) => setMotivo(e.target.value as MotivoCarnet | "")}
                        className="h-9 w-full rounded-lg border border-input bg-background px-2 text-sm"
                        aria-invalid={error === "Elige el motivo de la emisión." || undefined}
                      >
                        <option value="">Elige el motivo…</option>
                        {(Object.keys(MOTIVOS_CARNET) as MotivoCarnet[]).map((m) => (
                          <option key={m} value={m}>
                            {MOTIVOS_CARNET[m]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block min-w-0 space-y-1">
                      <span className="text-xs font-medium text-muted-foreground">Notas (opcional)</span>
                      <input
                        value={notas}
                        onChange={(e) => setNotas(e.target.value)}
                        maxLength={500}
                        placeholder="Ej.: se le cobró la reposición"
                        className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                      />
                    </label>
                  </div>
                )}
                <div className={cn("flex gap-2", !puedeEditar && "lg:ml-auto")}>
                  {!puedeEditar && (
                    <Button variant="ghost" onClick={onCerrar} className="h-9 flex-1 sm:flex-none">
                      Cerrar
                    </Button>
                  )}
                  <Button variant="outline" onClick={imprimirPrueba} disabled={enviando} className="h-9 flex-1 gap-1.5 sm:flex-none" title="Abre el PDF sin registrar la emisión">
                    <FileText className="size-4" aria-hidden />
                    Imprimir prueba
                  </Button>
                  {puedeEditar && (
                    <Button onClick={imprimirYRegistrar} disabled={enviando} className="h-9 flex-1 gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90 sm:flex-none">
                      <Printer className="size-4" aria-hidden />
                      {enviando ? "Generando…" : "Imprimir y registrar"}
                    </Button>
                  )}
                </div>
              </div>
              {error && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Segmentos<T extends string | number>({ etiqueta, valor, opciones, onCambio }: { etiqueta: string; valor: T; opciones: { v: T; label: string }[]; onCambio: (v: T) => void }) {
  return (
    <div role="group" aria-label={etiqueta} className="flex shrink-0 items-center gap-1.5">
      <span className="hidden text-xs text-muted-foreground xl:inline">{etiqueta}</span>
      <div className="flex gap-0.5 rounded-lg border bg-background p-0.5">
        {opciones.map((o) => (
          <button
            key={String(o.v)}
            type="button"
            aria-pressed={valor === o.v}
            onClick={() => onCambio(o.v)}
            className={cn(
              "h-6 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors",
              valor === o.v ? "bg-[#036E6C] text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Guia({ etiqueta, color, rayada, activa, onCambio }: { etiqueta: string; color: string; rayada?: boolean; activa: boolean; onCambio: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium whitespace-nowrap text-slate-700 dark:text-slate-300">
      <input type="checkbox" checked={activa} onChange={(e) => onCambio(e.target.checked)} className="size-3.5 accent-[#036E6C]" />
      <span
        aria-hidden
        className="inline-block h-2.5 w-4 rounded-[3px] border-[1.5px] border-dashed"
        style={{ borderColor: color, background: rayada ? `repeating-linear-gradient(45deg, ${color} 0 1px, transparent 1px 3px)` : undefined, borderStyle: rayada ? "solid" : "dashed" }}
      />
      {etiqueta}
    </label>
  );
}

const ESTILO_NIVEL: Record<NivelRevision, { icono: LucideIcon; clase: string }> = {
  bloqueo: { icono: AlertTriangle, clase: "text-red-700 dark:text-red-300" },
  aviso: { icono: AlertTriangle, clase: "text-amber-700 dark:text-amber-300" },
  info: { icono: Info, clase: "text-sky-700 dark:text-sky-300" },
};

function ChipRevision({ puntos }: { puntos: PuntoRevision[] }) {
  const nivel = nivelMaximo(puntos);
  if (nivel === "bloqueo") return <Insignia tono="bad">Sin foto</Insignia>;
  if (nivel === "aviso") {
    const k = puntos.filter((p) => p.nivel === "aviso").length;
    return <Insignia tono="warn">{k === 1 ? "1 aviso" : `${k} avisos`}</Insignia>;
  }
  return <Insignia tono="ok">Listo</Insignia>;
}

function TarjetaImpresion({ tarjeta, ancho, capas, onAbrirPersona, grande }: { tarjeta: Tarjeta; ancho: string; capas: Capas; onAbrirPersona: (id: string) => void; grande?: boolean }) {
  const { persona: p, nombre, empresa, empresaNombre, puntos } = tarjeta;
  const estado = ESTADOS_CARNET[p.estado];
  return (
    <figure className="flex max-w-full flex-col items-center gap-2.5" style={{ width: ancho }}>
      <div data-carnet={p.id} className="relative w-full" style={{ aspectRatio: `${ANCHO} / ${ALTO}` }}>
        <CarnetPreview
          texto={p.datos}
          fotoUrl={p.datos.fotoUrl}
          empresa={empresaNombre}
          marca={p.marca}
          opcion={p.opcion}
          logo={empresa?.logo ?? null}
          className="absolute inset-0 block size-full drop-shadow-[0_2px_6px_rgba(15,23,42,0.18)]"
        />
        <GuiasImpresion capas={capas} />
      </div>
      <figcaption className={cn("w-full min-w-0 space-y-1.5", grande ? "max-w-xs" : "")}>
        <div className="flex min-w-0 flex-col items-center gap-1 text-center">
          <span className="w-full truncate text-sm font-medium" title={nombre}>
            {nombre}
          </span>
          <span className="flex flex-wrap justify-center gap-1">
            <Insignia tono={TONO_ESTADO[estado.tono]}>{estado.label}</Insignia>
            <ChipRevision puntos={puntos} />
          </span>
        </div>
        {puntos.length > 0 && (
          <ul className="space-y-0.5" aria-label={`Revisión de ${nombre}`}>
            {puntos.map((punto) => {
              const { icono: Icono, clase } = ESTILO_NIVEL[punto.nivel];
              return (
                <li key={punto.clave}>
                  <button
                    type="button"
                    onClick={() => onAbrirPersona(p.id)}
                    className={cn("flex w-full items-start gap-1.5 rounded-md px-1.5 py-1 text-left text-xs leading-snug hover:bg-background/80 hover:underline", clase)}
                    aria-label={`${punto.texto}. Abrir el carnet de ${nombre} para corregirlo`}
                  >
                    <Icono className="mt-px size-3.5 shrink-0" aria-hidden />
                    <span className="min-w-0">{punto.texto}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </figcaption>
    </figure>
  );
}

/** Print guides drawn over the card in the card's own millimetres (same constants as the layout). */
function GuiasImpresion({ capas }: { capas: Capas }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!capas.corte && !capas.segura && !capas.ranura) return null;
  return (
    <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
      <defs>
        <pattern id={`rayas${id}`} width="1.1" height="1.1" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="1.1" height="1.1" fill="#ffffff" fillOpacity="0.75" />
          <line x1="0" y1="0" x2="0" y2="1.1" stroke={COLOR_CAPA.ranura} strokeWidth="0.5" />
        </pattern>
      </defs>
      {capas.segura && (
        <rect
          data-capa="segura"
          x={MARGEN_SEGURO}
          y={MARGEN_SEGURO}
          width={ANCHO - 2 * MARGEN_SEGURO}
          height={ALTO - 2 * MARGEN_SEGURO}
          rx={1}
          fill="none"
          stroke={COLOR_CAPA.segura}
          strokeWidth={0.22}
          strokeDasharray="1 0.7"
        />
      )}
      {capas.ranura && <rect data-capa="ranura" x={RANURA.x} y={RANURA.y} width={RANURA.w} height={RANURA.h} rx={RANURA.h / 2} fill={`url(#rayas${id})`} stroke={COLOR_CAPA.ranura} strokeWidth={0.25} />}
      {capas.corte && (
        <rect data-capa="corte" x={0} y={0} width={ANCHO} height={ALTO} rx={RADIO_ESQUINA} fill="none" stroke={COLOR_CAPA.corte} strokeWidth={0.3} strokeDasharray="1.4 0.9" />
      )}
    </svg>
  );
}
