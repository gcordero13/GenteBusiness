import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import {
  condicionesEntrega,
  declaracion,
  etiquetasFirmas,
  fechaCortaActa,
  fechaLargaActa,
  observacionesDevolucion,
  pieActa,
  tituloActa,
} from "./actaTexto";
import type { ActaDocumento } from "./tipos";

function hex(value: string): RGB {
  const n = parseInt(value.replace("#", ""), 16);
  return rgb(((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255);
}

const NAVY = hex("#12264a");
const TEAL = hex("#1f9e90");
const GREY = hex("#5b6472");
const INK = hex("#1c2430");
const BOX = hex("#f3f5f8");
const ZEBRA = hex("#f6f8fa");
const RULE = hex("#d5dae1");
const WHITE = rgb(1, 1, 1);

// US Letter portrait.
const W = 612;
const H = 792;
const M = 40;
const CONTENT_W = W - 2 * M;
// Content stops here so the footer (drawn inside the bottom margin) never collides with it.
const BOTTOM = M + 12;
const FOOTER_Y = M - 18;

// "#", Foto, Equipo, Categoría, Identificación, Asignado — adds up to CONTENT_W.
const COLS = [20, 48, 180, 76, 128, 80];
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
  " ": " ",
};

export interface ActaPdfOpciones {
  logo?: Uint8Array | null;
  firmaPersona?: Uint8Array | null;
  firmaTecnico?: Uint8Array | null;
  /**
   * The model photo of each line, aligned with acta.items (null = none: a box
   * with the category's initial is drawn). PNG or JPEG; anything else is
   * treated as missing. Lines of the same model may share one array, which
   * is then embedded once.
   */
  fotos?: (Uint8Array | null)[];
}

/**
 * Drops what the standard (WinAnsi) fonts can't encode, e.g. emoji: pdf-lib
 * throws on them, and a name typed with an emoji must not break the act.
 * Accented Spanish letters are WinAnsi and survive.
 */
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
    return null; // An unreadable logo or signature must not stop the act from being printed.
  }
}

interface Celda {
  texto: string;
  font: PDFFont;
  size: number;
  color: RGB;
}

/**
 * The delivery/return act as a PDF: US Letter portrait, header with the
 * company logo, the person, the equipment table (paginated, header repeated),
 * the conditions or observations, the declaration and both signatures.
 */
export async function generarActaPdf(acta: ActaDocumento, opts: ActaPdfOpciones = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const titulo = tituloActa(acta.tipo);
  doc.setTitle(`${acta.numero} - ${titulo}`);
  doc.setAuthor(acta.empresa);
  doc.setSubject(`${titulo} - ${acta.persona.nombre}`);
  doc.setCreator("Inventario TI");

  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // Helvetica and Helvetica-Bold share the WinAnsi encoding, so one sanitizer serves both.
  const s = crearSanitizador(helv);

  const [logo, firmaPersona, firmaTecnico] = await Promise.all([
    embedImagen(doc, opts.logo),
    embedImagen(doc, opts.firmaPersona),
    embedImagen(doc, opts.firmaTecnico),
  ]);
  const embebidas = new Map<Uint8Array, Promise<PDFImage | null>>();
  const fotos = await Promise.all(
    acta.items.map((_, i) => {
      const bytes = opts.fotos?.[i];
      if (!bytes) return null;
      if (!embebidas.has(bytes)) embebidas.set(bytes, embedImagen(doc, bytes));
      return embebidas.get(bytes)!;
    }),
  );

  const numero = s(acta.numero);
  const tituloSeguro = s(titulo);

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
      // Continuation pages carry a slim reminder of which act they belong to.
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
  const tituloSize = ajustarTamano(tituloSeguro, bold, 18, 12, tituloAncho);
  texto(recortar(tituloSeguro, bold, tituloSize, tituloAncho), textoX, top - 36, bold, tituloSize, NAVY);

  const derecha = (t: string, yy: number, font: PDFFont, size: number, color: RGB) => {
    const linea = recortar(t, font, size, derechaAncho);
    texto(linea, W - M - font.widthOfTextAtSize(linea, size), yy, font, size, color);
  };
  derecha("No.", top - 8, helv, 7.5, GREY);
  derecha(numero, top - 21, bold, 12, NAVY);
  derecha("Fecha", top - 35, helv, 7.5, GREY);
  derecha(s(fechaLargaActa(acta.fecha)), top - 48, helv, 10, INK);

  y = top - Math.max(logoAlto, 54) - 10;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: RULE });
  y -= 14;

  // ── Party box ─────────────────────────────────────────────────────────────
  const cajaAlto = 108;
  const cajaTop = y;
  page.drawRectangle({ x: M, y: cajaTop - cajaAlto, width: CONTENT_W, height: cajaAlto, color: BOX });
  const px = M + 12;
  const pAncho = CONTENT_W - 24;
  texto(acta.tipo === "entrega" ? "Asignado a" : "Devuelto por", px, cajaTop - 19, helv, 8, GREY);
  const nombre = s(acta.persona.nombre);
  const nombreSize = ajustarTamano(nombre, bold, 15, 10, pAncho);
  texto(recortar(nombre, bold, nombreSize, pAncho), px, cajaTop - 38, bold, nombreSize, NAVY);

  const total = acta.items.length;
  const campos: [string, string][] = [
    ["Puesto", s(acta.persona.puesto) || "—"],
    ["Departamento", s(acta.persona.departamento) || "—"],
    ["Empresa", s(acta.empresa) || "—"],
    ["Extensión", s(acta.persona.extension) || "—"],
    ["Total de activos", `${total} ${total === 1 ? "activo" : "activos"}`],
  ];
  const colAncho = pAncho / 3;
  campos.forEach(([etiqueta, valor], i) => {
    const cx = px + (i % 3) * colAncho;
    const fila = Math.floor(i / 3);
    const ly = cajaTop - 56 - fila * 28;
    texto(etiqueta, cx, ly, helv, 7.5, GREY);
    texto(recortar(valor, helv, 9.5, colAncho - 10), cx, ly - 12, helv, 9.5, INK);
  });
  y = cajaTop - cajaAlto - 20;

  const seccion = (t: string) => {
    asegurar(40);
    page.drawRectangle({ x: M, y: y - 11, width: 3, height: 12, color: TEAL });
    texto(t, M + 9, y - 10, bold, 11, NAVY);
    y -= 22;
  };

  // ── Equipment table ───────────────────────────────────────────────────────
  seccion("Detalle de equipos");

  const colX: number[] = [];
  for (let i = 0; i < COLS.length; i++) colX.push(i === 0 ? M : colX[i - 1] + COLS[i - 1]);
  const encabezadoTabla = () => {
    page.drawRectangle({ x: M, y: y - HEADER_ROW_H, width: CONTENT_W, height: HEADER_ROW_H, color: NAVY });
    ["#", "", "Equipo", "Categoría", "Identificación", "Asignado"].forEach((t, i) => {
      texto(t, colX[i] + CELL_PAD_X, y - 13.5, bold, 8.5, WHITE);
    });
    y -= HEADER_ROW_H;
  };

  const celdasFila = (i: number): Celda[][] => {
    const item = acta.items[i];
    const anchoCelda = (c: number) => COLS[c] - 2 * CELL_PAD_X;
    const lineas = (t: string, font: PDFFont, size: number, color: RGB, c: number): Celda[] =>
      envolver(t, font, size, anchoCelda(c)).map((l) => ({ texto: l, font, size, color }));
    const equipo: Celda[] = [
      ...lineas(s(item.nombre) || "—", bold, 9, INK, 2),
      ...(item.modelo && s(item.modelo) ? lineas(s(item.modelo), helv, 8, GREY, 2) : []),
      ...(s(item.etiqueta) ? lineas(s(item.etiqueta), bold, 8, TEAL, 2) : []),
    ];
    const identificacion = s(item.identificacion);
    return [
      lineas(String(i + 1), helv, 8.5, GREY, 0),
      // The photo column is drawn as an image, not text.
      [],
      equipo,
      lineas(s(item.categoria) || "—", helv, 8.5, INK, 3),
      identificacion ? lineas(identificacion, helv, 8.5, INK, 4) : lineas("Serial no registrado", helv, 8.5, GREY, 4),
      [
        ...lineas(item.asignadoAt ? s(fechaCortaActa(item.asignadoAt)) : "—", helv, 8.5, INK, 5),
        // A person's act grows over time: each line says whether it's signed.
        ...(acta.tipo === "entrega"
          ? item.firmadoAt
            ? lineas(s(`Firmado ${fechaCortaActa(item.firmadoAt)}`), bold, 7.5, TEAL, 5)
            : lineas("Pendiente de firma", bold, 7.5, GREY, 5)
          : []),
      ],
    ];
  };
  const altoCeldas = (celdas: Celda[]) => celdas.reduce((h, c) => h + c.size * 1.3, 0);
  // Every row is at least as tall as the photo box.
  const altoFila = (celdas: Celda[][]) => Math.max(FOTO_H, ...celdas.map(altoCeldas)) + 2 * CELL_PAD_Y;

  /** The line's model photo, or a box with the category's initial when it has none. */
  const dibujarFoto = (i: number, top: number) => {
    const x = colX[1] + (COLS[1] - FOTO_W) / 2;
    const yBox = top - CELL_PAD_Y - FOTO_H;
    const foto = fotos[i];
    if (foto) {
      const d = foto.scaleToFit(FOTO_W, FOTO_H);
      page.drawImage(foto, { x: x + (FOTO_W - d.width) / 2, y: yBox + (FOTO_H - d.height) / 2, width: d.width, height: d.height });
      return;
    }
    page.drawRectangle({ x, y: yBox, width: FOTO_W, height: FOTO_H, color: BOX, borderColor: RULE, borderWidth: 0.6 });
    const item = acta.items[i];
    const inicial = (s(item.categoria) || s(item.nombre) || "?").charAt(0).toUpperCase();
    texto(inicial, x + (FOTO_W - bold.widthOfTextAtSize(inicial, 11)) / 2, yBox + FOTO_H / 2 - 4, bold, 11, GREY);
  };

  if (total === 0) {
    asegurar(HEADER_ROW_H + 24);
    encabezadoTabla();
    texto("Sin equipos registrados en este acuse.", M + CELL_PAD_X, y - 15, helv, 8.5, GREY);
    y -= 24;
  } else {
    // Keep the header together with at least the first row.
    const primera = celdasFila(0);
    asegurar(HEADER_ROW_H + altoFila(primera));
    encabezadoTabla();
    for (let i = 0; i < total; i++) {
      const celdas = i === 0 ? primera : celdasFila(i);
      const alto = altoFila(celdas);
      if (asegurar(alto)) encabezadoTabla();
      if (i % 2 === 1) page.drawRectangle({ x: M, y: y - alto, width: CONTENT_W, height: alto, color: ZEBRA });
      dibujarFoto(i, y);
      celdas.forEach((lineasCelda, c) => {
        let ly = y - CELL_PAD_Y;
        for (const l of lineasCelda) {
          ly -= l.size * 1.3;
          texto(l.texto, colX[c] + CELL_PAD_X, ly + l.size * 0.3, l.font, l.size, l.color);
        }
      });
      y -= alto;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: RULE });
    }
  }
  y -= 20;

  // ── Conditions / observations ─────────────────────────────────────────────
  const empresa = s(acta.empresa);
  seccion(acta.tipo === "entrega" ? "Condiciones de uso y responsabilidad" : "Observaciones");
  const puntos = acta.tipo === "entrega" ? condicionesEntrega(empresa) : observacionesDevolucion(empresa);
  const sangria = 16;
  const listaSize = 9;
  const listaLinea = listaSize * 1.4;
  puntos.forEach((punto, i) => {
    const lineas = envolver(s(punto), helv, listaSize, CONTENT_W - sangria);
    asegurar(lineas.length * listaLinea);
    texto(`${i + 1}.`, M, y - listaSize, bold, listaSize, TEAL);
    lineas.forEach((l, j) => texto(l, M + sangria, y - listaSize - j * listaLinea, helv, listaSize, INK));
    y -= lineas.length * listaLinea + 4;
  });

  const parrafoSize = 9.5;
  const parrafoLinea = parrafoSize * 1.4;

  // ── Notes ─────────────────────────────────────────────────────────────────
  const notas = s(acta.notas);
  if (notas) {
    y -= 8;
    const etiqueta = "Notas: ";
    const sangriaNotas = bold.widthOfTextAtSize(etiqueta, parrafoSize);
    const lineas = envolver(notas, helv, parrafoSize, CONTENT_W, CONTENT_W - sangriaNotas);
    lineas.forEach((l, j) => {
      asegurar(parrafoLinea);
      if (j === 0) texto(etiqueta, M, y - parrafoSize, bold, parrafoSize, NAVY);
      texto(l, j === 0 ? M + sangriaNotas : M, y - parrafoSize, helv, parrafoSize, INK);
      y -= parrafoLinea;
    });
  }

  // ── Declaration ───────────────────────────────────────────────────────────
  y -= 12;
  const decl = envolver(s(declaracion(acta)), helv, parrafoSize, CONTENT_W);
  const firmasAlto = 64 + 4 + 14 + 12 + 14;
  // The declaration and the signatures it introduces always land on the same page.
  asegurar(decl.length * parrafoLinea + 14 + firmasAlto);
  decl.forEach((l) => {
    texto(l, M, y - parrafoSize, helv, parrafoSize, INK);
    y -= parrafoLinea;
  });

  // ── Signatures ────────────────────────────────────────────────────────────
  y -= 14;
  const gap = 40;
  const bloqueAncho = (CONTENT_W - gap) / 2;
  const [etqIzq, etqDer] = etiquetasFirmas(acta.tipo);
  const personaIzquierda = acta.tipo === "devolucion";
  const tecnico = s(acta.tecnicoNombre) || "Departamento de Tecnología";
  const estadoFirma =
    acta.estado === "firmado" && acta.firmadoAt ? `Firmado el ${s(fechaCortaActa(acta.firmadoAt))}` : "Pendiente de firma";

  const bloques = [
    { x: M, etq: etqIzq, esPersona: personaIzquierda },
    { x: M + bloqueAncho + gap, etq: etqDer, esPersona: !personaIzquierda },
  ];
  const lineaY = y - 64;
  for (const b of bloques) {
    const cx = b.x + bloqueAncho / 2;
    const centrado = (t: string, yy: number, font: PDFFont, size: number, color: RGB) => {
      const linea = recortar(t, font, size, bloqueAncho);
      texto(linea, cx - font.widthOfTextAtSize(linea, size) / 2, yy, font, size, color);
    };
    const firma = b.esPersona ? firmaPersona : firmaTecnico;
    if (firma) {
      const d = firma.scaleToFit(bloqueAncho - 20, 60);
      page.drawImage(firma, { x: cx - d.width / 2, y: lineaY + 2, width: d.width, height: d.height });
    }
    page.drawLine({ start: { x: b.x + 10, y: lineaY }, end: { x: b.x + bloqueAncho - 10, y: lineaY }, thickness: 0.7, color: GREY });
    centrado(b.esPersona ? nombre : tecnico, lineaY - 14, bold, 9.5, INK);
    centrado(s(`${b.etq.rol} · ${b.etq.detalle}`), lineaY - 26, helv, 8, GREY);
    if (b.esPersona) centrado(estadoFirma, lineaY - 39, acta.estado === "firmado" ? bold : helv, 8, TEAL);
  }

  // ── Footer on every page, once the page count is known ────────────────────
  const paginas = doc.getPages();
  const pie = s(pieActa(acta));
  paginas.forEach((p, i) => {
    const derechaPie = `${numero} · Página ${i + 1} de ${paginas.length}`;
    const derechaW = helv.widthOfTextAtSize(derechaPie, 7.5);
    p.drawLine({ start: { x: M, y: FOOTER_Y + 11 }, end: { x: W - M, y: FOOTER_Y + 11 }, thickness: 0.5, color: RULE });
    p.drawText(recortar(pie, helv, 7.5, CONTENT_W - derechaW - 16), { x: M, y: FOOTER_Y, size: 7.5, font: helv, color: GREY });
    p.drawText(derechaPie, { x: W - M - derechaW, y: FOOTER_Y, size: 7.5, font: helv, color: GREY });
  });

  return doc.save();
}
