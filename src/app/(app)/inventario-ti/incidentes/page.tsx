import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cargarIncidentes } from "./actions";
import { IncidentesWorkspace } from "./IncidentesWorkspace";

// Incidentes y cobros (Fase 3, user 2026-12-01): TI reports damage, theft and
// loss; Recursos Humanos approves the payroll charge. `?incidente=<id>` opens
// one (the approvers' notification links here).
export default async function IncidentesPage({ searchParams }: { searchParams: Promise<{ incidente?: string }> }) {
  const datos = await cargarIncidentes();
  if (!datos) redirect("/");
  const params = await searchParams;
  const inicial = params.incidente && datos.incidentes.some((i) => i.id === params.incidente) ? params.incidente : null;

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-4 p-4 sm:p-6 lg:p-8">
        {datos.permisos.ver && (
          <Link href="/inventario-ti" className="inline-flex items-center gap-1 text-sm font-medium text-[#036E6C] hover:underline dark:text-[#5fd6c6]">
            <ArrowLeft className="size-4" aria-hidden />
            Inventario de TI
          </Link>
        )}
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Incidentes y cobros</h1>
          <p className="text-sm text-muted-foreground">
            Daños, robos y pérdidas de equipos de TI, y el descuento por nómina que Recursos Humanos aprueba.
          </p>
        </div>
        <IncidentesWorkspace permisos={datos.permisos} incidentes={datos.incidentes} incidenteInicial={inicial} />
      </div>
    </div>
  );
}
