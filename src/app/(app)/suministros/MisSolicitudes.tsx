import { cn } from "@/lib/utils";
import type { MySupplyRequestRow } from "./actions";

const PASOS = ["Enviada", "Aprobada", "En preparación", "Entregada"];

/** How far along a request is: steps done, and whether the next one is in progress. */
export function avanceSolicitud(status: string): { hechos: number; enCurso: boolean; tono: "proceso" | "ok" | "parcial" | "cerrada" } {
  switch (status) {
    case "pendiente_aprobacion":
    case "editada_pendiente_reaprobacion":
      return { hechos: 1, enCurso: true, tono: "proceso" };
    case "aprobada":
      return { hechos: 2, enCurso: false, tono: "proceso" };
    case "en_preparacion":
      return { hechos: 2, enCurso: true, tono: "proceso" };
    case "parcial":
      return { hechos: 4, enCurso: false, tono: "parcial" };
    case "entregada":
      return { hechos: 4, enCurso: false, tono: "ok" };
    default: // rechazada, cancelada
      return { hechos: 0, enCurso: false, tono: "cerrada" };
  }
}

const TONO_ESTADO = {
  proceso: "bg-amber-100 text-amber-900",
  ok: "bg-emerald-100 text-emerald-800",
  parcial: "bg-muted text-foreground/75",
  cerrada: "bg-rose-100 text-rose-800",
};

// The person's recent requests, each with where it is: Enviada → Aprobada →
// En preparación → Entregada (approved with the user 2026-11-29).
export function MisSolicitudes({ requests }: { requests: MySupplyRequestRow[] }) {
  return (
    <section aria-label="Mis solicitudes" className="space-y-2.5 rounded-2xl border bg-card p-4 shadow-sm">
      <h2 className="text-base font-bold">Mis solicitudes</h2>
      {requests.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no has hecho ninguna solicitud.</p>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {requests.map((r) => {
            const avance = avanceSolicitud(r.status);
            return (
              <div key={r.id} className="space-y-2.5 rounded-xl border px-3.5 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold">#{r.requestNumber}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.createdAtLabel} · {r.itemCount} {r.itemCount === 1 ? "artículo" : "artículos"}
                    </p>
                  </div>
                  <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", TONO_ESTADO[avance.tono])}>
                    {r.statusLabel}
                  </span>
                </div>
                {avance.tono !== "cerrada" && (
                  <ol aria-label="Avance" className="grid grid-cols-4 gap-1">
                    {PASOS.map((paso, i) => (
                      <li key={paso} className="space-y-1">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "block h-1.5 rounded-full",
                            i < avance.hechos ? "bg-[#036E6C]" : i === avance.hechos && avance.enCurso ? "bg-amber-400" : "bg-muted",
                          )}
                        />
                        <span
                          className={cn(
                            "block text-[11px] leading-tight",
                            i < avance.hechos ? "font-medium text-foreground/80" : "text-muted-foreground",
                          )}
                        >
                          {paso}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
