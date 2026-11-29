"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ClipboardList,
  Inbox,
  MousePointerClick,
  Palmtree,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SignatureWithUrl } from "@/app/(app)/(admin)/document-stamps/page";
import { STATUS_LABEL, TIPO_LABEL } from "./SolicitudesPills";
import { SolicitudesTicketDetail } from "./SolicitudesTicketDetail";
import { rangoCorto } from "./PermisosResumen";

const PAGE_SIZE = 10;
const TODOS = "__all__";

function normalizeForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export interface SolicitudRequestRow {
  id: string;
  requester_app_user_id: string;
  first_name: string;
  last_name: string;
  tipo: string;
  period: string | null;
  date_from: string;
  date_to: string;
  return_date: string | null;
  days_requested: number | null;
  days_pending: number | null;
  notes: string | null;
  status: string;
  supervisor_app_user_id: string;
  created_at: string;
  supervisor_decision: string | null;
  supervisor_decided_at: string | null;
  supervisor_comments: string | null;
  supervisor_first_name: string | null;
  supervisor_last_name: string | null;
  rrhh_decision: string | null;
  rrhh_decided_at: string | null;
  rrhh_comments: string | null;
  rrhh_period_confirmed: string | null;
  rrhh_has_current_vacation: boolean | null;
  rrhh_is_advance: boolean | null;
  constancia_drive_id: string | null;
  constancia_item_id: string | null;
}

type Alcance = "mias" | "aprobar" | "equipo";

/** Status chips: "En trámite" groups both approval steps. */
const ESTADOS: { key: string; label: string; incluye: string[] }[] = [
  { key: TODOS, label: "Todas", incluye: [] },
  { key: "tramite", label: "En trámite", incluye: ["pendiente_supervisor", "pendiente_rrhh"] },
  { key: "aprobado", label: "Aprobadas", incluye: ["aprobado"] },
  { key: "rechazado", label: "Rechazadas", incluye: ["rechazado"] },
];

const ESTADO_CORTO: Record<string, { label: string; clase: string }> = {
  pendiente_supervisor: { label: "Jefe directo", clase: "bg-amber-100 text-amber-900" },
  pendiente_rrhh: { label: "RRHH", clase: "bg-amber-100 text-amber-900" },
  aprobado: { label: "Aprobada", clase: "bg-emerald-100 text-emerald-800" },
  rechazado: { label: "Rechazada", clase: "bg-rose-100 text-rose-800" },
};

function duracion(r: SolicitudRequestRow): string {
  if (r.days_requested != null) return r.days_requested === 1 ? "1 día" : `${r.days_requested} días`;
  return r.date_from === r.date_to ? "1 día" : "";
}

interface SolicitudesTicketExplorerProps {
  requests: SolicitudRequestRow[];
  attachmentUrlByRequestId: Record<string, string>;
  signatures: SignatureWithUrl[];
  userId: string;
  canAuthorize: boolean;
}

// Permisos list (redesign approved by the user 2026-11-29): your own
// requests and the ones waiting for your answer are separate tabs - they
// used to be mixed in one list. Visibility is unchanged: the server only
// returns the requester's own, their direct reports' and, for Gestión
// Humana, everyone's.
export function SolicitudesTicketExplorer({
  requests,
  attachmentUrlByRequestId,
  signatures,
  userId,
  canAuthorize,
}: SolicitudesTicketExplorerProps) {
  const grupos = useMemo(
    () => ({
      mias: requests.filter((r) => r.requester_app_user_id === userId),
      aprobar: requests.filter(
        (r) =>
          (r.status === "pendiente_supervisor" && r.supervisor_app_user_id === userId) ||
          (r.status === "pendiente_rrhh" && canAuthorize),
      ),
      equipo: requests.filter((r) => r.requester_app_user_id !== userId),
    }),
    [requests, userId, canAuthorize],
  );

  const [alcance, setAlcance] = useState<Alcance>(() =>
    grupos.mias.length === 0 && grupos.aprobar.length > 0 ? "aprobar" : "mias",
  );
  const [estado, setEstado] = useState(TODOS);
  const [tipoFilter, setTipoFilter] = useState(TODOS);
  const [search, setSearch] = useState("");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Phones show one pane at a time: the list or the selected request.
  const [mobileView, setMobileView] = useState<"list" | "detail">("list");

  const base = grupos[alcance];
  const muestraNombre = alcance !== "mias";

  const conteoEstados = useMemo(() => {
    const conteo: Record<string, number> = {};
    for (const e of ESTADOS) conteo[e.key] = e.key === TODOS ? base.length : base.filter((r) => e.incluye.includes(r.status)).length;
    return conteo;
  }, [base]);

  const searchTokens = useMemo(() => normalizeForSearch(search.trim()).split(/\s+/).filter(Boolean), [search]);

  const filtered = useMemo(() => {
    const incluye = ESTADOS.find((e) => e.key === estado)?.incluye ?? [];
    return base.filter((r) => {
      if (estado !== TODOS && !incluye.includes(r.status)) return false;
      if (tipoFilter !== TODOS && r.tipo !== tipoFilter) return false;
      if (searchTokens.length > 0) {
        const fullName = normalizeForSearch(`${r.first_name} ${r.last_name}`);
        if (!searchTokens.every((token) => fullName.includes(token))) return false;
      }
      return true;
    });
  }, [base, estado, tipoFilter, searchTokens]);

  const sorted = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => {
      const diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      return sortDir === "asc" ? diff : -diff;
    });
    return copy;
  }, [filtered, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = sorted.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const pageEnd = Math.min(safePage * PAGE_SIZE, sorted.length);
  const pageItems = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectedRequest = useMemo(() => {
    const found = selectedId ? sorted.find((r) => r.id === selectedId) : undefined;
    return found ?? sorted[0] ?? null;
  }, [sorted, selectedId]);

  function cambiarAlcance(nuevo: Alcance) {
    setAlcance(nuevo);
    setEstado(TODOS);
    setSearch("");
    setPage(1);
    setMobileView("list");
  }

  function goToPage(next: number) {
    setPage(Math.min(Math.max(1, next), totalPages));
  }

  const tabs: { key: Alcance; label: string; n: number; alerta?: boolean }[] = [
    { key: "mias", label: "Mis solicitudes", n: grupos.mias.length },
    ...(grupos.aprobar.length > 0 || canAuthorize || grupos.equipo.length > 0
      ? [{ key: "aprobar" as const, label: "Por aprobar", n: grupos.aprobar.length, alerta: true }]
      : []),
    ...(grupos.equipo.length > 0 ? [{ key: "equipo" as const, label: canAuthorize ? "Todas" : "Mi equipo", n: grupos.equipo.length }] : []),
  ];

  return (
    <section aria-label="Solicitudes" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Qué ver" className="flex gap-0.5 rounded-xl bg-muted p-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={alcance === t.key}
              onClick={() => cambiarAlcance(t.key)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm transition-colors",
                alcance === t.key
                  ? "bg-background font-semibold text-foreground shadow-sm"
                  : "font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {t.n > 0 && (
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1.5 py-0.5 text-center text-[11px] leading-none font-bold tabular-nums",
                    t.alerta ? "bg-orange-600 text-white" : "bg-muted-foreground/15 text-foreground/70",
                  )}
                >
                  {t.n}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ESTADOS.map((e) => (
            <button
              key={e.key}
              type="button"
              aria-pressed={estado === e.key}
              onClick={() => {
                setEstado(e.key);
                setPage(1);
              }}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors",
                estado === e.key
                  ? "border-[#036E6C] bg-[#036E6C] font-semibold text-white"
                  : "border-border bg-background font-medium text-foreground/85 hover:bg-muted",
              )}
            >
              {e.label}
              <span className={cn("text-[11px] font-bold tabular-nums", estado === e.key ? "text-white/85" : "text-muted-foreground")}>
                {conteoEstados[e.key] ?? 0}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex w-full min-w-0 flex-col gap-3 md:min-h-[28rem] md:flex-row">
        {/* LIST */}
        <div
          className={cn(
            mobileView === "detail" ? "hidden md:flex" : "flex",
            "w-full min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-sm md:max-h-[44rem] md:w-[360px] md:shrink-0",
          )}
        >
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
            {muestraNombre && (
              <label className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg border bg-background px-2 text-muted-foreground">
                <Search className="size-3.5 shrink-0" />
                <span className="sr-only">Buscar por colaborador</span>
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Buscar por colaborador"
                  className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
                />
              </label>
            )}
            <label className="flex items-center">
              <span className="sr-only">Filtrar por tipo</span>
              <select
                value={tipoFilter}
                onChange={(e) => {
                  setTipoFilter(e.target.value);
                  setPage(1);
                }}
                className="h-8 rounded-lg border bg-background px-2 text-xs"
              >
                <option value={TODOS}>Todos los tipos</option>
                {Object.entries(TIPO_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="ghost"
              size="icon-sm"
              className="ml-auto"
              onClick={() => {
                setSortDir((d) => (d === "desc" ? "asc" : "desc"));
                setPage(1);
              }}
              title={sortDir === "desc" ? "Más recientes primero" : "Más antiguas primero"}
              aria-label={sortDir === "desc" ? "Más recientes primero" : "Más antiguas primero"}
            >
              {sortDir === "desc" ? <ArrowDownNarrowWide className="size-4" /> : <ArrowUpNarrowWide className="size-4" />}
            </Button>
          </div>

          <div className="max-h-[32rem] flex-1 space-y-1 overflow-y-auto p-2 md:max-h-none">
            {pageItems.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
                <Inbox className="size-8 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">
                  {alcance === "aprobar" && base.length === 0 ? "No tienes solicitudes por aprobar." : "No hay solicitudes aquí."}
                </p>
              </div>
            ) : (
              pageItems.map((r) => {
                const isSelected = selectedRequest?.id === r.id;
                const esVacacion = r.tipo === "vacaciones";
                const Icono = esVacacion ? Palmtree : ClipboardList;
                const estadoCorto = ESTADO_CORTO[r.status] ?? { label: STATUS_LABEL[r.status] ?? r.status, clase: "bg-muted" };
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(r.id);
                      setMobileView("detail");
                    }}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                      isSelected ? "border-[#04B1AF]/50 bg-[#04B1AF]/10" : "border-transparent hover:bg-muted/70",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-xl",
                        esVacacion ? "bg-[#04B1AF]/12 text-[#036E6C]" : "bg-blue-50 text-blue-700",
                      )}
                    >
                      <Icono className="size-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      {muestraNombre && (
                        <span className="block truncate text-sm font-semibold">
                          {r.first_name} {r.last_name}
                        </span>
                      )}
                      <span className={cn("block truncate", muestraNombre ? "text-[13px] text-foreground/80" : "text-sm font-semibold")}>
                        {TIPO_LABEL[r.tipo] ?? r.tipo}
                        {duracion(r) ? ` · ${duracion(r)}` : ""}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{rangoCorto(r.date_from, r.date_to)}</span>
                    </span>
                    <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold", estadoCorto.clase)}>
                      {estadoCorto.label}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {sorted.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-xs text-muted-foreground">
              <span>
                {pageStart} – {pageEnd} de {sorted.length}
              </span>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon-xs" aria-label="Primera página" disabled={safePage <= 1} onClick={() => goToPage(1)}>
                  <ChevronsLeft className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon-xs" aria-label="Página anterior" disabled={safePage <= 1} onClick={() => goToPage(safePage - 1)}>
                  <ChevronLeft className="size-3.5" />
                </Button>
                <span className="px-1 tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Página siguiente"
                  disabled={safePage >= totalPages}
                  onClick={() => goToPage(safePage + 1)}
                >
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* DETAIL */}
        <div
          className={cn(
            mobileView === "list" ? "hidden md:block" : "block",
            "min-w-0 flex-1 overflow-y-auto rounded-2xl border bg-card p-4 shadow-sm sm:p-5 md:max-h-[44rem]",
          )}
        >
          <button
            type="button"
            onClick={() => setMobileView("list")}
            className="mb-3 flex min-h-10 items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground md:hidden"
          >
            <ChevronLeft className="size-4" />
            Volver a la lista
          </button>
          {!selectedRequest ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
              <MousePointerClick className="size-8 text-muted-foreground/40" />
              <p className="text-sm text-muted-foreground">Selecciona una solicitud para ver el detalle.</p>
            </div>
          ) : (
            <SolicitudesTicketDetail
              key={selectedRequest.id}
              request={selectedRequest}
              attachmentUrl={attachmentUrlByRequestId[selectedRequest.id]}
              signatures={signatures}
              userId={userId}
              canAuthorize={canAuthorize}
            />
          )}
        </div>
      </div>
    </section>
  );
}
