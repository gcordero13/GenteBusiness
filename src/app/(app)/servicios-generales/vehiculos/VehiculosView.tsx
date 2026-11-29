"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Car, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ODOMETER_UNIT_LABELS, VEHICLE_SERVICE_TYPE_LABELS, formatMileage, type OdometerUnit } from "../categories";
import {
  setAssetOdometerUnit,
  updateAssetMileage,
  type MaintenanceAssetRow,
  type MaintenanceRecordRow,
  type VehicleIncidentRow,
} from "../actions";
import { ChoquesVehiculo } from "./ChoquesVehiculo";
import { fechaConAnio, pendientesVehiculo, pesos } from "../agenda";
import { mostrarGuardado } from "@/components/Guardado";

// One file per vehicle (approved with the user 2026-11-29): its odometer -
// in km or millas, chosen per vehicle - what each check needs next, and
// what has been done with what it cost.
export function VehiculosView({
  vehiculos,
  records,
  incidentes,
  hoyIso,
  canManage,
  seleccionInicial,
}: {
  vehiculos: MaintenanceAssetRow[];
  records: MaintenanceRecordRow[];
  incidentes: VehicleIncidentRow[];
  hoyIso: string;
  canManage: boolean;
  seleccionInicial: string | null;
}) {
  const [seleccion, setSeleccion] = useState<string | null>(seleccionInicial);
  // Phones show the list or the file, not both.
  const [verFicha, setVerFicha] = useState(Boolean(seleccionInicial));
  const actual = vehiculos.find((v) => v.id === seleccion) ?? vehiculos[0] ?? null;

  if (vehiculos.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border bg-card p-10 text-center shadow-sm">
        <Car className="size-8 text-muted-foreground/50" />
        <p className="text-sm text-muted-foreground">Todavía no hay vehículos registrados.</p>
        {canManage && (
          <Link href="/servicios-generales/activos" className="text-sm font-semibold text-[#036E6C] hover:underline">
            Agregarlos en Activos
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-start">
      <section
        aria-label="Lista de vehículos"
        className={cn("w-full flex-col gap-2 md:flex md:w-[300px] md:shrink-0", verFicha ? "hidden" : "flex")}
      >
        {vehiculos.map((v) => {
          const urgente = pendientesVehiculo(v, records, hoyIso)[0];
          const choquesAbiertos = incidentes.filter((i) => i.assetId === v.id && i.status !== "reparado").length;
          const activo = actual?.id === v.id;
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => {
                setSeleccion(v.id);
                setVerFicha(true);
              }}
              className={cn(
                "flex w-full flex-col gap-1 rounded-xl border px-3.5 py-3 text-left transition-colors",
                activo ? "border-[#04B1AF]/50 bg-[#04B1AF]/10" : "bg-card hover:bg-muted/60",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-[15px] font-semibold">{v.name}</span>
                {v.licensePlate && <span className="shrink-0 text-xs text-muted-foreground">{v.licensePlate}</span>}
              </span>
              <span className="text-[13px] text-foreground/75">
                {v.currentMileage != null ? formatMileage(v.currentMileage, v.odometerUnit) : "Sin lectura"}
              </span>
              <span
                className={cn(
                  "self-start rounded-md px-1.5 py-0.5 text-xs font-semibold",
                  urgente?.alerta ? "bg-orange-100 text-orange-800" : "bg-muted text-foreground/70",
                )}
              >
                {urgente ? `${urgente.nombre}: ${urgente.falta.charAt(0).toLowerCase()}${urgente.falta.slice(1)}` : "Al día"}
              </span>
              {choquesAbiertos > 0 && (
                <span className="self-start rounded-md bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-700">
                  {choquesAbiertos === 1 ? "1 choque sin reparar" : `${choquesAbiertos} choques sin reparar`}
                </span>
              )}
            </button>
          );
        })}
      </section>

      {actual && (
        <div className={cn("min-w-0 flex-1 md:block", verFicha ? "block" : "hidden")}>
          <button
            type="button"
            onClick={() => setVerFicha(false)}
            className="mb-2 flex min-h-10 items-center gap-1 text-sm font-medium text-muted-foreground md:hidden"
          >
            <ChevronLeft className="size-4" />
            Todos los vehículos
          </button>
          <Ficha
            key={actual.id}
            vehiculo={actual}
            records={records}
            incidentes={incidentes.filter((i) => i.assetId === actual.id)}
            hoyIso={hoyIso}
            canManage={canManage}
          />
        </div>
      )}
    </div>
  );
}

function Ficha({
  vehiculo,
  records,
  incidentes,
  hoyIso,
  canManage,
}: {
  vehiculo: MaintenanceAssetRow;
  records: MaintenanceRecordRow[];
  incidentes: VehicleIncidentRow[];
  hoyIso: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [anotando, setAnotando] = useState(false);
  const [lectura, setLectura] = useState("");
  const [error, setError] = useState<string | null>(null);

  const unidad = vehiculo.odometerUnit;
  const pendientes = pendientesVehiculo(vehiculo, records, hoyIso);
  const historial = records
    .filter((r) => r.assetId === vehiculo.id && r.status === "completado")
    .sort((a, b) => (b.serviceDate ?? b.scheduledDate).localeCompare(a.serviceDate ?? a.scheduledDate));
  const anio = hoyIso.slice(0, 4);
  const gastoAnio = historial
    .filter((r) => (r.serviceDate ?? r.scheduledDate).startsWith(anio))
    .reduce((total, r) => total + (r.cost ?? 0), 0);

  function guardarLectura() {
    setError(null);
    const valor = Number(lectura);
    startTransition(async () => {
      const result = await updateAssetMileage(vehiculo.id, valor);
      if (result.error) {
        setError(result.error);
        return;
      }
      setAnotando(false);
      setLectura("");
      mostrarGuardado("Lectura guardada");
      router.refresh();
    });
  }

  function cambiarUnidad(nueva: OdometerUnit) {
    if (nueva === unidad) return;
    setError(null);
    startTransition(async () => {
      const result = await setAssetOdometerUnit(vehiculo.id, nueva);
      if (result.error) setError(result.error);
      else mostrarGuardado(`Unidad: ${ODOMETER_UNIT_LABELS[nueva].toLowerCase()}`);
      router.refresh();
    });
  }

  return (
    <section aria-label={`Ficha de ${vehiculo.name}`} className="space-y-5 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start gap-4">
        {vehiculo.photoDriveId && vehiculo.photoItemId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/servicios-generales/asset-photo/${vehiculo.photoDriveId}/${vehiculo.photoItemId}`}
            alt={vehiculo.name}
            className="h-20 w-28 shrink-0 rounded-xl object-cover"
          />
        ) : (
          <span className="flex h-20 w-28 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <Car className="size-7" />
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-xl font-bold">{vehiculo.name}</h2>
          <p className="text-[13px] text-muted-foreground">
            {[vehiculo.brand, vehiculo.spec, vehiculo.licensePlate && `Placa ${vehiculo.licensePlate}`, vehiculo.departmentName]
              .filter(Boolean)
              .join(" · ")}
            {vehiculo.assignedUserName ? ` · Asignado a ${vehiculo.assignedUserName}` : ""}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="inline-flex items-baseline gap-1.5 rounded-lg border border-[#04B1AF]/25 bg-[#04B1AF]/[0.06] px-3 py-1.5">
              <span className="text-xs text-foreground/70">Odómetro</span>
              <strong className="text-lg font-bold tabular-nums">
                {vehiculo.currentMileage != null ? formatMileage(vehiculo.currentMileage, unidad) : "—"}
              </strong>
            </span>
            {canManage &&
              (anotando ? (
                <span className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={0}
                    value={lectura}
                    onChange={(e) => setLectura(e.target.value)}
                    placeholder={`Lectura en ${unidad}`}
                    aria-label={`Lectura del odómetro en ${unidad}`}
                    className="h-9 w-36"
                    autoFocus
                  />
                  <Button size="sm" disabled={isPending || !lectura} onClick={guardarLectura} className="bg-[#036E6C] text-white">
                    Guardar
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setAnotando(false)}>
                    Cancelar
                  </Button>
                </span>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setAnotando(true)} className="text-[#036E6C]">
                  Anotar lectura
                </Button>
              ))}
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <span className="text-xs font-semibold text-foreground/75">Unidad del odómetro</span>
          <div role="group" aria-label="Unidad del odómetro" className="flex gap-0.5 rounded-lg bg-muted p-0.5">
            {(["km", "mi"] as const).map((u) => (
              <button
                key={u}
                type="button"
                aria-pressed={unidad === u}
                disabled={!canManage || isPending}
                onClick={() => cambiarUnidad(u)}
                className={cn(
                  "h-8 rounded-md px-3 text-xs font-semibold transition-colors disabled:cursor-default",
                  unidad === u ? "bg-[#036E6C] text-white shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {ODOMETER_UNIT_LABELS[u]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-bold tracking-wide text-foreground/70 uppercase">Lo que le toca</h3>
        {pendientes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Aún no hay próximos cambios anotados. Se calculan al completar sus mantenimientos.
          </p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {pendientes.map((p) => (
              <div
                key={p.tipo}
                className={cn("space-y-1.5 rounded-xl border p-3", p.alerta ? "border-orange-200 bg-orange-50/40" : "")}
              >
                <span className="flex justify-between gap-2">
                  <span className="text-sm font-semibold">{p.nombre}</span>
                  <span className={cn("text-xs font-semibold whitespace-nowrap", p.alerta ? "text-orange-800" : "text-foreground/70")}>
                    {p.falta}
                  </span>
                </span>
                <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-muted">
                  <span
                    className={cn("block h-full rounded-full", p.alerta ? "bg-orange-500" : "bg-[#036E6C]")}
                    style={{ width: `${p.avance}%` }}
                  />
                </span>
                <span className="block text-xs text-muted-foreground">{p.detalle}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <ChoquesVehiculo vehiculo={vehiculo} incidentes={incidentes} canManage={canManage} />

      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-bold tracking-wide text-foreground/70 uppercase">Historial</h3>
          <span className="text-[13px] text-foreground/75">
            Gastado en {anio}: <strong>{pesos(gastoAnio)}</strong>
          </span>
        </div>
        {historial.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin mantenimientos completados todavía.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1.5 pr-3 font-semibold">Fecha</th>
                  <th className="py-1.5 pr-3 font-semibold">Servicio</th>
                  <th className="py-1.5 pr-3 font-semibold">Lectura</th>
                  <th className="py-1.5 pr-3 font-semibold">Proveedor</th>
                  <th className="py-1.5 text-right font-semibold">Costo</th>
                </tr>
              </thead>
              <tbody>
                {historial.map((r) => (
                  <tr key={r.id} className="border-b border-border/50 last:border-0">
                    <td className="py-2 pr-3 whitespace-nowrap">{fechaConAnio(r.serviceDate ?? r.scheduledDate)}</td>
                    <td className="py-2 pr-3 font-medium">
                      {r.vehicleServiceType ? VEHICLE_SERVICE_TYPE_LABELS[r.vehicleServiceType] : r.description}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap text-foreground/75">
                      {r.mileageAtService != null ? formatMileage(r.mileageAtService, unidad) : "—"}
                    </td>
                    <td className="py-2 pr-3 text-foreground/75">{r.vendorName ?? "—"}</td>
                    <td className="py-2 text-right whitespace-nowrap tabular-nums">{r.cost != null ? pesos(r.cost) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
