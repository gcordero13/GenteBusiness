import { redirect } from "next/navigation";
import { cargarCarnetizacion } from "./actions";
import { CarnetizacionWorkspace, type PestanaCarnet } from "./CarnetizacionWorkspace";

const PESTANAS: PestanaCarnet[] = ["colaboradores", "historial", "disenos"];

// Carnetización (Gestión Humana, user 2026-12-01): employee ID badges.
// `?tab=` opens a tab, `?persona=` a person's panel.
export default async function CarnetizacionPage({ searchParams }: { searchParams: Promise<{ tab?: string; persona?: string }> }) {
  const datos = await cargarCarnetizacion();
  if (!datos) redirect("/");
  const params = await searchParams;
  const tab = PESTANAS.includes(params.tab as PestanaCarnet) ? (params.tab as PestanaCarnet) : "colaboradores";
  const persona = params.persona && datos.personas.some((p) => p.id === params.persona) ? params.persona : null;

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 p-4 sm:p-6 lg:p-8">
        <CarnetizacionWorkspace datos={datos} tabInicial={tab} personaInicial={persona} />
      </div>
    </div>
  );
}
