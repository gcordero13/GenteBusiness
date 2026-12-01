"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, FileText, ImageIcon, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { comprimirImagen } from "@/lib/comprimirImagen";
import { cn } from "@/lib/utils";
import { formatoRD, valorEnLibros } from "@/lib/inventario/valor";
import {
  calcularCobro,
  CUOTAS,
  estaDepreciado,
  faltaParaEnviar,
  JUSTIFICACIONES,
  PORCENTAJES,
  textoFormaCobro,
  TIPOS_INCIDENTE,
} from "@/lib/inventario/incidentes";
import type { Activo, BaseCobro, TipoIncidente } from "@/lib/inventario/tipos";
import { reportarIncidente } from "./actions";
import { fechaDia } from "../piezas";

function Paso({ n, titulo, children }: { n?: number; titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="text-sm font-semibold">{n ? `${n}. ${titulo}` : titulo}</h3>
      {children}
    </section>
  );
}

function Opcion({ activa, onClick, disabled, children }: { activa: boolean; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-[13px] disabled:cursor-not-allowed disabled:opacity-50",
        activa ? "border-[#04B1AF] bg-[#04B1AF]/12 font-medium text-[#036E6C] dark:text-[#5fd6c6]" : "hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";
const TIPOS_ACEPTADOS = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const MAX_ARCHIVOS = 6;
// Server Actions take at most 4 MB per request; leave room for the form fields.
const MAX_TOTAL_BYTES = 3.8 * 1024 * 1024;
// The server rejects any single file above this.
const MAX_ARCHIVO_BYTES = 3 * 1024 * 1024;

const hoySantoDomingo = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

function tamano(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

interface Evidencia {
  /** Stable key: the list can lose items from the middle. */
  clave: number;
  archivo: File;
  denuncia: boolean;
}

let siguienteClave = 0;

// TI reports damage, theft or loss of an asset and proposes the payroll charge
// that Recursos Humanos will approve (Fase 3, approved mockup).
export function ReportarIncidenteDialog({
  activo,
  responsable,
  onCerrar,
}: {
  activo: Activo;
  responsable: { nombre: string } | null;
  onCerrar: () => void;
}) {
  const router = useRouter();
  const [hoy] = useState(hoySantoDomingo);
  const valor = valorEnLibros({ costo: activo.costo, fechaCompra: activo.fechaCompra, vidaUtilMeses: activo.vidaUtilMeses });
  const valorLibros = valor?.valor ?? 0;
  const depreciado = estaDepreciado(valorLibros, activo.costo);

  const [tipo, setTipo] = useState<TipoIncidente>("dano");
  const [fechaIncidente, setFechaIncidente] = useState(hoy);
  const [descripcion, setDescripcion] = useState("");
  const [evidencias, setEvidencias] = useState<Evidencia[]>([]);
  const [preparando, setPreparando] = useState(false);
  // Without a usable book value (depreciated or unknown) the charge has to come from TI's estimate.
  const [base, setBase] = useState<BaseCobro>(depreciado || !valor ? "estimado" : "libros");
  const [monto, setMonto] = useState("");
  const [justificacion, setJustificacion] = useState("");
  // Nobody to charge: start at "Sin cobro" so the report can still go to RRHH.
  const [porcentaje, setPorcentaje] = useState<number>(responsable ? 100 : 0);
  const [cuotas, setCuotas] = useState<number>(1);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  const montoNum = monto.trim() === "" || !Number.isFinite(Number(monto)) ? null : Number(monto);
  const montoEstimado = base === "estimado" ? montoNum : null;
  const cobro = calcularCobro({ base, valorLibros, montoEstimado, porcentaje, cuotas });
  const totalBytes = evidencias.reduce((s, e) => s + e.archivo.size, 0);
  const excedido = totalBytes > MAX_TOTAL_BYTES;
  const esRobo = tipo === "robo";

  const falta =
    (excedido ? "La evidencia pesa demasiado (máximo 3.8 MB en total)" : null) ??
    faltaParaEnviar(
      {
        tipo,
        fechaIncidente,
        descripcion,
        tieneResponsable: !!responsable,
        base,
        valorLibros,
        costo: activo.costo,
        montoEstimado,
        justificacion: base === "estimado" ? justificacion || null : null,
        porcentaje,
        cuotas,
        evidencias: evidencias.length,
        tieneDenuncia: esRobo && evidencias.some((e) => e.denuncia),
      },
      hoy,
    );
  const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(fechaIncidente) && fechaIncidente <= hoy;

  async function agregar(elegidos: File[]) {
    if (!elegidos.length) return;
    setError(null);
    if (elegidos.some((f) => !TIPOS_ACEPTADOS.includes(f.type))) {
      setError("La evidencia debe ser foto (JPG, PNG, WEBP) o PDF.");
      return;
    }
    if (evidencias.length + elegidos.length > MAX_ARCHIVOS) {
      setError(`Adjunta hasta ${MAX_ARCHIVOS} archivos.`);
      return;
    }
    setPreparando(true);
    try {
      // Shrink photos now so the size shown (and the 4 MB request limit) is what will be sent.
      const listos = await Promise.all(elegidos.map((f) => comprimirImagen(f)));
      const grande = listos.find((f) => f.size > MAX_ARCHIVO_BYTES);
      if (grande) {
        setError(`«${grande.name}» pesa demasiado (máximo 3 MB por archivo).`);
        return;
      }
      setEvidencias((v) => [...v, ...listos.map((archivo) => ({ clave: siguienteClave++, archivo, denuncia: false }))]);
    } finally {
      setPreparando(false);
    }
  }

  function guardar(enviar: boolean) {
    setError(null);
    iniciar(async () => {
      const r = await reportarIncidente(
        {
          activoId: activo.id,
          tipo,
          fechaIncidente,
          descripcion,
          base,
          montoEstimado,
          justificacion: base === "estimado" ? justificacion || null : null,
          porcentaje,
          cuotas,
          enviar,
        },
        evidencias.map((e) => e.archivo),
        esRobo ? evidencias.flatMap((e, i) => (e.denuncia ? [i] : [])) : [],
      );
      if (r.error) return setError(r.error);
      mostrarGuardado(enviar ? "Incidente enviado a Recursos Humanos" : "Borrador del incidente guardado");
      router.refresh();
      onCerrar();
    });
  }

  const subtitulo = [activo.etiqueta, activo.modelo, responsable ? `Responsable: ${responsable.nombre}` : "Sin responsable asignado"]
    .filter(Boolean)
    .join(" · ");

  return (
    <Dialog open onOpenChange={(o) => !o && !pendiente && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 gap-5 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Reportar incidente · {activo.nombre}</DialogTitle>
          <DialogDescription>{subtitulo}</DialogDescription>
        </DialogHeader>

        <Paso n={1} titulo="Tipo de incidente">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(TIPOS_INCIDENTE) as TipoIncidente[]).map((t) => (
              <Opcion key={t} activa={tipo === t} onClick={() => setTipo(t)}>
                {TIPOS_INCIDENTE[t].label}
              </Opcion>
            ))}
          </div>
          <label className="block max-w-xs space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Fecha del incidente</span>
            <input type="date" aria-label="Fecha del incidente" className={CAMPO} value={fechaIncidente} max={hoy} onChange={(e) => setFechaIncidente(e.target.value)} />
          </label>
          <textarea
            className="min-h-20 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm"
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Describe qué pasó, dónde y cómo. Para daños, incluye el diagnóstico técnico."
            aria-label="Descripción del incidente"
          />
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Adjuntar evidencia</p>
            <p className="text-xs text-muted-foreground">
              {TIPOS_INCIDENTE[tipo].evidencia}. Fotos o PDF, hasta {MAX_ARCHIVOS} archivos.
            </p>
            {evidencias.length > 0 && (
              <ul className="space-y-1.5">
                {evidencias.map((e) => (
                  <li key={e.clave} className="flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
                    {e.archivo.type === "application/pdf" ? (
                      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    ) : (
                      <ImageIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate">{e.archivo.name}</span>
                    <span className="text-xs text-muted-foreground">{tamano(e.archivo.size)}</span>
                    {esRobo && (
                      <label className="flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          className="size-3.5 accent-[#04B1AF]"
                          checked={e.denuncia}
                          onChange={() => setEvidencias((v) => v.map((x) => (x.clave === e.clave ? { ...x, denuncia: !x.denuncia } : x)))}
                          aria-label={`Es la denuncia policial: ${e.archivo.name}`}
                        />
                        Es la denuncia policial
                      </label>
                    )}
                    <button
                      type="button"
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={() => setEvidencias((v) => v.filter((x) => x.clave !== e.clave))}
                      aria-label={`Quitar ${e.archivo.name}`}
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {evidencias.length < MAX_ARCHIVOS && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed px-3 py-1.5 text-sm font-medium hover:bg-muted">
                <Paperclip className="size-4" aria-hidden />
                {preparando ? "Preparando…" : "Elegir archivos"}
                <input
                  type="file"
                  multiple
                  accept={TIPOS_ACEPTADOS.join(",")}
                  className="sr-only"
                  aria-label="Adjuntar evidencia"
                  disabled={preparando}
                  onChange={(e) => {
                    // Copy the files first: clearing the input (so the same file can be
                    // picked again after removing it) empties its FileList.
                    const elegidos = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    void agregar(elegidos);
                  }}
                />
              </label>
            )}
            {excedido && <p className="text-xs text-red-600">La evidencia pesa {tamano(totalBytes)}; el máximo es 3.8 MB en total. Quita algún archivo.</p>}
          </div>
        </Paso>

        <Paso n={2} titulo="Valoración del equipo">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ["Costo de compra", activo.costo != null ? formatoRD(activo.costo) : "—", false],
                ["Fecha de compra", fechaDia(activo.fechaCompra), false],
                ["Vida útil", `${activo.vidaUtilMeses ?? 36} meses`, false],
                ["Valor en libros hoy", valor ? formatoRD(valor.valor) : "—", depreciado],
              ] as [string, string, boolean][]
            ).map(([k, v, rojo]) => (
              <div key={k} className="rounded-lg bg-muted/50 px-3 py-2">
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className={cn("text-sm font-semibold tabular-nums", rojo && "text-red-600 dark:text-red-400")}>{v}</dd>
              </div>
            ))}
          </dl>
          {depreciado && (
            <p className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Este equipo ya está depreciado ({valor?.pctDelCosto ?? 0} % de su costo). Coloca un monto estimado: valor de mercado, costo de reparación o
              de reposición.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Opcion activa={base === "libros"} disabled={!valor} onClick={() => setBase("libros")}>
              Usar valor en libros · {valor ? formatoRD(valor.valor) : "—"}
            </Opcion>
            <Opcion activa={base === "estimado"} onClick={() => setBase("estimado")}>
              Monto estimado por TI
            </Opcion>
          </div>
          {base === "estimado" && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Monto RD$</span>
                <input type="number" aria-label="Monto RD$" min={0} step="any" inputMode="decimal" className={CAMPO} value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0" />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Justificación del monto</span>
                <select aria-label="Justificación del monto" className={CAMPO} value={justificacion} onChange={(e) => setJustificacion(e.target.value)}>
                  <option value="">Elige de dónde sale…</option>
                  {JUSTIFICACIONES.map((j) => (
                    <option key={j} value={j}>
                      {j}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </Paso>

        <Paso n={3} titulo="Cobro propuesto a Recursos Humanos">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">A cargo del colaborador</p>
              <div className="flex flex-wrap gap-2">
                {PORCENTAJES.map((p) => (
                  <Opcion key={p} activa={porcentaje === p} onClick={() => setPorcentaje(p)}>
                    {p === 0 ? "Sin cobro" : `${p} %`}
                  </Opcion>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Descuento por nómina en</p>
              <div className="flex flex-wrap gap-2">
                {CUOTAS.map((c) => (
                  <Opcion key={c} activa={cuotas === c} onClick={() => setCuotas(c)}>
                    {c === 1 ? "1 descuento" : `${c} cuotas`}
                  </Opcion>
                ))}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#04B1AF] bg-[#04B1AF]/8 px-4 py-3">
            <span className="text-sm text-muted-foreground">Total a cobrar</span>
            <span className="text-right">
              <span className="block text-xl font-semibold text-[#036E6C] tabular-nums dark:text-[#5fd6c6]">
                {formatoRD(cobro.total)}
              </span>
              <span className="block text-xs text-muted-foreground">{textoFormaCobro(cobro, formatoRD)}</span>
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Al enviar, el equipo pasa a Dañado / Robado / Perdido, se desvincula del colaborador y Recursos Humanos recibe la solicitud de cobro para
            aprobarla.
          </p>
        </Paso>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="flex-col items-stretch gap-2 sm:flex-col sm:items-end">
          <span className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
              Cancelar
            </Button>
            <Button type="button" variant="outline" onClick={() => guardar(false)} disabled={pendiente || preparando || excedido || !fechaValida}>
              Guardar borrador
            </Button>
            <Button
              type="button"
              className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
              onClick={() => guardar(true)}
              disabled={pendiente || preparando || falta !== null}
            >
              {pendiente ? "Guardando…" : "Enviar a Recursos Humanos"}
            </Button>
          </span>
          {falta && <p className="text-right text-xs text-muted-foreground">{falta}</p>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
