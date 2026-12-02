"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, FileText, LogIn, LogOut, Pencil, Printer, Tag, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { garantia, valorEnLibros, formatoRD } from "@/lib/inventario/valor";
import type { Activo, Contacto, PermisosInventario } from "@/lib/inventario/tipos";
import { historialActivo, type HistorialActivo } from "./actions";
import { Avatar, fecha, fechaDia, IconoActivo, Insignia, InsigniaEstado, Panel } from "./piezas";
import { QrSvg, urlActivo, useOrigen } from "./EtiquetaQr";
import { ReportarIncidenteDialog } from "./incidentes/ReportarIncidenteDialog";
import { LineaInstalada } from "./lineas/LineaInstalada";

// Only equipment in use or on hand can be reported (the server checks the same).
const REPORTABLES = new Set(["asignado", "disponible", "en_reparacion", "pendiente"]);
// Venta de activos (user, 2026-12-01): what may be offered to employees. Only
// the link is shown here; the sale page checks the permission and eligibility.
const VENDIBLES = new Set(["disponible", "archivado", "danado"]);

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[13px] font-semibold">{titulo}</h3>
      {children}
    </section>
  );
}

function Datos({ filas }: { filas: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
      {filas.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "3 meses", "1.5 años": how long someone had it. */
function duracion(desde: string, hasta: string | null) {
  const dias = Math.max(0, Math.round(((hasta ? Date.parse(hasta) : Date.now()) - Date.parse(desde)) / 86_400_000));
  if (dias === 0) return "desde hoy";
  if (dias < 60) return dias === 1 ? "1 día" : `${dias} días`;
  if (dias < 730) return `${Math.round(dias / 30.4)} meses`;
  return `${(dias / 365).toFixed(1)} años`;
}

const TIPO_EVENTO: Record<string, string> = {
  creado: "Creado",
  editado: "Editado",
  entrega: "Entrega",
  retiro: "Retiro",
  puesto: "Pasó al puesto",
  importado: "Importado",
};

export function ActivoDrawer({
  activo,
  contacto,
  permisos,
  onCerrar,
  onEditar,
  onEntregar,
  onRecibir,
  onVerPersona,
  fotoUrl,
}: {
  activo: Activo;
  contacto: Contacto | null;
  permisos: PermisosInventario;
  onCerrar: () => void;
  onEditar: () => void;
  onEntregar: () => void;
  onRecibir: () => void;
  onVerPersona: (id: string) => void;
  /** The catalog model's photo (signed URL), shown instead of the icon. */
  fotoUrl?: string | null;
}) {
  const origen = useOrigen();
  const [historial, setHistorial] = useState<HistorialActivo | null>(null);
  const [reportar, setReportar] = useState(false);
  useEffect(() => {
    let vigente = true;
    historialActivo(activo.id).then((h) => vigente && setHistorial(h));
    return () => {
      vigente = false;
    };
  }, [activo.id]);

  const valor = valorEnLibros({ costo: activo.costo, fechaCompra: activo.fechaCompra, vidaUtilMeses: activo.vidaUtilMeses });
  const g = garantia(activo.fechaCompra, activo.garantiaMeses);
  const ids: [string, React.ReactNode][] = [
    ["Serie", activo.serie ?? "—"],
    ...(activo.imei ? ([[activo.imei2 ? "IMEI 1" : "IMEI", activo.imei]] as [string, string][]) : []),
    ...(activo.imei2 ? ([["IMEI 2", activo.imei2]] as [string, string][]) : []),
    ...(activo.mac ? ([["MAC", activo.mac]] as [string, string][]) : []),
  ];

  return (
    <>
      <Panel abierto onCerrar={onCerrar} etiqueta="Detalle del activo">
        <div className="flex items-start gap-3 border-b px-5 py-4 pr-12">
          {fotoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase URL, not worth the image optimizer
            <img src={fotoUrl} alt={`Foto de ${activo.modelo ?? activo.nombre}`} className="size-16 shrink-0 rounded-lg border bg-white object-contain" />
          ) : (
            <IconoActivo icono={activo.icono} className="size-10" />
          )}
          <div className="min-w-0">
            <DialogTitle className="text-base font-semibold">{activo.nombre}</DialogTitle>
            <DialogDescription className="text-xs">
              {[activo.modelo, activo.categoria].filter(Boolean).join(" · ") || "Sin modelo"}
            </DialogDescription>
          </div>
        </div>

        <div className="space-y-5 px-5 py-4">
          <div className="flex items-center gap-4 rounded-xl border border-dashed bg-muted/40 p-3">
            <QrSvg texto={urlActivo(origen, activo.etiqueta)} className="size-20 shrink-0 rounded-md" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-mono text-lg font-semibold">{activo.etiqueta}</p>
              <p className="text-xs text-muted-foreground">Gente Sánchez · Inventario TI</p>
              {activo.serie && <p className="truncate text-xs text-muted-foreground">S/N {activo.serie}</p>}
              <InsigniaEstado estado={activo.estado} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {permisos.editar &&
              (activo.contactoId ? (
                <Button size="sm" variant="outline" className="gap-1.5" onClick={onRecibir}>
                  <LogOut className="size-4" />
                  Recibir (check-in)
                </Button>
              ) : activo.estado === "disponible" ? (
                <Button size="sm" className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={onEntregar}>
                  <LogIn className="size-4" />
                  Entregar (check-out)
                </Button>
              ) : null)}
            {permisos.editar && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={onEditar}>
                <Pencil className="size-4" />
                Editar
              </Button>
            )}
            <a
              href={`/inventario-ti/etiquetas?ids=${activo.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[0.8rem] font-medium hover:bg-muted"
            >
              <Printer className="size-4" aria-hidden />
              Imprimir etiqueta
            </a>
            {/* IT maintenance records are per person (the form asks for the
                equipment), so the link preselects whoever holds it. The
                maintenance page enforces its own access. */}
            <a
              href={activo.contactoId ? `/maintenance?contacto=${activo.contactoId}` : "/maintenance"}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[0.8rem] font-medium hover:bg-muted"
            >
              <Wrench className="size-4" aria-hidden />
              Mantenimiento
            </a>
            {permisos.editar && REPORTABLES.has(activo.estado) && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                onClick={() => setReportar(true)}
              >
                <AlertTriangle className="size-4" />
                Reportar daño / robo / pérdida
              </Button>
            )}
            {VENDIBLES.has(activo.estado) && !activo.contactoId && !activo.puesto && (
              <a
                href={`/venta-activos?tab=publicar&activo=${activo.id}`}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[0.8rem] font-medium hover:bg-muted"
              >
                <Tag className="size-4" aria-hidden />
                Publicar para venta a empleados
              </a>
            )}
          </div>

          <Seccion titulo="Asignación">
            {contacto ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Avatar nombre={contacto.nombre} />
                <button type="button" className="font-medium hover:underline" onClick={() => onVerPersona(contacto.id)}>
                  {contacto.nombre}
                </button>
                {!contacto.activo && <Insignia tono="bad">Inactivo</Insignia>}
                <span className="w-full text-xs text-muted-foreground">
                  Desde {fecha(activo.asignadoAt)}
                  {activo.prestamoHasta && ` · Préstamo: devolver antes del ${fechaDia(activo.prestamoHasta)}`}
                </span>
                {activo.actaEntregaId && (
                  <a href={`/acuses/${activo.actaEntregaId}`} className="inline-flex items-center gap-1 text-xs font-medium text-[#036E6C] hover:underline">
                    <FileText className="size-3.5" aria-hidden />
                    Ver acuse de entrega
                  </a>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{activo.puesto ? `Asignado a ${activo.puesto}` : "Sin asignar."}</p>
            )}
          </Seccion>

          {contacto && (
            <Seccion titulo="Acuse de recibo">
              <p className="text-sm">
                {activo.acuse === "firmado"
                  ? "Firmado digitalmente por el colaborador."
                  : activo.acuse === "pendiente"
                    ? "Esperando la firma del colaborador."
                    : "Sin acuse (asignación importada)."}
              </p>
            </Seccion>
          )}

          <Seccion titulo="Identificación">
            <Datos filas={ids} />
            <LineaInstalada activoId={activo.id} />
          </Seccion>

          <Seccion titulo="Detalles">
            <Datos
              filas={[
                ["Empresa", activo.empresa ?? "—"],
                ["Ubicación", activo.ubicacion ?? "—"],
                ["Fabricante", activo.fabricante ?? "—"],
                ["Fecha de compra", fechaDia(activo.fechaCompra)],
                ["Costo", activo.costo != null ? formatoRD(activo.costo) : "—"],
                [
                  "Valor en libros",
                  valor ? (
                    <span className={cn(valor.depreciado && "text-red-600 dark:text-red-400")}>
                      {formatoRD(valor.valor)} · vida útil {activo.vidaUtilMeses ?? 36} meses
                    </span>
                  ) : (
                    "—"
                  ),
                ],
                ["Garantía", g ? `${activo.garantiaMeses} meses · ${g.texto}` : "—"],
                ...(activo.ordenCompra ? ([["Orden de compra", activo.ordenCompra]] as [string, string][]) : []),
                ...(activo.proveedor ? ([["Proveedor", activo.proveedor]] as [string, string][]) : []),
                ...(activo.notas ? ([["Notas", <span key="n" className="whitespace-pre-wrap">{activo.notas}</span>]] as [string, React.ReactNode][]) : []),
              ]}
            />
          </Seccion>

          <Seccion titulo="Histórico de asignación">
            {!historial ? (
              <p className="text-sm text-muted-foreground">Cargando…</p>
            ) : historial.asignaciones.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nunca ha sido asignado.</p>
            ) : (
              <ol className="ml-1.5 border-l-2 pl-4">
                {historial.asignaciones.map((h) => (
                  <li key={h.id} className="relative pb-3 text-sm before:absolute before:top-1.5 before:-left-[23px] before:size-2.5 before:rounded-full before:border-2 before:border-background before:bg-[#04B1AF]">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{h.titular}</span>
                      {h.hasta ? <Insignia tono="grey">{h.motivo ?? "Finalizado"}</Insignia> : <Insignia tono="info">Actual</Insignia>}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {fecha(h.desde)} → {h.hasta ? fecha(h.hasta) : "hoy"} · {duracion(h.desde, h.hasta)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Seccion>

          {historial && historial.eventos.length > 0 && (
            <Seccion titulo="Movimientos">
              <ul className="space-y-1.5 text-xs text-muted-foreground">
                {historial.eventos.map((e) => (
                  <li key={e.id}>
                    <span className="font-medium text-foreground">{TIPO_EVENTO[e.tipo] ?? e.tipo}</span>
                    {e.detalle && ` · ${e.detalle}`} · {fecha(e.fecha)}
                    {e.quien && ` · ${e.quien}`}
                  </li>
                ))}
              </ul>
            </Seccion>
          )}
        </div>
      </Panel>
      {reportar && (
        <ReportarIncidenteDialog activo={activo} responsable={contacto ? { nombre: contacto.nombre } : null} onCerrar={() => setReportar(false)} />
      )}
    </>
  );
}
