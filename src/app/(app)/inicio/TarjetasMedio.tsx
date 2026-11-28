import { Clock, Quote, Sun, Trophy } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getInitials } from "@/lib/contacts";
import type { DiaSemana } from "@/lib/inicio";

const TARJETA = "min-w-0 rounded-2xl border bg-card p-5 shadow-xs";
const TITULO = "flex items-center gap-2 text-base font-semibold";

export interface MiTiempoData {
  llegadaHoy: string | null;
  /** Minutes before (positive) or after (negative) the schedule today; null if not a scheduled day. */
  minutosAntes: number | null;
  promedio: string | null;
  /** Average minutes before the schedule this month. */
  promedioMinutosAntes: number | null;
  frase: string | null;
  horario: string;
  semana: DiaSemana[];
}

/** "Mi tiempo": my arrival today, this month's average, this week and my personal phrase. */
export function MiTiempoCard({ data }: { data: MiTiempoData }) {
  return (
    <section aria-labelledby="mi-tiempo" className={`${TARJETA} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="mi-tiempo" className={TITULO}>
          <Clock className="size-[18px] text-[#036E6C] dark:text-[#5FD6D4]" />
          Mi tiempo
        </h2>
        <span className="text-xs text-muted-foreground sm:text-sm">Horario {data.horario}</span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-[#04B1AF]/8 p-3.5 dark:bg-[#04B1AF]/15">
          <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Llegada de hoy</p>
          <p className="mt-1 text-2xl font-bold sm:text-[28px]">{data.llegadaHoy ?? "—"}</p>
          <p className="mt-0.5 text-xs font-semibold text-[#036E6C] sm:text-sm dark:text-[#5FD6D4]">
            {data.llegadaHoy === null
              ? "Aún no has ponchado hoy"
              : data.minutosAntes === null
                ? "Hoy no es día de horario"
                : `${Math.abs(data.minutosAntes)} min ${data.minutosAntes >= 0 ? "antes de" : "después de"} tu horario`}
          </p>
        </div>
        <div className="rounded-xl bg-muted/60 p-3.5">
          <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Promedio del mes</p>
          <p className="mt-1 text-2xl font-bold sm:text-[28px]">{data.promedio ?? "—"}</p>
          <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">
            {data.promedio === null
              ? "Sin datos este mes"
              : data.promedioMinutosAntes === null
                ? "Este mes"
                : `${Math.abs(Math.round(data.promedioMinutosAntes))} min ${data.promedioMinutosAntes >= 0 ? "antes" : "después"}, en promedio`}
          </p>
        </div>
      </div>

      {data.semana.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-muted-foreground">Esta semana</p>
          <ul className="grid gap-2" style={{ gridTemplateColumns: `repeat(${data.semana.length}, minmax(0, 1fr))` }}>
            {data.semana.map((d) => (
              <li
                key={d.dateIso}
                className={`flex flex-col items-center gap-0.5 rounded-xl border px-1 py-2.5 text-center ${
                  d.etiqueta === "Hoy" ? "border-[#04B1AF]/50 bg-[#04B1AF]/10" : "bg-muted/40"
                }`}
              >
                <span className="text-xs font-semibold text-muted-foreground">{d.etiqueta}</span>
                <span className="text-sm font-bold">{d.hora ?? "—"}</span>
                <span
                  className={`text-[11px] font-semibold ${
                    d.estado === "tarde"
                      ? "text-[#9A4A07] dark:text-orange-300"
                      : d.estado === "a_tiempo"
                        ? "text-[#036E6C] dark:text-[#5FD6D4]"
                        : "text-muted-foreground"
                  }`}
                >
                  {d.estado === "tarde" ? `${d.minutosTarde} min tarde` : d.estado === "a_tiempo" ? "a tiempo" : "sin ponche"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.frase && (
        <p className="mt-auto flex items-start gap-2.5 rounded-xl bg-orange-50 px-3.5 py-3 text-sm text-[#5A3205] dark:bg-orange-950/40 dark:text-orange-100">
          <Sun className="mt-0.5 size-4 shrink-0" />
          {data.frase}
        </p>
      )}
    </section>
  );
}

export interface LlegadaTop {
  contactId: string;
  name: string;
  photoUrl: string | null;
  arrivalLabel: string;
  minutesEarly: number;
}

const MEDALLAS = ["bg-amber-500", "bg-slate-400", "bg-[#C2773A]"];

/** "Top 5 de hoy": who arrived earliest today; my row is highlighted. */
export function TopLlegadasCard({ llegadas, miContactoId }: { llegadas: LlegadaTop[]; miContactoId: string | null }) {
  return (
    <section aria-labelledby="top-hoy" className={`${TARJETA} flex flex-col gap-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="top-hoy" className={TITULO}>
          <Trophy className="size-[18px] text-[#036E6C] dark:text-[#5FD6D4]" />
          Top 5 de hoy
        </h2>
        <span className="text-xs text-muted-foreground sm:text-sm">Los que llegaron más temprano</span>
      </div>
      {llegadas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aún no hay llegadas registradas hoy.</p>
      ) : (
        <ol className="flex flex-1 flex-col justify-between gap-1.5">
          {llegadas.map((l, i) => {
            const yo = l.contactId === miContactoId;
            return (
              <li
                key={l.contactId}
                className={`flex items-center gap-3 rounded-xl border px-2.5 py-2 ${yo ? "border-[#04B1AF]/40 bg-[#04B1AF]/8" : "border-transparent"}`}
              >
                {i < 3 ? (
                  <span className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${MEDALLAS[i]}`}>
                    {i + 1}
                  </span>
                ) : (
                  <span className="w-6 shrink-0 text-center text-sm font-bold text-muted-foreground">{i + 1}</span>
                )}
                <Avatar className="size-10 shrink-0">
                  <AvatarImage src={l.photoUrl ?? undefined} alt="" className="object-cover" />
                  <AvatarFallback className="text-xs">{getInitials(l.name)}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    {l.name}
                    {yo && <span className="font-normal text-muted-foreground"> (tú)</span>}
                  </span>
                  <span className="block text-xs text-muted-foreground">Llegó a las {l.arrivalLabel}</span>
                </span>
                <span className="shrink-0 rounded-full bg-[#04B1AF]/12 px-2.5 py-1 text-xs font-bold whitespace-nowrap text-[#036E6C] dark:text-[#5FD6D4]">
                  {l.minutesEarly} min antes
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** The phrase of the day, in its own vertical card next to the Top 5. */
export function FraseDelDiaCard({ frase }: { frase: string }) {
  return (
    <section aria-labelledby="frase-dia" className="flex min-w-0 flex-col gap-3 rounded-2xl bg-[#036E6C] p-6 text-white shadow-xs">
      <h2 id="frase-dia" className="text-xs font-bold tracking-[0.08em] text-[#CFF3F2] uppercase">
        Frase del día
      </h2>
      <Quote className="size-10 fill-[#7FDCDA] text-[#7FDCDA]" />
      <p className="my-auto text-xl leading-relaxed font-medium italic">{frase}</p>
      <span className="h-0.5 w-7 bg-[#7FDCDA]" aria-hidden />
    </section>
  );
}
