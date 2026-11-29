"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

// Pull down from the top to refresh the page's data (asked by the user
// 2026-11-29, for GoServices and wherever it helps). It's the app's scroll
// container, so every page gets it. router.refresh() reloads the server
// data in place: filters, tabs and anything typed stay as they are.

const UMBRAL = 70;
const MAXIMO = 110;

/** Something between the finger and the container is scrolled down: let it scroll, don't refresh. */
function hayScrollArriba(desde: EventTarget | null, contenedor: HTMLElement): boolean {
  if (contenedor.scrollTop > 0) return true;
  for (let n = desde as HTMLElement | null; n && n !== contenedor; n = n.parentElement) {
    if (n.scrollTop > 0) return true;
  }
  return false;
}

export function PullToRefresh({ className, children }: { className?: string; children: React.ReactNode }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  const [tiron, setTiron] = useState(0);
  const tironRef = useRef(0);
  const inicio = useRef<{ x: number; y: number } | null>(null);
  const refrescar = useRef(() => {});

  useEffect(() => {
    refrescar.current = () => startTransition(() => router.refresh());
  }, [router]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const poner = (v: number) => {
      tironRef.current = v;
      setTiron(v);
    };

    function onStart(e: TouchEvent) {
      if (e.touches.length !== 1 || hayScrollArriba(e.target, el!)) {
        inicio.current = null;
        return;
      }
      inicio.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }

    function onMove(e: TouchEvent) {
      if (!inicio.current) return;
      const dy = e.touches[0].clientY - inicio.current.y;
      const dx = Math.abs(e.touches[0].clientX - inicio.current.x);
      if (dy <= 0 || dx > dy) {
        if (tironRef.current) poner(0);
        if (dy < 0 || dx > dy) inicio.current = null;
        return;
      }
      poner(Math.min(MAXIMO, dy * 0.5));
      if (e.cancelable) e.preventDefault();
    }

    function onEnd() {
      if (inicio.current && tironRef.current >= UMBRAL) refrescar.current();
      inicio.current = null;
      poner(0);
    }

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  const visible = isPending ? UMBRAL : tiron;
  const listo = tiron >= UMBRAL;

  return (
    <div ref={ref} className={cn("overscroll-y-contain", className)}>
      <div aria-hidden={!isPending} className="pointer-events-none sticky top-0 z-30 h-0">
        <div
          className={cn(
            "mx-auto flex size-10 items-center justify-center rounded-full border bg-card shadow-md",
            tiron === 0 && "transition-transform duration-200",
          )}
          style={{
            transform: `translateY(${visible - 44}px)`,
            opacity: visible > 0 ? Math.min(1, visible / UMBRAL) : 0,
          }}
        >
          <RefreshCw
            className={cn("size-5", listo || isPending ? "text-[#036E6C]" : "text-muted-foreground", isPending && "animate-spin")}
            style={isPending ? undefined : { transform: `rotate(${tiron * 3}deg)` }}
          />
          {isPending && <span className="sr-only">Actualizando…</span>}
        </div>
      </div>
      {children}
    </div>
  );
}
