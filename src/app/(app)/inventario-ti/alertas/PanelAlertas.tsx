"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Bell, CalendarClock, ChevronRight, ClipboardList, FileText, KeyRound, Package, ReceiptText, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PermisosInventario } from "@/lib/inventario/tipos";
import type { Pestana } from "../InventarioWorkspace";
import { cargarAlertas } from "./actions";
import type { Alerta, TipoAlerta } from "./modelo";

const ICONO: Record<TipoAlerta, typeof Bell> = {
  retirar: UserX,
  acuse: FileText,
  licencia: KeyRound,
  renovacion: CalendarClock,
  cobro: ReceiptText,
  tarea: ClipboardList,
  stock: Package,
};

// "Alertas" in the inventory header (user, 2026-12-01): one place for
// everything TI has to act on. Each alert jumps to the tab or page where it's
// solved. Only Editar / Autorizar have alerts (the server applies the same
// gates as the bell), so for read-only users the button isn't shown at all.
export function PanelAlertas({ permisos, onCambiarTab }: { permisos: PermisosInventario; onCambiarTab: (t: Pestana) => void }) {
  const visible = permisos.editar || permisos.autorizar;
  const [alertas, setAlertas] = useState<Alerta[] | null>(null);
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  function cargar() {
    cargarAlertas()
      .then((a) => setAlertas(a ?? []))
      // The panel is an extra: if it can't load, the page still works.
      .catch(() => setAlertas((v) => v ?? []));
  }

  useEffect(() => {
    if (visible) cargar();
  }, [visible]);

  useEffect(() => {
    if (!abierto) return;
    const alTeclado = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAbierto(false);
      boton.current?.focus();
    };
    const alClic = (e: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener("keydown", alTeclado);
    document.addEventListener("mousedown", alClic);
    return () => {
      document.removeEventListener("keydown", alTeclado);
      document.removeEventListener("mousedown", alClic);
    };
  }, [abierto]);

  if (!visible) return null;
  const n = alertas?.length ?? 0;

  function alternar() {
    // Fresh numbers each time it opens: TI may have just solved something.
    if (!abierto) cargar();
    setAbierto((v) => !v);
  }

  return (
    <div ref={raiz} className="relative">
      <Button
        ref={boton}
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        aria-expanded={abierto}
        aria-controls={panelId}
        aria-haspopup="dialog"
        aria-label={n > 0 ? `Alertas, ${n} pendientes` : "Alertas"}
        onClick={alternar}
      >
        <Bell className="size-4" aria-hidden />
        Alertas
        {n > 0 && (
          <span aria-hidden className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-semibold text-white tabular-nums">
            {n > 99 ? "99+" : n}
          </span>
        )}
      </Button>

      {abierto && (
        <div
          id={panelId}
          role="dialog"
          aria-label={`Alertas (${n})`}
          className="absolute top-full left-0 z-40 mt-2 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg"
        >
          <p className="border-b px-4 py-2.5 text-sm font-semibold">Alertas ({n})</p>
          <div className="max-h-[60vh] overflow-y-auto">
            {alertas === null ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">Cargando…</p>
            ) : n === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">Todo al día.</p>
            ) : (
              <ul className="divide-y">
                {alertas.map((a) => {
                  const Icono = ICONO[a.tipo] ?? Bell;
                  const contenido = (
                    <>
                      <span
                        className={cn(
                          "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg",
                          a.urgente ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400" : "bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]",
                        )}
                      >
                        <Icono className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{a.titulo}</span>
                        <span className="block text-xs text-muted-foreground">{a.detalle}</span>
                      </span>
                      <ChevronRight className="mt-1.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </>
                  );
                  const clase = "flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none";
                  return (
                    <li key={a.id}>
                      {a.destino.tipo === "url" ? (
                        <a href={a.destino.href} className={clase}>
                          {contenido}
                        </a>
                      ) : (
                        <button
                          type="button"
                          className={clase}
                          onClick={() => {
                            if (a.destino.tipo === "tab") onCambiarTab(a.destino.tab);
                            setAbierto(false);
                          }}
                        >
                          {contenido}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <p className="border-t bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
            Las alertas de usuarios inactivos se repiten cada día a las 8:00 a.m. hasta resolverse.
          </p>
        </div>
      )}
    </div>
  );
}
