import { redirect } from "next/navigation";
import { cargarInventario } from "../actions";
import { EtiquetasImprimibles, type EquipoEtiqueta } from "./EtiquetasImprimibles";

// Printable QR labels of the chosen assets: `?ids=a,b,c` (asset ids; tags
// work too, so a label can be reprinted by typing its tag in the address).
export default async function EtiquetasPage({ searchParams }: { searchParams: Promise<{ ids?: string | string[] }> }) {
  const datos = await cargarInventario();
  if (!datos) redirect("/");
  const { ids } = await searchParams;
  const pedidos = (Array.isArray(ids) ? ids.join(",") : (ids ?? ""))
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  // Keep the order they were asked in, so the printed roll matches the selection.
  const equipos: EquipoEtiqueta[] = [];
  const vistos = new Set<string>();
  for (const pedido of pedidos) {
    const a = datos.activos.find((x) => x.id === pedido || x.etiqueta.toLowerCase() === pedido.toLowerCase());
    if (!a || vistos.has(a.id)) continue;
    vistos.add(a.id);
    equipos.push({ id: a.id, etiqueta: a.etiqueta, nombre: a.nombre, serie: a.serie });
  }

  return (
    <div className="w-full min-w-0 p-4 sm:p-6 lg:p-8">
      <EtiquetasImprimibles equipos={equipos} />
    </div>
  );
}
