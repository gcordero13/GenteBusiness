// The words of the delivery/return acts ("acuses"), kept apart from the PDF
// drawing so the legal text can be reviewed and tested on its own and the
// on-screen document and the PDF always say exactly the same thing.

import type { ActaDocumento, TipoActa } from "./tipos";

const ZONA = "America/Santo_Domingo";

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

export interface EtiquetaFirma {
  rol: string;
  detalle: string;
}

export function tituloActa(tipo: TipoActa): string {
  return tipo === "entrega" ? "Acuse de entrega de equipos" : "Acuse de devolución de equipos";
}

/** What the person accepts when receiving equipment. Wording approved by the user; change only on request. */
export function condicionesEntrega(empresa: string): string[] {
  return [
    `Los equipos descritos son propiedad de ${empresa} y se entregan para uso exclusivo en funciones laborales.`,
    "Me comprometo a cuidarlos, a no prestarlos, venderlos ni modificarlos sin autorización del Departamento de Tecnología, y a proteger la información confidencial que contengan.",
    "Reportaré cualquier falla, daño, robo o pérdida al Departamento de Tecnología en un plazo máximo de 24 horas. En caso de robo, presentaré la denuncia correspondiente ante las autoridades.",
    "Devolveré los equipos en buen estado, salvo el desgaste normal por uso, al finalizar mi relación laboral o cuando me sean requeridos.",
    "Entiendo que el daño por mal uso o negligencia, la pérdida o el robo de los equipos puede generar un cobro equivalente a su valor en libros o al monto estimado por el Departamento de Tecnología, que Recursos Humanos aplicará conforme a la legislación laboral vigente.",
  ];
}

/** What IT records when equipment comes back. */
export function observacionesDevolucion(empresa: string): string[] {
  return [
    "El Departamento de Tecnología recibió los equipos detallados y verificó su estado físico y funcional.",
    `Los equipos quedan registrados nuevamente en el inventario de ${empresa} y se desvinculan del colaborador.`,
    "Cualquier daño o faltante identificado se documenta por separado mediante un reporte de incidente.",
  ];
}

export function declaracion(acta: ActaDocumento): string {
  const nombre = acta.persona.nombre;
  return acta.tipo === "entrega"
    ? `Yo, ${nombre}, declaro haber recibido los equipos descritos y acepto las condiciones anteriores.`
    : `Yo, ${nombre}, hago entrega de los equipos descritos al Departamento de Tecnología.`;
}

/** Left and right signature blocks, in that order. */
export function etiquetasFirmas(tipo: TipoActa): [EtiquetaFirma, EtiquetaFirma] {
  return tipo === "entrega"
    ? [
        { rol: "Entregado por", detalle: "Departamento de Tecnología" },
        { rol: "Recibido por", detalle: "Colaborador" },
      ]
    : [
        { rol: "Devuelto por", detalle: "Colaborador" },
        { rol: "Recibido por", detalle: "Departamento de Tecnología" },
      ];
}

/**
 * Calendar day of an ISO value as seen in the Dominican Republic. A bare
 * "YYYY-MM-DD" is taken as that very day: parsing it as a Date would mean UTC
 * midnight, which is the previous evening in Santo Domingo.
 */
function diaLocal(iso: string): { y: number; m: number; d: number } | null {
  const soloFecha = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (soloFecha) return { y: Number(soloFecha[1]), m: Number(soloFecha[2]), d: Number(soloFecha[3]) };
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return null;
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONA,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(fecha);
  const valor = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value);
  return { y: valor("year"), m: valor("month"), d: valor("day") };
}

/** "1 de diciembre de 2026". Built by hand so it doesn't depend on the runtime's ICU data. */
export function fechaLargaActa(iso: string): string {
  const dia = diaLocal(iso);
  if (!dia) return iso;
  return `${dia.d} de ${MESES[dia.m - 1]} de ${dia.y}`;
}

/** "01/12/2026". */
export function fechaCortaActa(iso: string): string {
  const dia = diaLocal(iso);
  if (!dia) return iso;
  return `${String(dia.d).padStart(2, "0")}/${String(dia.m).padStart(2, "0")}/${dia.y}`;
}

export function pieActa(acta: ActaDocumento): string {
  return `${acta.empresa} · Departamento de Tecnología · Documento generado desde Inventario TI`;
}
