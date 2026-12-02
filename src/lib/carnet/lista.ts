import type { DatosCarnet, EstadoCarnet, MotivoCarnet } from "./datos";

// Filtering and counters of the Carnetización people list (pure, testable).

export interface PersonaLista {
  datos: DatosCarnet;
  estado: EstadoCarnet;
  contacto: { empresaId: string | null; departamentoId: string | null; empresa: string | null; nombres: string; apellidos: string };
}

export interface FiltrosCarnet {
  q: string;
  empresaId: string;
  departamentoId: string;
  estado: "" | EstadoCarnet;
}

export const FILTROS_INICIALES: FiltrosCarnet = { q: "", empresaId: "", departamentoId: "", estado: "" };

export function sinAcentos(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** People matching every filter; the search looks at the printed text and the Agenda's (accent-insensitive). */
export function filtrarPersonas<T extends PersonaLista>(personas: T[], f: FiltrosCarnet): T[] {
  const palabras = sinAcentos(f.q.trim()).split(/\s+/).filter(Boolean);
  return personas.filter((p) => {
    if (f.empresaId && p.contacto.empresaId !== f.empresaId) return false;
    if (f.departamentoId && p.contacto.departamentoId !== f.departamentoId) return false;
    if (f.estado && p.estado !== f.estado) return false;
    if (palabras.length === 0) return true;
    const texto = sinAcentos(
      [p.datos.nombre, p.datos.apellidos, p.datos.puesto, p.datos.departamento, p.contacto.nombres, p.contacto.apellidos, p.contacto.empresa ?? ""].join(" "),
    );
    return palabras.every((w) => texto.includes(w));
  });
}

export interface KpisCarnet {
  activos: number;
  sinCarnet: number;
  desactualizados: number;
  emitidosEsteMes: number;
}

export function kpisCarnet(personas: PersonaLista[], emitidosEsteMes: number): KpisCarnet {
  return {
    activos: personas.length,
    sinCarnet: personas.filter((p) => p.estado === "sin_carnet").length,
    desactualizados: personas.filter((p) => p.estado === "desactualizado").length,
    emitidosEsteMes,
  };
}

/**
 * The reason preselected for a print batch, only when it's obvious: all new →
 * Nuevo ingreso; all outdated → Cambio de datos. Otherwise "" (a reprint of a
 * current badge may be a loss or damage: the person printing must say).
 */
export function motivoSugerido(estados: EstadoCarnet[]): MotivoCarnet | "" {
  if (estados.length > 0 && estados.every((e) => e === "sin_carnet")) return "nuevo";
  if (estados.length > 0 && estados.every((e) => e === "desactualizado")) return "cambio_datos";
  return "";
}
