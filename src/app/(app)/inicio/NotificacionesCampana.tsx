"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, ChevronRight } from "lucide-react";
import type { AvisoInicio, PendienteInicio } from "@/lib/inicio";

/**
 * The bell of the home page (Inicio redesign, 2026-11-28): how many things
 * are waiting, and a panel with the pending counts (each links to its
 * module) and today's notices.
 */
export function NotificacionesCampana({ pendientes, avisos }: { pendientes: PendienteInicio[]; avisos: AvisoInicio[] }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const total = pendientes.reduce((suma, p) => suma + p.n, 0) + avisos.length;

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(false);
    };
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", fuera);
      document.removeEventListener("keydown", escape);
    };
  }, [abierto]);

  return (
    <div ref={caja} className="relative">
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        aria-haspopup="dialog"
        aria-label={total > 0 ? `Notificaciones: ${total} pendientes` : "Notificaciones"}
        className="relative flex size-12 items-center justify-center rounded-xl border border-[#04B1AF]/40 bg-[#04B1AF]/10 text-[#036E6C] transition-colors hover:bg-[#04B1AF]/20 dark:text-[#5FD6D4]"
      >
        <Bell className="size-5" />
        {total > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-card bg-[#C2410C] px-1 text-[11px] font-bold text-white">
            {total > 9 ? "9+" : total}
          </span>
        )}
      </button>

      {abierto && (
        <div
          role="dialog"
          aria-label="Notificaciones"
          className="absolute top-full right-0 z-40 mt-2 w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-xl"
        >
          <p className="px-4 pt-3.5 pb-2.5 text-[15px] font-semibold">Notificaciones</p>
          {total === 0 ? (
            <p className="border-t px-4 py-6 text-center text-sm text-muted-foreground">Estás al día: no tienes pendientes.</p>
          ) : (
            <>
              {pendientes.length > 0 && (
                <>
                  <p className="bg-muted/60 px-4 py-1.5 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">Pendientes</p>
                  {pendientes.map((p) => (
                    <Link
                      key={p.clave}
                      href={p.href}
                      onClick={() => setAbierto(false)}
                      className="flex items-center gap-3 border-t px-4 py-2.5 transition-colors hover:bg-muted/50"
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#04B1AF]/12 text-sm font-bold text-[#036E6C] dark:text-[#5FD6D4]">
                        {p.n}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{p.titulo}</span>
                        {p.nota && (
                          <span className={`block text-xs ${p.alerta ? "font-semibold text-[#9A4A07] dark:text-orange-300" : "text-muted-foreground"}`}>
                            {p.nota}
                          </span>
                        )}
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
                  ))}
                </>
              )}
              {avisos.length > 0 && (
                <>
                  <p className="bg-muted/60 px-4 py-1.5 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">Avisos</p>
                  {avisos.map((a) => (
                    <Link
                      key={a.clave}
                      href={a.href}
                      onClick={() => setAbierto(false)}
                      className="flex items-start gap-3 border-t px-4 py-2.5 text-sm transition-colors hover:bg-muted/50"
                    >
                      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#04B1AF]" />
                      {a.texto}
                    </Link>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
