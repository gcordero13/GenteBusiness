"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QrSvg, urlActivo, useOrigen } from "../EtiquetaQr";

// Printable asset labels, one per selected asset, sized for the Brother
// 62 × 29 mm labels (DK-1209 / DK-1201) TI sticks on the equipment. The QR
// opens the asset's panel in the inventory.

export interface EquipoEtiqueta {
  id: string;
  etiqueta: string;
  nombre: string;
  serie: string | null;
}

// The app shell is a full-height, overflow-hidden flex box: printed as is it
// would clip the labels to one page next to the sidebar. So for print the
// sheet is a second copy portaled straight under <body>, everything else
// under <body> is hidden and the page is let grow, so long selections flow
// onto as many pages as they need.
const CSS_IMPRESION = `
@page { margin: 4mm; }
@media print {
  html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
  body > :not(.etiquetas-impresion) { display: none !important; }
  .etiqueta-ti { break-inside: avoid; page-break-inside: avoid; }
}
`;

function Etiqueta({ equipo, origen }: { equipo: EquipoEtiqueta; origen: string }) {
  return (
    <div className="etiqueta-ti flex h-[29mm] w-[62mm] items-center gap-[2mm] overflow-hidden rounded-[1.5mm] border border-dashed border-zinc-300 bg-white p-[2mm] text-black print:rounded-none print:border-transparent">
      {/* No QR until the browser knows the site's address: a relative URL wouldn't open from a phone camera. */}
      {origen ? (
        <QrSvg texto={urlActivo(origen, equipo.etiqueta)} className="size-[24mm] shrink-0" />
      ) : (
        <span className="size-[24mm] shrink-0 bg-zinc-100" aria-hidden />
      )}
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-[0.6mm]">
        <p className="truncate font-mono text-[11pt] leading-none font-bold">{equipo.etiqueta}</p>
        <p className="truncate text-[7.5pt] leading-tight">{equipo.nombre}</p>
        {equipo.serie && <p className="truncate font-mono text-[6.5pt] leading-tight text-zinc-700">S/N {equipo.serie}</p>}
        <p className="mt-[0.6mm] truncate text-[5pt] leading-none text-zinc-500">Gente Sánchez · Inventario TI</p>
      </div>
    </div>
  );
}

function Hoja({ equipos, origen }: { equipos: EquipoEtiqueta[]; origen: string }) {
  return (
    <div className="flex flex-wrap gap-[2mm]">
      {equipos.map((e) => (
        <Etiqueta key={e.id} equipo={e} origen={origen} />
      ))}
    </div>
  );
}

export function EtiquetasImprimibles({ equipos }: { equipos: EquipoEtiqueta[] }) {
  const origen = useOrigen();

  return (
    <>
      <style>{CSS_IMPRESION}</style>
      <div className="space-y-5 print:hidden">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link href="/inventario-ti" className="text-sm font-medium text-[#036E6C] hover:underline dark:text-[#5fd6c6]">
              ← Inventario de TI
            </Link>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Etiquetas</h1>
            <p className="text-sm text-muted-foreground">
              {equipos.length === 1 ? "1 etiqueta" : `${equipos.length} etiquetas`} de 62 × 29 mm
            </p>
          </div>
          <Button
            type="button"
            disabled={equipos.length === 0 || !origen}
            onClick={() => window.print()}
            className="bg-[#04B1AF] text-white hover:bg-[#036E6C]"
          >
            <Printer aria-hidden />
            Imprimir
          </Button>
        </div>
        <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
          En la impresora de etiquetas Brother (DK-1209 / DK-1201) elige el papel de 62 × 29 mm, escala al 100 % y desactiva
          encabezados y pies de página. En una impresora normal salen en una hoja para recortar.
        </p>
        {equipos.length === 0 ? (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            No hay equipos seleccionados. Elige los equipos en el inventario para imprimir sus etiquetas.
          </p>
        ) : (
          <div className="rounded-2xl border bg-zinc-50 p-4 dark:bg-zinc-900">
            <Hoja equipos={equipos} origen={origen} />
          </div>
        )}
      </div>
      {/* Only exists in the browser (origen is empty while rendering on the server), so no hydration mismatch. */}
      {origen && createPortal(<div className="etiquetas-impresion hidden bg-white print:block">
        <Hoja equipos={equipos} origen={origen} />
      </div>, document.body)}
    </>
  );
}
