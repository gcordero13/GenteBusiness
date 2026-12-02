import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { formatoRD } from "@/lib/inventario/valor";
import {
  SELLOS_VENTA,
  TITULO_ACUSE_VENTA,
  fechaAcuseVenta,
  firmasVenta,
  formaDePago,
  pieAcuseVenta,
  textoCuotaNomina,
} from "./acuseVentaTexto";
import { CONDICIONES, condicionesVenta } from "./reglas";
import type { VentaDetalle } from "./tipos";

// The "Acuse de venta de equipo a colaborador", with the same look as the
// delivery acuse in src/lib/inventario/actaPdf.ts (same palette, header,
// party box, photo column, tables and footer) so they read as one family of
// documents. The words come from acuseVentaTexto, shared with the screen.

function hex(value: string): RGB {
  const n = parseInt(value.replace("#", ""), 16);
  return rgb(((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255);
}

const NAVY = hex("#12264a");
const TEAL = hex("#1f9e90");
const GREY = hex("#5b6472");
const INK = hex("#1c2430");
const BOX = hex("#f3f5f8");
const RULE = hex("#d5dae1");
const RESALTE = hex("#e3f4f1");
const AMBAR = hex("#b7791f");
const VERDE = hex("#2f855a");
const WHITE = rgb(1, 1, 1);

const TONOS: Record<"warn" | "ok" | "grey", RGB> = { warn: AMBAR, ok: VERDE, grey: GREY };

// US Letter portrait.
const W = 612;
const H = 792;
const M = 40;
const CONTENT_W = W - 2 * M;
// Content stops here so the footer (drawn inside the bottom margin) never collides with it.
const BOTTOM = M + 12;
const FOOTER_Y = M - 18;

// "#", Foto, Equipo, Identificación, Precio — adds up to CONTENT_W.
const COLS = [20, 48, 214, 150, 100];
const CELL_PAD_X = 6;
const CELL_PAD_Y = 5;
const HEADER_ROW_H = 20;
// The model's photo, contained in a 4:3 box (same proportion as on screen).
const FOTO_W = 40;
const FOTO_H = 30;

// Common non-WinAnsi characters get a readable stand-in instead of vanishing.
const SUSTITUTOS: Record<string, string> = {
  "→": "->",
  "←": "<-",
  "≥": ">=",
  "≤": "<=",
  "≠": "!=",
  "✓": "v",
  " ": " ",
};

export interface AcuseVentaPdfOpciones {
  logo?: Uint8Array | null;
  /** The model's photo (PNG or JPEG; anything else is treated as missing). */
  foto?: Uint8Array | null;
  /** The buyer's signature, drawn above their line. */
  firma?: Uint8Array | null;
}

/** Drops what the standard (WinAnsi) fonts can't encode, e.g. emoji, as the acuses do. */
function crearSanitizador(font: PDFFont) {
  const cache = new Map<string, boolean>();
  const codificable = (ch: string) => {
    let ok = cache.get(ch);
    if (ok === undefined) {
      try {
        font.encodeText(ch);
        ok = true;
      } catch {
        ok = false;
      }
      cache.set(ch, ok);
    }
    return ok;
  };
  return (text: string | null | undefined): string =>
    [...(text ?? "")]
      .map((ch) => SUSTITUTOS[ch] ?? ch)
      .flatMap((ch) => [...ch])
      .filter((ch) => ch === "\n" || codificable(ch))
      .join("")
      .replace(/[^\S\n]+/g, " ")
      .trim();
}

/** Greedy word wrap by measured width; words longer than a line are cut by characters. */
function envolver(text: string, font: PDFFont, size: number, ancho: number, primeraLinea = ancho): string[] {
  const lineas: string[] = [];
  for (const parrafo of text.split("\n")) {
    const palabras = parrafo.split(" ").filter(Boolean);
    let actual = "";
    const limite = () => (lineas.length === 0 ? primeraLinea : ancho);
    for (const palabra of palabras) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (font.widthOfTextAtSize(prueba, size) <= limite()) {
        actual = prueba;
        continue;
      }
      if (actual) {
        lineas.push(actual);
        actual = "";
      }
      let resto = palabra;
      while (font.widthOfTextAtSize(resto, size) > limite()) {
        let corte = resto.length - 1;
        while (corte > 1 && font.widthOfTextAtSize(resto.slice(0, corte), size) > limite()) corte--;
        lineas.push(resto.slice(0, corte));
        resto = resto.slice(corte);
      }
      actual = resto;
    }
    if (actual || palabras.length === 0) lineas.push(actual);
  }
  return lineas;
}

/** Shortens a single line with an ellipsis so it never spills out of its box. */
function recortar(text: string, font: PDFFont, size: number, ancho: number): string {
  if (font.widthOfTextAtSize(text, size) <= ancho) return text;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, size) > ancho) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Largest size (down to `min`) at which the text fits on one line. */
function ajustarTamano(text: string, font: PDFFont, max: number, min: number, ancho: number): number {
  let size = max;
  while (size > min && font.widthOfTextAtSize(text, size) > ancho) size -= 0.5;
  return size;
}

async function embedImagen(doc: PDFDocument, bytes: Uint8Array | null | undefined): Promise<PDFImage | null> {
  if (!bytes || bytes.length < 4) return null;
  try {
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (isPng) return await doc.embedPng(bytes);
    if (isJpg) return await doc.embedJpg(bytes);
    return null;
  } catch {
    return null; // An unreadable logo, photo or signature must not stop the acuse from being printed.
  }
}

interface Celda {
  texto: string;
  font: PDFFont;
  size: number;
  color: RGB;
}

/**
 * The sale's acuse as a PDF: US Letter portrait, header with the company logo
 * and the state stamp, the buyer and the payment, the equipment sold with its
 * payroll installment, the conditions and the three signatures (RRHH, TI and
 * the buyer).
 */
export async function generarAcuseVentaPdf(v: VentaDetalle, opts: AcuseVentaPdfOpciones = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${v.numero} - ${TITULO_ACUSE_VENTA}`);
  doc.setAuthor(v.empresa);
  doc.setSubject(`${TITULO_ACUSE_VENTA} - ${v.comprador}`);
  doc.setCreator("Inventario TI");

  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // Helvetica and Helvetica-Bold share the WinAnsi encoding, so one sanitizer serves both.
  const s = crearSanitizador(helv);

  const [logo, foto, firma] = await Promise.all([
    embedImagen(doc, opts.logo),
    embedImagen(doc, opts.foto),
    embedImagen(doc, opts.firma),
  ]);

  const numero = s(v.numero);
  const tituloSeguro = s(TITULO_ACUSE_VENTA);

  let page!: PDFPage;
  let y = 0;

  const texto = (t: string, x: number, yy: number, font: PDFFont, size: number, color: RGB) => {
    if (t) page.drawText(t, { x, y: yy, size, font, color });
  };

  const barrasSuperiores = () => {
    page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: NAVY });
    page.drawRectangle({ x: 0, y: H - 6, width: 180, height: 6, color: TEAL });
  };

  const nuevaPagina = (primera: boolean) => {
    page = doc.addPage([W, H]);
    barrasSuperiores();
    y = H - M;
    if (!primera) {
      // Continuation pages carry a slim reminder of which acuse they belong to.
      texto(recortar(`${tituloSeguro} · ${numero} (continuación)`, helv, 8, CONTENT_W), M, y - 8, helv, 8, GREY);
      y -= 22;
    }
  };

  /** Starts a new page when `alto` points don't fit; returns true if it did. */
  const asegurar = (alto: number): boolean => {
    if (y - alto >= BOTTOM) return false;
    nuevaPagina(false);
    return true;
  };

  // ── Header ────────────────────────────────────────────────────────────────
  nuevaPagina(true);
  const top = y;
  const derechaAncho = 150;
  let textoX = M;
  let logoAlto = 0;
  if (logo) {
    const d = logo.scaleToFit(120, 60);
    page.drawImage(logo, { x: M, y: top - d.height, width: d.width, height: d.height });
    textoX = M + d.width + 14;
    logoAlto = d.height;
  }
  const tituloAncho = W - M - derechaAncho - 10 - textoX;
  texto("Departamento de Tecnología", textoX, top - 14, bold, 8.5, TEAL);
  const tituloSize = ajustarTamano(tituloSeguro, bold, 18, 11, tituloAncho);
  const tituloLineas = envolver(tituloSeguro, bold, tituloSize, tituloAncho).slice(0, 2);
  tituloLineas.forEach((l, i) =>
    texto(recortar(l, bold, tituloSize, tituloAncho), textoX, top - 36 - i * tituloSize * 1.2, bold, tituloSize, NAVY),
  );

  const derecha = (t: string, yy: number, font: PDFFont, size: number, color: RGB) => {
    const linea = recortar(t, font, size, derechaAncho);
    texto(linea, W - M - font.widthOfTextAtSize(linea, size), yy, font, size, color);
  };
  derecha("No.", top - 8, helv, 7.5, GREY);
  derecha(numero, top - 21, bold, 12, NAVY);
  derecha("Fecha", top - 35, helv, 7.5, GREY);
  derecha(s(fechaAcuseVenta(v)), top - 48, helv, 10, INK);

  const tituloAlto = 36 + (tituloLineas.length - 1) * tituloSize * 1.2 + 6;
  y = top - Math.max(logoAlto, 54, tituloAlto) - 10;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: RULE });
  y -= 14;

  // ── Party box with the state stamp ────────────────────────────────────────
  const cajaAlto = 108;
  const cajaTop = y;
  page.drawRectangle({ x: M, y: cajaTop - cajaAlto, width: CONTENT_W, height: cajaAlto, color: BOX });
  const px = M + 12;
  const pAncho = CONTENT_W - 24;

  let nombreAncho = pAncho;
  const sello = SELLOS_VENTA[v.estado];
  if (sello) {
    const color = TONOS[sello.tono];
    const selloTexto = s(sello.texto);
    const selloSize = 11;
    const selloPadX = 9;
    const selloAncho = bold.widthOfTextAtSize(selloTexto, selloSize) + 2 * selloPadX;
    const selloAlto = selloSize + 10;
    const angulo = 6;
    const sx = M + CONTENT_W - 14 - selloAncho;
    const sy = cajaTop - 46;
    page.drawRectangle({
      x: sx,
      y: sy,
      width: selloAncho,
      height: selloAlto,
      borderColor: color,
      borderWidth: 1.6,
      borderOpacity: 0.9,
      rotate: degrees(angulo),
    });
    // drawText rotates around its own origin, so place it where the rotated box puts it.
    const rad = (angulo * Math.PI) / 180;
    const bx = selloPadX;
    const by = (selloAlto - selloSize * 0.72) / 2;
    page.drawText(selloTexto, {
      x: sx + bx * Math.cos(rad) - by * Math.sin(rad),
      y: sy + bx * Math.sin(rad) + by * Math.cos(rad),
      size: selloSize,
      font: bold,
      color,
      opacity: 0.9,
      rotate: degrees(angulo),
    });
    nombreAncho = sx - 16 - px;
  }

  texto("Colaborador comprador", px, cajaTop - 19, helv, 8, GREY);
  const nombre = s(v.comprador);
  const nombreSize = ajustarTamano(nombre, bold, 15, 10, nombreAncho);
  texto(recortar(nombre, bold, nombreSize, nombreAncho), px, cajaTop - 38, bold, nombreSize, NAVY);

  const campos: [string, string][] = [
    ["Puesto", s(v.puesto) || "—"],
    ["Departamento", s(v.departamento) || "—"],
    ["Vendedor", s(v.empresa) || "—"],
    ["Forma de pago", s(formaDePago(v.cuotas))],
    ["Total", s(formatoRD(v.precio))],
  ];
  const colAncho = pAncho / 3;
  campos.forEach(([etiqueta, valor], i) => {
    const cx = px + (i % 3) * colAncho;
    const fila = Math.floor(i / 3);
    const ly = cajaTop - 56 - fila * 28;
    const esTotal = etiqueta === "Total";
    texto(etiqueta, cx, ly, helv, 7.5, GREY);
    texto(recortar(valor, esTotal ? bold : helv, 9.5, colAncho - 10), cx, ly - 12, esTotal ? bold : helv, 9.5, esTotal ? NAVY : INK);
  });
  y = cajaTop - cajaAlto - 20;

  const seccion = (t: string) => {
    asegurar(40);
    page.drawRectangle({ x: M, y: y - 11, width: 3, height: 12, color: TEAL });
    texto(t, M + 9, y - 10, bold, 11, NAVY);
    y -= 22;
  };

  // ── Equipment (or free article, Fase C) sold ──────────────────────────────
  // An article has no asset tag, model or serial: its title and category describe it.
  const articulo = v.origen === "articulo";
  seccion(articulo ? "Artículo vendido" : "Equipo vendido");

  const colX: number[] = [];
  for (let i = 0; i < COLS.length; i++) colX.push(i === 0 ? M : colX[i - 1] + COLS[i - 1]);
  const finTabla = M + CONTENT_W;

  const anchoCelda = (c: number) => COLS[c] - 2 * CELL_PAD_X;
  const lineas = (t: string, font: PDFFont, size: number, color: RGB, c: number): Celda[] =>
    envolver(t, font, size, anchoCelda(c)).map((l) => ({ texto: l, font, size, color }));
  const identificacion = s(v.identificacion);
  const celdas: Celda[][] = [
    lineas("1", helv, 8.5, GREY, 0),
    // The photo column is drawn as an image, not text.
    [],
    [
      ...lineas(s(v.nombre) || "—", bold, 9, INK, 2),
      ...(s(v.modelo) ? lineas(s(v.modelo), helv, 8, GREY, 2) : []),
      ...(articulo && s(v.categoria) ? lineas(s(v.categoria), helv, 8, GREY, 2) : []),
      ...(s(v.etiqueta) ? lineas(s(v.etiqueta), bold, 8, TEAL, 2) : []),
      ...lineas(s(`Condición: ${CONDICIONES[v.condicion]?.label ?? v.condicion}`), helv, 7.5, GREY, 2),
    ],
    identificacion ? lineas(identificacion, helv, 8.5, INK, 3) : lineas(articulo ? "—" : "Serial no registrado", helv, 8.5, GREY, 3),
    // The price is right-aligned below, so it's kept apart.
    [],
  ];
  const altoCeldas = (cs: Celda[]) => cs.reduce((h, c) => h + c.size * 1.3, 0);
  const altoFila = Math.max(FOTO_H, ...celdas.map(altoCeldas)) + 2 * CELL_PAD_Y;
  const cuotaTexto = s(textoCuotaNomina(v.precio, v.cuotas, formatoRD));
  const cuotaAncho = COLS[3] + COLS[4] - 2 * CELL_PAD_X;
  const cuotaSize = ajustarTamano(cuotaTexto, bold, 9.5, 7.5, cuotaAncho);
  const cuotaAlto = 22;

  // The header, the line and its installment always stay together.
  asegurar(HEADER_ROW_H + altoFila + cuotaAlto);
  page.drawRectangle({ x: M, y: y - HEADER_ROW_H, width: CONTENT_W, height: HEADER_ROW_H, color: NAVY });
  ["#", "", articulo ? "Artículo" : "Equipo", "Identificación"].forEach((t, i) => texto(t, colX[i] + CELL_PAD_X, y - 13.5, bold, 8.5, WHITE));
  texto("Precio", finTabla - CELL_PAD_X - bold.widthOfTextAtSize("Precio", 8.5), y - 13.5, bold, 8.5, WHITE);
  y -= HEADER_ROW_H;

  {
    // The model's photo, or a box with the category's initial when it has none.
    const fx = colX[1] + (COLS[1] - FOTO_W) / 2;
    const fy = y - CELL_PAD_Y - FOTO_H;
    if (foto) {
      const d = foto.scaleToFit(FOTO_W, FOTO_H);
      page.drawImage(foto, { x: fx + (FOTO_W - d.width) / 2, y: fy + (FOTO_H - d.height) / 2, width: d.width, height: d.height });
    } else {
      page.drawRectangle({ x: fx, y: fy, width: FOTO_W, height: FOTO_H, color: BOX, borderColor: RULE, borderWidth: 0.6 });
      const inicial = (s(v.categoria) || s(v.nombre) || "?").charAt(0).toUpperCase();
      texto(inicial, fx + (FOTO_W - bold.widthOfTextAtSize(inicial, 11)) / 2, fy + FOTO_H / 2 - 4, bold, 11, GREY);
    }
  }
  celdas.forEach((lineasCelda, c) => {
    let ly = y - CELL_PAD_Y;
    for (const l of lineasCelda) {
      ly -= l.size * 1.3;
      texto(l.texto, colX[c] + CELL_PAD_X, ly + l.size * 0.3, l.font, l.size, l.color);
    }
  });
  const precio = s(formatoRD(v.precio));
  const precioLinea = recortar(precio, bold, 9.5, anchoCelda(4));
  texto(precioLinea, finTabla - CELL_PAD_X - bold.widthOfTextAtSize(precioLinea, 9.5), y - CELL_PAD_Y - 9.5 * 1.3 + 9.5 * 0.3, bold, 9.5, NAVY);
  y -= altoFila;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: RULE });

  // The payroll installment, highlighted as the line the buyer authorizes.
  page.drawRectangle({ x: M, y: y - cuotaAlto, width: CONTENT_W, height: cuotaAlto, color: RESALTE });
  texto("Cuota por nómina", colX[2] + CELL_PAD_X, y - 14.5, bold, 9, NAVY);
  const cuotaLinea = recortar(cuotaTexto, bold, cuotaSize, cuotaAncho);
  texto(cuotaLinea, finTabla - CELL_PAD_X - bold.widthOfTextAtSize(cuotaLinea, cuotaSize), y - 14.5, bold, cuotaSize, NAVY);
  y -= cuotaAlto;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: RULE });
  y -= 20;

  // ── Conditions ────────────────────────────────────────────────────────────
  seccion("Condiciones de la venta");
  const puntos = condicionesVenta({ empresa: v.empresa, precio: v.precio, cuotas: v.cuotas, formato: formatoRD, origen: v.origen });
  const sangria = 16;
  const listaSize = 9;
  const listaLinea = listaSize * 1.4;
  puntos.forEach((punto, i) => {
    const ls = envolver(s(punto), helv, listaSize, CONTENT_W - sangria);
    asegurar(ls.length * listaLinea);
    texto(`${i + 1}.`, M, y - listaSize, bold, listaSize, TEAL);
    ls.forEach((l, j) => texto(l, M + sangria, y - listaSize - j * listaLinea, helv, listaSize, INK));
    y -= ls.length * listaLinea + 4;
  });

  // ── Notes on the equipment (from the publication) ─────────────────────────
  const parrafoSize = 9.5;
  const parrafoLinea = parrafoSize * 1.4;
  const notas = s(v.nota);
  if (notas) {
    y -= 8;
    const etiqueta = "Notas: ";
    const sangriaNotas = bold.widthOfTextAtSize(etiqueta, parrafoSize);
    envolver(notas, helv, parrafoSize, CONTENT_W, CONTENT_W - sangriaNotas).forEach((l, j) => {
      asegurar(parrafoLinea);
      if (j === 0) texto(etiqueta, M, y - parrafoSize, bold, parrafoSize, NAVY);
      texto(l, j === 0 ? M + sangriaNotas : M, y - parrafoSize, helv, parrafoSize, INK);
      y -= parrafoLinea;
    });
  }

  // ── Signatures ────────────────────────────────────────────────────────────
  y -= 18;
  // Room for the buyer's signature above the line, then name, role and date under it.
  const firmasAlto = 64 + 39 + 4;
  asegurar(firmasAlto);
  const gap = 20;
  const bloqueAncho = (CONTENT_W - 2 * gap) / 3;
  const lineaY = y - 64;
  firmasVenta(v).forEach((b, i) => {
    const bx = M + i * (bloqueAncho + gap);
    const cx = bx + bloqueAncho / 2;
    const centrado = (t: string, yy: number, font: PDFFont, size: number, color: RGB) => {
      const linea = recortar(t, font, size, bloqueAncho);
      texto(linea, cx - font.widthOfTextAtSize(linea, size) / 2, yy, font, size, color);
    };
    if (b.clave === "comprador" && firma) {
      const d = firma.scaleToFit(bloqueAncho - 12, 58);
      page.drawImage(firma, { x: cx - d.width / 2, y: lineaY + 2, width: d.width, height: d.height });
    }
    page.drawLine({ start: { x: bx + 6, y: lineaY }, end: { x: bx + bloqueAncho - 6, y: lineaY }, thickness: 0.7, color: GREY });
    centrado(s(b.nombre), lineaY - 14, bold, 9.5, INK);
    centrado(s(b.rol), lineaY - 26, helv, 8, GREY);
    if (b.detalle) centrado(s(b.detalle), lineaY - 39, bold, 8, TEAL);
  });

  // ── Footer on every page, once the page count is known ────────────────────
  const paginas = doc.getPages();
  const pie = s(pieAcuseVenta(v.empresa));
  paginas.forEach((p, i) => {
    const derechaPie = `${numero} · Página ${i + 1} de ${paginas.length}`;
    const derechaW = helv.widthOfTextAtSize(derechaPie, 7.5);
    p.drawLine({ start: { x: M, y: FOOTER_Y + 11 }, end: { x: W - M, y: FOOTER_Y + 11 }, thickness: 0.5, color: RULE });
    p.drawText(recortar(pie, helv, 7.5, CONTENT_W - derechaW - 16), { x: M, y: FOOTER_Y, size: 7.5, font: helv, color: GREY });
    p.drawText(derechaPie, { x: W - M - derechaW, y: FOOTER_Y, size: 7.5, font: helv, color: GREY });
  });

  return doc.save();
}
