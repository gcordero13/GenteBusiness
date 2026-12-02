"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MOTIVOS_CARNET, type EstadoCarnet, type MotivoCarnet } from "@/lib/carnet/datos";
import { motivoSugerido } from "@/lib/carnet/lista";

/** Builds the PDF request (also used by the "Vista previa PDF" links). */
export function urlPdfCarnets(ids: string[]): string {
  return `/api/carnetizacion/pdf?ids=${encodeURIComponent(ids.join(","))}`;
}

function fechaHoy(): string {
  return new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
}

/**
 * Asks why the badges are printed, then generates and logs them. The tab is
 * opened right away (inside the click, so pop-up blockers allow it) and gets
 * the PDF when it's ready; errors come back here instead of a blank tab.
 */
export function ImprimirDialog({
  personas,
  onCerrar,
  onImpreso,
}: {
  personas: { id: string; nombre: string; estado: EstadoCarnet }[];
  onCerrar: () => void;
  onImpreso: (n: number) => void;
}) {
  const [motivo, setMotivo] = useState<MotivoCarnet | "">(() => motivoSugerido(personas.map((p) => p.estado)));
  const [notas, setNotas] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [descarga, setDescarga] = useState<string | null>(null);
  const n = personas.length;

  async function imprimir() {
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
      datos.set("ids", personas.map((p) => p.id).join(","));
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

  return (
    <Dialog open onOpenChange={(o) => !o && !enviando && onCerrar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{descarga ? "Carnets listos" : n === 1 ? `Imprimir el carnet de ${personas[0].nombre}` : `Imprimir ${n} carnets`}</DialogTitle>
          <DialogDescription>
            {descarga
              ? "Se abrieron en otra pestaña y quedaron registrados en el Historial. Imprímelos en la impresora de carnets (tamaño CR80, sin márgenes)."
              : "Se genera un PDF con una página por carnet (CR80, 53.98 × 85.6 mm) y la emisión queda registrada en el Historial."}
          </DialogDescription>
        </DialogHeader>

        {descarga ? (
          <a href={descarga} download={`carnets-${fechaHoy()}.pdf`} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted">
            Descargar PDF
          </a>
        ) : (
          <div className="space-y-3">
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-sm font-medium">Motivo</legend>
              {(Object.keys(MOTIVOS_CARNET) as MotivoCarnet[]).map((m) => (
                <label key={m} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm has-checked:border-[#04B1AF] has-checked:bg-[#04B1AF]/8">
                  <input type="radio" name="motivo" value={m} checked={motivo === m} onChange={() => setMotivo(m)} className="accent-[#036E6C]" />
                  {MOTIVOS_CARNET[m]}
                </label>
              ))}
            </fieldset>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Notas (opcional)</span>
              <textarea
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                maxLength={500}
                rows={2}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="Ej.: se le cobró la reposición"
              />
            </label>
            {error && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {descarga ? (
            <Button onClick={onCerrar}>Listo</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onCerrar} disabled={enviando}>
                Cancelar
              </Button>
              <Button onClick={imprimir} disabled={enviando} className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90">
                <Printer className="size-4" aria-hidden />
                {enviando ? "Generando…" : n === 1 ? "Imprimir y registrar" : `Imprimir y registrar ${n}`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
