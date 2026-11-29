"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, ImagePlus, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { mostrarGuardado } from "@/components/Guardado";
import { comprimirImagen } from "@/lib/comprimirImagen";
import {
  addIncidentPhoto,
  createVehicleIncident,
  updateVehicleIncident,
  type IncidentStatus,
  type MaintenanceAssetRow,
  type VehicleIncidentRow,
} from "../actions";
import { fechaConAnio, pesos } from "../agenda";

const ESTADOS: Record<IncidentStatus, { label: string; clase: string }> = {
  reportado: { label: "Reportado", clase: "bg-orange-100 text-orange-800" },
  en_reparacion: { label: "En reparación", clase: "bg-sky-100 text-sky-800" },
  reparado: { label: "Reparado", clase: "bg-emerald-100 text-emerald-800" },
};

const MAX_FOTOS = 10;

function hoyDominicano(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
}

/** Uploads the photos one at a time (each request stays small), shrunk first. */
async function subirFotos(
  incidentId: string,
  fotos: File[],
  progreso: (hechas: number) => void,
): Promise<string | null> {
  for (let i = 0; i < fotos.length; i++) {
    progreso(i);
    const result = await addIncidentPhoto(incidentId, await comprimirImagen(fotos[i]));
    if (result.error) return `No se pudo subir la foto ${i + 1}: ${result.error}`;
  }
  progreso(fotos.length);
  return null;
}

// Crashes and other damage of a vehicle, with their photos on SharePoint -
// asked by the user 2026-11-29.
export function ChoquesVehiculo({
  vehiculo,
  incidentes,
  canManage,
}: {
  vehiculo: MaintenanceAssetRow;
  incidentes: VehicleIncidentRow[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [reportando, setReportando] = useState(false);
  const [fotosPara, setFotosPara] = useState<VehicleIncidentRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  function cambiarEstado(i: VehicleIncidentRow, status: IncidentStatus) {
    setError(null);
    startTransition(async () => {
      const result = await updateVehicleIncident(i.id, { status });
      if (result.error) {
        setError(result.error);
        return;
      }
      mostrarGuardado(`Estado: ${ESTADOS[status].label.toLowerCase()}`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold tracking-wide text-foreground/70 uppercase">Choques e incidentes</h3>
        {canManage && (
          <Button size="sm" variant="outline" onClick={() => setReportando(true)} className="gap-1.5 text-orange-800">
            <TriangleAlert className="size-3.5" />
            Reportar choque
          </Button>
        )}
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}

      {incidentes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin choques reportados.</p>
      ) : (
        <div className="space-y-2.5">
          {incidentes.map((i) => (
            <article key={i.id} className="space-y-2 rounded-xl border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{fechaConAnio(i.incidentDate)}</p>
                  <p className="text-xs text-muted-foreground">
                    {[i.location, i.driverName && `Conducía ${i.driverName}`].filter(Boolean).join(" · ") || "—"}
                  </p>
                </div>
                {canManage ? (
                  <label className="flex items-center">
                    <span className="sr-only">Estado del choque</span>
                    <select
                      value={i.status}
                      disabled={isPending}
                      onChange={(e) => cambiarEstado(i, e.target.value as IncidentStatus)}
                      className={cn("h-7 rounded-md border-0 px-2 text-xs font-semibold", ESTADOS[i.status].clase)}
                    >
                      {(Object.keys(ESTADOS) as IncidentStatus[]).map((s) => (
                        <option key={s} value={s}>
                          {ESTADOS[s].label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", ESTADOS[i.status].clase)}>
                    {ESTADOS[i.status].label}
                  </span>
                )}
              </div>
              <p className="text-sm whitespace-pre-wrap">{i.description}</p>
              {i.repairCost != null && (
                <p className="text-xs text-foreground/75">
                  Reparación: <strong>{pesos(i.repairCost)}</strong>
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {i.photos.map((f, n) => (
                  <a
                    key={f.id}
                    href={`/api/servicios-generales/choque-foto/${f.driveId}/${f.itemId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block size-20 overflow-hidden rounded-lg border bg-muted"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/servicios-generales/choque-foto/${f.driveId}/${f.itemId}`}
                      alt={`Foto ${n + 1} del choque`}
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  </a>
                ))}
                {canManage && i.photos.length < MAX_FOTOS && (
                  <button
                    type="button"
                    onClick={() => setFotosPara(i)}
                    className="flex size-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-xs text-muted-foreground hover:bg-muted"
                  >
                    <ImagePlus className="size-5" />
                    Fotos
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {canManage && (
        <>
          <ReportarDialog vehiculo={vehiculo} open={reportando} onClose={() => setReportando(false)} />
          <AgregarFotosDialog incidente={fotosPara} onClose={() => setFotosPara(null)} />
        </>
      )}
    </div>
  );
}

function SelectorFotos({ fotos, setFotos, max }: { fotos: File[]; setFotos: (f: File[]) => void; max: number }) {
  return (
    <div className="space-y-2">
      <span className="block text-xs font-semibold text-muted-foreground">
        Fotos del choque ({fotos.length}/{max})
      </span>
      <div className="flex flex-wrap gap-2">
        {fotos.map((f, n) => (
          <span key={`${f.name}-${n}`} className="relative block size-20 overflow-hidden rounded-lg border bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={URL.createObjectURL(f)} alt={`Foto ${n + 1}`} className="size-full object-cover" />
            <button
              type="button"
              aria-label={`Quitar foto ${n + 1}`}
              onClick={() => setFotos(fotos.filter((_, k) => k !== n))}
              className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
        {fotos.length < max && (
          <label className="flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-xs text-muted-foreground hover:bg-muted">
            <Camera className="size-5" />
            Agregar
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="sr-only"
              onChange={(e) => {
                const nuevas = Array.from(e.target.files ?? []);
                setFotos([...fotos, ...nuevas].slice(0, max));
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>
    </div>
  );
}

function ReportarDialog({ vehiculo, open, onClose }: { vehiculo: MaintenanceAssetRow; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        {open && <ReportarForm vehiculo={vehiculo} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function ReportarForm({ vehiculo, onClose }: { vehiculo: MaintenanceAssetRow; onClose: () => void }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [fecha, setFecha] = useState(hoyDominicano);
  const [lugar, setLugar] = useState("");
  const [conductor, setConductor] = useState(vehiculo.assignedUserName ?? "");
  const [descripcion, setDescripcion] = useState("");
  const [costo, setCosto] = useState("");
  const [fotos, setFotos] = useState<File[]>([]);
  const [progreso, setProgreso] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  function guardar() {
    setError(null);
    startTransition(async () => {
      const result = await createVehicleIncident({
        assetId: vehiculo.id,
        incidentDate: fecha,
        location: lugar,
        driverName: conductor,
        description: descripcion,
        repairCost: costo ? Number(costo) : null,
      });
      if (result.error || !result.id) {
        setError(result.error ?? "No se pudo guardar el reporte");
        return;
      }
      const fallo = await subirFotos(result.id, fotos, setProgreso);
      router.refresh();
      if (fallo) {
        // The report is saved; only a photo failed. Photos can be added later.
        setError(`El reporte se guardó. ${fallo}`);
        setProgreso(null);
        return;
      }
      mostrarGuardado("Choque reportado");
      onClose();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Reportar choque</DialogTitle>
        <p className="text-sm text-muted-foreground">
          {vehiculo.name}
          {vehiculo.licensePlate ? ` · ${vehiculo.licensePlate}` : ""}
        </p>
      </DialogHeader>
      <div className="space-y-3">
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block text-xs font-semibold text-muted-foreground">Fecha</span>
            <Input type="date" value={fecha} max={hoyDominicano()} onChange={(e) => setFecha(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs font-semibold text-muted-foreground">Lugar</span>
            <Input value={lugar} onChange={(e) => setLugar(e.target.value)} placeholder="Ej. Av. 27 de Febrero" />
          </label>
          <label className="space-y-1">
            <span className="block text-xs font-semibold text-muted-foreground">Quién conducía</span>
            <Input value={conductor} onChange={(e) => setConductor(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs font-semibold text-muted-foreground">Costo de reparación (RD$)</span>
            <Input type="number" min={0} step="0.01" value={costo} onChange={(e) => setCosto(e.target.value)} placeholder="Opcional" />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="block text-xs font-semibold text-muted-foreground">Qué pasó</span>
          <textarea
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            rows={3}
            className="w-full resize-none rounded-md border border-input bg-background p-2 text-sm"
            placeholder="Daños, cómo ocurrió, si hubo otro vehículo involucrado…"
          />
        </label>
        <SelectorFotos fotos={fotos} setFotos={setFotos} max={MAX_FOTOS} />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={isPending}>
          Cancelar
        </Button>
        <Button
          onClick={guardar}
          disabled={isPending || !descripcion.trim()}
          className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
        >
          {progreso !== null && fotos.length > 0
            ? `Subiendo foto ${Math.min(progreso + 1, fotos.length)} de ${fotos.length}…`
            : isPending
              ? "Guardando…"
              : "Guardar reporte"}
        </Button>
      </DialogFooter>
    </>
  );
}

function AgregarFotosDialog({ incidente, onClose }: { incidente: VehicleIncidentRow | null; onClose: () => void }) {
  return (
    <Dialog open={Boolean(incidente)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        {incidente && <AgregarFotosForm key={incidente.id} incidente={incidente} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function AgregarFotosForm({ incidente, onClose }: { incidente: VehicleIncidentRow; onClose: () => void }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [fotos, setFotos] = useState<File[]>([]);
  const [progreso, setProgreso] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const max = MAX_FOTOS - incidente.photos.length;

  function guardar() {
    setError(null);
    startTransition(async () => {
      const fallo = await subirFotos(incidente.id, fotos, setProgreso);
      router.refresh();
      if (fallo) {
        setError(fallo);
        setProgreso(null);
        return;
      }
      mostrarGuardado(fotos.length === 1 ? "Foto agregada" : "Fotos agregadas");
      onClose();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Agregar fotos</DialogTitle>
        <p className="text-sm text-muted-foreground">Choque del {fechaConAnio(incidente.incidentDate)}</p>
      </DialogHeader>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <SelectorFotos fotos={fotos} setFotos={setFotos} max={max} />
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={isPending}>
          Cancelar
        </Button>
        <Button onClick={guardar} disabled={isPending || fotos.length === 0} className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90">
          {progreso !== null ? `Subiendo foto ${Math.min(progreso + 1, fotos.length)} de ${fotos.length}…` : "Subir fotos"}
        </Button>
      </DialogFooter>
    </>
  );
}
