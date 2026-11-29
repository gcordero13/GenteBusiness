import { redirect } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { listMaintenanceAreas } from "../actions";
import { AreasManager } from "./AreasManager";

export default async function ServiciosGeneralesAreasPage() {
  const supabase = await createClient();
  const { data: flagsRows } = await supabase.rpc("get_my_module_permissions", { p_module_key: "servicios_generales" });
  if (!flagsRows?.[0]?.can_manage) {
    redirect("/");
  }

  const areas = await listMaintenanceAreas();

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-4 p-4 sm:p-6">
        <header className="space-y-0.5">
          <Link
            href="/servicios-generales"
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[#036E6C] hover:underline"
          >
            <ChevronLeft className="size-3.5" />
            Mantenimientos
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Áreas</h1>
          <p className="text-sm text-muted-foreground">
            Los lugares donde se hacen los mantenimientos (Piso 2, Almacén, Recepción…), para separarlos y filtrarlos.
          </p>
        </header>
        <AreasManager areas={areas} />
      </div>
    </div>
  );
}
