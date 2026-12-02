"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, FileText, History, ListChecks, Lock, Paperclip, PackageCheck, ShieldCheck, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { comprimirImagen } from "@/lib/comprimirImagen";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { CONDICIONES, ESTADOS_VENTA, montosCuotas, pasosPara, preparacionCompleta, type PasoPreparacion } from "@/lib/venta/reglas";
import type { VentaDetalle } from "@/lib/venta/tipos";
import { Avatar, Insignia, Panel, fecha } from "../inventario-ti/piezas";
import { aprobarVenta, cargarVentaDetalle, marcarPaso, rechazarVenta, registrarDescuento, subirCertificado, urlCertificado, type Resultado } from "./ventaActions";
import { EntregarVentaDialog } from "./EntregarVentaDialog";
import { BloqueSorteo, BOTON_PRIMARIO, ChipArticulo, Confirmar, FotoVenta, PasosVenta, plural } from "./piezas";

// Venta de activos, Fase B (user, 2026-12-01): one sale's panel in Ventas.
// Approval (superuser), the mandatory preparation checklist, delivery with
// the buyer's signature, and RRHH registering the payroll deduction.

// The erasure certificate: a PDF or a photo of it (photos are shrunk first).
const TIPOS_CERTIFICADO = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

// Event types as the server records them (servidor.ts / actions / ventaActions).
const EVENTOS: Record<string, string> = {
  publicada: "Publicada",
  solicitud: "Solicitud recibida",
  solicitud_retirada: "Solicitud retirada",
  cuotas: "Cuotas máximas cambiadas",
  adjudicada: "Adjudicada",
  sorteo: "Sorteo",
  retirada: "Publicación retirada",
  aprobada: "Aprobada",
  rechazada: "Rechazada",
  reabierta: "Publicación reabierta",
  certificado: "Certificado adjuntado",
  paso: "Paso de preparación completado",
  paso_deshecho: "Paso de preparación desmarcado",
  lista: "Lista para retirar",
  entregada: "Entregada",
  descuento: "Descuento registrado por RRHH",
  // Fase C: free articles and their photos.
  editada: "Publicación editada",
  foto_agregada: "Foto agregada",
  foto_quitada: "Foto quitada",
  fotos_ordenadas: "Fotos reordenadas",
};

/** Event types are server-side keys; unknown ones still read as words. */
function etiquetaEvento(tipo: string) {
  const texto = EVENTOS[tipo] ?? tipo.replace(/_/g, " ");
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Each step of the sale as its own card, so the panel reads as a sequence of tasks. */
function Seccion({ titulo, children, accion, icono: Icono }: { titulo: string; children: React.ReactNode; accion?: React.ReactNode; icono?: LucideIcon }) {
  return (
    <section className="space-y-2.5 rounded-2xl border bg-card p-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold">
          {Icono && (
            <span className="flex size-6 items-center justify-center rounded-lg bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]" aria-hidden>
              <Icono className="size-3.5" />
            </span>
          )}
          {titulo}
        </h3>
        {accion}
      </div>
      {children}
    </section>
  );
}

export function VentaPanel({ ventaId, onCerrar }: { ventaId: string; onCerrar: () => void }) {
  const router = useRouter();
  const [carga, setCarga] = useState<{ detalle: VentaDetalle | null; error: string | null } | null>(null);
  // Bumped after every action so the panel shows what the server now says (checklist, state, events).
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vigente = true;
    cargarVentaDetalle(ventaId).then(
      (detalle) => vigente && setCarga({ detalle, error: detalle ? null : "No encontramos esta venta o no tienes acceso a ella." }),
      // A failed reload keeps what was on screen: losing the panel mid-task would be worse than slightly stale data.
      () => vigente && setCarga((prev) => ({ detalle: prev?.detalle ?? null, error: "No se pudo cargar la venta. Intenta de nuevo." })),
    );
    return () => {
      vigente = false;
    };
  }, [ventaId, version]);

  const recargar = () => setVersion((v) => v + 1);
  const detalle = carga?.detalle ?? null;

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta="Detalle de la venta">
      {detalle ? (
        <Detalle v={detalle} errorCarga={carga?.error ?? null} onCambio={() => {
            router.refresh();
            recargar();
          }} />
      ) : (
        <div className="space-y-3 px-5 py-6 pr-12">
          <DialogTitle className="text-base font-semibold">Venta</DialogTitle>
          {carga?.error ? (
            <>
              <p role="alert" className="text-sm text-red-600">
                {carga.error}
              </p>
              <Button type="button" variant="outline" size="sm" onClick={recargar}>
                Reintentar
              </Button>
            </>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              Cargando venta…
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

function Detalle({ v, errorCarga, onCambio }: { v: VentaDetalle; errorCarga: string | null; onCambio: () => void }) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [entregar, setEntregar] = useState(false);
  const [confirmarDescuento, setConfirmarDescuento] = useState(false);

  const estado = ESTADOS_VENTA[v.estado];
  const condicion = CONDICIONES[v.condicion];
  const montos = montosCuotas(v.precio, v.cuotas);
  const ultima = montos[montos.length - 1];
  const preparando = v.estado === "aprobada";
  const entregadaOMas = v.estado === "entregada" || v.estado === "en_descuento";
  const completa = preparacionCompleta(v.checklist, v.origen);
  // IT equipment has five steps (erasure with certificate…); a free article one.
  const pasos = pasosPara(v.origen);
  const articulo = v.origen === "articulo";

  function ejecutar(accion: () => Promise<Resultado>, aviso: string, despues?: () => void) {
    setError(null);
    iniciar(async () => {
      const r = await accion();
      if (r.error) return setError(r.error);
      mostrarGuardado(aviso);
      despues?.();
      onCambio();
    });
  }

  function rechazar() {
    const texto = motivo.trim();
    if (!texto) return setError("Escribe el motivo del rechazo.");
    ejecutar(() => rechazarVenta(v.id, texto), "Venta rechazada", () => {
      setRechazando(false);
      setMotivo("");
    });
  }

  function marcar(paso: PasoPreparacion, hecho: boolean) {
    setError(null);
    iniciar(async () => {
      const r = await marcarPaso(v.id, paso, hecho);
      if (r.error) return setError(r.error);
      mostrarGuardado(r.completa ? "Preparación completa · lista para entregar" : hecho ? "Paso completado" : "Paso desmarcado");
      onCambio();
    });
  }

  function adjuntar(e: React.ChangeEvent<HTMLInputElement>) {
    const original = e.target.files?.[0];
    // Cleared so picking the same file again (after an error) still fires a change.
    e.target.value = "";
    if (!original) return;
    if (!TIPOS_CERTIFICADO.includes(original.type)) return setError("El certificado debe ser un PDF o una imagen (JPG, PNG o WebP).");
    setError(null);
    iniciar(async () => {
      const archivo = await comprimirImagen(original);
      const r = await subirCertificado(v.id, archivo);
      if (r.error) return setError(r.error);
      mostrarGuardado("Certificado adjuntado");
      onCambio();
    });
  }

  async function verCertificado() {
    setError(null);
    // Open the tab now, inside the click: after the await, browsers would treat it as a popup and block it.
    const ventana = window.open("", "_blank");
    const r = await urlCertificado(v.id);
    if (r.url && ventana) ventana.location.href = r.url;
    else if (r.url) window.location.assign(r.url);
    else {
      ventana?.close();
      setError(r.error ?? "No se pudo abrir el certificado");
    }
  }

  return (
    <>
      {/* Header band: who is buying, the state, and where the sale is on its path. */}
      <div className="space-y-4 border-b bg-gradient-to-br from-[#04B1AF]/15 via-[#04B1AF]/5 to-transparent px-5 pt-5 pb-4">
        <div className="flex items-start gap-3 pr-8">
          <Avatar nombre={v.comprador} className="size-11 text-sm ring-2 ring-white dark:ring-zinc-900" />
          <div className="min-w-0 space-y-1">
            <DialogTitle className="text-base leading-tight font-semibold">
              <span className="font-mono">{v.numero}</span> · {v.comprador}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {[v.departamento, fecha(v.creadaAt), v.forma === "sorteo" ? `por sorteo de ${v.publicacionNumero}` : `adjudicado de ${v.publicacionNumero}`]
                .filter(Boolean)
                .join(" · ")}
            </DialogDescription>
            <Insignia tono={estado.tono}>{estado.label}</Insignia>
          </div>
        </div>
        <PasosVenta estado={v.estado} />
      </div>

      <div className="flex-1 space-y-4 bg-muted/20 px-5 py-4">
        {errorCarga && (
          <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
            {errorCarga}
          </p>
        )}

        {/* Navy like the acuse's header: the amount is what this whole flow is about. */}
        <div className="rounded-2xl bg-gradient-to-br from-[#12264a] to-[#1c3a6b] px-4 py-3.5 text-white shadow-sm">
          <p className="text-xs text-white/70">Total</p>
          <p className="text-2xl font-semibold tabular-nums">{formatoRD(v.precio)}</p>
          <p className="text-xs text-white/80">
            Descuento por nómina · {plural(v.cuotas, "cuota", "cuotas")} de {formatoRD(montos[0])}
            {ultima !== montos[0] && ` (la última de ${formatoRD(ultima)})`}
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-2xl border bg-card p-2.5 shadow-sm">
          <FotoVenta url={v.fotoUrl} icono="otro" nombre={v.modelo ?? v.nombre} ajuste={articulo ? "cover" : "contain"} className="size-16 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">{v.nombre}</p>
            {articulo ? (
              (v.categoria || v.ubicacion) && (
                <p className="text-xs text-muted-foreground">{[v.categoria, v.ubicacion ? `se retira en ${v.ubicacion}` : null].filter(Boolean).join(" · ")}</p>
              )
            ) : (
              <p className="text-xs text-muted-foreground">
                <span className="font-mono">{v.etiqueta}</span>
                {v.modelo && ` · ${v.modelo}`}
              </p>
            )}
            <span className="mt-1 inline-flex flex-wrap gap-1.5">
              <Insignia tono={condicion.tono}>{condicion.label}</Insignia>
              <ChipArticulo origen={v.origen} />
            </span>
          </div>
        </div>

        {v.estado === "rechazada" && (
          <p className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            <span className="font-medium">Rechazada.</span> {v.motivoRechazo ?? "Sin motivo registrado."}
          </p>
        )}

        {v.estado === "por_aprobar" && (
          <Seccion titulo="Aprobación" icono={ShieldCheck}>
            {v.puede.aprobar ? (
              rechazando ? (
                <div className="space-y-2">
                  <label htmlFor="motivo-rechazo" className="block text-xs font-medium">
                    Motivo del rechazo
                  </label>
                  <textarea
                    id="motivo-rechazo"
                    required
                    rows={3}
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm"
                    placeholder="Se le comunicará al colaborador. La publicación se reabre sin su solicitud."
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" disabled={pendiente} onClick={() => {
                        setRechazando(false);
                        setError(null);
                      }}>
                      Cancelar
                    </Button>
                    <Button type="button" size="sm" className="bg-red-600 text-white hover:bg-red-700" disabled={pendiente} onClick={rechazar}>
                      {pendiente ? "Rechazando…" : "Confirmar rechazo"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" className={BOTON_PRIMARIO} disabled={pendiente} onClick={() => ejecutar(() => aprobarVenta(v.id), "Venta aprobada")}>
                    Aprobar venta
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={pendiente} onClick={() => setRechazando(true)}>
                    Rechazar
                  </Button>
                </div>
              )
            ) : (
              <p className="text-sm text-muted-foreground">Solo un superusuario puede aprobar ventas.</p>
            )}
          </Seccion>
        )}

        {v.aprobadaPor && v.aprobadaAt && v.estado !== "por_aprobar" && v.estado !== "rechazada" && (
          <p className="text-xs text-muted-foreground">
            Aprobada por {v.aprobadaPor} · {fecha(v.aprobadaAt)}
          </p>
        )}

        {(preparando || entregadaOMas) && (
          <Seccion
            titulo="Preparación antes de entregar"
            icono={ListChecks}
            accion={
              entregadaOMas ? (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Lock className="size-3" aria-hidden />
                  Cerrada al entregar
                </span>
              ) : (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                  {pasos.filter((p) => v.checklist[p.clave]).length}/{pasos.length}
                </span>
              )
            }
          >
            <ul className="-mx-1 divide-y">
              {pasos.map((p) => {
                const hecho = v.checklist[p.clave];
                const sinCertificado = p.requiereCertificado && !v.certificado;
                // Once delivered the checklist is the record of what was done, not something to edit.
                const editable = preparando && v.puede.preparar;
                const bloqueado = !editable || pendiente || (sinCertificado && !hecho);
                const idPista = `pista-${p.clave}`;
                return (
                  <li key={p.clave} className="space-y-1.5 px-1 py-2.5">
                    <label className={cn("flex items-start gap-2.5 text-sm", bloqueado ? "cursor-default" : "cursor-pointer")}>
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-[#04B1AF]"
                        checked={!!hecho}
                        disabled={bloqueado}
                        aria-describedby={sinCertificado && editable ? idPista : undefined}
                        onChange={(e) => marcar(p.clave, e.target.checked)}
                      />
                      <span className="min-w-0">
                        <span className={cn("block", hecho && "text-muted-foreground")}>{p.label}</span>
                        {hecho && (
                          <span className="block text-xs text-muted-foreground">
                            {hecho.por} · {fecha(hecho.hechoAt)}
                          </span>
                        )}
                      </span>
                    </label>
                    {p.requiereCertificado && (
                      <div className="flex flex-wrap items-center gap-2 pl-6.5">
                        {v.certificado && (
                          <button
                            type="button"
                            onClick={verCertificado}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#036E6C] hover:underline dark:text-[#5fd6c6]"
                          >
                            <FileText className="size-3.5" aria-hidden />
                            Ver certificado
                            <span className="sr-only"> ({v.certificado.nombre})</span>
                          </button>
                        )}
                        {editable && (
                          <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium focus-within:ring-2 focus-within:ring-[#04B1AF] hover:bg-muted">
                            <Paperclip className="size-3.5" aria-hidden />
                            {v.certificado ? "Reemplazar certificado" : "Adjuntar certificado"}
                            <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={pendiente} onChange={adjuntar} />
                          </label>
                        )}
                        {sinCertificado && editable && (
                          <span id={idPista} className="text-xs text-muted-foreground">
                            Adjunta el certificado para marcar este paso.
                          </span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Seccion>
        )}

        {preparando && (v.puede.preparar || v.puede.entregar) && (
          <div className="space-y-1">
            <Button
              type="button"
              className={cn("w-full gap-1.5", BOTON_PRIMARIO)}
              disabled={!v.puede.entregar || pendiente}
              aria-describedby={v.puede.entregar ? undefined : "pista-entregar"}
              title={v.puede.entregar ? undefined : "Completa la preparación"}
              onClick={() => setEntregar(true)}
            >
              <PackageCheck className="size-4" aria-hidden />
              Entregar y enviar descuento a RRHH
            </Button>
            {!v.puede.entregar && (
              <p id="pista-entregar" className="text-center text-xs text-muted-foreground">
                {completa ? "No tienes permiso para entregar esta venta." : "Completa la preparación"}
              </p>
            )}
          </div>
        )}

        {entregadaOMas && (
          <Seccion titulo="Entrega y descuento" icono={PackageCheck}>
            <ul className="space-y-1 text-sm">
              <li>
                Entregada {v.entregadaAt ? fecha(v.entregadaAt) : ""}
                {v.tecnicoNombre && ` por ${v.tecnicoNombre}`}
              </li>
              <li className="flex items-center gap-1.5">
                {v.rrhhRegistradoAt ? (
                  <>
                    <Check className="size-4 text-emerald-600" aria-hidden />
                    Descuento registrado por {v.rrhhNombre ?? "RRHH"} · {fecha(v.rrhhRegistradoAt)}
                  </>
                ) : (
                  <span className="text-muted-foreground">Recursos Humanos aún no registra el descuento.</span>
                )}
              </li>
            </ul>
            {v.puede.registrarDescuento && (
              <Button type="button" size="sm" className={BOTON_PRIMARIO} disabled={pendiente} onClick={() => setConfirmarDescuento(true)}>
                Descuento registrado
              </Button>
            )}
          </Seccion>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        <div className="space-y-2">
          <a
            href={`/venta-activos/acuse/${v.id}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border bg-card px-3 text-sm font-medium text-[#036E6C] shadow-sm transition-colors outline-none hover:bg-[#04B1AF]/8 focus-visible:ring-2 focus-visible:ring-[#04B1AF]/70 dark:text-[#5fd6c6]"
          >
            <FileText className="size-4" aria-hidden />
            Ver acuse de venta
          </a>
          {v.forma === "sorteo" && v.sorteo && (
            <div className="overflow-hidden rounded-2xl border bg-card [&>details]:border-t-0">
              <BloqueSorteo sorteo={v.sorteo} />
            </div>
          )}
        </div>

        <Seccion titulo="Historial" icono={History}>
          {v.eventos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin movimientos todavía.</p>
          ) : (
            <ol className="ml-2 border-l pl-4">
              {v.eventos.map((e) => (
                <li
                  key={e.id}
                  className="relative pb-3 text-sm before:absolute before:top-1.5 before:-left-[23px] before:size-2.5 before:rounded-full before:border-2 before:border-background before:bg-[#04B1AF]"
                >
                  <span className="block font-medium">{etiquetaEvento(e.tipo)}</span>
                  {e.detalle && <span className="block">{e.detalle}</span>}
                  <span className="block text-xs text-muted-foreground">{[e.quien, fecha(e.fecha)].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ol>
          )}
        </Seccion>
      </div>

      {entregar && (
        <EntregarVentaDialog
          venta={v}
          onCerrar={() => setEntregar(false)}
          onEntregada={() => {
            setEntregar(false);
            onCambio();
          }}
        />
      )}
      {confirmarDescuento && (
        <Confirmar
          titulo="Registrar el descuento"
          texto={`Confirma que el descuento de ${formatoRD(v.precio)} en ${plural(v.cuotas, "cuota", "cuotas")} ya está cargado en la nómina de ${v.comprador}. Tu nombre aparecerá en el acuse de venta.`}
          confirmar="Descuento registrado"
          onCerrar={() => setConfirmarDescuento(false)}
          onConfirmar={async () => {
            const r = await registrarDescuento(v.id);
            setConfirmarDescuento(false);
            if (r.error) return setError(r.error);
            mostrarGuardado("Descuento registrado");
            onCambio();
          }}
        />
      )}
    </>
  );
}
