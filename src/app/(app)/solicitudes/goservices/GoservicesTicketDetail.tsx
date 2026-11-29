"use client";

import { Check, FileText, Image as ImageIcon, Truck, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, type GoservicesStatus } from "@/lib/goservicesStatus";
import { fechaHoraTicket } from "@/lib/goservicesLista";
import { GoservicesStatusBadge } from "./GoservicesStatusBadge";
import { GoservicesCommentThread } from "./GoservicesCommentThread";
import type { GoservicesRequestRow } from "./actions";
import type { GoservicesExplorerMode } from "./GoservicesTicketExplorer";
import { AssignRequestSelect } from "../../goservices/AssignRequestSelect";
import { AssignedRequestStatusSelect } from "./asignadas/AssignedRequestStatusSelect";

const REQUEST_TYPE_LABELS: Record<GoservicesRequestRow["requestType"], string> = {
  mantenimiento: "Mantenimiento",
  mensajeria: "Mensajería",
};

const UBICACION_LABELS: Record<string, string> = {
  oficina: "Oficina",
  alojamiento: "Alojamiento",
};

// The lifecycle differs by request type: "finalizado_ejecutor" is a
// mantenimiento-only step (see AssignedRequestStatusSelect).
const MANTENIMIENTO_STEPS: GoservicesStatus[] = ["recibido", "en_proceso", "finalizado_ejecutor", "completado"];
const MENSAJERIA_STEPS: GoservicesStatus[] = ["recibido", "en_proceso", "completado"];

function Dato({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words">{children}</dd>
    </div>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{titulo}</h3>
      {children}
    </div>
  );
}

function StatusStepper({ request }: { request: GoservicesRequestRow }) {
  if (request.status === "cancelado") return null;

  const steps = request.requestType === "mantenimiento" ? MANTENIMIENTO_STEPS : MENSAJERIA_STEPS;
  // "En espera" is a pause, not a step: the stepper stays at "En proceso"
  // and the status badge in the header says it's paused.
  const currentIndex = steps.indexOf((request.status === "en_espera" ? "en_proceso" : request.status) as GoservicesStatus);

  return (
    <ol aria-label="Progreso" className="flex flex-wrap items-center gap-y-2">
      {steps.map((step, index) => {
        const reached = currentIndex >= 0 && index <= currentIndex;
        return (
          <li key={step} className="flex items-center">
            {index > 0 && (
              <span
                aria-hidden="true"
                className={cn("mx-2 h-0.5 w-5 rounded-full sm:w-8", reached ? "bg-[#036E6C]" : "bg-border")}
              />
            )}
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-[13px]",
                reached ? "font-semibold text-[#036E6C]" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "flex size-5 items-center justify-center rounded-full text-[10px] font-bold",
                  reached ? "bg-[#036E6C] text-white" : "border-2 border-border",
                )}
              >
                {reached ? <Check className="size-3" strokeWidth={3} /> : index + 1}
              </span>
              {STATUS_LABELS[step]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// Shared ticket detail: the Lista view's middle pane and the modal opened
// from Tablero/Tabla. Order approved with the user (2026-11-29): who/what,
// progress, the actions (assign, status), then the request itself, its
// data, attachments, and the conversation when it has no column of its own.
export function GoservicesTicketDetail({
  request,
  mode,
  showComments = true,
}: {
  request: GoservicesRequestRow;
  mode: GoservicesExplorerMode;
  showComments?: boolean;
}) {
  const esMantenimiento = request.requestType === "mantenimiento";
  const Icono = esMantenimiento ? Wrench : Truck;
  const ubicacion = request.ubicacion ? (UBICACION_LABELS[request.ubicacion] ?? request.ubicacion) : null;
  const asignado = request.assignedName ?? request.assignedAppUserEmail;
  const tieneFoto = Boolean(request.fotoDriveId && request.fotoItemId);
  const tieneDocumento = Boolean(request.documentoDriveId && request.documentoItemId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#04B1AF]/12 text-[#036E6C]">
            <Icono className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-bold sm:text-xl">
              #{request.requestNumber} · {request.typeLabel}
            </h2>
            <p className="text-[13px] text-muted-foreground">
              {REQUEST_TYPE_LABELS[request.requestType]}
              {esMantenimiento && ubicacion ? ` · ${ubicacion}` : ""} · Creada {fechaHoraTicket(request.createdAtIso)}
            </p>
          </div>
        </div>
        <GoservicesStatusBadge status={request.status} label={request.statusLabel} />
      </div>

      <StatusStepper request={request} />

      {mode.kind === "gestor" && (
        <div className="grid gap-3 rounded-xl border border-[#04B1AF]/20 bg-[#04B1AF]/[0.05] p-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs font-semibold text-foreground/75">Asignado a</p>
            <AssignRequestSelect
              requestId={request.id}
              assignedAppUserId={request.assignedAppUserId}
              users={mode.assignableUsers.filter(
                (u) => u.ejecutorType === null || u.ejecutorType === request.requestType,
              )}
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs font-semibold text-foreground/75">Estatus</p>
            <AssignedRequestStatusSelect
              requestId={request.id}
              status={request.status}
              requestType={request.requestType}
              allStatuses
            />
          </div>
        </div>
      )}
      {mode.kind === "ejecutor" && (
        <div className="rounded-xl border border-[#04B1AF]/20 bg-[#04B1AF]/[0.05] p-3">
          <AssignedRequestStatusSelect requestId={request.id} status={request.status} requestType={request.requestType} />
        </div>
      )}

      <Seccion titulo="Detalle de la solicitud">
        <p className="max-h-48 overflow-y-auto text-[15px] leading-relaxed whitespace-pre-wrap">{request.detalle}</p>
      </Seccion>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-4 lg:grid-cols-3">
        <Dato label="Solicitado por">{request.requesterName}</Dato>
        <Dato label="Departamento">{request.departmentName ?? "—"}</Dato>
        {esMantenimiento ? (
          <>
            <Dato label="Ubicación">{ubicacion ?? "—"}</Dato>
            <Dato label="Categoría">{request.subcategoria ?? request.typeLabel}</Dato>
          </>
        ) : (
          <>
            <Dato label="Nombre de contacto">{request.contactoNombre ?? "—"}</Dato>
            <Dato label="Teléfono">{request.contactoTelefono ?? "—"}</Dato>
            <Dato label="Dirección">{request.contactoDireccion ?? "—"}</Dato>
          </>
        )}
        {mode.kind !== "gestor" && <Dato label="Asignado a">{asignado ?? "Sin asignar"}</Dato>}
      </dl>

      {(tieneFoto || tieneDocumento) && (
        <Seccion titulo="Adjuntos">
          <div className="flex flex-wrap gap-2">
            {tieneFoto && (
              <Dialog>
                <DialogTrigger
                  render={
                    <button
                      type="button"
                      className="flex items-center gap-2.5 rounded-xl border border-border py-1.5 pr-3 pl-1.5 text-left transition-colors hover:bg-muted"
                    />
                  }
                >
                  <span className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <ImageIcon className="size-4" />
                  </span>
                  <span className="flex flex-col">
                    <span className="text-sm font-semibold">Foto de la solicitud</span>
                    <span className="text-xs font-medium text-[#036E6C]">Ver foto</span>
                  </span>
                </DialogTrigger>
                <DialogContent className="sm:max-w-2xl">
                  <DialogHeader>
                    <DialogTitle>Foto de la solicitud</DialogTitle>
                  </DialogHeader>
                  <img
                    src={`/api/goservices/attachment/${request.fotoDriveId}/${request.fotoItemId}`}
                    alt="Foto de la solicitud"
                    className="max-h-[70vh] w-full object-contain"
                  />
                </DialogContent>
              </Dialog>
            )}
            {tieneDocumento && (
              <a
                href={`/api/goservices/attachment/${request.documentoDriveId}/${request.documentoItemId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2.5 rounded-xl border border-border py-1.5 pr-3 pl-1.5 transition-colors hover:bg-muted"
              >
                <span className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <FileText className="size-4" />
                </span>
                <span className="flex flex-col">
                  <span className="text-sm font-semibold text-foreground">Documento adjunto</span>
                  <span className="text-xs font-medium text-[#036E6C]">Ver documento</span>
                </span>
              </a>
            )}
          </div>
        </Seccion>
      )}

      {showComments && (
        <div className="overflow-hidden rounded-xl border border-border">
          <GoservicesCommentThread requestId={request.id} canComment={mode.kind !== "readonly"} />
        </div>
      )}
    </div>
  );
}
