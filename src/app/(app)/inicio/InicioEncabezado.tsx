import Link from "next/link";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getInitials } from "@/lib/contacts";
import type { AvisoInicio, PendienteInicio } from "@/lib/inicio";
import { NotificacionesCampana } from "./NotificacionesCampana";

/** The home page's top strip: photo, date and greeting, and the bell at the end. */
export function InicioEncabezado({
  fecha,
  saludo,
  nombre,
  primerNombre,
  puesto,
  fotoUrl,
  email,
  pendientes,
  avisos,
}: {
  fecha: string;
  saludo: string;
  /** Full name from the Agenda; null when the account has no contact. */
  nombre: string | null;
  primerNombre: string | null;
  puesto: string | null;
  fotoUrl: string | null;
  email: string | null;
  pendientes: PendienteInicio[];
  avisos: AvisoInicio[];
}) {
  return (
    <header className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-xs sm:gap-5 sm:p-5">
      {nombre && (
        <span className="shrink-0 rounded-full bg-[#04B1AF] p-1 shadow-[0_10px_24px_rgba(4,177,175,0.25)]">
          <Avatar className="size-16 border-[3px] border-white sm:size-24 dark:border-card">
            <AvatarImage src={fotoUrl ?? undefined} alt={`Foto de ${nombre}`} className="object-cover" />
            <AvatarFallback className="text-xl font-bold sm:text-3xl">{getInitials(nombre)}</AvatarFallback>
          </Avatar>
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-xs font-medium text-muted-foreground sm:text-sm">{fecha}</p>
        <h1 className="text-xl font-bold tracking-tight sm:text-[28px] sm:leading-tight">
          {saludo}
          {primerNombre ? `, ${primerNombre}` : ""}
        </h1>
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          {nombre ? (
            <>
              {puesto && <span className="font-semibold text-[#036E6C] dark:text-[#5FD6D4]">{puesto}</span>}
              {puesto && <span aria-hidden>·</span>}
              <Link href="/my-profile" className="font-medium text-[#036E6C] hover:underline dark:text-[#5FD6D4]">
                Ver mi perfil
              </Link>
            </>
          ) : (
            <span className="truncate">{email}</span>
          )}
        </p>
      </div>
      <div className="self-start sm:self-center">
        <NotificacionesCampana pendientes={pendientes} avisos={avisos} />
      </div>
    </header>
  );
}
