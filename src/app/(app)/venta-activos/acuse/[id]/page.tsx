import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { cargarVentaDetalle } from "../../ventaActions";
import { AcuseVentaVista } from "./AcuseVentaVista";

/** The seller company's logo, looked up by its name; decoration, so any failure just hides it. */
async function urlLogo(empresa: string): Promise<string | null> {
  if (!empresa) return null;
  try {
    const { data } = await createAdminClient().from("companies").select("logo_url").eq("name", empresa).limit(1).maybeSingle();
    return (data as { logo_url: string | null } | null)?.logo_url ?? null;
  } catch {
    return null;
  }
}

// The "Acuse de venta de equipo a colaborador" as a sheet of paper.
// cargarVentaDetalle decides who may see it (TI, approvers, RRHH or the
// buyer) and returns null for everyone else, which we answer with a 404.
export default async function AcuseVentaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const venta = await cargarVentaDetalle(id);
  if (!venta) notFound();
  const logoUrl = await urlLogo(venta.empresa);

  // Staff (anyone who can act on the sale) go back to the sales list; the buyer to the module.
  const esStaff = Object.values(venta.puede).some(Boolean);
  const volver = esStaff ? "/venta-activos?tab=ventas" : "/venta-activos";

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent print:bg-none">
      <div className="w-full min-w-0 space-y-4 p-4 sm:p-6 lg:p-8 print:p-0">
        <Link href={volver} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
          <ArrowLeft className="size-4" aria-hidden />
          Venta de activos
        </Link>
        <AcuseVentaVista venta={venta} logoUrl={logoUrl} />
      </div>
    </div>
  );
}
