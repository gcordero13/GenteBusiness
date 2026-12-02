import { redirect } from "next/navigation";
import { ShoppingBag } from "lucide-react";
import { cargarVenta } from "./actions";
import { VentaWorkspace, type Pestana } from "./VentaWorkspace";

// Listed here, not imported from the client module: a value exported from a
// "use client" file reaches a server component as a reference, not the array.
const PESTANAS: Pestana[] = ["catalogo", "mis-compras", "solicitudes", "publicar", "ventas", "vista"];

// Venta de activos a empleados (Fase A, user 2026-12-01). `?tab=` opens a
// tab, `?publicacion=` highlights a publication in Solicitudes (links from
// notifications), `?activo=` highlights an asset in Publicar › Del inventario de TI (the
// inventory drawer's "Publicar para venta a empleados"), `?venta=` opens a
// sale's panel in Ventas (Fase B).
export default async function VentaActivosPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; publicacion?: string; activo?: string; venta?: string }>;
}) {
  const datos = await cargarVenta();
  if (!datos) redirect("/");
  const params = await searchParams;
  let tab = PESTANAS.includes(params.tab as Pestana) ? (params.tab as Pestana) : null;
  let publicacion = params.publicacion ?? null;
  let activo = params.activo ?? null;
  const venta = params.venta ?? null;

  if (publicacion && !tab) tab = "solicitudes";
  if (venta && !tab) tab = "ventas";
  // The drawer links any eligible-looking asset; if it's already published
  // (or the link is stale) show its publication instead of an empty highlight.
  if (activo && datos.admin && !datos.admin.elegibles.some((e) => e.activoId === activo)) {
    const pub = datos.admin.publicaciones.find((p) => p.activoId === activo && p.estado !== "retirada");
    if (pub) {
      tab = "solicitudes";
      publicacion = pub.id;
    }
    activo = null;
  }

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-4 p-4 sm:p-6 lg:p-8">
        <div className="flex items-start gap-3.5 sm:items-center">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#04B1AF] to-[#036E6C] text-white shadow-sm shadow-[#036E6C]/30" aria-hidden>
            <ShoppingBag className="size-5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <h1 className="text-xl font-bold tracking-tight text-[#12264a] sm:text-2xl dark:text-white">Venta de activos a empleados</h1>
            <p className="text-sm text-muted-foreground">Equipos de la empresa que ya cumplieron su ciclo, ofrecidos a colaboradores con descuento por nómina.</p>
          </div>
        </div>
        <VentaWorkspace datos={datos} tabInicial={tab} publicacionInicial={publicacion} activoInicial={activo} ventaInicial={venta} />
      </div>
    </div>
  );
}
