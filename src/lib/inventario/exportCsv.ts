// Rows of the inventory CSV export (Exportar CSV, Fase 1). Pure so the route
// stays a thin wrapper and the column order can be tested; `hoy` is injectable
// because the book value depends on the date.
import { ESTADOS } from "./estados";
import type { Activo, Contacto } from "./tipos";
import { valorEnLibros } from "./valor";

export const ENCABEZADOS_EXPORTACION = [
  "Etiqueta",
  "Nombre",
  "Modelo",
  "Fabricante",
  "Categoría",
  "Estado",
  "Asignado a",
  "Puesto",
  "Correo",
  "Departamento",
  "Empresa",
  "Ubicación",
  "Serie",
  "MAC",
  "IMEI",
  "IMEI 2",
  "Fecha de compra",
  "Costo",
  "Valor en libros",
  "Garantía (meses)",
  "Orden de compra",
  "Proveedor",
  "Acuse",
  "Asignado desde",
  "Préstamo hasta",
  "Notas",
];

// The assignment timestamp is stored in UTC; an afternoon delivery here
// (UTC-4) would otherwise show up as the next day in the file.
const FECHA_LOCAL = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santo_Domingo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function fechaLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : FECHA_LOCAL.format(d);
}

/**
 * Free text typed by people (notes, names) can start with a formula sign;
 * Excel would run it when the file is opened, so it's prefixed with a quote
 * to stay plain text.
 */
function texto(v: string | null | undefined): string {
  const t = v ?? "";
  return /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
}

const numero = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

const ACUSE: Record<string, string> = { firmado: "Firmado", pendiente: "Pendiente" };

/** Header row plus one row per asset, in the order received. */
export function filasExportacion(activos: Activo[], contactos: Contacto[], hoy: Date = new Date()): string[][] {
  const contactoDe = new Map(contactos.map((c) => [c.id, c]));
  const filas = activos.map((a) => {
    const persona = a.contactoId ? contactoDe.get(a.contactoId) : undefined;
    const valor = valorEnLibros({ costo: a.costo, fechaCompra: a.fechaCompra, vidaUtilMeses: a.vidaUtilMeses }, hoy);
    return [
      texto(a.etiqueta),
      texto(a.nombre),
      texto(a.modelo),
      texto(a.fabricante),
      texto(a.categoria),
      ESTADOS[a.estado]?.label ?? a.estado,
      // A seat ("Puesto · Ext. 128") holds the asset when no person does.
      texto(persona?.nombre ?? a.persona ?? a.puesto),
      texto(persona?.puesto),
      texto(persona?.email),
      texto(persona?.departamento),
      texto(a.empresa),
      texto(a.ubicacion),
      texto(a.serie),
      texto(a.mac),
      texto(a.imei),
      texto(a.imei2),
      a.fechaCompra ? a.fechaCompra.slice(0, 10) : "",
      numero(a.costo),
      numero(valor?.valor),
      numero(a.garantiaMeses),
      texto(a.ordenCompra),
      texto(a.proveedor),
      a.acuse ? ACUSE[a.acuse] : "—",
      fechaLocal(a.asignadoAt),
      a.prestamoHasta ? a.prestamoHasta.slice(0, 10) : "",
      texto(a.notas),
    ];
  });
  return [[...ENCABEZADOS_EXPORTACION], ...filas];
}
