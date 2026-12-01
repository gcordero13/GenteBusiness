"use client";

import { useEffect, useImperativeHandle, useRef } from "react";
import { cn } from "@/lib/utils";

// Signature pad for the acuses. Pointer events cover mouse, pen and touch
// with one code path, and `touch-action: none` stops the phone from scrolling
// the page while the person signs with a finger.

export interface FirmaPadHandle {
  /** The signature as a transparent PNG data URL, or null while it's empty. */
  aPng: () => string | null;
  limpiar: () => void;
}

const TINTA = "#12264a";
const GROSOR = 2.2;

type Punto = { x: number; y: number };

export function FirmaPad({
  ref,
  onCambio,
  etiqueta = "Firme aquí con el mouse o el dedo",
  className,
}: {
  ref?: React.Ref<FirmaPadHandle>;
  onCambio?: (tieneTrazos: boolean) => void;
  etiqueta?: string;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Strokes are kept in CSS pixels so they can be redrawn when the canvas is
  // resized (rotating a phone): resizing a canvas wipes its pixels.
  const trazosRef = useRef<Punto[][]>([]);
  const actualRef = useRef<Punto[] | null>(null);
  const escalaRef = useRef(1);
  // Latest callback without re-running the resize effect when the parent re-renders.
  const onCambioRef = useRef(onCambio);
  useEffect(() => {
    onCambioRef.current = onCambio;
  }, [onCambio]);

  function contexto() {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return null;
    ctx.setTransform(escalaRef.current, 0, 0, escalaRef.current, 0, 0);
    ctx.strokeStyle = TINTA;
    ctx.fillStyle = TINTA;
    ctx.lineWidth = GROSOR;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    return ctx;
  }

  function dibujarTrazo(ctx: CanvasRenderingContext2D, trazo: Punto[]) {
    if (trazo.length === 1) {
      // A tap leaves a dot, like a pen touching paper.
      ctx.beginPath();
      ctx.arc(trazo[0].x, trazo[0].y, GROSOR / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(trazo[0].x, trazo[0].y);
    for (const p of trazo.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ajustar = () => {
      const caja = canvas.getBoundingClientRect();
      // Capped at 2x: sharp enough on retina screens while keeping the PNG
      // well under the server's size limit.
      const escala = Math.min(window.devicePixelRatio || 1, 2);
      const ancho = Math.round(caja.width * escala);
      const alto = Math.round(caja.height * escala);
      if (!ancho || !alto || (canvas.width === ancho && canvas.height === alto)) return;
      canvas.width = ancho;
      canvas.height = alto;
      escalaRef.current = escala;
      const ctx = contexto();
      if (ctx) for (const t of trazosRef.current) dibujarTrazo(ctx, t);
    };
    ajustar();
    if (typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(ajustar);
    observador.observe(canvas);
    return () => observador.disconnect();
    // contexto/dibujarTrazo only read refs, so running once is enough.
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      aPng: () => (trazosRef.current.length && canvasRef.current ? canvasRef.current.toDataURL("image/png") : null),
      limpiar: () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        trazosRef.current = [];
        actualRef.current = null;
        canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
        onCambioRef.current?.(false);
      },
    }),
    [],
  );

  function punto(e: React.PointerEvent<HTMLCanvasElement> | PointerEvent): Punto {
    const caja = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - caja.left, y: e.clientY - caja.top };
  }

  function alBajar(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    // Keeps receiving moves when the finger slides past the edge, so the stroke ends cleanly.
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const trazo = [punto(e)];
    actualRef.current = trazo;
    const eraVacio = trazosRef.current.length === 0;
    trazosRef.current.push(trazo);
    const ctx = contexto();
    if (ctx) dibujarTrazo(ctx, trazo);
    if (eraVacio) onCambioRef.current?.(true);
  }

  function alMover(e: React.PointerEvent<HTMLCanvasElement>) {
    const trazo = actualRef.current;
    if (!trazo) return;
    // Coalesced events give every sample the device produced between frames,
    // which keeps fast pen and finger strokes smooth instead of jagged.
    const nuevos = (e.nativeEvent.getCoalescedEvents?.() ?? []).map(punto);
    if (nuevos.length === 0) nuevos.push(punto(e));
    const ctx = contexto();
    if (!ctx) return;
    ctx.beginPath();
    const ultimo = trazo[trazo.length - 1];
    ctx.moveTo(ultimo.x, ultimo.y);
    for (const p of nuevos) {
      ctx.lineTo(p.x, p.y);
      trazo.push(p);
    }
    ctx.stroke();
  }

  function alSoltar() {
    actualRef.current = null;
  }

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={etiqueta}
      className={cn("block h-28 w-full cursor-crosshair touch-none rounded-md bg-white select-none", className)}
      style={{ touchAction: "none" }}
      onPointerDown={alBajar}
      onPointerMove={alMover}
      onPointerUp={alSoltar}
      onPointerCancel={alSoltar}
      onLostPointerCapture={alSoltar}
    />
  );
}
