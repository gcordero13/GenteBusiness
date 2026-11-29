import { redirect } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getBusinessToday } from "@/lib/contacts";
import { listAllMaintenanceRecords, listMaintenanceAssets, listVehicleIncidents } from "../actions";
import { VehiculosView } from "./VehiculosView";

export default async function VehiculosPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const supabase = await createClient();
  const { data: flagsRows } = await supabase.rpc("get_my_module_permissions", { p_module_key: "servicios_generales" });
  const canManage = Boolean(flagsRows?.[0]?.can_manage);
  const canView = Boolean(flagsRows?.[0]?.can_view);
  if (!canView && !canManage) redirect("/");

  const [{ v }, assets, records, incidentes] = await Promise.all([
    searchParams,
    listMaintenanceAssets({ activeOnly: true }),
    listAllMaintenanceRecords(),
    listVehicleIncidents(),
  ]);
  const vehiculos = assets.filter((a) => a.category === "vehiculos");
  const hoyIso = getBusinessToday().toISOString().slice(0, 10);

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
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Vehículos</h1>
        </header>
        <VehiculosView
          vehiculos={vehiculos}
          records={records.filter((r) => r.category === "vehiculos")}
          incidentes={incidentes}
          hoyIso={hoyIso}
          canManage={canManage}
          seleccionInicial={v ?? null}
        />
      </div>
    </div>
  );
}
