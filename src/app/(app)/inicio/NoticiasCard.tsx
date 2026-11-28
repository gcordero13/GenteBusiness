import { Newspaper } from "lucide-react";
import { NewsWidget, type NewsItem } from "../contacts/NewsWidget";

export interface EventoEmpresa {
  id: string;
  name: string;
  event_date: string;
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** News on the right of the birthdays, with the next company events at the bottom. */
export function NoticiasCard({ noticias, eventos }: { noticias: NewsItem[]; eventos: EventoEmpresa[] }) {
  return (
    <section aria-labelledby="noticias-titulo" className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-5 shadow-xs">
      <div className="flex items-center justify-between">
        <h2 id="noticias-titulo" className="flex items-center gap-2 text-base font-semibold">
          <Newspaper className="size-[18px] text-[#036E6C] dark:text-[#5FD6D4]" />
          Noticias
        </h2>
        {noticias.length > 1 && <span className="text-xs text-muted-foreground">{noticias.length} noticias</span>}
      </div>
      {noticias.length > 0 ? (
        <NewsWidget items={noticias} />
      ) : (
        <p className="text-sm text-muted-foreground">No hay noticias por ahora.</p>
      )}
      {eventos.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Próximos eventos</p>
          <ul className="space-y-2">
            {eventos.map((e) => {
              const [, mes, dia] = e.event_date.split("-").map(Number);
              return (
                <li key={e.id} className="flex items-center gap-2.5">
                  <span className="flex w-11 shrink-0 flex-col items-center rounded-lg border py-0.5">
                    <span className="text-[10px] font-bold text-[#036E6C] uppercase dark:text-[#5FD6D4]">{MESES[mes - 1]}</span>
                    <span className="text-[15px] leading-tight font-bold">{dia}</span>
                  </span>
                  <span className="text-sm font-semibold">{e.name}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
