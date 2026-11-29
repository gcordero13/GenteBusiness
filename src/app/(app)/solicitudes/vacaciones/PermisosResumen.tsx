import type { ReactNode } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getInitials } from "@/lib/contacts";
import type { AwaitingApprovalSummary, VacationDateRange } from "@/lib/vacationRequestSummary";
import type { SaldoVacaciones } from "@/lib/vacationEntitlement";

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

function partes(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const fecha = new Date(Date.UTC(y, m - 1, d));
  return { y, m, d, dia: DIAS[fecha.getUTCDay()] };
}

/** "15 dic 2026". */
export function fechaCorta(iso: string): string {
  const { y, m, d } = partes(iso);
  return `${d} ${MESES[m - 1]} ${y}`;
}

/** "15 – 19 dic 2026", "28 nov – 2 dic 2026", "mié 5 nov 2026". */
export function rangoCorto(desde: string, hasta: string): string {
  const a = partes(desde);
  const b = partes(hasta);
  if (desde === hasta) return `${a.dia} ${a.d} ${MESES[a.m - 1]} ${a.y}`;
  if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${MESES[b.m - 1]} ${b.y}`;
  if (a.y === b.y) return `${a.d} ${MESES[a.m - 1]} – ${b.d} ${MESES[b.m - 1]} ${b.y}`;
  return `${fechaCorta(desde)} – ${fechaCorta(hasta)}`;
}

function diasHasta(hoyIso: string, iso: string): number {
  const [y1, m1, d1] = hoyIso.split("-").map(Number);
  const [y2, m2, d2] = iso.slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

// The top of Permisos (redesign approved by the user 2026-11-29): who you
// are, and four cards of the same style - your vacation balance under the
// company rule, what's in progress, your next vacation and, for whoever
// approves, what's waiting for them.
export function PermisosEncabezado({
  name,
  position,
  photoUrl,
  tenure,
  children,
}: {
  name: string | null;
  position: string | null;
  photoUrl: string | null;
  tenure: string | null;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3.5">
        {name && (
          <Avatar className="size-14 shrink-0 ring-2 ring-[#04B1AF]/40 ring-offset-2">
            <AvatarImage src={photoUrl ?? undefined} alt="" />
            <AvatarFallback className="bg-[#04B1AF]/15 text-lg font-bold text-[#036E6C]">{getInitials(name)}</AvatarFallback>
          </Avatar>
        )}
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-semibold tracking-wider text-[#036E6C] uppercase">Permisos y vacaciones</p>
          <h1 className="truncate text-xl font-bold sm:text-2xl">{name ?? "Mis solicitudes"}</h1>
          {(position || tenure) && (
            <p className="text-[13px] text-muted-foreground">
              {[position, tenure && `${tenure} en la empresa`].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      </div>
      {children}
    </header>
  );
}

function Tarjeta({ titulo, children, tono = "normal" }: { titulo: string; children: ReactNode; tono?: "normal" | "marca" | "alerta" }) {
  const clases = {
    normal: "border-border bg-card",
    marca: "border-[#04B1AF]/30 bg-[#04B1AF]/[0.06]",
    alerta: "border-orange-200 bg-orange-50",
  }[tono];
  const colorTitulo = { normal: "text-foreground/75", marca: "text-[#036E6C]", alerta: "text-orange-800" }[tono];
  return (
    <div className={`space-y-1 rounded-2xl border p-3.5 shadow-sm ${clases}`}>
      <p className={`text-[13px] font-semibold ${colorTitulo}`}>{titulo}</p>
      {children}
    </div>
  );
}

export function PermisosResumen({
  saldo,
  hoyIso,
  inProgressCount,
  approval,
  nextVacation,
}: {
  saldo: SaldoVacaciones | null;
  hoyIso: string;
  inProgressCount: number;
  approval: AwaitingApprovalSummary;
  nextVacation: VacationDateRange | null;
}) {
  const diasProxima = nextVacation ? diasHasta(hoyIso, nextVacation.date_from) : null;
  return (
    <section aria-label="Resumen" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <Tarjeta titulo="Vacaciones disponibles" tono="marca">
        {saldo && saldo.corresponden > 0 ? (
          <>
            <p className="text-2xl font-bold tabular-nums sm:text-[28px]">
              {saldo.disponibles}
              <span className="text-base font-semibold text-muted-foreground"> de {saldo.corresponden} días</span>
            </p>
            <p className="text-xs text-foreground/70">
              {saldo.tomados > 0 && `${saldo.tomados} tomados · `}
              {saldo.enTramite > 0 && `${saldo.enTramite} en trámite · `}
              Se renuevan el {fechaCorta(saldo.hasta)}
            </p>
          </>
        ) : saldo ? (
          <>
            <p className="text-2xl font-bold sm:text-[28px]">0</p>
            <p className="text-xs text-foreground/70">Desde el {fechaCorta(saldo.hasta)} tendrás 14 días</p>
          </>
        ) : (
          <>
            <p className="text-2xl font-bold">—</p>
            <p className="text-xs text-foreground/70">Falta tu fecha de entrada en la Agenda de contactos</p>
          </>
        )}
      </Tarjeta>
      <Tarjeta titulo="En trámite">
        <p className="text-2xl font-bold tabular-nums sm:text-[28px]">{inProgressCount}</p>
        <p className="text-xs text-muted-foreground">
          {inProgressCount === 0 ? "Nada pendiente" : inProgressCount === 1 ? "Solicitud en aprobación" : "Solicitudes en aprobación"}
        </p>
      </Tarjeta>
      <Tarjeta titulo="Próxima vacación">
        {nextVacation && diasProxima !== null ? (
          <>
            <p className="text-2xl font-bold sm:text-[28px]">
              {diasProxima <= 0 ? "Hoy" : diasProxima === 1 ? "Mañana" : `En ${diasProxima} días`}
            </p>
            <p className="text-xs text-muted-foreground">{rangoCorto(nextVacation.date_from, nextVacation.date_to)}</p>
          </>
        ) : (
          <>
            <p className="text-2xl font-bold">—</p>
            <p className="text-xs text-muted-foreground">Ninguna aprobada por venir</p>
          </>
        )}
      </Tarjeta>
      {approval.visible ? (
        <Tarjeta titulo="Por aprobar de tu equipo" tono={approval.count > 0 ? "alerta" : "normal"}>
          <p className="text-2xl font-bold tabular-nums sm:text-[28px]">{approval.count}</p>
          <p className={`text-xs ${approval.count > 0 ? "text-orange-800" : "text-muted-foreground"}`}>
            {approval.count > 0 ? "Esperan tu respuesta" : "Estás al día"}
          </p>
        </Tarjeta>
      ) : (
        <Tarjeta titulo="Período">
          <p className="text-2xl font-bold sm:text-[28px]">{saldo?.etiqueta ?? "—"}</p>
          <p className="text-xs text-muted-foreground">
            {saldo && saldo.aniosServicio > 0
              ? `${saldo.aniosServicio} ${saldo.aniosServicio === 1 ? "año" : "años"} de servicio`
              : "Vacaciones por año de servicio"}
          </p>
        </Tarjeta>
      )}
    </section>
  );
}
