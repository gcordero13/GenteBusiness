"use client";

import { CalendarCheck, Repeat } from "lucide-react";
import { cn } from "@/lib/utils";
import { CATEGORY_BY_KEY, formatMileage } from "./categories";
import type { MaintenanceRecordRow } from "./actions";
import { agruparAgenda, diasEntre, frecuenciaTexto, horaCorta } from "./agenda";
import { tituloRegistro } from "./CompleteMaintenanceDialog";

const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function partesFecha(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  return { sem: DIAS[fecha.getUTCDay()], dia: d, mes: MESES[m - 1] };
}

// Everything that's to be done - overdue, this week, the next weeks - of
// every kind (aires, vehículos, fumigación, plomería...), as approved with
// the user 2026-11-29.
export function AgendaView({
  records,
  hoyIso,
  canManage,
  onSelectRecord,
  onCompleteRecord,
}: {
  records: MaintenanceRecordRow[];
  hoyIso: string;
  canManage: boolean;
  onSelectRecord: (record: MaintenanceRecordRow) => void;
  onCompleteRecord: (record: MaintenanceRecordRow) => void;
}) {
  const grupos = agruparAgenda(records, hoyIso);

  if (grupos.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border bg-card p-10 text-center shadow-sm">
        <CalendarCheck className="size-8 text-muted-foreground/50" />
        <p className="text-sm text-muted-foreground">Nada pendiente en los próximos 30 días.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-2xl border bg-card p-3 shadow-sm sm:p-4">
      {grupos.map((g) => (
        <section key={g.clave} className="space-y-1.5">
          <h2
            className={cn(
              "px-1 text-xs font-bold tracking-wide uppercase",
              g.clave === "vencidos" ? "text-orange-800" : "text-foreground/70",
            )}
          >
            {g.titulo} <span className="font-medium text-muted-foreground">· {g.filas.length}</span>
          </h2>
          {g.filas.map((r) => {
            const meta = CATEGORY_BY_KEY.get(r.category);
            const Icono = meta?.icon;
            const vencido = g.clave === "vencidos";
            const { sem, dia, mes } = partesFecha(r.scheduledDate);
            const atraso = diasEntre(r.scheduledDate, hoyIso);
            const estado = vencido
              ? atraso <= 0
                ? "Vencido"
                : atraso === 1
                  ? "Ayer"
                  : `Hace ${atraso} días`
              : (horaCorta(r.scheduledTime) ?? "Programado");
            const detalle = [
              r.assetName,
              r.areaName,
              r.departmentName,
              r.nextDueMileage != null ? `toca a los ${formatMileage(r.nextDueMileage, r.odometerUnit)}` : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <div
                key={r.id}
                className={cn(
                  "flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5 sm:flex-nowrap",
                  vencido ? "border-orange-200 bg-orange-50/40" : "border-border/70",
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectRecord(r)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className="flex w-11 shrink-0 flex-col items-center leading-tight">
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase">{sem}</span>
                    <span className="text-lg font-bold">{dia}</span>
                    <span className="text-[10px] text-muted-foreground">{mes}</span>
                  </span>
                  <span
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-xl",
                      meta?.badgeClass ?? "bg-muted",
                    )}
                  >
                    {Icono && <Icono className="size-[18px]" />}
                  </span>
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[15px] font-semibold">{tituloRegistro(r)}</span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-foreground/70">
                        <Repeat className="size-3" />
                        {frecuenciaTexto(r.plan, r.odometerUnit)}
                      </span>
                    </span>
                    {detalle && <span className="block truncate text-[13px] text-foreground/70">{detalle}</span>}
                    {r.vendorName && <span className="block text-xs text-muted-foreground">{r.vendorName}</span>}
                  </span>
                </button>
                <span className="ml-auto flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                  <span
                    className={cn(
                      "rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
                      vencido ? "bg-orange-100 text-orange-800" : "bg-muted text-foreground/70",
                    )}
                  >
                    {estado}
                  </span>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => onCompleteRecord(r)}
                      className="h-8 rounded-lg border border-[#04B1AF]/40 bg-background px-3 text-[13px] font-semibold text-[#036E6C] transition-colors hover:bg-[#04B1AF]/10"
                    >
                      Completar
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
