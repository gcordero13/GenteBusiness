"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, CalendarRange, History, LayoutGrid, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { CATEGORY_BY_KEY, MAINTENANCE_CATEGORIES, type MaintenanceCategoryKey } from "./categories";
import {
  rescheduleMaintenanceRecord,
  type MaintenanceAssetRow,
  type MaintenanceRecordRow,
  type MaintenanceVendorRow,
} from "./actions";
import { agruparAgenda, fechaCorta, vehiculosConAtencion } from "./agenda";
import { AgendaView } from "./AgendaView";
import { MaintenanceCalendar } from "./MaintenanceCalendar";
import { MaintenanceListView } from "./MaintenanceListView";
import { MaintenanceBoardView } from "./MaintenanceBoardView";
import { MaintenanceDetailModal } from "./MaintenanceDetailModal";
import { CreateMaintenanceDialog } from "./CreateMaintenanceDialog";
import { CompleteMaintenanceDialog } from "./CompleteMaintenanceDialog";

type ViewMode = "agenda" | "calendario" | "tablero" | "historial";
const ALL_CATEGORY = "__todas__";

const VIEW_OPTIONS: { key: ViewMode; label: string; icon: typeof Calendar }[] = [
  { key: "agenda", label: "Agenda", icon: CalendarRange },
  { key: "calendario", label: "Calendario", icon: Calendar },
  { key: "tablero", label: "Tablero", icon: LayoutGrid },
  { key: "historial", label: "Historial", icon: History },
];

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function ServiciosGeneralesWorkspace({
  records,
  hoyIso,
  canManage,
  departments,
  areas,
  assets,
  vendors,
}: {
  records: MaintenanceRecordRow[];
  hoyIso: string;
  canManage: boolean;
  departments: { id: string; name: string }[];
  areas: { id: string; name: string }[];
  assets: MaintenanceAssetRow[];
  vendors: MaintenanceVendorRow[];
}) {
  const router = useRouter();
  const [year, month] = hoyIso.split("-").map(Number);
  const [view, setView] = useState<ViewMode>("agenda");
  const [category, setCategory] = useState<string>(ALL_CATEGORY);
  const [busqueda, setBusqueda] = useState("");
  const [area, setArea] = useState("");
  const [calYear, setCalYear] = useState(year);
  const [calMonth, setCalMonth] = useState(month);
  const [selectedRecord, setSelectedRecord] = useState<MaintenanceRecordRow | null>(null);
  const [completing, setCompleting] = useState<MaintenanceRecordRow | null>(null);
  const [createDialogDate, setCreateDialogDate] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const buscados = useMemo(() => {
    const palabras = normalizar(busqueda.trim()).split(/\s+/).filter(Boolean);
    const delArea = area ? records.filter((r) => r.areaId === area) : records;
    if (palabras.length === 0) return delArea;
    return delArea.filter((r) => {
      const asset = r.assetId ? assetById.get(r.assetId) : undefined;
      const texto = normalizar(
        [r.description, r.assetName, asset?.licensePlate, r.departmentName, r.areaName, r.vendorName, CATEGORY_BY_KEY.get(r.category)?.label]
          .filter(Boolean)
          .join(" "),
      );
      return palabras.every((p) => texto.includes(p));
    });
  }, [records, busqueda, area, assetById]);

  const filteredRecords = useMemo(
    () => (category === ALL_CATEGORY ? buscados : buscados.filter((r) => r.category === category)),
    [buscados, category],
  );

  // Each chip counts what's on the agenda (overdue + next 30 days) of its kind.
  const conteo = useMemo(() => {
    const enAgenda = agruparAgenda(buscados, hoyIso).flatMap((g) => g.filas);
    const porCategoria = new Map<string, number>();
    for (const r of enAgenda) porCategoria.set(r.category, (porCategoria.get(r.category) ?? 0) + 1);
    return { total: enAgenda.length, porCategoria };
  }, [buscados, hoyIso]);

  const monthRecords = useMemo(() => {
    const monthStart = `${calYear}-${String(calMonth).padStart(2, "0")}-01`;
    const nextMonthDate = new Date(Date.UTC(calMonth === 12 ? calYear + 1 : calYear, calMonth === 12 ? 0 : calMonth, 1));
    const monthEnd = nextMonthDate.toISOString().slice(0, 10);
    return filteredRecords.filter((r) => r.scheduledDate >= monthStart && r.scheduledDate < monthEnd);
  }, [filteredRecords, calYear, calMonth]);

  // Active plans per kind, with the next date one of them is due.
  const planes = useMemo(() => {
    return MAINTENANCE_CATEGORIES.map((c) => {
      const delTipo = records.filter((r) => r.category === c.key && r.seriesId && r.plan?.isActive);
      const series = new Set(delTipo.map((r) => r.seriesId));
      const proximo = delTipo
        .filter((r) => r.status === "programado" || r.status === "vencido")
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0];
      return { meta: c, n: series.size, proximo };
    }).filter((p) => p.n > 0);
  }, [records]);

  const vehiculos = useMemo(
    () => vehiculosConAtencion(assets.filter((a) => a.category === "vehiculos"), records, hoyIso).slice(0, 4),
    [assets, records, hoyIso],
  );

  function handleReschedule(recordId: string, newDateIso: string) {
    startTransition(async () => {
      await rescheduleMaintenanceRecord(recordId, newDateIso);
      router.refresh();
    });
  }

  function chip(key: string, label: string, n: number, Icono?: (typeof MAINTENANCE_CATEGORIES)[number]["icon"], color?: string) {
    const activo = category === key;
    return (
      <button
        key={key}
        type="button"
        aria-pressed={activo}
        onClick={() => setCategory(key as MaintenanceCategoryKey)}
        className={cn(
          "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors",
          activo
            ? "border-[#036E6C] bg-[#036E6C] font-semibold text-white"
            : "border-border bg-background font-medium text-foreground/85 hover:bg-muted",
        )}
      >
        {Icono && <Icono className={cn("size-3.5", !activo && color)} />}
        {label}
        <span
          className={cn(
            "min-w-5 rounded-full px-1.5 py-0.5 text-center text-[11px] leading-none font-bold tabular-nums",
            activo ? "bg-white/25 text-white" : "bg-muted text-muted-foreground",
          )}
        >
          {n}
        </span>
      </button>
    );
  }

  return (
    <div className="space-y-3">
      <section aria-label="Filtros" className="flex flex-col gap-2.5 rounded-2xl border bg-card p-3 shadow-sm">
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {chip(ALL_CATEGORY, "Todas", conteo.total)}
          {MAINTENANCE_CATEGORIES.map((c) =>
            chip(c.key, c.label, conteo.porCategoria.get(c.key) ?? 0, c.icon, c.badgeClass.split(" ").find((k) => k.startsWith("text-"))),
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex h-9 min-w-0 flex-[1_1_240px] items-center gap-2 rounded-lg border border-border bg-background px-3 text-muted-foreground focus-within:border-[#04B1AF] sm:max-w-80">
            <Search className="size-4 shrink-0" />
            <span className="sr-only">Buscar</span>
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar equipo, placa, área o proveedor"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>
          {areas.length > 0 && (
            <label className="flex items-center">
              <span className="sr-only">Área</span>
              <select
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="h-9 rounded-lg border border-border bg-background px-2 text-[13px]"
              >
                <option value="">Todas las áreas</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div role="group" aria-label="Vista" className="ml-auto flex gap-0.5 rounded-lg bg-muted p-0.5">
            {VIEW_OPTIONS.map((v) => (
              <button
                key={v.key}
                type="button"
                aria-pressed={view === v.key}
                onClick={() => setView(v.key)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors",
                  view === v.key ? "bg-[#036E6C] text-white shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <v.icon className="size-3.5" />
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {view === "agenda" && (
        <div className="flex flex-col gap-3 xl:flex-row xl:items-start">
          <div className="min-w-0 flex-1">
            <AgendaView
              records={filteredRecords}
              hoyIso={hoyIso}
              canManage={canManage}
              onSelectRecord={setSelectedRecord}
              onCompleteRecord={setCompleting}
            />
          </div>
          {(planes.length > 0 || vehiculos.length > 0) && (
            <aside className="flex w-full flex-col gap-3 xl:w-[340px] xl:shrink-0">
              {planes.length > 0 && (
                <section aria-label="Planes activos" className="rounded-2xl border bg-card p-3 shadow-sm">
                  <div className="flex items-center justify-between px-1 pb-1.5">
                    <h2 className="text-[15px] font-bold">Planes activos</h2>
                    {canManage && (
                      <Link href="/servicios-generales/planes" className="text-[13px] font-semibold text-[#036E6C] hover:underline">
                        Ver todos
                      </Link>
                    )}
                  </div>
                  {planes.map(({ meta, n, proximo }) => (
                    <button
                      key={meta.key}
                      type="button"
                      onClick={() => setCategory(meta.key)}
                      className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors hover:bg-muted"
                    >
                      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", meta.badgeClass)}>
                        <meta.icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{meta.label}</span>
                        <span className="block text-xs text-muted-foreground">
                          {n} {n === 1 ? "plan" : "planes"}
                        </span>
                      </span>
                      {proximo && (
                        <span
                          className={cn(
                            "text-xs whitespace-nowrap",
                            proximo.scheduledDate < hoyIso ? "font-semibold text-orange-800" : "text-foreground/70",
                          )}
                        >
                          {proximo.scheduledDate < hoyIso ? "Vencido" : fechaCorta(proximo.scheduledDate)}
                        </span>
                      )}
                    </button>
                  ))}
                </section>
              )}
              {vehiculos.length > 0 && (
                <section aria-label="Vehículos que necesitan atención" className="space-y-3 rounded-2xl border bg-card p-3 shadow-sm">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-[15px] font-bold">Vehículos que necesitan atención</h2>
                    <Link href="/servicios-generales/vehiculos" className="text-[13px] font-semibold text-[#036E6C] hover:underline">
                      Ver vehículos
                    </Link>
                  </div>
                  {vehiculos.map(({ vehiculo, pendiente }) => (
                    <Link
                      key={vehiculo.id}
                      href={`/servicios-generales/vehiculos?v=${vehiculo.id}`}
                      className="block space-y-1.5 rounded-lg px-1 py-1 hover:bg-muted/60"
                    >
                      <span className="flex justify-between gap-2 text-[13px]">
                        <span className="min-w-0 truncate">
                          <strong className="font-semibold">{vehiculo.name}</strong>
                          {vehiculo.licensePlate ? ` · ${vehiculo.licensePlate}` : ""}
                        </span>
                        <span className="shrink-0 font-semibold text-orange-800">{pendiente.falta}</span>
                      </span>
                      <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-orange-500" style={{ width: `${pendiente.avance}%` }} />
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {pendiente.nombre} · {pendiente.detalle.charAt(0).toLowerCase() + pendiente.detalle.slice(1)}
                      </span>
                    </Link>
                  ))}
                </section>
              )}
            </aside>
          )}
        </div>
      )}
      {view === "calendario" && (
        <MaintenanceCalendar
          year={calYear}
          month={calMonth}
          records={monthRecords}
          onNavigate={(y, m) => {
            setCalYear(y);
            setCalMonth(m);
          }}
          onSelectRecord={setSelectedRecord}
          onCreateAtDate={canManage ? setCreateDialogDate : () => {}}
          onRescheduleRecord={handleReschedule}
        />
      )}
      {view === "historial" && (
        <div className="rounded-2xl border bg-card p-4 shadow-sm">
          <MaintenanceListView
            records={filteredRecords}
            canManage={canManage}
            onSelectRecord={setSelectedRecord}
            onCompleteRecord={setCompleting}
          />
        </div>
      )}
      {view === "tablero" && <MaintenanceBoardView records={filteredRecords} onSelectRecord={setSelectedRecord} />}

      <MaintenanceDetailModal
        record={selectedRecord}
        canManage={canManage}
        onClose={() => setSelectedRecord(null)}
        onComplete={(r) => {
          setSelectedRecord(null);
          setCompleting(r);
        }}
      />

      {canManage && (
        <>
          <CompleteMaintenanceDialog
            record={completing}
            asset={completing?.assetId ? (assetById.get(completing.assetId) ?? null) : null}
            vendors={vendors}
            onClose={() => setCompleting(null)}
          />
          <CreateMaintenanceDialog
            departments={departments}
            areas={areas}
            assets={assets}
            vendors={vendors}
            hideTrigger
            open={createDialogDate !== null}
            onOpenChange={(next) => !next && setCreateDialogDate(null)}
            initialDate={createDialogDate ?? undefined}
          />
        </>
      )}
    </div>
  );
}
