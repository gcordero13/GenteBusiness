"use client";

import { Download, Printer } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import {
  SELLOS_VENTA,
  TITULO_ACUSE_VENTA,
  fechaAcuseVenta,
  firmasVenta,
  formaDePago,
  pieAcuseVenta,
  textoCuotaNomina,
} from "@/lib/venta/acuseVentaTexto";
import { CONDICIONES, condicionesVenta } from "@/lib/venta/reglas";
import type { VentaDetalle } from "@/lib/venta/tipos";

// The sale's acuse as a sheet of paper on screen, mirroring the PDF
// (src/lib/venta/ventaPdf.ts): every word comes from acuseVentaTexto and
// condicionesVenta, the same sources. The paper is always white with dark ink
// (also in dark mode) because it stands for the printed document.

const PAPEL_ID = "acuse-venta-papel";

// Same print rules as the delivery acuse (ActaDocumentoVista): the app shell
// is flattened along the path to the paper and everything beside it is left
// out. This <style> only exists while this page is mounted.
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

const TONO_SELLO: Record<"warn" | "ok" | "grey", string> = {
  warn: "border-amber-500 text-amber-700",
  ok: "border-emerald-600 text-emerald-700",
  grey: "border-[#5b6472] text-[#5b6472]",
};

function Seccion({ titulo }: { titulo: string }) {
  return (
    <h2 className="flex items-center gap-2 text-[15px] font-bold text-[#12264a]">
      <span className="h-4 w-[3px] rounded-full bg-[#04B1AF]" aria-hidden />
      {titulo}
    </h2>
  );
}

export function AcuseVentaVista({ venta: v, logoUrl = null }: { venta: VentaDetalle; logoUrl?: string | null }) {
  const sello = SELLOS_VENTA[v.estado];
  const puntos = condicionesVenta({ empresa: v.empresa, precio: v.precio, cuotas: v.cuotas, formato: formatoRD, origen: v.origen });
  // A free article (Fase C) has no asset tag, model or serial: its title and category describe it.
  const articulo = v.origen === "articulo";
  const sinIdentificacion = articulo ? "—" : "Serial no registrado";
  const firmas = firmasVenta(v);
  const cuota = textoCuotaNomina(v.precio, v.cuotas, formatoRD);
  const inicial = (v.categoria || v.nombre || "?").trim().charAt(0).toUpperCase() || "?";

  const campos: [string, string][] = [
    ["Puesto", v.puesto || "—"],
    ["Departamento", v.departamento || "—"],
    ["Vendedor", v.empresa || "—"],
    ["Forma de pago", formaDePago(v.cuotas)],
    ["Total", formatoRD(v.precio)],
  ];

  return (
    <div className="mx-auto w-full max-w-[816px] space-y-4">
      <style>{CSS_IMPRESION}</style>

      <article
        id={PAPEL_ID}
        aria-label={`${TITULO_ACUSE_VENTA} ${v.numero}`}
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
              {logoUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- company logo from any public URL; the optimizer would need each host allow-listed
                <img src={logoUrl} alt={v.empresa} className="max-h-14 max-w-[120px] shrink-0 object-contain" />
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-wide text-[#036E6C] uppercase">Departamento de Tecnología</p>
                <h1 className="text-xl leading-tight font-bold text-[#12264a] sm:text-2xl">{TITULO_ACUSE_VENTA}</h1>
              </div>
            </div>
            <div className="flex shrink-0 items-start justify-between gap-4 sm:flex-col sm:items-end sm:gap-1 sm:text-right">
              <div>
                <p className="text-[11px] text-[#5b6472]">No.</p>
                <p className="text-base font-bold text-[#12264a]">{v.numero}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#5b6472]">Fecha</p>
                <p className="text-sm">{fechaAcuseVenta(v)}</p>
              </div>
              {sello && (
                <div className="pt-1 sm:pt-2">
                  <span
                    className={cn(
                      "inline-block -rotate-3 rounded-md border-2 px-2.5 py-1 text-[11px] font-extrabold tracking-[0.14em] uppercase",
                      TONO_SELLO[sello.tono],
                    )}
                  >
                    {sello.texto}
                  </span>
                </div>
              )}
            </div>
          </header>

          {/* ── Party ── */}
          <section className="rounded-lg bg-[#f3f5f8] p-4 sm:p-5">
            <p className="text-xs text-[#5b6472]">Colaborador comprador</p>
            <p className="text-lg font-bold break-words text-[#12264a]">{v.comprador}</p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              {campos.map(([etiqueta, valor]) => (
                <div key={etiqueta} className="min-w-0">
                  <dt className="text-[11px] text-[#5b6472]">{etiqueta}</dt>
                  <dd className={cn("text-sm break-words", etiqueta === "Total" && "font-bold text-[#12264a]")}>{valor}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* ── Equipment sold ── */}
          <section className="space-y-3">
            <Seccion titulo={articulo ? "Artículo vendido" : "Equipo vendido"} />
            <div className="overflow-hidden rounded-md border border-[#d5dae1]">
              <table className="w-full table-fixed border-collapse text-left text-[13px]">
                <thead className="bg-[#12264a] text-white">
                  <tr>
                    <th scope="col" className="hidden w-10 px-2.5 py-2 font-semibold sm:table-cell">#</th>
                    <th scope="col" className="hidden w-[66px] px-2 py-2 font-semibold sm:table-cell">
                      <span className="sr-only">Foto</span>
                    </th>
                    <th scope="col" className="px-2.5 py-2 font-semibold">{articulo ? "Artículo" : "Equipo"}</th>
                    <th scope="col" className="hidden w-[28%] px-2.5 py-2 font-semibold sm:table-cell">Identificación</th>
                    <th scope="col" className="w-[34%] px-2.5 py-2 text-right font-semibold sm:w-[20%]">Precio</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-[#d5dae1] align-top print:break-inside-avoid">
                    <td className="hidden px-2.5 py-2 text-[#5b6472] sm:table-cell">1</td>
                    <td className="hidden px-2 py-2 sm:table-cell">
                      {v.fotoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase URL, not worth the image optimizer
                        <img src={v.fotoUrl} alt={`Foto de ${v.modelo || v.nombre}`} className={cn("h-[38px] w-[50px]", articulo ? "rounded object-cover" : "object-contain")} />
                      ) : (
                        <span
                          aria-hidden
                          className="flex h-[38px] w-[50px] items-center justify-center rounded border border-[#d5dae1] bg-[#f3f5f8] text-sm font-bold text-[#5b6472]"
                        >
                          {inicial}
                        </span>
                      )}
                    </td>
                    <td className="min-w-0 px-2.5 py-2">
                      <p className="font-semibold break-words">{v.nombre || "—"}</p>
                      {v.modelo && <p className="text-xs break-words text-[#5b6472]">{v.modelo}</p>}
                      {articulo && v.categoria && <p className="text-xs break-words text-[#5b6472]">{v.categoria}</p>}
                      {v.etiqueta && <p className="text-xs font-bold text-[#036E6C]">{v.etiqueta}</p>}
                      <p className="text-[11px] text-[#5b6472]">Condición: {CONDICIONES[v.condicion]?.label ?? v.condicion}</p>
                      {/* On phones the identification folds into the equipment cell. */}
                      <p className="text-xs break-words text-[#5b6472] sm:hidden">{v.identificacion || sinIdentificacion}</p>
                    </td>
                    <td className="hidden px-2.5 py-2 break-words sm:table-cell">
                      {v.identificacion || <span className="text-[#5b6472]">{sinIdentificacion}</span>}
                    </td>
                    <td className="px-2.5 py-2 text-right font-bold text-[#12264a]">{formatoRD(v.precio)}</td>
                  </tr>
                  <tr className="border-t border-[#d5dae1] bg-[#e3f4f1] font-bold text-[#12264a] print:break-inside-avoid">
                    <td className="hidden sm:table-cell" colSpan={2} />
                    <td className="px-2.5 py-2">Cuota por nómina</td>
                    {/* Phones only show Equipo and Precio, so the amount can't span the hidden Identificación column there. */}
                    <td className="px-2.5 py-2 text-right sm:hidden">{cuota}</td>
                    <td className="hidden px-2.5 py-2 text-right sm:table-cell" colSpan={2}>
                      {cuota}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* ── Conditions ── */}
          <section className="space-y-3">
            <Seccion titulo="Condiciones de la venta" />
            <ol className="space-y-2 text-[13px] leading-relaxed">
              {puntos.map((punto, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="w-4 shrink-0 font-bold text-[#036E6C]">{i + 1}.</span>
                  <span>{punto}</span>
                </li>
              ))}
            </ol>
          </section>

          {v.nota?.trim() && (
            <p className="text-sm leading-relaxed break-words whitespace-pre-line">
              <span className="font-bold text-[#12264a]">Notas: </span>
              {v.nota.trim()}
            </p>
          )}

          {/* ── Signatures, kept together on paper ── */}
          <section className="grid gap-8 pt-2 sm:grid-cols-3 sm:gap-6 print:grid-cols-3 print:break-inside-avoid">
            {firmas.map((f) => (
              <div key={f.clave} className="flex flex-col">
                <div className="flex min-h-24 items-end justify-center px-1.5 pb-1">
                  {f.clave === "comprador" && v.firmaUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase URL, not worth the image optimizer
                    <img src={v.firmaUrl} alt={`Firma de ${v.comprador}`} className="mx-auto h-24 max-w-full object-contain" />
                  )}
                </div>
                <div className="mx-1.5 border-t border-[#5b6472]" />
                <p className="mt-1.5 min-h-5 truncate text-center text-sm font-bold">{f.nombre}</p>
                <p className="text-center text-xs text-[#5b6472]">{f.rol}</p>
                {f.detalle && <p className="mt-0.5 text-center text-xs font-bold text-[#036E6C]">{f.detalle}</p>}
              </div>
            ))}
          </section>

          <footer className="flex flex-col gap-1 border-t border-[#d5dae1] pt-3 text-[11px] text-[#5b6472] sm:flex-row sm:justify-between">
            <span>{pieAcuseVenta(v.empresa)}</span>
            <span className="shrink-0">{v.numero}</span>
          </footer>
        </div>
      </article>

      {/* ── Actions ── */}
      <div className="flex flex-wrap gap-2 rounded-xl border bg-card p-4 print:hidden">
        <a href={`/api/venta-activos/${v.id}/pdf`} download className={cn(buttonVariants(), BOTON_MARCA)}>
          <Download aria-hidden />
          Descargar PDF
        </a>
        <Button variant="outline" onClick={() => window.print()}>
          <Printer aria-hidden />
          Imprimir
        </Button>
      </div>
    </div>
  );
}
