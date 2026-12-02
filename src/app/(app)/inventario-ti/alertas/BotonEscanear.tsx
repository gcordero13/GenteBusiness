"use client";

import { useEffect, useRef, useState } from "react";
import { ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Activo } from "@/lib/inventario/tipos";
import { buscarActivo, extraerEtiqueta } from "./escaneo";

// "Escanear" in the inventory header (user, 2026-12-01): point the phone at an
// asset's QR or barcode and its panel opens. Uses the browser's own
// BarcodeDetector (Chrome / Edge / Android), no library. Where it doesn't
// exist (Safari on iPhone) or the camera is refused, the text box is the way
// in, and it's also what a USB scanner types into (tag + Enter).

interface Lector {
  detect(fuente: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
interface LectorNativo {
  new (opciones?: { formats: string[] }): Lector;
  getSupportedFormats?: () => Promise<string[]>;
}

const FORMATOS = ["qr_code", "code_128", "code_39"];
// Fast enough to feel instant, slow enough not to heat the phone.
const INTERVALO_MS = 250;

function lectorNativo(): LectorNativo | null {
  if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
  return (window as unknown as { BarcodeDetector?: LectorNativo }).BarcodeDetector ?? null;
}

export function BotonEscanear({ activos, onAbrir }: { activos: Activo[]; onAbrir: (id: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setAbierto(true)}>
        <ScanLine className="size-4" aria-hidden />
        Escanear
      </Button>
      {abierto && (
        <DialogoEscaneo
          activos={activos}
          onCerrar={() => setAbierto(false)}
          onEncontrado={(id) => {
            setAbierto(false);
            onAbrir(id);
          }}
        />
      )}
    </>
  );
}

type EstadoCamara = "iniciando" | "activa" | "no_soportada" | "denegada";

function DialogoEscaneo({ activos, onCerrar, onEncontrado }: { activos: Activo[]; onCerrar: () => void; onEncontrado: (id: string) => void }) {
  const [camara, setCamara] = useState<EstadoCamara>(() => (lectorNativo() ? "iniciando" : "no_soportada"));
  const [texto, setTexto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  /** True when the text pointed to an asset (and it was opened). */
  function resolver(valor: string): boolean {
    const id = buscarActivo(activos, valor);
    if (id) {
      onEncontrado(id);
      return true;
    }
    const etiqueta = extraerEtiqueta(valor);
    setError(etiqueta ? `No se encontró ningún activo con la etiqueta ${etiqueta}.` : "Escribe la etiqueta del activo.");
    return false;
  }
  // The camera loop lives in an effect that runs once; it reads the latest
  // resolver (current assets and callbacks) through this ref.
  const resolverActual = useRef(resolver);
  useEffect(() => {
    resolverActual.current = resolver;
  });

  useEffect(() => {
    const Nativo = lectorNativo();
    if (!Nativo) return;
    let cancelado = false;
    let flujo: MediaStream | null = null;
    let temporizador: number | undefined;
    let ultimo = "";

    (async () => {
      try {
        const soportados = (await Nativo.getSupportedFormats?.()) ?? FORMATOS;
        const formatos = FORMATOS.filter((f) => soportados.includes(f));
        const lector = new Nativo({ formats: formatos.length ? formatos : FORMATOS });
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        // Closed while the permission prompt was up (or React's dev double
        // mount): the cleanup already ran, so stop this stream here.
        if (cancelado) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        flujo = s;
        if (!video.current) return;
        video.current.srcObject = flujo;
        await video.current.play();
        if (cancelado) return;
        setCamara("activa");
        const leer = async () => {
          if (cancelado || !video.current) return;
          try {
            for (const c of await lector.detect(video.current)) {
              // The same unknown code stays in front of the camera for a
              // while: only report it once.
              if (c.rawValue === ultimo) continue;
              ultimo = c.rawValue;
              if (resolverActual.current(c.rawValue)) return;
            }
          } catch {
            // A frame that couldn't be read; try the next one.
          }
          temporizador = window.setTimeout(leer, INTERVALO_MS);
        };
        void leer();
      } catch {
        if (!cancelado) setCamara("denegada");
      }
    })();

    return () => {
      // Closing the dialog must turn the camera (and its light) off.
      cancelado = true;
      window.clearTimeout(temporizador);
      flujo?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const conCamara = camara === "iniciando" || camara === "activa";

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 -translate-y-1/2 gap-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Escanear activo</DialogTitle>
          <DialogDescription>
            {conCamara ? "Apunta la cámara al código QR o de barras de la etiqueta." : "Escribe la etiqueta o usa un lector de códigos USB."}
          </DialogDescription>
        </DialogHeader>

        {conCamara ? (
          <div className="relative overflow-hidden rounded-lg bg-black">
            <video ref={video} muted playsInline aria-label="Vista de la cámara" className="aspect-video w-full object-cover" />
            <span aria-hidden className="pointer-events-none absolute inset-[18%] rounded-lg border-2 border-[#04B1AF]/90" />
            {camara === "iniciando" && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Abriendo la cámara…</p>}
          </div>
        ) : (
          <p role="status" className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            {camara === "no_soportada"
              ? "Este navegador no puede leer códigos con la cámara (por ejemplo, Safari en iPhone)."
              : "No se pudo usar la cámara (permiso denegado o no disponible)."}
          </p>
        )}

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (resolver(texto)) setTexto("");
          }}
        >
          <input
            autoFocus
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setError(null);
            }}
            placeholder="Escribe o escanea la etiqueta (GSB-…)"
            aria-label="Etiqueta del activo"
            autoComplete="off"
            className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 font-mono text-sm"
          />
          <Button type="submit" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90">
            Abrir
          </Button>
        </form>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
