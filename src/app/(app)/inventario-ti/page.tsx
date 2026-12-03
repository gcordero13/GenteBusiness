import { redirect } from "next/navigation";
import { cargarInventario } from "./actions";
import { InventarioWorkspace, type Pestana } from "./InventarioWorkspace";

const PESTANAS: Pestana[] = ["activos", "personas", "acuses", "lineas", "licencias", "servicios", "presupuesto", "tareas", "accesorios", "consumibles", "impresoras"];

// Inventario de TI (Fase 1, user 2026-12-01). `?activo=` opens an asset's
// panel (the QR on its label points here, with the tag), `?persona=` a
// person's, `?tab=` a tab.
export default async function InventarioTiPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; activo?: string; persona?: string }>;
}) {
  const datos = await cargarInventario();
  if (!datos) redirect("/");
  const params = await searchParams;
  const tab = PESTANAS.includes(params.tab as Pestana) ? (params.tab as Pestana) : "activos";
  const activo = params.activo
    ? (datos.activos.find((a) => a.id === params.activo || a.etiqueta.toLowerCase() === params.activo!.toLowerCase())?.id ?? null)
    : null;

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 p-4 sm:p-6 lg:p-8">
        <InventarioWorkspace datos={datos} tabInicial={tab} activoInicial={activo} personaInicial={params.persona ?? null} />
      </div>
    </div>
  );
}
