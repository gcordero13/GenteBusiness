"use client";

import { useState } from "react";
import { CheckCircle2, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { departamentosDeVistas, filtrarPersonas, type VistasTutorial } from "@/lib/aprendizaje/tutorialVistas";

const FECHA = new Intl.DateTimeFormat("es-DO", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Santo_Domingo",
});

function iniciales(nombre: string) {
  const partes = nombre.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "?";
}

function Persona({ nombre, detalle }: { nombre: string; detalle: string }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#04B1AF]/15 text-[11px] font-bold text-[#036E6C]">
        {iniciales(nombre)}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{nombre}</span>
        <span className="block truncate text-xs text-muted-foreground">{detalle}</span>
      </span>
    </span>
  );
}

// Who watched a tutorial and who still hasn't (user, 2026-11-30).
export function VistasTutorialDialog({
  titulo,
  vistas,
  videoSubido,
  onClose,
}: {
  titulo: string;
  vistas: VistasTutorial;
  /** Uploaded video: we know who watched it to the end. */
  videoSubido: boolean;
  onClose: () => void;
}) {
  const [pestana, setPestana] = useState<"vieron" | "faltan">("vieron");
  const [busqueda, setBusqueda] = useState("");
  const [departamento, setDepartamento] = useState("");
  const departamentos = departamentosDeVistas(vistas);
  const vieron = filtrarPersonas(vistas.vieron, busqueda, departamento);
  const faltan = filtrarPersonas(vistas.faltan, busqueda, departamento);
  const terminaron = vistas.vieron.filter((v) => v.terminado).length;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="top-1/2 flex max-h-[88dvh] -translate-y-1/2 flex-col gap-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>¿Quién vio «{titulo}»?</DialogTitle>
          <DialogDescription>
            {vistas.vieron.length} lo {vistas.vieron.length === 1 ? "abrió" : "abrieron"}
            {videoSubido ? ` · ${terminaron} lo vieron completo` : ""} · {vistas.faltan.length}{" "}
            {vistas.faltan.length === 1 ? "persona no lo ha visto" : "personas no lo han visto"}.
          </DialogDescription>
        </DialogHeader>

        <div role="tablist" aria-label="Lista" className="flex w-fit gap-0.5 rounded-xl bg-muted p-1">
          {(
            [
              { key: "vieron", label: "Lo vieron", n: vistas.vieron.length },
              { key: "faltan", label: "No lo han visto", n: vistas.faltan.length },
            ] as const
          ).map((p) => (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={pestana === p.key}
              onClick={() => setPestana(p.key)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors",
                pestana === p.key ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              {p.label}
              <span className="tabular-nums opacity-70">{p.n}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <label className="relative min-w-44 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar persona"
              aria-label="Buscar persona"
              className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
            />
          </label>
          {departamentos.length > 0 && (
            <select
              aria-label="Departamento"
              value={departamento}
              onChange={(e) => setDepartamento(e.target.value)}
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
            >
              <option value="">Todos los departamentos</option>
              {departamentos.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border">
          {pestana === "vieron" ? (
            vieron.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                {vistas.vieron.length === 0 ? "Nadie lo ha abierto todavía." : "Nadie coincide con la búsqueda."}
              </p>
            ) : (
              <ul className="divide-y">
                {vieron.map((v) => (
                  <li key={v.appUserId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5">
                    <Persona nombre={v.nombre} detalle={v.departamento ?? v.email} />
                    <span className="flex items-center gap-3 text-xs text-muted-foreground">
                      {videoSubido &&
                        (v.terminado ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="size-3.5" />
                            Completo
                          </span>
                        ) : (
                          <span>Sin terminar</span>
                        ))}
                      <span>
                        {FECHA.format(new Date(v.ultimaVez))}
                        {v.veces > 1 ? ` · ${v.veces} veces` : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )
          ) : faltan.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {vistas.faltan.length === 0 ? "Todos los que deben verlo ya lo vieron." : "Nadie coincide con la búsqueda."}
            </p>
          ) : (
            <ul className="divide-y">
              {faltan.map((p) => (
                <li key={p.appUserId} className="px-3 py-2.5">
                  <Persona nombre={p.nombre} detalle={p.departamento ?? p.email} />
                </li>
              ))}
            </ul>
          )}
        </div>
        {!videoSubido && (
          <p className="text-xs text-muted-foreground">
            Los videos de enlace (YouTube, Vimeo…) no avisan cuando terminan: aquí se ve quién lo abrió.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
