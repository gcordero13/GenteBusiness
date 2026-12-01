"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Eraser, Mail, PenLine, Printer } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import {
  condicionesEntrega,
  declaracion,
  etiquetasFirmas,
  fechaCortaActa,
  fechaLargaActa,
  observacionesDevolucion,
  pieActa,
  tituloActa,
} from "@/lib/inventario/actaTexto";
import type { ActaDocumento } from "@/lib/inventario/tipos";
import { firmarActa, reenviarActa, type VistaActa } from "../../inventario-ti/actions";
import { FirmaPad, type FirmaPadHandle } from "./FirmaPad";

// The act as a sheet of paper on screen. Every word comes from actaTexto, the
// same source as the PDF, so what the person signs here is exactly what the
// downloaded PDF says. The paper is always white with dark ink (also in dark
// mode) because it stands for the printed document.

const PAPEL_ID = "acta-papel";

// The app shell is a fixed-height scrolling flex layout, so a plain print
// would cut the act to one screen and include the sidebar. Along the path to
// the paper the layout is flattened so the act flows over as many pages as it
// needs, and everything beside that path (sidebar, mobile header, banners,
// the actions) is left out. This <style> only exists while this page is
// mounted, so it can't affect printing anywhere else.
const CSS_IMPRESION = `
@media print {
  @page { size: letter; margin: 12mm; }
  html, body { background: #fff !important; }
  :has(#${PAPEL_ID}) {
    display: block !important;
    height: auto !important;
    min-height: 0 !important;
    max-height: none !important;
    overflow: visible !important;
    position: static !important;
    transform: none !important;
    padding: 0 !important;
    margin: 0 !important;
    background: none !important;
  }
  :has(#${PAPEL_ID}) > :not(:has(#${PAPEL_ID})):not(#${PAPEL_ID}) { display: none !important; }
  #${PAPEL_ID} { max-width: none !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;

const BOTON_MARCA = "bg-[#04B1AF] text-white hover:bg-[#036E6C]";

function Seccion({ titulo }: { titulo: string }) {
  return (
    <h2 className="flex items-center gap-2 text-[15px] font-bold text-[#12264a]">
      <span className="h-4 w-[3px] rounded-full bg-[#04B1AF]" aria-hidden />
      {titulo}
    </h2>
  );
}

function Sello({ firmado }: { firmado: boolean }) {
  return (
    <span
      className={cn(
        "inline-block -rotate-3 rounded-md border-2 px-2.5 py-1 text-[11px] font-extrabold tracking-[0.14em] uppercase",
        firmado ? "border-emerald-600 text-emerald-700" : "border-amber-500 text-amber-700",
      )}
    >
      {firmado ? "Firmado" : "Pendiente de firma"}
    </span>
  );
}

export function ActaDocumentoVista({ vista }: { vista: VistaActa }) {
  const { acta } = vista;
  const router = useRouter();
  const padRef = useRef<FirmaPadHandle>(null);
  const [tieneTrazos, setTieneTrazos] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [firmando, startFirma] = useTransition();
  const [reenviando, startReenvio] = useTransition();

  const pendiente = acta.estado === "pendiente";
  const firmado = acta.estado === "firmado";
  const puedeFirmar = pendiente && vista.esLaPersona;
  const total = acta.items.length;
  const puntos = acta.tipo === "entrega" ? condicionesEntrega(acta.empresa) : observacionesDevolucion(acta.empresa);
  const [etqIzq, etqDer] = etiquetasFirmas(acta.tipo);
  // Same placement as the PDF: on a return the person hands over (left), on a delivery they receive (right).
  const personaIzquierda = acta.tipo === "devolucion";
  const tecnico = acta.tecnicoNombre.trim() || "Departamento de Tecnología";
  const estadoFirma = firmado && acta.firmadoAt ? `Firmado el ${fechaCortaActa(acta.firmadoAt)}` : "Pendiente de firma";

  const campos: [string, string][] = [
    ["Puesto", acta.persona.puesto || "—"],
    ["Departamento", acta.persona.departamento || "—"],
    ["Empresa", acta.empresa || "—"],
    ["Extensión", acta.persona.extension || "—"],
    ["Total de activos", `${total} ${total === 1 ? "activo" : "activos"}`],
  ];

  function limpiar() {
    padRef.current?.limpiar();
    setError(null);
  }

  function confirmar() {
    const png = padRef.current?.aPng();
    if (!png) {
      setError("Dibuje su firma en el recuadro antes de confirmar.");
      return;
    }
    setError(null);
    startFirma(async () => {
      const r = await firmarActa(acta.id, png);
      if (r.error) {
        setError(r.error);
        return;
      }
      mostrarGuardado("Acuse firmado");
      router.refresh();
    });
  }

  function reenviar() {
    setError(null);
    startReenvio(async () => {
      const r = await reenviarActa(acta.id);
      if (r.error) {
        setError(r.error);
        return;
      }
      mostrarGuardado("Recordatorio enviado");
    });
  }

  function bloqueFirma(etq: { rol: string; detalle: string }, esPersona: boolean) {
    let espacio: React.ReactNode = null;
    if (esPersona && puedeFirmar) {
      espacio = (
        <div className="w-full print:hidden">
          <FirmaPad ref={padRef} onCambio={setTieneTrazos} className="border border-dashed border-[#04B1AF]/70" />
          <p className="mt-1 text-center text-[11px] text-[#5b6472]">Firme aquí con el mouse o el dedo</p>
        </div>
      );
    } else if (esPersona && firmado && vista.firmaPersonaUrl) {
      espacio = (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase URL, not worth the image optimizer
        <img src={vista.firmaPersonaUrl} alt={`Firma de ${acta.persona.nombre}`} className="mx-auto h-24 max-w-full object-contain" />
      );
    }
    return (
      <div className="flex flex-col">
        <div className="flex min-h-24 items-end justify-center px-2.5 pb-1">{espacio}</div>
        <div className="mx-2.5 border-t border-[#5b6472]" />
        <p className="mt-1.5 truncate text-center text-sm font-bold">{esPersona ? acta.persona.nombre : tecnico}</p>
        <p className="text-center text-xs text-[#5b6472]">
          {etq.rol} · {etq.detalle}
        </p>
        {esPersona && (
          <p className={cn("mt-0.5 text-center text-xs text-[#036E6C]", firmado && "font-bold")}>{estadoFirma}</p>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[816px] space-y-4">
      <style>{CSS_IMPRESION}</style>

      <article
        id={PAPEL_ID}
        aria-label={`${tituloActa(acta.tipo)} ${acta.numero}`}
        className="overflow-hidden rounded-xl border border-black/10 bg-white text-[#1c2430] shadow-xl shadow-black/5 print:rounded-none print:border-0 print:shadow-none"
      >
        <div className="flex h-1.5" aria-hidden>
          <span className="w-[30%] bg-[#04B1AF]" />
          <span className="flex-1 bg-[#12264a]" />
        </div>

        <div className="space-y-7 p-5 sm:p-10 print:px-0 print:py-6">
          {/* ── Header ── */}
          <header className="flex flex-col gap-4 border-b border-[#d5dae1] pb-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              {vista.logoUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- company logo from any public URL; the optimizer would need each host allow-listed
                <img src={vista.logoUrl} alt={acta.empresa} className="max-h-14 max-w-[120px] shrink-0 object-contain" />
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-wide text-[#036E6C] uppercase">Departamento de Tecnología</p>
                <h1 className="text-xl leading-tight font-bold text-[#12264a] sm:text-2xl">{tituloActa(acta.tipo)}</h1>
              </div>
            </div>
            <div className="flex shrink-0 items-start justify-between gap-4 sm:flex-col sm:items-end sm:gap-1 sm:text-right">
              <div>
                <p className="text-[11px] text-[#5b6472]">No.</p>
                <p className="text-base font-bold text-[#12264a]">{acta.numero}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#5b6472]">Fecha</p>
                <p className="text-sm">{fechaLargaActa(acta.fecha)}</p>
              </div>
              <div className="pt-1 sm:pt-2">
                <Sello firmado={firmado} />
              </div>
            </div>
          </header>

          {/* ── Party ── */}
          <section className="rounded-lg bg-[#f3f5f8] p-4 sm:p-5">
            <p className="text-xs text-[#5b6472]">{acta.tipo === "entrega" ? "Asignado a" : "Devuelto por"}</p>
            <p className="text-lg font-bold break-words text-[#12264a]">{acta.persona.nombre}</p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              {campos.map(([etiqueta, valor]) => (
                <div key={etiqueta} className="min-w-0">
                  <dt className="text-[11px] text-[#5b6472]">{etiqueta}</dt>
                  <dd className="text-sm break-words">{valor}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* ── Equipment ── */}
          <section className="space-y-3">
            <Seccion titulo="Detalle de equipos" />
            <div className="overflow-hidden rounded-md border border-[#d5dae1]">
              <table className="w-full table-fixed border-collapse text-left text-[13px]">
                <thead className="bg-[#12264a] text-white">
                  <tr>
                    <th scope="col" className="hidden w-10 px-2.5 py-2 font-semibold sm:table-cell">#</th>
                    <th scope="col" className="hidden w-[66px] px-2 py-2 font-semibold sm:table-cell">
                      <span className="sr-only">Foto</span>
                    </th>
                    <th scope="col" className="px-2.5 py-2 font-semibold">Equipo</th>
                    <th scope="col" className="hidden w-[18%] px-2.5 py-2 font-semibold sm:table-cell">Categoría</th>
                    <th scope="col" className="w-[38%] px-2.5 py-2 font-semibold sm:w-[26%]">Identificación</th>
                    <th scope="col" className="hidden w-[15%] px-2.5 py-2 font-semibold sm:table-cell">Asignado</th>
                  </tr>
                </thead>
                <tbody>
                  {total === 0 && (
                    <tr>
                      <td colSpan={6} className="px-2.5 py-3 text-[#5b6472]">
                        Sin equipos registrados en este acuse.
                      </td>
                    </tr>
                  )}
                  {acta.items.map((item, i) => (
                    <tr key={`${item.etiqueta}-${i}`} className="border-t border-[#d5dae1] align-top even:bg-[#f6f8fa] print:break-inside-avoid">
                      <td className="hidden px-2.5 py-2 text-[#5b6472] sm:table-cell">{i + 1}</td>
                      <td className="hidden px-2 py-2 sm:table-cell">
                        <FotoLinea item={item} />
                      </td>
                      <td className="min-w-0 px-2.5 py-2">
                        <p className="font-semibold break-words">{item.nombre || "—"}</p>
                        {item.modelo && <p className="text-xs break-words text-[#5b6472]">{item.modelo}</p>}
                        {item.etiqueta && <p className="text-xs font-bold text-[#036E6C]">{item.etiqueta}</p>}
                        {/* On phones the hidden columns fold into the equipment cell. */}
                        <p className="text-xs text-[#5b6472] sm:hidden">
                          {item.categoria || "—"} · Asignado {item.asignadoAt ? fechaCortaActa(item.asignadoAt) : "—"}
                        </p>
                        {acta.tipo === "entrega" && (
                          <span className="sm:hidden">
                            <EstadoLinea firmadoAt={item.firmadoAt ?? null} />
                          </span>
                        )}
                      </td>
                      <td className="hidden px-2.5 py-2 break-words sm:table-cell">{item.categoria || "—"}</td>
                      <td className="px-2.5 py-2 break-words">
                        {item.identificacion || <span className="text-[#5b6472]">Serial no registrado</span>}
                      </td>
                      <td className="hidden px-2.5 py-2 sm:table-cell">
                        {item.asignadoAt ? fechaCortaActa(item.asignadoAt) : "—"}
                        {acta.tipo === "entrega" && <EstadoLinea firmadoAt={item.firmadoAt ?? null} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ── Conditions / observations ── */}
          <section className="space-y-3">
            <Seccion titulo={acta.tipo === "entrega" ? "Condiciones de uso y responsabilidad" : "Observaciones"} />
            <ol className="space-y-2 text-[13px] leading-relaxed">
              {puntos.map((punto, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="w-4 shrink-0 font-bold text-[#036E6C]">{i + 1}.</span>
                  <span>{punto}</span>
                </li>
              ))}
            </ol>
          </section>

          {acta.notas?.trim() && (
            <p className="text-sm leading-relaxed break-words whitespace-pre-line">
              <span className="font-bold text-[#12264a]">Notas: </span>
              {acta.notas.trim()}
            </p>
          )}

          {/* ── Declaration and signatures, kept together on paper ── */}
          <section className="space-y-6 print:break-inside-avoid">
            <p className="text-sm leading-relaxed">{declaracion(acta)}</p>
            <div className="grid gap-8 sm:grid-cols-2 sm:gap-10 print:grid-cols-2">
              {bloqueFirma(etqIzq, personaIzquierda)}
              {bloqueFirma(etqDer, !personaIzquierda)}
            </div>
          </section>

          <footer className="flex flex-col gap-1 border-t border-[#d5dae1] pt-3 text-[11px] text-[#5b6472] sm:flex-row sm:justify-between">
            <span>{pieActa(acta)}</span>
            <span className="shrink-0">{acta.numero}</span>
          </footer>
        </div>
      </article>

      {/* ── Actions ── */}
      <div className="space-y-3 rounded-xl border bg-card p-4 print:hidden">
        {puedeFirmar && (
          <>
            <p className="text-sm text-muted-foreground">
              Revise los equipos y las condiciones, firme en el recuadro de «{(personaIzquierda ? etqIzq : etqDer).rol}» y
              confirme.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={limpiar} disabled={!tieneTrazos || firmando}>
                <Eraser aria-hidden />
                Limpiar firma
              </Button>
              <Button className={BOTON_MARCA} onClick={confirmar} disabled={!tieneTrazos || firmando}>
                <PenLine aria-hidden />
                {firmando ? "Firmando…" : acta.tipo === "entrega" ? "Confirmar recibo" : "Confirmar devolución"}
              </Button>
            </div>
          </>
        )}

        {pendiente && !vista.esLaPersona && (
          // firmarActa only accepts the person's own session, so TI can't sign on their behalf here.
          <p className="text-sm text-muted-foreground">
            Esperando la firma de <span className="font-medium text-foreground">{acta.persona.nombre}</span>. Puede
            firmarlo desde su usuario (le llega por correo); si está contigo, que entre con su usuario y lo firme en
            esta misma página.
          </p>
        )}

        {pendiente && vista.puedeReenviar && (
          <div>
            <Button variant="outline" onClick={reenviar} disabled={reenviando}>
              <Mail aria-hidden />
              {reenviando ? "Enviando…" : "Reenviar por correo"}
            </Button>
          </div>
        )}

        {firmado && (
          <div className="flex flex-wrap gap-2">
            <a href={`/api/inventario-ti/acta/${acta.id}/pdf`} download className={cn(buttonVariants(), BOTON_MARCA)}>
              <Download aria-hidden />
              Descargar PDF
            </a>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer aria-hidden />
              Imprimir
            </Button>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The model's photo on the line (user, 2026-12-01: "una foto al modelo para
 * que se pueda ver en el acuse"), or a box with the category's initial so the
 * column keeps its rhythm for equipment without a catalog photo.
 */
function FotoLinea({ item }: { item: ActaDocumento["items"][number] }) {
  if (item.fotoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase URL, not worth the image optimizer
      <img src={item.fotoUrl} alt={`Foto de ${item.modelo || item.nombre}`} className="h-[38px] w-[50px] object-contain" />
    );
  }
  const inicial = (item.categoria || item.nombre || "?").trim().charAt(0).toUpperCase() || "?";
  return (
    <span aria-hidden className="flex h-[38px] w-[50px] items-center justify-center rounded border border-[#d5dae1] bg-[#f3f5f8] text-sm font-bold text-[#5b6472]">
      {inicial}
    </span>
  );
}

/** One line of a person's act: signed (and when) or still waiting for the signature. */
function EstadoLinea({ firmadoAt }: { firmadoAt: string | null }) {
  return firmadoAt ? (
    <span className="block text-[11px] font-semibold text-emerald-700">Firmado {fechaCortaActa(firmadoAt)}</span>
  ) : (
    <span className="block text-[11px] font-semibold text-amber-700">Pendiente de firma</span>
  );
}
