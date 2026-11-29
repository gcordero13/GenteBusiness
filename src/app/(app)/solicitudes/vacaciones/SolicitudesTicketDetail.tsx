"use client";

import type { ReactNode } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { getInitials } from "@/lib/contacts";
import { EstadoPill, TIPO_LABEL } from "./SolicitudesPills";
import { RequestFlowSteps } from "./RequestFlowSteps";
import { VacationRequestActions } from "./VacationRequestActions";
import { EditVacationRequestForm } from "./EditVacationRequestForm";
import { AttachmentViewerDialog } from "./AttachmentViewerDialog";
import type { SolicitudRequestRow } from "./SolicitudesTicketExplorer";
import type { SignatureWithUrl } from "@/app/(app)/(admin)/document-stamps/page";

const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "Lun 15 dic 2026". */
function fechaDia(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  return `${DIAS[fecha.getUTCDay()]} ${d} ${MESES[m - 1]} ${y}`;
}

interface Props {
  request: SolicitudRequestRow;
  attachmentUrl: string | undefined;
  signatures: SignatureWithUrl[];
  userId: string;
  canAuthorize: boolean;
}

function Fecha({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-[#04B1AF]/20 bg-[#04B1AF]/[0.05] px-3 py-2.5">
      <p className="text-xs text-foreground/70">{label}</p>
      <p className="text-[15px] font-bold">{children}</p>
    </div>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">{titulo}</h3>
      {children}
    </div>
  );
}

// The selected request: what and when, its path through the approvals, and
// - for whoever has to answer it - the actions.
export function SolicitudesTicketDetail({ request, attachmentUrl, signatures, userId, canAuthorize }: Props) {
  const isPendingSupervisorForMe = request.status === "pendiente_supervisor" && request.supervisor_app_user_id === userId;
  const isPendingRrhhForMe = request.status === "pendiente_rrhh" && canAuthorize;
  const esPropia = request.requester_app_user_id === userId;
  const tipo = TIPO_LABEL[request.tipo] ?? request.tipo;
  const dias =
    request.days_requested != null
      ? `${request.days_requested} ${request.days_requested === 1 ? "día" : "días"}${request.tipo === "vacaciones" ? " laborables" : ""}`
      : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {!esPropia && (
            <Avatar size="lg">
              <AvatarFallback className="bg-[#04B1AF]/15 text-[#036E6C]">
                {getInitials(`${request.first_name} ${request.last_name}`)}
              </AvatarFallback>
            </Avatar>
          )}
          <div className="min-w-0">
            {!esPropia && (
              <p className="truncate text-sm font-semibold text-foreground/80">
                {request.first_name} {request.last_name}
              </p>
            )}
            <h2 className="text-lg font-bold sm:text-xl">
              {tipo}
              {dias ? ` · ${dias}` : ""}
            </h2>
            <p className="text-[13px] text-muted-foreground">
              {request.period ? `Período ${request.period} · ` : ""}
              Enviada el {fechaDia(request.created_at.slice(0, 10)).toLowerCase()}
            </p>
          </div>
        </div>
        <EstadoPill status={request.status} />
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3">
        <Fecha label="Desde">{fechaDia(request.date_from)}</Fecha>
        <Fecha label="Hasta">{fechaDia(request.date_to)}</Fecha>
        {request.return_date ? (
          <Fecha label="Regresa">{fechaDia(request.return_date)}</Fecha>
        ) : request.days_pending != null ? (
          <Fecha label="Le quedarán">{request.days_pending} días</Fecha>
        ) : null}
      </div>

      {request.notes && (
        <Seccion titulo={request.tipo === "vacaciones" ? "Observaciones" : "Motivo"}>
          <p className="rounded-lg bg-muted/70 px-3 py-2 text-sm whitespace-pre-wrap">{request.notes}</p>
        </Seccion>
      )}

      {(attachmentUrl || (request.constancia_drive_id && request.constancia_item_id)) && (
        <div className="flex flex-wrap gap-2">
          {attachmentUrl && <AttachmentViewerDialog url={attachmentUrl} />}
          {request.constancia_drive_id && request.constancia_item_id && (
            <AttachmentViewerDialog
              url={`/api/solicitudes/constancia/${request.constancia_drive_id}/${request.constancia_item_id}`}
              label="Ver constancia firmada"
              title="Constancia firmada"
              forcedType="pdf"
            />
          )}
        </div>
      )}

      <Seccion titulo="Recorrido">
        <RequestFlowSteps request={request} />
      </Seccion>

      {isPendingSupervisorForMe && (
        <Seccion titulo="Corregir solicitud">
          <EditVacationRequestForm
            requestId={request.id}
            tipo={request.tipo}
            period={request.period}
            daysRequested={request.days_requested}
            dateFrom={request.date_from}
            dateTo={request.date_to}
            returnDate={request.return_date}
            daysPending={request.days_pending}
            notes={request.notes}
          />
        </Seccion>
      )}

      {(isPendingSupervisorForMe || isPendingRrhhForMe) && (
        <div className="rounded-xl border border-orange-200 bg-orange-50/50 p-3">
          <h3 className="mb-2 text-sm font-bold text-orange-900">Tu respuesta</h3>
          <VacationRequestActions
            requestId={request.id}
            role={isPendingSupervisorForMe ? "supervisor" : "rrhh"}
            signatures={signatures}
            tipo={request.tipo}
          />
        </div>
      )}
    </div>
  );
}
