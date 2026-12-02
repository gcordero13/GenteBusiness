// Brand palettes of the ID badges, sampled from the approved mockups
// (Carnetización, user 2026-12-01): one per company family, with the colors
// each of the 4 layout options uses.

export type OpcionCarnet = 1 | 2 | 3 | 4;
export const OPCIONES_CARNET: OpcionCarnet[] = [1, 2, 3, 4];

export type MarcaCarnet = "sbc" | "jsc" | "kexford";

/** How the position line is decorated (the mockups differ per brand and option). */
export type DecoracionPuesto = "guion-inicio" | "guiones" | "pastilla" | "guion-fin";

export interface ColoresOpcion {
  /** Header gradient, from the top-left corner to the bottom-right of the band. */
  cabecera: [string, string];
  /** Band under the header edge (stripe under the curve / arc, or the Opción 4 wave); null = none. */
  franja: string | null;
  /** Short colored tab on the bottom edge (Opciones 1 and 3) or the bottom arc (Opción 2). */
  borde: string;
  decoracion: DecoracionPuesto;
  /** The dashes or the pill around the position. */
  acento: string;
}

export interface PaletaCarnet {
  marca: MarcaCarnet;
  /** Position text color. */
  puesto: string;
  opciones: Record<OpcionCarnet, ColoresOpcion>;
}

// Shared by every brand (mockups): grey first names, near-black surnames.
export const TINTA = {
  nombre: "#727074",
  apellidos: "#3f3d41",
  departamento: "#7c7a7e",
  colaborador: "#8e8c90",
  divisor: "#e4e6e9",
  fondo: "#ffffff",
} as const;

const TEAL: [string, string] = ["#14c1c2", "#0b9495"];
const GRIS: [string, string] = ["#89878b", "#615f63"];

export const PALETAS: Record<MarcaCarnet, PaletaCarnet> = {
  sbc: {
    marca: "sbc",
    puesto: "#077273",
    opciones: {
      1: { cabecera: TEAL, franja: null, borde: "#0dadae", decoracion: "guion-inicio", acento: "#0dadae" },
      2: { cabecera: TEAL, franja: null, borde: "#24b5b6", decoracion: "guiones", acento: "#0dadae" },
      3: { cabecera: GRIS, franja: "#0b9e9f", borde: "#0dadae", decoracion: "pastilla", acento: "#0a8b8c" },
      4: { cabecera: TEAL, franja: "#caeded", borde: "#0dadae", decoracion: "guion-fin", acento: "#0dadae" },
    },
  },
  jsc: {
    marca: "jsc",
    puesto: "#0b5a93",
    opciones: {
      1: { cabecera: ["#2989d5", "#0d63a1"], franja: "#ee6b00", borde: "#0f70b7", decoracion: "guiones", acento: "#ff7300" },
      2: { cabecera: ["#2989d5", "#0d63a1"], franja: "#ff7300", borde: "#ff8019", decoracion: "guiones", acento: "#ff7300" },
      // Opción 3 is the orange variant for this brand (mockup), with a blue stripe.
      3: { cabecera: ["#ff8928", "#ed6400"], franja: "#0d65a5", borde: "#0f70b7", decoracion: "guiones", acento: "#ff7300" },
      4: { cabecera: ["#2989d5", "#0d63a1"], franja: "#ff7300", borde: "#0f70b7", decoracion: "guiones", acento: "#ff7300" },
    },
  },
  kexford: {
    marca: "kexford",
    puesto: "#0a8b8c",
    opciones: {
      1: { cabecera: ["#14c1c2", "#0b9899"], franja: "#d5880d", borde: "#0dadae", decoracion: "guiones", acento: "#e8950f" },
      2: { cabecera: ["#14c1c2", "#0b9899"], franja: "#e8950f", borde: "#ea9f26", decoracion: "guiones", acento: "#e8950f" },
      3: { cabecera: GRIS, franja: "#0b9c9d", borde: "#0dadae", decoracion: "guiones", acento: "#e8950f" },
      4: { cabecera: ["#14c1c2", "#0b9899"], franja: "#e8950f", borde: "#0dadae", decoracion: "guiones", acento: "#e8950f" },
    },
  },
};

export const NOMBRES_OPCION: Record<OpcionCarnet, string> = {
  1: "Opción 1 · Curva",
  2: "Opción 2 · Centrado",
  3: "Opción 3 · Curva oscura",
  4: "Opción 4 · Onda",
};

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * The brand family of a company, from its name: "Kexford" → Kexford;
 * "José Sánchez Comercial" (or anything "comercial") → JSC; everyone else
 * (Sánchez Business & Corp and any new company) → SBC, the group's brand.
 */
export function marcaDeEmpresa(nombreEmpresa: string | null | undefined): MarcaCarnet {
  const n = normalizar(nombreEmpresa ?? "");
  if (n.includes("kexford")) return "kexford";
  if (n.includes("comercial") || n.includes("jose sanchez")) return "jsc";
  return "sbc";
}

export function paletaDeEmpresa(nombreEmpresa: string | null | undefined): PaletaCarnet {
  return PALETAS[marcaDeEmpresa(nombreEmpresa)];
}

export function esOpcion(valor: unknown): valor is OpcionCarnet {
  return valor === 1 || valor === 2 || valor === 3 || valor === 4;
}
