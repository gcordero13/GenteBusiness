import Link from "next/link";
import { FileSignature, Monitor } from "lucide-react";
import { misEquipos } from "../inventario-ti/actions";

const FECHA = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santo_Domingo" });
const FECHA_DIA = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// The equipment IT has given me and the acts I still have to sign
// (Inventario de TI, 2026-12-01). Open to everyone: it only shows the
// logged-in person's own things, matched by their Agenda email.
export default async function MisEquiposPage() {
  const { equipos, pendientes } = await misEquipos();

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="mx-auto w-full max-w-3xl space-y-6 p-4 sm:p-6 lg:p-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Mis equipos</h1>
          <p className="text-sm text-muted-foreground">Los equipos de tecnología que tienes asignados y sus acuses de recibo.</p>
        </div>

        {pendientes.length > 0 && (
          <section className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <FileSignature className="size-4 text-amber-700 dark:text-amber-400" aria-hidden />
              {pendientes.length === 1 ? "Tienes un acuse por firmar" : `Tienes ${pendientes.length} acuses por firmar`}
            </h2>
            <ul className="space-y-1.5">
              {pendientes.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <span className="font-mono text-xs">{a.numero}</span> · {a.equipos} {a.equipos === 1 ? "equipo" : "equipos"} · {FECHA.format(new Date(a.fecha))}
                  </span>
                  <Link href={`/acuses/${a.id}`} className="rounded-lg bg-[#036E6C] px-3 py-1 text-xs font-semibold text-white hover:bg-[#036E6C]/90">
                    Ver y firmar
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-2xl border bg-card shadow-sm">
          {equipos.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">No tienes equipos asignados.</p>
          ) : (
            <ul className="divide-y">
              {equipos.map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#04B1AF]/12 text-[#036E6C]">
                    <Monitor className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{e.nombre}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[e.etiqueta, e.modelo, e.categoria].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-muted-foreground">
                    {e.asignadoAt && <span className="block">Desde {FECHA.format(new Date(e.asignadoAt))}</span>}
                    {e.prestamoHasta && (
                      <span className="block font-medium text-amber-700 dark:text-amber-400">
                        Préstamo · devolver antes del {FECHA_DIA.format(new Date(`${e.prestamoHasta}T00:00:00Z`))}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <p className="text-xs text-muted-foreground">
          Si algo no coincide o un equipo falla, se daña o se pierde, avisa al Departamento de Tecnología.
        </p>
      </div>
    </div>
  );
}
