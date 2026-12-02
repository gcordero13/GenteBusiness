// Geometry of the CR80 ID badge (Carnetización): ONE description of each of
// the 4 layout options, as a list of simple drawing elements in millimetres
// (y grows downwards). The on-screen SVG preview and the printed PDF both
// just draw this list, so what Gestión Humana sees is what the printer gets.
// Measurements come from the approved mockups (user, 2026-12-01).

import { ALTURA_MAYUSCULA, PT_EN_MM, ajustarBloque, medidorHelvetica, medirTexto, recortarTexto } from "./ajusteTexto";
import { PALETAS, TINTA, type ColoresOpcion, type MarcaCarnet, type OpcionCarnet } from "./diseno";

/** CR80 (ISO/IEC 7810 ID-1), portrait. */
export const ANCHO = 53.98;
export const ALTO = 85.6;
/** Card printers print edge to edge, but they can shift ~1 mm: text stays at least this far from every edge. */
export const MARGEN_SEGURO = 3;
/** Where a lanyard slot gets punched (13 × 3 mm, 4 mm from the top, centered): Opción 2 keeps it clear. */
export const RANURA = { x: (ANCHO - 13) / 2, y: 4, w: 13, h: 3 };

const MX = 5; // text margin (mockups: ~5 mm)
const DER = ANCHO - MX;
const ANCHO_UTIL = ANCHO - 2 * MX;
const KAPPA = 0.5523; // cubic-bezier quarter-circle constant

export type Seg = ["M", number, number] | ["L", number, number] | ["C", number, number, number, number, number, number] | ["Z"];

export interface Degradado {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  de: string;
  a: string;
}
export type Pintura = string | Degradado;

export type Elemento =
  | { tipo: "forma"; d: Seg[]; pintura: Pintura; opacidad?: number; recorte?: Seg[] }
  | { tipo: "trazo"; d: Seg[]; color: string; grosor: number; redondo: boolean; opacidad?: number; recorte?: Seg[] }
  /** x = start of the text, y = baseline, tam in pt, espaciado = extra mm after each letter. */
  | { tipo: "texto"; texto: string; x: number; y: number; tam: number; negrita: boolean; color: string; espaciado: number }
  /** The person's photo, cropped to fill (cover, centered) inside a rounded rect. */
  | { tipo: "foto"; x: number; y: number; w: number; h: number; radio: number }
  /** The company logo, already at its exact size; "blanco" = recolored white (InfoLogo.admiteBlanco). */
  | { tipo: "logo"; x: number; y: number; w: number; h: number; variante: "blanco" | "color" };

/** What the layout needs to know about the company logo (see logo.ts). */
export interface InfoLogo {
  /** False when the file can't go into the PDF (e.g. WebP): the company name is written instead. */
  usable: boolean;
  /**
   * Can be printed as a white silhouette on the colored header: a PNG with
   * transparency, or an opaque PNG on a plain white background (keyed out).
   */
  admiteBlanco: boolean;
  /** Width / height of the visible part (transparent or white margins trimmed). */
  aspecto: number;
  /** Pixel size of the file and the visible part inside it (what both renderers crop to). */
  ancho: number;
  alto: number;
  recorte: { x: number; y: number; w: number; h: number };
}

export interface TextoCarnet {
  nombre: string;
  apellidos: string;
  puesto: string;
  departamento: string;
}

export interface EntradaEscena {
  texto: TextoCarnet;
  tieneFoto: boolean;
  empresa: string;
  marca: MarcaCarnet;
  opcion: OpcionCarnet;
  logo: InfoLogo | null;
}

export type AvisoEscena = "nombre_largo" | "puesto_largo";

/** How the text ended up fitting, for the print review (things that print fine but deserve a look). */
export interface RevisionEscena {
  /** The first name(s) or the surnames fit only at their minimum size (not cut). */
  nombreAlMinimo: boolean;
  /** Lines the position took (0 = no position). */
  puestoLineas: number;
}

export interface Escena {
  elementos: Elemento[];
  avisos: AvisoEscena[];
  revision: RevisionEscena;
}

// ---------------------------------------------------------------- paths

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** SVG path data of a list of segments. */
export function aD(d: Seg[]): string {
  return d.map((s) => (s[0] === "Z" ? "Z" : `${s[0]}${s.slice(1).map((n) => r3(n as number)).join(" ")}`)).join("");
}

export function rectRedondeado(x: number, y: number, w: number, h: number, r: number): Seg[] {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const k = r * (1 - KAPPA);
  return [
    ["M", x + r, y],
    ["L", x + w - r, y],
    ["C", x + w - k, y, x + w, y + k, x + w, y + r],
    ["L", x + w, y + h - r],
    ["C", x + w, y + h - k, x + w - k, y + h, x + w - r, y + h],
    ["L", x + r, y + h],
    ["C", x + k, y + h, x, y + h - k, x, y + h - r],
    ["L", x, y + r],
    ["C", x, y + k, x + k, y, x + r, y],
    ["Z"],
  ];
}

export function elipse(cx: number, cy: number, rx: number, ry: number): Seg[] {
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return [
    ["M", cx + rx, cy],
    ["C", cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry],
    ["C", cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy],
    ["C", cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry],
    ["C", cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy],
    ["Z"],
  ];
}

/** An open chain M + C… walked backwards (to close a shape along the same curve). */
function invertir(curva: Seg[]): Seg[] {
  const puntos: [number, number][] = [];
  const segs: ["C", number, number, number, number, number, number][] = [];
  for (const s of curva) {
    if (s[0] === "M") puntos.push([s[1], s[2]]);
    else if (s[0] === "C") {
      segs.push(s);
      puntos.push([s[5], s[6]]);
    }
  }
  const salida: Seg[] = [];
  for (let i = segs.length - 1; i >= 0; i--) {
    const [, x1, y1, x2, y2] = segs[i];
    const [px, py] = puntos[i];
    salida.push(["C", x2, y2, x1, y1, px, py]);
  }
  return salida;
}

const rect = (x: number, y: number, w: number, h: number): Seg[] => [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]];
const linea = (x1: number, y1: number, x2: number, y2: number): Seg[] => [["M", x1, y1], ["L", x2, y2]];
const TARJETA = rect(0, 0, ANCHO, ALTO);

// ---------------------------------------------------------------- headers

/** Opciones 1 and 3: band with a rounded bottom-right corner; `bajar` extends it down (the stripe under it). */
function cabeceraCurva(bajar: number): Seg[] {
  const yInicio = 34.6 + bajar; // where the curve leaves the right edge
  const yFondo = 46.9 + bajar;
  const rx = 14.2;
  const ry = yFondo - yInicio;
  return [
    ["M", 0, 0],
    ["L", ANCHO, 0],
    ["L", ANCHO, yInicio],
    ["C", ANCHO, yInicio + ry * KAPPA, ANCHO - rx + rx * KAPPA, yFondo, ANCHO - rx, yFondo],
    ["L", 0, yFondo],
    ["Z"],
  ];
}

/** Opción 2: band whose bottom is a wide convex arc. */
function cabeceraArco(bajarLados: number, bajarCentro: number): Seg[] {
  const yLado = 37 + bajarLados;
  const yCentro = 43.6 + bajarCentro;
  return [
    ["M", 0, 0],
    ["L", ANCHO, 0],
    ["L", ANCHO, yLado],
    ["C", ANCHO, yLado + 3.6, ANCHO * 0.78, yCentro, ANCHO / 2, yCentro],
    ["C", ANCHO * 0.22, yCentro, 0, yLado + 3.6, 0, yLado],
    ["Z"],
  ];
}

// Opción 4: the header's wavy edge and the accent wave under it (left → right).
const ONDA_CABECERA: Seg[] = [
  ["M", 0, 35.2],
  ["C", 11, 33.6, 19, 29.4, 29.5, 29.8],
  ["C", 39, 30.2, 45, 34, ANCHO, 33.2],
];
const ONDA_FRANJA: Seg[] = [
  ["M", 0, 37.6],
  ["C", 4, 41.6, 9, 43.4, 14, 43],
  ["C", 21, 42.4, 26, 39, 33, 38.4],
  ["C", 41, 37.8, 47, 39.5, ANCHO, 38.2],
];

function cabeceraOnda(onda: Seg[]): Seg[] {
  const fin = onda[onda.length - 1] as ["C", number, number, number, number, number, number];
  return [["M", 0, 0], ["L", ANCHO, 0], ["L", ANCHO, fin[6]], ...invertir(onda), ["Z"]];
}

// ---------------------------------------------------------------- watermark motifs

// A large faded geometric motif in the header, evoking each brand's mark
// (the logo files include their wordmark, which would read as noise if blown
// up): SBC's diamond, JSC's ring, Kexford's rising arrows.
function motivo(marca: MarcaCarnet, cx: number, cy: number, s: number, recorte: Seg[]): Elemento[] {
  const blanco = "#ffffff";
  const op = 0.13;
  if (marca === "sbc") {
    const rombo = (r: number): Seg[] => [["M", cx, cy - r], ["L", cx + r, cy], ["L", cx, cy + r], ["L", cx - r, cy], ["Z"]];
    return [
      { tipo: "trazo", d: rombo(20 * s), color: blanco, grosor: 4 * s, redondo: false, opacidad: op, recorte },
      { tipo: "trazo", d: rombo(9 * s), color: blanco, grosor: 4 * s, redondo: false, opacidad: op, recorte },
    ];
  }
  if (marca === "jsc") {
    const r2 = 7.5 * s;
    return [
      { tipo: "trazo", d: elipse(cx, cy, 16.5 * s, 16.5 * s), color: blanco, grosor: 4.4 * s, redondo: false, opacidad: op, recorte },
      // Inner arc open to the left, like the "S" inside the ring.
      {
        tipo: "trazo",
        d: [
          ["M", cx - r2 * 0.2, cy - r2],
          ["C", cx + r2 * 0.75, cy - r2, cx + r2, cy - r2 * 0.45, cx + r2, cy],
          ["C", cx + r2, cy + r2 * 0.55, cx + r2 * 0.55, cy + r2, cx - r2 * 0.2, cy + r2],
        ],
        color: blanco,
        grosor: 4.4 * s,
        redondo: false,
        opacidad: op,
        recorte,
      },
    ];
  }
  const flecha = (x1: number, y1: number, x2: number, y2: number, g: number): Elemento[] => {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const largo = g * 1.9;
    const bx = x2 - Math.cos(ang) * largo;
    const by = y2 - Math.sin(ang) * largo;
    const px = Math.cos(ang + Math.PI / 2) * g * 1.5;
    const py = Math.sin(ang + Math.PI / 2) * g * 1.5;
    return [
      { tipo: "trazo", d: linea(x1, y1, bx, by), color: blanco, grosor: g, redondo: false, opacidad: op, recorte },
      { tipo: "forma", d: [["M", x2, y2], ["L", bx + px, by + py], ["L", bx - px, by - py], ["Z"]], pintura: blanco, opacidad: op, recorte },
    ];
  };
  return [
    ...flecha(cx - 15 * s, cy + 22 * s, cx + 8 * s, cy - 14 * s, 3.4 * s),
    ...flecha(cx - 2 * s, cy + 26 * s, cx + 14 * s, cy + 2 * s, 2.6 * s),
  ];
}

// ---------------------------------------------------------------- pieces

function foto(x: number, y: number, w: number, h: number, tieneFoto: boolean): Elemento[] {
  const borde = 0.75;
  const radio = 2.6;
  const elementos: Elemento[] = [];
  // Soft shadow under the white frame: PDF has no blur, so a few faint
  // growing layers fake it (the SVG draws the very same layers).
  for (let i = 0; i < 6; i++) {
    const e = 0.1 + i * 0.3;
    elementos.push({ tipo: "forma", d: rectRedondeado(x - e, y - e + 0.9 + i * 0.1, w + 2 * e, h + 2 * e, radio + e), pintura: "#000000", opacidad: 0.022 });
  }
  elementos.push({ tipo: "forma", d: rectRedondeado(x, y, w, h, radio), pintura: "#ffffff" });
  const ix = x + borde;
  const iy = y + borde;
  const iw = w - 2 * borde;
  const ih = h - 2 * borde;
  const ir = radio - borde * 0.8;
  if (tieneFoto) {
    elementos.push({ tipo: "foto", x: ix, y: iy, w: iw, h: ih, radio: ir });
  } else {
    const interior = rectRedondeado(ix, iy, iw, ih, ir);
    elementos.push(
      { tipo: "forma", d: interior, pintura: "#dfe3e8" },
      { tipo: "forma", d: elipse(ix + iw / 2, iy + ih * 0.4, iw * 0.19, iw * 0.21), pintura: "#b9c0ca" },
      { tipo: "forma", d: elipse(ix + iw / 2, iy + ih * 1.04, iw * 0.4, ih * 0.34), pintura: "#b9c0ca", recorte: interior },
    );
  }
  return elementos;
}

type Alineacion = "izq" | "centro" | "der";

function xInicio(alinear: Alineacion, ancla: number, ancho: number): number {
  return alinear === "izq" ? ancla : alinear === "centro" ? ancla - ancho / 2 : ancla - ancho;
}

function texto(t: string, ancla: number, y: number, tam: number, negrita: boolean, color: string, alinear: Alineacion, espaciado = 0): Elemento {
  const w = medirTexto(t, tam, negrita, espaciado);
  return { tipo: "texto", texto: t, x: xInicio(alinear, ancla, w), y, tam, negrita, color, espaciado };
}

/**
 * The company logo inside a box. On the header it's printed white when the
 * file allows it; otherwise it sits on a small white plate; a logo that can't be
 * printed (WebP…) is replaced by the company name, so the card never breaks.
 */
function logoEnCaja(
  caja: { x: number; y: number; w: number; h: number },
  alinear: Alineacion,
  info: InfoLogo | null,
  sobreColor: boolean,
  empresa: string,
  colorTexto: string,
): Elemento[] {
  if (!info?.usable || !(info.aspecto > 0)) {
    // Company name as a wordmark, in up to two lines.
    const nombre = empresa.toLocaleUpperCase("es");
    const medir = medidorHelvetica(true, 0.25);
    const bloque = ajustarBloque(nombre, medir, caja.w, { max: 7.5, min: 5, maxLineas: 2, min2: 4.5 });
    const alto = bloque.tam * PT_EN_MM;
    const ancla = alinear === "izq" ? caja.x : alinear === "centro" ? caja.x + caja.w / 2 : caja.x + caja.w;
    const total = bloque.lineas.length * alto * 1.15;
    const y0 = caja.y + (caja.h - total) / 2 + alto * ALTURA_MAYUSCULA + 0.2;
    return bloque.lineas.map((l, i) => texto(l, ancla, y0 + i * alto * 1.15, bloque.tam, true, sobreColor ? "#ffffff" : colorTexto, alinear, 0.25));
  }
  const placa = sobreColor && !info.admiteBlanco;
  const pad = placa ? 1 : 0;
  const maxW = caja.w - 2 * pad;
  const maxH = caja.h - 2 * pad;
  let h = maxH;
  let w = h * info.aspecto;
  if (w > maxW) {
    w = maxW;
    h = w / info.aspecto;
  }
  const xTotal = xInicio(alinear, alinear === "izq" ? caja.x : alinear === "centro" ? caja.x + caja.w / 2 : caja.x + caja.w, w + 2 * pad);
  const yTotal = caja.y + (caja.h - (h + 2 * pad)) / 2;
  const elementos: Elemento[] = [];
  if (placa) elementos.push({ tipo: "forma", d: rectRedondeado(xTotal, yTotal, w + 2 * pad, h + 2 * pad, 1.2), pintura: "#ffffff" });
  elementos.push({ tipo: "logo", x: xTotal + pad, y: yTotal + pad, w, h, variante: sobreColor && !placa ? "blanco" : "color" });
  return elementos;
}

interface Bloque {
  elementos: Elemento[];
  avisos: AvisoEscena[];
  revision: RevisionEscena;
  /** Baseline of the last line written (the department, or the position). */
  ultimaLinea: number;
}

/** Names, position (with its decoration) and department, aligned as the option asks. */
function bloqueTexto(
  t: TextoCarnet,
  alinear: Alineacion,
  y: { nombre: number; apellidos: number; puesto: number },
  colores: ColoresOpcion,
  colorPuesto: string,
): Bloque {
  const elementos: Elemento[] = [];
  const avisos: AvisoEscena[] = [];
  const ancla = alinear === "izq" ? MX : alinear === "centro" ? ANCHO / 2 : DER;

  // Long names: first name(s) on one line, surnames on the next, each shrunk
  // to fit (down to a legible minimum), and only then cut with "...".
  const nombre = ajustarBloque(t.nombre, medidorHelvetica(false), ANCHO_UTIL, { max: 10, min: 7 });
  const apellidos = ajustarBloque(t.apellidos, medidorHelvetica(true), ANCHO_UTIL, { max: 15, min: 9 });
  if (nombre.desborda || apellidos.desborda) avisos.push("nombre_largo");
  const alMinimo = (b: { lineas: string[]; tam: number; desborda: boolean }, min: number) => !b.desborda && b.lineas.length > 0 && b.tam <= min;
  const revision: RevisionEscena = { nombreAlMinimo: alMinimo(nombre, 7) || alMinimo(apellidos, 9), puestoLineas: 0 };
  if (nombre.lineas[0]) elementos.push(texto(nombre.lineas[0], ancla, y.nombre, nombre.tam, false, TINTA.nombre, alinear));
  if (apellidos.lineas[0]) elementos.push(texto(apellidos.lineas[0], ancla, y.apellidos, apellidos.tam, true, TINTA.apellidos, alinear));

  let ultima = y.apellidos;
  let xDepto = ancla;
  if (t.puesto) {
    const dec = colores.decoracion;
    const guion = dec === "guiones" ? 3.6 : 3;
    const hueco = dec === "guiones" ? 1.6 : 1.5;
    const padPastilla = 2.6;
    const reserva = dec === "guiones" ? 2 * (guion + hueco) : dec === "pastilla" ? 2 * padPastilla : guion + hueco;
    const medir = medidorHelvetica(true);
    const puesto = ajustarBloque(t.puesto, medir, ANCHO_UTIL - reserva, { max: 7.5, min: 6.25, maxLineas: 2, min2: 5.75 });
    if (puesto.desborda) avisos.push("puesto_largo");
    revision.puestoLineas = puesto.lineas.length;
    const alto = puesto.tam * PT_EN_MM;
    const interlinea = alto * 1.22;
    const mayus = alto * ALTURA_MAYUSCULA;
    const anchoTexto = Math.max(...puesto.lineas.map((l) => medir(l, puesto.tam)));
    const lineas = puesto.lineas.length;
    const yUltima = y.puesto + (lineas - 1) * interlinea;
    const yCentro = (y.puesto - mayus / 2 + yUltima - mayus / 2) / 2;

    // Where the text block (all lines share its alignment) starts.
    let anclaTexto = ancla;
    if (alinear === "izq") anclaTexto = MX + (dec === "guion-inicio" || dec === "guiones" ? guion + hueco : dec === "pastilla" ? padPastilla : 0);
    if (alinear === "der") anclaTexto = DER - (dec === "guion-fin" || dec === "guiones" ? guion + hueco : dec === "pastilla" ? padPastilla : 0);
    const x0 = xInicio(alinear, anclaTexto, anchoTexto);

    if (dec === "pastilla") {
      const padV = 1.25;
      const alto2 = yUltima - y.puesto + mayus + 2 * padV;
      elementos.push({
        tipo: "forma",
        d: rectRedondeado(x0 - padPastilla, y.puesto - mayus - padV, anchoTexto + 2 * padPastilla, alto2, Math.min(alto2 / 2, 2.2)),
        pintura: colores.acento,
      });
    } else {
      const grosor = dec === "guiones" ? 0.42 : 0.7;
      const raya = (xa: number) => elementos.push({ tipo: "trazo", d: linea(xa + grosor / 2, yCentro, xa + guion - grosor / 2, yCentro), color: colores.acento, grosor, redondo: true });
      if (dec === "guiones" || dec === "guion-inicio") raya(x0 - hueco - guion);
      if (dec === "guiones" || dec === "guion-fin") raya(x0 + anchoTexto + hueco);
    }
    puesto.lineas.forEach((l, i) => {
      elementos.push(texto(l, alinear === "izq" ? x0 : alinear === "centro" ? ANCHO / 2 : x0 + anchoTexto, y.puesto + i * interlinea, puesto.tam, true, dec === "pastilla" ? "#ffffff" : colorPuesto, alinear));
    });
    ultima = yUltima + (dec === "pastilla" ? 1.25 : 0);
    xDepto = alinear === "izq" ? (dec === "pastilla" ? MX : x0) : alinear === "der" ? (dec === "pastilla" ? DER : x0 + anchoTexto) : ANCHO / 2;
  }

  if (t.departamento) {
    // The department: one quiet line under the position, same alignment.
    const medir = medidorHelvetica(false);
    const disponible = alinear === "izq" ? DER - xDepto : alinear === "der" ? xDepto - MX : ANCHO_UTIL;
    const dep = ajustarBloque(t.departamento, medir, disponible, { max: 6.5, min: 5.5 });
    const yDep = ultima + (t.puesto ? 3.3 : 5.2);
    elementos.push(texto(recortarTexto(dep.lineas[0] ?? "", medir, dep.tam, disponible), xDepto, yDep, dep.tam, false, TINTA.departamento, alinear));
    ultima = yDep;
  }
  return { elementos, avisos, revision, ultimaLinea: ultima };
}

const COLABORADOR = "COLABORADOR";
const TAM_COLABORADOR = 6.5; // user review: must be readable (≥ 6.5 pt)
const ESPACIADO_COLABORADOR = 0.42;

// ---------------------------------------------------------------- options

export function construirEscena(entrada: EntradaEscena): Escena {
  const paleta = PALETAS[entrada.marca];
  const colores = paleta.opciones[entrada.opcion];
  const elementos: Elemento[] = [{ tipo: "forma", d: TARJETA, pintura: TINTA.fondo }];
  const { logo, empresa, texto: t } = entrada;
  const avisos: AvisoEscena[] = [];
  let revision: RevisionEscena = { nombreAlMinimo: false, puestoLineas: 0 };

  if (entrada.opcion === 1 || entrada.opcion === 3) {
    const cabecera = cabeceraCurva(0);
    if (colores.franja) elementos.push({ tipo: "forma", d: cabeceraCurva(1.9), pintura: colores.franja });
    elementos.push({ tipo: "forma", d: cabecera, pintura: { x1: 0, y1: 0, x2: ANCHO, y2: 46.9, de: colores.cabecera[0], a: colores.cabecera[1] } });
    elementos.push(...motivo(entrada.marca, 47.5, 31, 1, cabecera));
    elementos.push(...logoEnCaja({ x: MX, y: 7.4, w: 26, h: 8.2 }, "izq", logo, true, empresa, paleta.puesto));
    elementos.push(...foto(4.2, 16.6, 25.5, 30.4, entrada.tieneFoto));
    const b = bloqueTexto(t, "izq", { nombre: 53.2, apellidos: 58.6, puesto: 65.2 }, colores, paleta.puesto);
    elementos.push(...b.elementos);
    avisos.push(...b.avisos);
    revision = b.revision;
    elementos.push({ tipo: "trazo", d: linea(MX, 74.2, DER, 74.2), color: TINTA.divisor, grosor: 0.18, redondo: false });
    elementos.push(texto(COLABORADOR, MX, 80.7, TAM_COLABORADOR, true, TINTA.colaborador, "izq", ESPACIADO_COLABORADOR));
    elementos.push(...logoEnCaja({ x: DER - 16, y: 76.3, w: 16, h: 5.2 }, "der", logo, false, empresa, paleta.puesto).filter(soloImagen));
    elementos.push({ tipo: "forma", d: pestanaInferior(), pintura: colores.borde });
  } else if (entrada.opcion === 2) {
    const cabecera = cabeceraArco(0, 0);
    if (colores.franja) elementos.push({ tipo: "forma", d: cabeceraArco(2.2, 1.4), pintura: colores.franja });
    elementos.push({ tipo: "forma", d: cabecera, pintura: { x1: 0, y1: 0, x2: ANCHO, y2: 43.6, de: colores.cabecera[0], a: colores.cabecera[1] } });
    elementos.push(...motivo(entrada.marca, ANCHO / 2, 27, 1, cabecera));
    // The mark sits under the lanyard slot (RANURA ends at 7 mm), never on it.
    elementos.push(...logoEnCaja({ x: (ANCHO - 30) / 2, y: 8.7, w: 30, h: 5.9 }, "centro", logo, true, empresa, paleta.puesto));
    elementos.push(...foto((ANCHO - 25.6) / 2, 16.2, 25.6, 29.6, entrada.tieneFoto));
    const b = bloqueTexto(t, "centro", { nombre: 52.2, apellidos: 57.6, puesto: 63.6 }, colores, paleta.puesto);
    elementos.push(...b.elementos);
    avisos.push(...b.avisos);
    revision = b.revision;
    // Full company logo + COLABORADOR, squeezed if the text above took 2 lines.
    const arriba = Math.max(68.4, b.ultimaLinea + 1.8);
    const alto = Math.max(3.2, Math.min(7.2, 76.1 - arriba));
    elementos.push(...logoEnCaja({ x: (ANCHO - 30) / 2, y: arriba, w: 30, h: alto }, "centro", logo, false, empresa, paleta.puesto));
    elementos.push(texto(COLABORADOR, ANCHO / 2, Math.min(79.3, arriba + alto + 2.9), TAM_COLABORADOR, true, TINTA.colaborador, "centro", ESPACIADO_COLABORADOR));
    elementos.push({
      tipo: "trazo",
      d: [["M", -1.5, 86.6], ["C", (-1.5 + 2 * (ANCHO / 2)) / 3, (86.6 + 2 * 76.8) / 3, (ANCHO + 1.5 + ANCHO) / 3, (86.6 + 2 * 76.8) / 3, ANCHO + 1.5, 86.6]],
      color: colores.borde,
      grosor: 1.05,
      redondo: false,
    });
  } else {
    const cabecera = cabeceraOnda(ONDA_CABECERA);
    if (colores.franja) elementos.push({ tipo: "forma", d: cabeceraOnda(ONDA_FRANJA), pintura: colores.franja });
    elementos.push({ tipo: "forma", d: cabecera, pintura: { x1: 0, y1: 0, x2: ANCHO, y2: 36, de: colores.cabecera[0], a: colores.cabecera[1] } });
    elementos.push(...motivo(entrada.marca, 46, 15, 0.75, cabecera));
    elementos.push(...logoEnCaja({ x: MX, y: 7.4, w: 26, h: 8.2 }, "izq", logo, true, empresa, paleta.puesto));
    elementos.push(...foto(24.3, 15, 25.4, 30.6, entrada.tieneFoto));
    const b = bloqueTexto(t, "der", { nombre: 53.4, apellidos: 58.8, puesto: 65.2 }, colores, paleta.puesto);
    elementos.push(...b.elementos);
    avisos.push(...b.avisos);
    revision = b.revision;
    elementos.push({ tipo: "trazo", d: linea(MX, 74.2, DER, 74.2), color: TINTA.divisor, grosor: 0.18, redondo: false });
    elementos.push(...logoEnCaja({ x: MX, y: 76.3, w: 16, h: 5.2 }, "izq", logo, false, empresa, paleta.puesto).filter(soloImagen));
    elementos.push(texto(COLABORADOR, DER, 80.7, TAM_COLABORADOR, true, TINTA.colaborador, "der", ESPACIADO_COLABORADOR));
  }
  return { elementos, avisos, revision };
}

/** The small corner mark is only worth drawing as the real logo (a tiny wordmark would be illegible). */
function soloImagen(e: Elemento): boolean {
  return e.tipo === "logo";
}

/** Opciones 1 and 3: the short colored tab on the bottom-left edge. */
function pestanaInferior(): Seg[] {
  const x = 21.8;
  const y = ALTO - 1.9;
  const r = 1.6;
  return [
    ["M", 0, y],
    ["L", x - r, y],
    ["C", x - r + r * KAPPA, y, x, y + r - r * KAPPA, x, y + r],
    ["L", x, ALTO + 0.5],
    ["L", 0, ALTO + 0.5],
    ["Z"],
  ];
}
