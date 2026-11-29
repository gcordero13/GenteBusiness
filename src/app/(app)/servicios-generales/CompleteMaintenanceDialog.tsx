"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  CATEGORY_BY_KEY,
  VEHICLE_SERVICE_TRIGGER,
  VEHICLE_SERVICE_TYPE_LABELS,
  formatMileage,
} from "./categories";
import {
  attachMaintenanceInvoice,
  completeMaintenanceRecord,
  type MaintenanceAssetRow,
  type MaintenanceRecordRow,
  type MaintenanceVendorRow,
} from "./actions";
import { nextDueAfterService } from "./recurrence";
import { fechaConAnio } from "./agenda";
import { comprimirImagen } from "@/lib/comprimirImagen";
import { mostrarGuardado } from "@/components/Guardado";

const NO_VENDOR = "";

function hoyDominicano(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
}

export function tituloRegistro(r: MaintenanceRecordRow): string {
  if (r.vehicleServiceType) return VEHICLE_SERVICE_TYPE_LABELS[r.vehicleServiceType];
  const primeraLinea = r.description.split("\n")[0].trim();
  return primeraLinea.length > 70 ? `${primeraLinea.slice(0, 67)}…` : primeraLinea;
}

// Completing records what actually happened - approved with the user
// (2026-11-29): the day it was done, vendor, cost, the odometer for a
// vehicle, notes, and the invoice or a photo. For a plan, the next one is
// worked out and shown before saving.
export function CompleteMaintenanceDialog({
  record,
  asset,
  vendors,
  onClose,
}: {
  record: MaintenanceRecordRow | null;
  asset: MaintenanceAssetRow | null;
  vendors: MaintenanceVendorRow[];
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(record)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        {record && <Formulario key={record.id} record={record} asset={asset} vendors={vendors} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function Formulario({
  record,
  asset,
  vendors,
  onClose,
}: {
  record: MaintenanceRecordRow;
  asset: MaintenanceAssetRow | null;
  vendors: MaintenanceVendorRow[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serviceDate, setServiceDate] = useState(hoyDominicano);
  const [vendorId, setVendorId] = useState(record.vendorId ?? NO_VENDOR);
  const [cost, setCost] = useState(record.cost != null ? String(record.cost) : "");
  const [mileage, setMileage] = useState("");
  const [notes, setNotes] = useState("");
  const [nextDueMileage, setNextDueMileage] = useState("");
  const [nextDueDate, setNextDueDate] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  const meta = CATEGORY_BY_KEY.get(record.category);
  const esVehiculo = record.category === "vehiculos";
  const unidad = asset?.odometerUnit ?? record.odometerUnit;
  const trigger = record.vehicleServiceType ? VEHICLE_SERVICE_TRIGGER[record.vehicleServiceType] : "ambos";
  const lectura = mileage ? Number(mileage) : null;
  const planDue =
    record.plan && /^\d{4}-\d{2}-\d{2}$/.test(serviceDate)
      ? nextDueAfterService(
          { frequency_interval: record.plan.interval, frequency_unit: record.plan.unit, every_mileage: record.plan.everyMileage },
          serviceDate,
          lectura,
        )
      : null;

  function guardar() {
    setError(null);
    startTransition(async () => {
      const result = await completeMaintenanceRecord(record.id, {
        serviceDate,
        cost: cost ? Number(cost) : null,
        vendorId: vendorId || null,
        mileage: esVehiculo && mileage ? Number(mileage) : null,
        notes,
        nextDueMileage: esVehiculo && !record.plan && nextDueMileage ? Number(nextDueMileage) : null,
        nextDueDate: esVehiculo && !record.plan && nextDueDate ? nextDueDate : null,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      if (file) {
        const subida = await attachMaintenanceInvoice(record.id, await comprimirImagen(file));
        if (subida.error) {
          // The maintenance is already completed; only the file failed.
          setError(`Se completó, pero no se pudo subir el archivo: ${subida.error}`);
          router.refresh();
          return;
        }
      }
      onClose();
      mostrarGuardado("Mantenimiento completado");
      router.refresh();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Completar mantenimiento</DialogTitle>
        <p className="text-sm text-muted-foreground">
          {tituloRegistro(record)}
          {record.assetName ? ` · ${record.assetName}` : meta ? ` · ${meta.label}` : ""}
        </p>
      </DialogHeader>

      <div className="space-y-3">
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block text-xs font-semibold text-muted-foreground">Fecha en que se hizo</span>
            <Input type="date" value={serviceDate} max={hoyDominicano()} onChange={(e) => setServiceDate(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs font-semibold text-muted-foreground">Proveedor</span>
            <select
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value={NO_VENDOR}>Sin proveedor</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-xs font-semibold text-muted-foreground">Costo (RD$)</span>
            <Input type="number" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} />
          </label>
          {esVehiculo && (
            <label className="space-y-1">
              <span className="block text-xs font-semibold text-muted-foreground">Lectura del odómetro ({unidad})</span>
              <Input
                type="number"
                min={0}
                step="1"
                value={mileage}
                onChange={(e) => setMileage(e.target.value)}
                placeholder={asset?.currentMileage != null ? `Última: ${asset.currentMileage.toLocaleString("en-US")}` : ""}
              />
            </label>
          )}
        </div>

        {planDue && (
          <div className="rounded-xl border border-[#04B1AF]/25 bg-[#04B1AF]/[0.06] p-3">
            <p className="text-xs font-semibold text-foreground/75">El próximo se agenda solo</p>
            <p className="text-sm font-semibold">
              {planDue.nextDueMileage != null
                ? `A los ${formatMileage(planDue.nextDueMileage, unidad)} o el ${fechaConAnio(planDue.nextDueDate)}`
                : `El ${fechaConAnio(planDue.nextDueDate)}`}
            </p>
            {record.plan?.everyMileage && lectura == null && (
              <p className="text-xs text-muted-foreground">Anota la lectura del odómetro para calcularlo también por {unidad}.</p>
            )}
          </div>
        )}

        {esVehiculo && !record.plan && (
          <div className="grid gap-3 sm:grid-cols-2">
            {trigger !== "fecha" && (
              <label className="space-y-1">
                <span className="block text-xs font-semibold text-muted-foreground">Próximo cambio a los ({unidad})</span>
                <Input type="number" min={0} value={nextDueMileage} onChange={(e) => setNextDueMileage(e.target.value)} />
              </label>
            )}
            {trigger !== "millaje" && (
              <label className="space-y-1">
                <span className="block text-xs font-semibold text-muted-foreground">Próximo vencimiento</span>
                <Input type="date" value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} />
              </label>
            )}
          </div>
        )}

        <label className="block space-y-1">
          <span className="block text-xs font-semibold text-muted-foreground">Notas</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className="w-full resize-none rounded-md border border-input bg-background p-2 text-sm"
            placeholder="Qué se hizo, recomendaciones del técnico…"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/30 px-3 py-4 text-sm font-medium text-foreground/80 hover:bg-muted/60">
          <Upload className="size-4" />
          {file ? file.name : "Subir factura o foto (opcional)"}
          <input
            type="file"
            accept="image/*,application/pdf"
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={isPending}>
          Cancelar
        </Button>
        <Button onClick={guardar} disabled={isPending} className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90">
          {isPending ? "Guardando…" : "Marcar como completado"}
        </Button>
      </DialogFooter>
    </>
  );
}
