"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, ImageIcon, Search, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { sinAcentos } from "@/lib/inventario/lista";
import { formatoRD } from "@/lib/inventario/valor";
import { calcularCobro, ESTADOS_INCIDENTE, textoFormaCobro, TIPOS_INCIDENTE } from "@/lib/inventario/incidentes";
import type { EstadoIncidente, Incidente, PermisosInventario } from "@/lib/inventario/tipos";
import { borrarBorrador, enviarIncidente, marcarCobrado, resolverIncidente, urlEvidencia } from "./actions";
import { Avatar, fecha, fechaDia, Insignia, Panel } from "../piezas";

/** Keeps the address bar in step so a reload (or a shared link) opens the same incident. */
function ponerEnUrl(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("incidente", id);
  else url.searchParams.delete("incidente");
  window.history.replaceState(null, "", url);
}

const KPI_LISTA: { estado: EstadoIncidente; titulo: string }[] = [
  { estado: "rrhh", titulo: "Por aprobar" },
  { estado: "aprobado", titulo: "Aprobados · en descuento" },
  { estado: "cobrado", titulo: "Cobrados" },
  { estado: "borrador", titulo: "Borradores" },
];

const TH = "px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground";
const TD = "px-3 py-2.5 align-middle text-sm";

export function IncidentesWorkspace({
  permisos,
  incidentes,
  incidenteInicial,
}: {
  permisos: PermisosInventario;
  incidentes: Incidente[];
  incidenteInicial: string | null;
}) {
  const [estado, setEstado] = useState<EstadoIncidente | null>(null);
  const [q, setQ] = useState("");
  const [abiertoId, setAbiertoId] = useState<string | null>(incidenteInicial);

  const visibles = useMemo(() => {
    const texto = sinAcentos(q.trim());
    return incidentes.filter(
      (i) =>
        (!estado || i.estado === estado) &&
        (!texto || sinAcentos(`${i.numero} ${i.activo.nombre} ${i.activo.etiqueta} ${i.persona?.nombre ?? ""}`).includes(texto)),
    );
  }, [incidentes, estado, q]);

  const abierto = abiertoId ? (incidentes.find((i) => i.id === abiertoId) ?? null) : null;

  function abrir(id: string | null) {
    setAbiertoId(id);
    ponerEnUrl(id);
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        {KPI_LISTA.map((k) => {
          const de = incidentes.filter((i) => i.estado === k.estado);
          const activa = estado === k.estado;
          return (
            <button
              key={k.estado}
              type="button"
              aria-pressed={activa}
              onClick={() => setEstado(activa ? null : k.estado)}
              className={cn(
                "rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm transition-colors hover:border-[#04B1AF]",
                activa && "border-[#04B1AF] ring-1 ring-[#04B1AF]",
              )}
            >
              <span className="block text-xs text-muted-foreground">{k.titulo}</span>
              <span className="block text-2xl font-semibold tabular-nums">{de.length}</span>
              <span className="block truncate text-xs text-muted-foreground">{formatoRD(de.reduce((s, i) => s + i.total, 0))}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por número, equipo o colaborador…"
            aria-label="Buscar incidentes"
            className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
          />
        </label>
        <span className="ml-auto text-xs text-muted-foreground">
          {visibles.length} {visibles.length === 1 ? "incidente" : "incidentes"}
        </span>
      </div>

      <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
        <table className="w-full min-w-[960px] border-collapse">
          <thead className="border-b bg-muted/40">
            <tr>
              <th className={TH}>Incidente</th>
              <th className={TH}>Equipo</th>
              <th className={TH}>Colaborador</th>
              <th className={TH}>Tipo</th>
              <th className={TH}>Fecha</th>
              <th className={TH}>Base</th>
              <th className={TH}>Monto a cobrar</th>
              <th className={TH}>Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {visibles.length === 0 && (
              <tr>
                <td colSpan={8} className="p-10 text-center text-sm text-muted-foreground">
                  {incidentes.length === 0
                    ? "Aún no hay incidentes. Se reportan desde el detalle de un equipo en Inventario de TI."
                    : "Ningún incidente con estos filtros."}
                </td>
              </tr>
            )}
            {visibles.map((i) => (
              <tr
                key={i.id}
                tabIndex={0}
                onClick={() => abrir(i.id)}
                onKeyDown={(e) => e.key === "Enter" && abrir(i.id)}
                className="cursor-pointer transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
              >
                <td className={cn(TD, "font-mono font-medium whitespace-nowrap")}>{i.numero}</td>
                <td className={TD}>
                  <span className="block font-medium">{i.activo.nombre}</span>
                  <span className="block font-mono text-xs text-muted-foreground">{i.activo.etiqueta}</span>
                </td>
                <td className={TD}>
                  {i.persona ? (
                    <span className="flex items-center gap-2">
                      <Avatar nombre={i.persona.nombre} />
                      {i.persona.nombre}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Sin responsable</span>
                  )}
                </td>
                <td className={TD}>
                  <Insignia tono="bad">{TIPOS_INCIDENTE[i.tipo].label}</Insignia>
                </td>
                <td className={cn(TD, "whitespace-nowrap")}>{fechaDia(i.fechaIncidente)}</td>
                <td className={cn(TD, "whitespace-nowrap")}>{i.base === "libros" ? "Valor en libros" : "Estimado TI"}</td>
                <td className={cn(TD, "whitespace-nowrap")}>
                  <span className="block font-medium tabular-nums">{formatoRD(i.total)}</span>
                  {i.total > 0 && (
                    <span className="block text-xs text-muted-foreground">{i.cuotas === 1 ? "1 descuento" : `${i.cuotas} cuotas`}</span>
                  )}
                </td>
                <td className={TD}>
                  <Insignia tono={ESTADOS_INCIDENTE[i.estado].tono}>{ESTADOS_INCIDENTE[i.estado].label}</Insignia>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {abierto && <IncidentePanel key={abierto.id} incidente={abierto} permisos={permisos} onCerrar={() => abrir(null)} />}
    </div>
  );
}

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

function IncidentePanel({ incidente: i, permisos, onCerrar }: { incidente: Incidente; permisos: PermisosInventario; onCerrar: () => void }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [borrando, setBorrando] = useState(false);

  const cobro = calcularCobro({ base: i.base, valorLibros: i.valorLibros, montoEstimado: i.montoEstimado, porcentaje: i.porcentaje, cuotas: i.cuotas });

  function ejecutar(accion: () => Promise<{ error?: string }>, aviso: string, despues?: () => void) {
    setError(null);
    iniciar(async () => {
      const r = await accion();
      if (r.error) return setError(r.error);
      mostrarGuardado(aviso);
      router.refresh();
      despues?.();
    });
  }

  async function verEvidencia(id: string) {
    setError(null);
    // Open the tab now, inside the click: after the await, browsers would treat it as a popup and block it.
    const ventana = window.open("", "_blank");
    const r = await urlEvidencia(id);
    if (r.url && ventana) ventana.location.href = r.url;
    else if (r.url) window.location.assign(r.url);
    else {
      ventana?.close();
      setError(r.error ?? "No se pudo abrir el archivo");
    }
  }

  const linea = (texto: React.ReactNode, cuando: string | null) => (
    <li className="relative pb-3 text-sm before:absolute before:top-1.5 before:-left-[23px] before:size-2.5 before:rounded-full before:border-2 before:border-background before:bg-[#04B1AF]">
      <span className="block">{texto}</span>
      {cuando && <span className="block text-xs text-muted-foreground">{fecha(cuando)}</span>}
    </li>
  );

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta="Detalle del incidente">
      <div className="flex items-start gap-3 border-b px-5 py-4 pr-12">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300">
          <ShieldAlert className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <DialogTitle className="text-base font-semibold">
            {i.numero} · {TIPOS_INCIDENTE[i.tipo].label}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {i.activo.nombre} · {i.activo.etiqueta}
          </DialogDescription>
        </div>
      </div>

      <div className="space-y-5 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Insignia tono={ESTADOS_INCIDENTE[i.estado].tono}>{ESTADOS_INCIDENTE[i.estado].label}</Insignia>
          <a
            href={`/api/inventario-ti/incidentes/${i.id}/pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#036E6C] hover:underline dark:text-[#5fd6c6]"
          >
            <FileText className="size-3.5" aria-hidden />
            Ver solicitud de cobro (PDF)
          </a>
        </div>

        {(permisos.editar && i.estado === "borrador") || (permisos.autorizar && (i.estado === "rrhh" || i.estado === "aprobado")) ? (
          <div className="space-y-2 rounded-xl border bg-muted/30 p-3">
            {i.estado === "borrador" && permisos.editar && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
                  disabled={pendiente}
                  onClick={() => ejecutar(() => enviarIncidente(i.id), "Incidente enviado a Recursos Humanos")}
                >
                  Enviar a Recursos Humanos
                </Button>
                {borrando ? (
                  <>
                    <Button size="sm" className="bg-red-600 text-white hover:bg-red-700" disabled={pendiente} onClick={() => ejecutar(() => borrarBorrador(i.id), "Borrador borrado", onCerrar)}>
                      Sí, borrar
                    </Button>
                    <Button size="sm" variant="outline" disabled={pendiente} onClick={() => setBorrando(false)}>
                      Cancelar
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="outline" className="text-red-700 dark:text-red-400" disabled={pendiente} onClick={() => setBorrando(true)}>
                    Borrar borrador
                  </Button>
                )}
              </div>
            )}
            {i.estado === "rrhh" && permisos.autorizar && (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
                    disabled={pendiente || rechazando}
                    onClick={() => ejecutar(() => resolverIncidente(i.id, "aprobar"), "Descuento aprobado")}
                  >
                    Aprobar descuento
                  </Button>
                  {!rechazando && (
                    <Button size="sm" variant="outline" className="text-red-700 dark:text-red-400" disabled={pendiente} onClick={() => setRechazando(true)}>
                      Rechazar
                    </Button>
                  )}
                </div>
                {rechazando && (
                  <div className="space-y-2">
                    <textarea
                      autoFocus
                      className="min-h-16 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm"
                      value={motivo}
                      onChange={(e) => setMotivo(e.target.value)}
                      placeholder="¿Por qué se rechaza el cobro?"
                      aria-label="Motivo del rechazo"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        className="bg-red-600 text-white hover:bg-red-700"
                        disabled={pendiente || !motivo.trim()}
                        onClick={() => ejecutar(() => resolverIncidente(i.id, "rechazar", motivo.trim()), "Cobro rechazado")}
                      >
                        Confirmar rechazo
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pendiente}
                        onClick={() => {
                          setRechazando(false);
                          setMotivo("");
                        }}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
            {i.estado === "aprobado" && permisos.autorizar && (
              <Button
                size="sm"
                className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
                disabled={pendiente}
                onClick={() => ejecutar(() => marcarCobrado(i.id), "Cobro marcado como cobrado")}
              >
                Marcar como cobrado
              </Button>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>
        ) : (
          error && <p className="text-sm text-red-600">{error}</p>
        )}

        <Seccion titulo="Colaborador">
          {i.persona ? (
            <div className="flex items-center gap-2 text-sm">
              <Avatar nombre={i.persona.nombre} />
              <span className="min-w-0">
                <span className="block font-medium">{i.persona.nombre}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[i.persona.puesto, i.persona.departamento, i.persona.empresa].filter(Boolean).join(" · ") || "—"}
                </span>
              </span>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">El equipo no tenía responsable asignado.</p>
          )}
        </Seccion>

        <Seccion titulo="Equipo">
          <Datos
            filas={[
              ["Equipo", i.activo.nombre],
              ["Etiqueta", <span key="e" className="font-mono">{i.activo.etiqueta}</span>],
              ["Modelo", [i.activo.modelo, i.activo.categoria].filter(Boolean).join(" · ") || "—"],
              ...(i.activo.identificacion ? ([["Identificación", i.activo.identificacion]] as [string, string][]) : []),
              ["Empresa", i.empresa],
            ]}
          />
        </Seccion>

        <Seccion titulo="Qué pasó">
          <Datos
            filas={[
              ["Tipo", TIPOS_INCIDENTE[i.tipo].label],
              ["Fecha", fechaDia(i.fechaIncidente)],
            ]}
          />
          <p className="text-sm whitespace-pre-wrap">{i.descripcion || <span className="text-muted-foreground">Sin descripción.</span>}</p>
        </Seccion>

        <Seccion titulo="Valoración">
          <Datos
            filas={[
              ["Costo de compra", i.activo.costo != null ? formatoRD(i.activo.costo) : "—"],
              ["Fecha de compra", fechaDia(i.activo.fechaCompra)],
              ["Vida útil", `${i.activo.vidaUtilMeses ?? 36} meses`],
              ["Valor en libros", formatoRD(i.valorLibros)],
              ["Base del cobro", i.base === "libros" ? "Valor en libros" : "Monto estimado por TI"],
              ...(i.base === "estimado"
                ? ([
                    ["Monto estimado", i.montoEstimado != null ? formatoRD(i.montoEstimado) : "—"],
                    ["Justificación", i.justificacion ?? "—"],
                  ] as [string, string][])
                : []),
            ]}
          />
        </Seccion>

        <Seccion titulo="Cobro">
          <div className="rounded-xl border border-[#04B1AF] bg-[#04B1AF]/8 px-4 py-3">
            <p className="text-xs text-muted-foreground">{i.porcentaje === 0 ? "Sin cobro al colaborador" : `${i.porcentaje} % a cargo del colaborador`}</p>
            <p className="text-xl font-semibold text-[#036E6C] tabular-nums dark:text-[#5fd6c6]">{formatoRD(i.total)}</p>
            <p className="text-xs text-muted-foreground">{textoFormaCobro(cobro, formatoRD)}</p>
          </div>
        </Seccion>

        <Seccion titulo="Evidencias">
          {i.evidencias.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin evidencias adjuntas.</p>
          ) : (
            <ul className="space-y-1.5">
              {i.evidencias.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => void verEvidencia(e.id)}
                    className="flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm hover:bg-muted/50"
                  >
                    {/\.pdf$/i.test(e.nombre) ? (
                      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    ) : (
                      <ImageIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate">{e.nombre}</span>
                    {e.esDenuncia && <Insignia tono="info">Denuncia policial</Insignia>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Seccion>

        <Seccion titulo="Historial">
          <ol className="ml-1.5 border-l-2 pl-4">
            {linea(`Reportado por ${i.creadoPor}`, i.creadoAt)}
            {i.enviadoAt && linea("Enviado a Recursos Humanos", i.enviadoAt)}
            {i.resueltoAt &&
              linea(
                <>
                  {i.estado === "rechazado" ? "Rechazado" : "Aprobado"} por {i.resueltoPor ?? "Recursos Humanos"}
                  {i.motivoRechazo && <span className="block text-xs text-muted-foreground">Motivo: {i.motivoRechazo}</span>}
                </>,
                i.resueltoAt,
              )}
            {i.cobradoAt && linea("Cobrado", i.cobradoAt)}
          </ol>
        </Seccion>
      </div>
    </Panel>
  );
}
