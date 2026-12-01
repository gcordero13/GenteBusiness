// The words of the "Acuse de venta de equipo a colaborador", kept apart from
// the PDF drawing so the on-screen document and the PDF always say exactly the
// same thing (as src/lib/inventario/actaTexto.ts does for the delivery acuse).

import { fechaCortaActa, fechaLargaActa } from "@/lib/inventario/actaTexto";
import { montosCuotas } from "./reglas";
import type { EstadoVenta, VentaDetalle } from "./tipos";

export const TITULO_ACUSE_VENTA = "Acuse de venta de equipo a colaborador";

/** The stamp of each state; none once the deduction is running (the acuse is simply in force). */
export const SELLOS_VENTA: Record<EstadoVenta, { texto: string; tono: "warn" | "ok" | "grey" } | null> = {
  por_aprobar: { texto: "PENDIENTE DE APROBACIÓN", tono: "warn" },
  aprobada: { texto: "APROBADA", tono: "ok" },
  rechazada: { texto: "RECHAZADA", tono: "grey" },
  entregada: { texto: "ENTREGADA", tono: "ok" },
  en_descuento: null,
};

/** The acuse's date: delivery, else approval, else when the sale was created. */
export function fechaAcuseVenta(v: Pick<VentaDetalle, "entregadaAt" | "aprobadaAt" | "creadaAt">): string {
  return fechaLargaActa(v.entregadaAt ?? v.aprobadaAt ?? v.creadaAt);
}

export function textoCuotas(cuotas: number): string {
  return `${cuotas} ${cuotas === 1 ? "cuota" : "cuotas"}`;
}

/** "Descuento por nómina · 6 cuotas". */
export function formaDePago(cuotas: number): string {
  return `Descuento por nómina · ${textoCuotas(cuotas)}`;
}

/** "6 × RD$ 1,000", or "5 × RD$ 1,017 + 1 × RD$ 1,015" when the last one absorbs the rounding. */
export function textoCuotaNomina(precio: number, cuotas: number, formato: (n: number) => string): string {
  const montos = montosCuotas(precio, cuotas);
  const primera = montos[0];
  const ultima = montos[montos.length - 1];
  if (montos.length === 1 || ultima === primera) return `${montos.length} × ${formato(primera)}`;
  return `${montos.length - 1} × ${formato(primera)} + 1 × ${formato(ultima)}`;
}

export interface FirmaVenta {
  clave: "rrhh" | "tecnico" | "comprador";
  rol: string;
  /** Empty = a blank line to be filled by hand. */
  nombre: string;
  /** "Firmado el 01/12/2026" under the buyer once delivered. */
  detalle: string | null;
}

/** The three signature blocks, left to right. */
export function firmasVenta(v: Pick<VentaDetalle, "rrhhNombre" | "tecnicoNombre" | "comprador" | "entregadaAt">): FirmaVenta[] {
  return [
    { clave: "rrhh", rol: "Autorizado por · Recursos Humanos", nombre: v.rrhhNombre?.trim() ?? "", detalle: null },
    { clave: "tecnico", rol: "Entregado por · Tecnología", nombre: v.tecnicoNombre?.trim() ?? "", detalle: null },
    {
      clave: "comprador",
      rol: "Colaborador comprador",
      nombre: v.comprador.trim(),
      detalle: v.entregadaAt ? `Firmado el ${fechaCortaActa(v.entregadaAt)}` : null,
    },
  ];
}

export function pieAcuseVenta(empresa: string): string {
  return `${empresa} · Departamento de Tecnología · Documento generado desde Inventario TI`;
}
