import { redirect } from "next/navigation";
import Link from "next/link";
import { Car, MapPin, Repeat, Truck, Wrench } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getBusinessToday } from "@/lib/contacts";
import { listAllMaintenanceRecords, listMaintenanceAreas, listMaintenanceAssets, listMaintenanceVendors } from "./actions";
import { CreateMaintenanceDialog } from "./CreateMaintenanceDialog";
import { ExportReportButton } from "./ExportButton";
import { ServiciosGeneralesWorkspace } from "./ServiciosGeneralesWorkspace";
import { pesos, resumenAgenda } from "./agenda";
import { Button } from "@/components/ui/button";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export default async function ServiciosGeneralesPage() {
  const supabase = await createClient();
  const { data: flagsRows } = await supabase.rpc("get_my_module_permissions", { p_module_key: "servicios_generales" });
  const canManage = Boolean(flagsRows?.[0]?.can_manage);
  const canView = Boolean(flagsRows?.[0]?.can_view);
  if (!canView && !canManage) {
    redirect("/");
  }

  const [records, assets, areas, vendors, { data: departments }] = await Promise.all([
    listAllMaintenanceRecords(),
    listMaintenanceAssets({ activeOnly: true }),
    listMaintenanceAreas({ activeOnly: true }),
    canManage ? listMaintenanceVendors({ activeOnly: true }) : Promise.resolve([]),
    supabase.from("departments").select("id, name").order("name"),
  ]);

  const hoyIso = getBusinessToday().toISOString().slice(0, 10);
  const resumen = resumenAgenda(records, hoyIso);
  const mes = MESES[Number(hoyIso.slice(5, 7)) - 1];

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-4 p-4 sm:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold tracking-wider text-[#036E6C] uppercase">Servicios Generales</p>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Mantenimientos</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" className="gap-2" render={<Link href="/servicios-generales/vehiculos" />}>
              <Car className="size-4" />
              Vehículos
            </Button>
            {canManage && (
              <>
                <Button variant="outline" className="gap-2" render={<Link href="/servicios-generales/activos" />}>
                  <Wrench className="size-4" />
                  Activos
                </Button>
                <Button variant="outline" className="gap-2" render={<Link href="/servicios-generales/areas" />}>
                  <MapPin className="size-4" />
                  Áreas
                </Button>
                <Button variant="outline" className="gap-2" render={<Link href="/servicios-generales/proveedores" />}>
                  <Truck className="size-4" />
                  Proveedores
                </Button>
                <Button variant="outline" className="gap-2" render={<Link href="/servicios-generales/planes" />}>
                  <Repeat className="size-4" />
                  Planes
                </Button>
                <ExportReportButton />
                <CreateMaintenanceDialog departments={departments ?? []} areas={areas} assets={assets} vendors={vendors} />
              </>
            )}
          </div>
        </header>

        <section aria-label="Resumen" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div
            className={`rounded-2xl border p-3.5 shadow-sm ${
              resumen.vencidos > 0 ? "border-orange-200 bg-orange-50" : "bg-card"
            }`}
          >
            <p className={`text-[13px] font-semibold ${resumen.vencidos > 0 ? "text-orange-800" : "text-foreground/75"}`}>
              Vencidos
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums sm:text-[28px]">{resumen.vencidos}</p>
            <p className={`text-xs ${resumen.vencidos > 0 ? "text-orange-800" : "text-muted-foreground"}`}>
              {resumen.vencidos > 0 ? "Pendientes de completar" : "Todo al día"}
            </p>
          </div>
          <div className="rounded-2xl border bg-card p-3.5 shadow-sm">
            <p className="text-[13px] font-semibold text-foreground/75">Esta semana</p>
            <p className="mt-1 text-2xl font-bold tabular-nums sm:text-[28px]">{resumen.semana}</p>
            <p className="text-xs text-muted-foreground">Hasta el domingo</p>
          </div>
          <div className="rounded-2xl border bg-card p-3.5 shadow-sm">
            <p className="text-[13px] font-semibold text-foreground/75">Próximos 30 días</p>
            <p className="mt-1 text-2xl font-bold tabular-nums sm:text-[28px]">{resumen.proximos30}</p>
            <p className="text-xs text-muted-foreground">Programados</p>
          </div>
          <div className="rounded-2xl border bg-card p-3.5 shadow-sm">
            <p className="text-[13px] font-semibold text-foreground/75">Gastado en {mes}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums sm:text-[28px]">{pesos(resumen.gastoMes)}</p>
            <p className="text-xs text-muted-foreground">
              {resumen.completadosMes} {resumen.completadosMes === 1 ? "completado" : "completados"}
            </p>
          </div>
        </section>

        <ServiciosGeneralesWorkspace
          records={records}
          hoyIso={hoyIso}
          canManage={canManage}
          departments={departments ?? []}
          areas={areas}
          assets={assets}
          vendors={vendors}
        />
      </div>
    </div>
  );
}
