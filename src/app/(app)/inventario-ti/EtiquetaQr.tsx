"use client";

import { useMemo, useSyncExternalStore } from "react";
import qrcode from "qrcode-generator";

/** The address the label's QR opens: the asset's panel in the inventory. */
export function urlActivo(origen: string, etiqueta: string) {
  return `${origen}/inventario-ti?activo=${encodeURIComponent(etiqueta)}`;
}

const sinSuscripcion = () => () => {};

/** window.location.origin on the client; empty while rendering on the server. */
export function useOrigen() {
  return useSyncExternalStore(
    sinSuscripcion,
    () => window.location.origin,
    () => "",
  );
}

/** The QR as one SVG path, so it stays sharp when printed at any size. */
export function QrSvg({ texto, className }: { texto: string; className?: string }) {
  const { n, d } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(texto);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { n, d };
  }, [texto]);
  return (
    <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} className={className} role="img" aria-label="Código QR" shapeRendering="crispEdges">
      <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#fff" />
      <path d={d} fill="#111" />
    </svg>
  );
}
