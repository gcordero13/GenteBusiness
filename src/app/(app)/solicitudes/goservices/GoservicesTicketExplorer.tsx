"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  FileText,
  Image as ImageIcon,
  Inbox,
  MousePointerClick,
  Search,
  Truck,
  UserRound,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { STATUS_COLORS, STATUS_LABELS } from "@/lib/goservicesStatus";
import {
  FILTRO_INICIAL,
  TODAS,
  contarPorEstado,
  edadTicket,
  esperaDemasiado,
  filtrarSolicitudes,
  iniciales,
  type FiltroSolicitudes,
  type TipoFiltro,
} from "@/lib/goservicesLista";
import { GoservicesBoardView } from "./GoservicesBoardView";
import { GoservicesTableView } from "./GoservicesTableView";
import { GoservicesTicketDetail } from "./GoservicesTicketDetail";
import { GoservicesCommentThread } from "./GoservicesCommentThread";
import { GoservicesViewSwitcher } from "./GoservicesViewSwitcher";
import type { GoservicesRequestRow, AssignableUser } from "./actions";

export type ViewMode = "list" | "board" | "table";

export type GoservicesExplorerMode =
  | { kind: "readonly" }
  | { kind: "ejecutor" }
  | {
      kind: "gestor";
      assignableUsers: AssignableUser[];
    };

const PAGE_SIZE = 10;
const ESTADOS = Object.keys(STATUS_LABELS);

const TIPOS: { key: TipoFiltro; label: string; icon?: typeof Wrench }[] = [
  { key: "todos", label: "Todos los tipos" },
  { key: "mantenimiento", label: "Mantenimiento", icon: Wrench },
  { key: "mensajeria", label: "Mensajería", icon: Truck },
];

// The conversation gets its own column only when there's room for three
// (list 300 + detail 360 + conversation 300 + gaps). Measured on the
// explorer itself, not the window, so the side menu is accounted for and a
// 1280 px screen still fits it (user report 2026-11-29: in Gestión the
// conversation ended up far below the long detail).
const ANCHO_TRES_COLUMNAS = 980;

/** Width of the element, kept up to date (0 until measured, or without ResizeObserver). */
function useAncho<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [ancho, setAncho] = useState(0);
  const ref = useCallback((el: T | null) => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entrada]) => setAncho(entrada.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, ancho];
}

// "hace 25 min" depends on the clock, so it only renders in the browser
// (null on the server, so there's no hydration mismatch) and refreshes
// every minute.
let ahoraCache = Date.now();
function suscribirMinuto(onChange: () => void) {
  const id = setInterval(() => {
    ahoraCache = Date.now();
    onChange();
  }, 60_000);
  return () => clearInterval(id);
}

const nombreAsignado = (r: GoservicesRequestRow) => r.assignedName ?? r.assignedAppUserEmail ?? "";

export function GoservicesTicketExplorer({
  requests,
  mode,
}: {
  requests: GoservicesRequestRow[];
  mode: GoservicesExplorerMode;
}) {
  // Deep-linking: ?ticket=<id> (also used by the status-change/assignment
  // emails) lands on that ticket pre-selected - and on the status chip that
  // actually shows it.
  const searchParams = useSearchParams();
  const deepLinkedRequest = useMemo(() => {
    const ticketId = searchParams.get("ticket");
    return ticketId ? (requests.find((r) => r.id === ticketId) ?? null) : null;
  }, [requests, searchParams]);

  // Ejecutor/gestor users land on "Recibido" (the actionable queue); a
  // requester's own view shows everything they've submitted.
  const [filtro, setFiltro] = useState<FiltroSolicitudes>(() => ({
    ...FILTRO_INICIAL,
    estado: deepLinkedRequest?.status ?? (mode.kind === "readonly" ? TODAS : "recibido"),
  }));
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [selectedId, setSelectedId] = useState<string | null>(() => deepLinkedRequest?.id ?? null);
  // Phones show one pane at a time: the list or the selected ticket.
  const [mobileView, setMobileView] = useState<"list" | "detail">(() => (deepLinkedRequest ? "detail" : "list"));
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);
  // Tablero/Tabla open a ticket in a modal, keeping the board/table behind.
  const [modalRequestId, setModalRequestId] = useState<string | null>(null);
  const modalRequest = modalRequestId ? (requests.find((r) => r.id === modalRequestId) ?? null) : null;

  const [filaRef, anchoFila] = useAncho<HTMLDivElement>();
  const tresColumnas = anchoFila >= ANCHO_TRES_COLUMNAS;
  const ahora = useSyncExternalStore(suscribirMinuto, () => ahoraCache, () => null);

  const esGestor = mode.kind === "gestor";

  // Each chip counts against every other filter (type, search, Sin asignar)
  // so the row doubles as a live summary of what's being looked at.
  const conteo = useMemo(
    () => contarPorEstado(filtrarSolicitudes(requests, filtro, ["estado"]), ESTADOS),
    [requests, filtro],
  );
  const sinAsignar = useMemo(
    () => filtrarSolicitudes(requests, filtro, ["sinAsignar"]).filter((r) => r.assignedAppUserId === null).length,
    [requests, filtro],
  );
  const filtered = useMemo(() => filtrarSolicitudes(requests, filtro), [requests, filtro]);
  // The board's columns already are the statuses, so it ignores that chip.
  const paraTablero = useMemo(() => filtrarSolicitudes(requests, filtro, ["estado"]), [requests, filtro]);

  const sorted = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => {
      const diff = new Date(a.createdAtIso).getTime() - new Date(b.createdAtIso).getTime();
      return sortDir === "asc" ? diff : -diff;
    });
    return copy;
  }, [filtered, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = sorted.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const pageEnd = Math.min(safePage * PAGE_SIZE, sorted.length);
  const pageItems = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Falls back to the first visible row whenever the selected one drops out
  // of the filtered list, without an effect to sync it.
  const selectedRequest = useMemo(() => {
    const found = selectedId ? sorted.find((r) => r.id === selectedId) : undefined;
    return found ?? sorted[0] ?? null;
  }, [sorted, selectedId]);

  function cambiarFiltro(cambio: Partial<FiltroSolicitudes>) {
    setFiltro((f) => ({ ...f, ...cambio }));
    setPage(1);
  }

  function goToPage(next: number) {
    setPage(Math.min(Math.max(1, next), totalPages));
  }

  const nombreEstado = filtro.estado === TODAS ? null : (STATUS_LABELS[filtro.estado] ?? filtro.estado).toLowerCase();

  return (
    <div className="flex w-full min-w-0 flex-col gap-3 md:min-h-0 md:flex-1">
      <section aria-label="Filtros" className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-3 shadow-sm">
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          {[TODAS, ...ESTADOS].map((estado) => {
            const activo = filtro.estado === estado;
            const punto = estado === TODAS ? "bg-[#036E6C]" : (STATUS_COLORS[estado]?.dot ?? "bg-slate-400");
            return (
              <button
                key={estado}
                type="button"
                aria-pressed={activo}
                onClick={() => cambiarFiltro({ estado })}
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors",
                  activo
                    ? "border-[#036E6C] bg-[#036E6C] font-semibold text-white"
                    : "border-border bg-background font-medium text-foreground/85 hover:bg-muted",
                )}
              >
                <span className={cn("size-2 rounded-full", punto, activo && "ring-2 ring-white/70")} />
                {estado === TODAS ? "Todas" : STATUS_LABELS[estado]}
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1.5 py-0.5 text-center text-[11px] leading-none font-bold tabular-nums",
                    activo ? "bg-white/25 text-white" : "bg-muted text-muted-foreground",
                  )}
                >
                  {conteo[estado] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-9 min-w-0 flex-[1_1_240px] items-center gap-2 rounded-lg border border-border bg-background px-3 text-muted-foreground focus-within:border-[#04B1AF] sm:max-w-80">
            <Search className="size-4 shrink-0" />
            <span className="sr-only">Buscar solicitudes</span>
            <input
              type="search"
              value={filtro.texto}
              onChange={(e) => cambiarFiltro({ texto: e.target.value })}
              placeholder="Buscar #ticket, persona o detalle"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>
          <div role="group" aria-label="Tipo de solicitud" className="flex shrink-0 gap-0.5 rounded-lg bg-muted p-0.5">
            {TIPOS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                aria-pressed={filtro.tipo === key}
                onClick={() => cambiarFiltro({ tipo: key })}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors",
                  filtro.tipo === key
                    ? "bg-background font-semibold text-foreground shadow-sm"
                    : "font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                {Icon && <Icon className="size-3.5" />}
                {key === "todos" ? (
                  <>
                    <span className="sm:hidden">Todos</span>
                    <span className="hidden sm:inline">{label}</span>
                  </>
                ) : (
                  label
                )}
              </button>
            ))}
          </div>
          {esGestor && (
            <button
              type="button"
              aria-pressed={filtro.sinAsignar}
              onClick={() => cambiarFiltro({ sinAsignar: !filtro.sinAsignar })}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-dashed px-3 text-xs font-semibold transition-colors",
                filtro.sinAsignar
                  ? "border-orange-600 bg-orange-600 text-white"
                  : "border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100",
              )}
            >
              <UserRound className="size-3.5" />
              Sin asignar
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 py-0.5 text-center text-[11px] leading-none tabular-nums",
                  filtro.sinAsignar ? "bg-white/25" : "bg-white",
                )}
              >
                {sinAsignar}
              </span>
            </button>
          )}
          {esGestor && (
            <div className="ml-auto">
              <GoservicesViewSwitcher value={viewMode} onChange={setViewMode} />
            </div>
          )}
        </div>
      </section>

      {viewMode === "board" ? (
        <GoservicesBoardView requests={paraTablero} onSelect={setModalRequestId} />
      ) : viewMode === "table" ? (
        <GoservicesTableView requests={filtered} onSelect={setModalRequestId} />
      ) : (
        <div ref={filaRef} className="flex w-full min-w-0 flex-col gap-3 md:min-h-[30rem] md:flex-1 md:flex-row">
          {/* LIST */}
          <section
            aria-label="Solicitudes"
            className={cn(
              mobileView === "detail" ? "hidden md:flex" : "flex",
              "w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:shrink-0",
              tresColumnas ? "md:w-[300px] min-[1500px]:w-[340px]" : "md:w-[340px] lg:w-[370px]",
            )}
          >
            <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2">
              <span className="text-[13px] font-semibold text-foreground/80">
                {sorted.length} {sorted.length === 1 ? "solicitud" : "solicitudes"}
                {nombreEstado && <span className="font-normal text-muted-foreground"> · {nombreEstado}</span>}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs font-medium text-muted-foreground"
                onClick={() => {
                  setSortDir((d) => (d === "desc" ? "asc" : "desc"));
                  setPage(1);
                }}
              >
                {sortDir === "desc" ? <ArrowDownNarrowWide className="size-3.5" /> : <ArrowUpNarrowWide className="size-3.5" />}
                {sortDir === "desc" ? "Más recientes" : "Más antiguas"}
              </Button>
            </div>

            <div className="max-h-[34rem] flex-1 space-y-1 overflow-y-auto p-2 md:max-h-none">
              {pageItems.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
                  <Inbox className="size-8 text-muted-foreground/40" />
                  <p className="text-sm text-muted-foreground">No hay solicitudes con estos filtros.</p>
                </div>
              ) : (
                pageItems.map((r) => {
                  const isSelected = selectedRequest?.id === r.id;
                  const viejo = ahora !== null && esperaDemasiado(r, ahora);
                  const asignado = nombreAsignado(r);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(r.id);
                        setMobileView("detail");
                      }}
                      className={cn(
                        "flex w-full flex-col gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors",
                        isSelected
                          ? "border-[#04B1AF]/50 bg-[#04B1AF]/10"
                          : "border-transparent hover:bg-muted/70",
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="text-xs text-muted-foreground tabular-nums">#{r.requestNumber}</span>
                          <span className="truncate text-sm font-semibold">{r.typeLabel}</span>
                          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            {r.requestType === "mantenimiento" ? "Mant." : "Mens."}
                          </span>
                          {filtro.estado === TODAS && (
                            <span
                              title={r.statusLabel}
                              className={cn("size-2 shrink-0 rounded-full", STATUS_COLORS[r.status]?.dot ?? "bg-slate-400")}
                            />
                          )}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 text-xs",
                            viejo ? "font-semibold text-orange-700" : "text-muted-foreground",
                          )}
                        >
                          {ahora === null ? r.createdAtLabel : edadTicket(r.createdAtIso, ahora)}
                        </span>
                      </span>
                      <span className="truncate text-[13px] text-foreground/75">{r.detalle}</span>
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[#04B1AF]/15 text-[9px] font-bold text-[#036E6C]">
                            {iniciales(r.requesterName)}
                          </span>
                          <span className="truncate">
                            {r.requesterName}
                            {r.departmentName ? ` · ${r.departmentName}` : ""}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {r.fotoDriveId && <ImageIcon className="size-3.5 text-muted-foreground" aria-label="Tiene foto" />}
                          {r.documentoDriveId && (
                            <FileText className="size-3.5 text-muted-foreground" aria-label="Tiene documento" />
                          )}
                          {r.assignedAppUserId === null ? (
                            <span className="rounded-md border border-orange-200 bg-orange-50 px-1.5 py-px text-[10px] font-semibold text-orange-800">
                              Sin asignar
                            </span>
                          ) : (
                            <span title={asignado} className="flex items-center gap-1 text-[11px] text-foreground/70">
                              <span className="flex size-5 items-center justify-center rounded-full bg-[#1F4E4D] text-[9px] font-bold text-white">
                                {iniciales(r.assignedName ?? asignado.split("@")[0])}
                              </span>
                              <span className="max-w-20 truncate">
                                {r.assignedName ? r.assignedName.split(/\s+/)[0] : asignado.split("@")[0]}
                              </span>
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border px-3.5 py-1.5 text-xs text-muted-foreground">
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
          </section>

          {/* DETAIL (+ the conversation below it when there's no room for a third column) */}
          <section
            aria-label="Detalle del ticket"
            className={cn(
              mobileView === "list" ? "hidden md:block" : "block",
              "min-w-0 flex-1 overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5",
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
              // Keyed by ticket so the assign/status controls get a clean
              // rebuild on every navigation.
              <GoservicesTicketDetail
                key={selectedRequest.id}
                request={selectedRequest}
                mode={mode}
                showComments={!tresColumnas}
              />
            )}
          </section>

          {/* CONVERSATION */}
          {tresColumnas && selectedRequest && (
            <section
              aria-label="Conversación"
              className="flex w-[300px] shrink-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm min-[1500px]:w-[340px]"
            >
              <GoservicesCommentThread
                key={selectedRequest.id}
                requestId={selectedRequest.id}
                fill
              />
            </section>
          )}
        </div>
      )}

      <Dialog open={!!modalRequest} onOpenChange={(open) => !open && setModalRequestId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Detalle de la solicitud</DialogTitle>
          </DialogHeader>
          {modalRequest && <GoservicesTicketDetail key={modalRequest.id} request={modalRequest} mode={mode} showComments />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
