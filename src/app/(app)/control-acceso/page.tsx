import { redirect } from "next/navigation";
import { cargarControlAcceso } from "./actions";
import { ControlAccesoWorkspace, type PestanaAcceso } from "./ControlAccesoWorkspace";

const PESTANAS: PestanaAcceso[] = ["tarjetas", "puertas", "historial"];

// Control de acceso (Gestión Humana, user 2026-12-02): office door access
// through the N3000 agent. `?tab=` opens a tab, `?persona=` a card's panel.
export default async function ControlAccesoPage({ searchParams }: { searchParams: Promise<{ tab?: string; persona?: string }> }) {
  const datos = await cargarControlAcceso();
  if (!datos) redirect("/");
  const params = await searchParams;
  const tab = PESTANAS.includes(params.tab as PestanaAcceso) ? (params.tab as PestanaAcceso) : "tarjetas";
  const id = Number(params.persona);
  const persona = Number.isInteger(id) && datos.personas.some((p) => p.id === id) ? id : null;

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 p-4 sm:p-6 lg:p-8">
        <ControlAccesoWorkspace datos={datos} tabInicial={tab} personaInicial={persona} />
      </div>
    </div>
  );
}
