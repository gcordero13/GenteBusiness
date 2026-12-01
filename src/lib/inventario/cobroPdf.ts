import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { fechaCortaActa, fechaLargaActa } from "./actaTexto";
import { calcularCobro, textoFormaCobro, TIPOS_INCIDENTE } from "./incidentes";
import { formatoRD } from "./valor";
import type { EstadoIncidente, Incidente } from "./tipos";

// The payroll charge request ("solicitud de cobro") for an incident, with the
// same look as the delivery/return acts in actaPdf.ts (same palette, header,
// party box, tables and footer) so both read as one family of documents.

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
const RESALTE = hex("#e3f4f1");
const AMBAR = hex("#b7791f");
const VERDE = hex("#2f855a");
const WHITE = rgb(1, 1, 1);

// US Letter portrait.
const W = 612;
const H = 792;
const M = 40;
const CONTENT_W = W - 2 * M;
// Content stops here so the footer (drawn inside the bottom margin) never collides with it.
const BOTTOM = M + 12;
const FOOTER_Y = M - 18;

// "#", Equipo, Categoría, Identificación — adds up to CONTENT_W.
const COLS = [24, 230, 120, 158];
// Concepto, Valor — adds up to CONTENT_W.
const COLS_VALOR = [262, 270];
const CELL_PAD_X = 6;
const CELL_PAD_Y = 5;
const HEADER_ROW_H = 20;

const NOTA_LEGAL =
  "El cobro está sujeto a la aprobación de Recursos Humanos y se aplicará conforme a la legislación laboral vigente y a lo aceptado por el colaborador en su acuse de entrega.";

const SELLOS: Record<EstadoIncidente, { texto: string; color: RGB }> = {
  borrador: { texto: "BORRADOR", color: GREY },
  rrhh: { texto: "PENDIENTE DE RRHH", color: AMBAR },
  aprobado: { texto: "APROBADO", color: VERDE },
  rechazado: { texto: "RECHAZADO", color: GREY },
  cobrado: { texto: "COBRADO", color: VERDE },
};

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

export interface CobroPdfOpciones {
  logo?: Uint8Array | null;
}

export function tituloCobro(inc: Pick<Incidente, "tipo">): string {
  return `Solicitud de cobro por ${TIPOS_INCIDENTE[inc.tipo].label.toLowerCase()} de equipo`;
}

/** Drops what the standard (WinAnsi) fonts can't encode, e.g. emoji, as the acts do. */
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
    return null; // An unreadable logo must not stop the request from being printed.
  }
}

interface Celda {
  texto: string;
  font: PDFFont;
  size: number;
  color: RGB;
}

/**
 * The charge request as a PDF: US Letter portrait, header with the company
 * logo and a stamp with the request's state, the person, the affected asset,
 * what happened, the valuation and the three signatures (TI, RRHH, person).
 */
export async function generarCobroPdf(inc: Incidente, opts: CobroPdfOpciones = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const titulo = tituloCobro(inc);
  doc.setTitle(`${inc.numero} - ${titulo}`);
  doc.setAuthor(inc.empresa);
  doc.setSubject(`${titulo} - ${inc.persona?.nombre ?? inc.activo.etiqueta}`);
  doc.setCreator("Inventario TI");

  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // Helvetica and Helvetica-Bold share the WinAnsi encoding, so one sanitizer serves both.
  const s = crearSanitizador(helv);
  const logo = await embedImagen(doc, opts.logo);

  const numero = s(inc.numero);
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
  derecha(s(fechaLargaActa(inc.enviadoAt ?? inc.creadoAt)), top - 48, helv, 10, INK);

  const tituloAlto = 36 + (tituloLineas.length - 1) * tituloSize * 1.2 + 6;
  y = top - Math.max(logoAlto, 54, tituloAlto) - 10;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: RULE });
  y -= 14;

  // ── Party box with the state stamp ────────────────────────────────────────
  const cajaAlto = 106;
  const cajaTop = y;
  page.drawRectangle({ x: M, y: cajaTop - cajaAlto, width: CONTENT_W, height: cajaAlto, color: BOX });
  const px = M + 12;
  const pAncho = CONTENT_W - 24;

  const sello = SELLOS[inc.estado];
  const selloSize = 12;
  const selloPadX = 9;
  const selloAncho = bold.widthOfTextAtSize(sello.texto, selloSize) + 2 * selloPadX;
  const selloAlto = selloSize + 10;
  const angulo = 6;
  const sx = M + CONTENT_W - 14 - selloAncho;
  const sy = cajaTop - 48;
  page.drawRectangle({
    x: sx,
    y: sy,
    width: selloAncho,
    height: selloAlto,
    borderColor: sello.color,
    borderWidth: 1.6,
    borderOpacity: 0.9,
    rotate: degrees(angulo),
  });
  {
    // drawText rotates around its own origin, so place it where the rotated box puts it.
    const rad = (angulo * Math.PI) / 180;
    const bx = selloPadX;
    const by = (selloAlto - selloSize * 0.72) / 2;
    page.drawText(sello.texto, {
      x: sx + bx * Math.cos(rad) - by * Math.sin(rad),
      y: sy + bx * Math.sin(rad) + by * Math.cos(rad),
      size: selloSize,
      font: bold,
      color: sello.color,
      opacity: 0.9,
      rotate: degrees(angulo),
    });
  }

  const nombreAncho = sx - 16 - px;
  texto("Colaborador", px, cajaTop - 19, helv, 8, GREY);
  const nombre = s(inc.persona?.nombre);
  if (nombre) {
    const nombreSize = ajustarTamano(nombre, bold, 15, 10, nombreAncho);
    texto(recortar(nombre, bold, nombreSize, nombreAncho), px, cajaTop - 38, bold, nombreSize, NAVY);
  } else {
    texto("Sin responsable asignado", px, cajaTop - 38, bold, 13, GREY);
  }

  const campos: [string, string][] = [
    ["Puesto", s(inc.persona?.puesto) || "—"],
    ["Departamento", s(inc.persona?.departamento) || "—"],
    ["Empresa", s(inc.empresa) || "—"],
    ["Tipo de incidente", s(TIPOS_INCIDENTE[inc.tipo].label)],
    ["Fecha del incidente", inc.fechaIncidente ? s(fechaLargaActa(inc.fechaIncidente)) : "—"],
  ];
  const colAncho = pAncho / 3;
  campos.forEach(([etiqueta, valor], i) => {
    const cx = px + (i % 3) * colAncho;
    const fila = Math.floor(i / 3);
    const ly = cajaTop - 60 - fila * 27;
    texto(etiqueta, cx, ly, helv, 7.5, GREY);
    texto(recortar(valor, helv, 9.5, colAncho - 10), cx, ly - 12, helv, 9.5, INK);
  });
  y = cajaTop - cajaAlto - 16;

  const seccion = (t: string) => {
    asegurar(40);
    page.drawRectangle({ x: M, y: y - 11, width: 3, height: 12, color: TEAL });
    texto(t, M + 9, y - 10, bold, 11, NAVY);
    y -= 20;
  };

  const altoCeldas = (celdas: Celda[]) => celdas.reduce((h, c) => h + c.size * 1.3, 0);
  const lineas = (t: string, font: PDFFont, size: number, color: RGB, ancho: number): Celda[] =>
    envolver(t, font, size, ancho).map((l) => ({ texto: l, font, size, color }));

  /**
   * A table with zebra rows and, when `encabezados` is given, a navy header row
   * repeated on each new page; without one it opens with a rule.
   */
  const tabla = (
    cols: number[],
    encabezados: string[] | null,
    filas: { celdas: Celda[][]; fondo?: RGB }[],
    padY = CELL_PAD_Y,
  ) => {
    const colX: number[] = [];
    for (let i = 0; i < cols.length; i++) colX.push(i === 0 ? M : colX[i - 1] + cols[i - 1]);
    const encabezado = () => {
      if (!encabezados) {
        page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: RULE });
        return;
      }
      page.drawRectangle({ x: M, y: y - HEADER_ROW_H, width: CONTENT_W, height: HEADER_ROW_H, color: NAVY });
      encabezados.forEach((t, i) => texto(t, colX[i] + CELL_PAD_X, y - 13.5, bold, 8.5, WHITE));
      y -= HEADER_ROW_H;
    };
    const altoFila = (celdas: Celda[][]) => Math.max(...celdas.map(altoCeldas)) + 2 * padY;
    // Keep the header together with at least the first row.
    asegurar((encabezados ? HEADER_ROW_H : 0) + (filas.length ? altoFila(filas[0].celdas) : 0));
    encabezado();
    filas.forEach((fila, i) => {
      const alto = altoFila(fila.celdas);
      if (asegurar(alto)) encabezado();
      const fondo = fila.fondo ?? (i % 2 === 1 ? ZEBRA : null);
      if (fondo) page.drawRectangle({ x: M, y: y - alto, width: CONTENT_W, height: alto, color: fondo });
      fila.celdas.forEach((celda, c) => {
        let ly = y - padY;
        for (const l of celda) {
          ly -= l.size * 1.3;
          texto(l.texto, colX[c] + CELL_PAD_X, ly + l.size * 0.3, l.font, l.size, l.color);
        }
      });
      y -= alto;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: RULE });
    });
  };

  const parrafoSize = 9.5;
  const parrafoLinea = parrafoSize * 1.4;
  /** Wrapped paragraph, line by line so a long one flows onto the next page. */
  const parrafo = (t: string, font: PDFFont, color: RGB, etiqueta?: string) => {
    const sangria = etiqueta ? bold.widthOfTextAtSize(etiqueta, parrafoSize) : 0;
    envolver(t, font, parrafoSize, CONTENT_W, CONTENT_W - sangria).forEach((l, j) => {
      asegurar(parrafoLinea);
      if (j === 0 && etiqueta) texto(etiqueta, M, y - parrafoSize, bold, parrafoSize, NAVY);
      texto(l, j === 0 ? M + sangria : M, y - parrafoSize, font, parrafoSize, color);
      y -= parrafoLinea;
    });
  };

  // ── Affected asset ────────────────────────────────────────────────────────
  seccion("Equipo afectado");
  const a = inc.activo;
  const ancho = (c: number) => COLS[c] - 2 * CELL_PAD_X;
  const identificacion = s(a.identificacion);
  tabla(
    COLS,
    ["#", "Equipo", "Categoría", "Identificación"],
    [
      {
        celdas: [
          lineas("1", helv, 8.5, GREY, ancho(0)),
          [
            ...lineas(s(a.nombre) || "—", bold, 9, INK, ancho(1)),
            ...(s(a.modelo) ? lineas(s(a.modelo), helv, 8, GREY, ancho(1)) : []),
            ...(s(a.etiqueta) ? lineas(s(a.etiqueta), bold, 8, TEAL, ancho(1)) : []),
          ],
          lineas(s(a.categoria) || "—", helv, 8.5, INK, ancho(2)),
          identificacion
            ? lineas(identificacion, helv, 8.5, INK, ancho(3))
            : lineas("Serial no registrado", helv, 8.5, GREY, ancho(3)),
        ],
      },
    ],
  );
  y -= 14;

  // ── What happened ─────────────────────────────────────────────────────────
  seccion("Descripción del incidente");
  const descripcion = s(inc.descripcion);
  if (descripcion) parrafo(descripcion, helv, INK);
  else parrafo("Sin descripción.", helv, GREY);
  y -= 2;
  const n = inc.evidencias.length;
  const denuncia = inc.evidencias.some((e) => e.esDenuncia) ? " (incluye denuncia policial)" : "";
  parrafo(`${n} ${n === 1 ? "archivo" : "archivos"}${denuncia}`, helv, INK, "Evidencia adjunta: ");
  y -= 10;

  // ── Valuation ─────────────────────────────────────────────────────────────
  seccion("Valoración");
  const cobro = calcularCobro({
    base: inc.base,
    valorLibros: inc.valorLibros,
    montoEstimado: inc.montoEstimado,
    porcentaje: inc.porcentaje,
    cuotas: inc.cuotas,
  });
  const anchoV = (c: number) => COLS_VALOR[c] - 2 * CELL_PAD_X;
  const fila = (concepto: string, valor: string, extra: Celda[] = [], destacada = false) => ({
    celdas: [
      lineas(concepto, destacada ? bold : helv, destacada ? 9.5 : 8.5, destacada ? NAVY : INK, anchoV(0)),
      [...lineas(valor, bold, destacada ? 11 : 9, destacada ? NAVY : INK, anchoV(1)), ...extra],
    ],
    fondo: destacada ? RESALTE : undefined,
  });
  const compra = [a.fechaCompra ? s(fechaCortaActa(a.fechaCompra)) : "—", a.vidaUtilMeses ? `${a.vidaUtilMeses} meses` : "—"].join(
    " · ",
  );
  const filas = [
    fila("Costo de adquisición", a.costo != null ? formatoRD(a.costo) : "—"),
    fila("Fecha de compra · vida útil", compra),
    fila("Valor en libros a la fecha del reporte (depreciación lineal)", formatoRD(inc.valorLibros)),
    ...(inc.base === "estimado"
      ? [
          fila(
            "Monto estimado por TI",
            inc.montoEstimado != null ? formatoRD(inc.montoEstimado) : "—",
            s(inc.justificacion) ? lineas(s(inc.justificacion), helv, 7.5, GREY, anchoV(1)) : [],
          ),
        ]
      : []),
    fila("Base de cálculo", inc.base === "libros" ? "Valor en libros" : "Monto estimado por TI"),
    fila("Porcentaje a cargo del colaborador", `${inc.porcentaje} %`),
    fila("Monto total a cobrar", formatoRD(inc.total), [], true),
    fila("Forma de cobro sugerida", s(textoFormaCobro(cobro, formatoRD))),
  ];
  tabla(COLS_VALOR, null, filas, 4);
  y -= 12;

  // ── Rejection reason ──────────────────────────────────────────────────────
  const motivo = s(inc.motivoRechazo);
  if (inc.estado === "rechazado" && motivo) {
    seccion("Motivo del rechazo");
    parrafo(motivo, helv, INK);
    y -= 12;
  }

  // ── Legal note and signatures ─────────────────────────────────────────────
  const notaSize = 8.5;
  const notaLinea = notaSize * 1.4;
  const nota = envolver(s(NOTA_LEGAL), helv, notaSize, CONTENT_W);
  // Signature line 40 pt below (room to sign by hand), then name, role and date lines under it.
  const firmasAlto = 40 + 39 + 4;
  // The note and the signatures it introduces always land on the same page.
  asegurar(nota.length * notaLinea + 12 + firmasAlto);
  nota.forEach((l) => {
    texto(l, M, y - notaSize, helv, notaSize, INK);
    y -= notaLinea;
  });
  y -= 12;

  const gap = 20;
  const bloqueAncho = (CONTENT_W - 2 * gap) / 3;
  const aprobado = inc.estado === "aprobado" || inc.estado === "cobrado";
  const bloques: { rol: string; nombre: string; detalle?: string }[] = [
    { rol: "Elaborado por · Tecnología", nombre: s(inc.creadoPor) },
    {
      rol: "Aprobado por · Recursos Humanos",
      nombre: aprobado ? s(inc.resueltoPor) : "",
      detalle: aprobado && inc.resueltoAt ? s(`el ${fechaCortaActa(inc.resueltoAt)}`) : undefined,
    },
    { rol: "Enterado · Colaborador", nombre },
  ];
  const lineaY = y - 40;
  bloques.forEach((b, i) => {
    const bx = M + i * (bloqueAncho + gap);
    const cx = bx + bloqueAncho / 2;
    const centrado = (t: string, yy: number, font: PDFFont, size: number, color: RGB) => {
      const linea = recortar(t, font, size, bloqueAncho);
      texto(linea, cx - font.widthOfTextAtSize(linea, size) / 2, yy, font, size, color);
    };
    page.drawLine({ start: { x: bx + 6, y: lineaY }, end: { x: bx + bloqueAncho - 6, y: lineaY }, thickness: 0.7, color: GREY });
    centrado(b.nombre, lineaY - 14, bold, 9.5, INK);
    centrado(s(b.rol), lineaY - 26, helv, 8, GREY);
    if (b.detalle) centrado(b.detalle, lineaY - 39, bold, 8, TEAL);
  });

  // ── Footer on every page, once the page count is known ────────────────────
  const paginas = doc.getPages();
  const pie = s(`${inc.empresa} · Departamento de Tecnología · Documento generado desde Inventario TI`);
  paginas.forEach((p, i) => {
    const derechaPie = `${numero} · Página ${i + 1} de ${paginas.length}`;
    const derechaW = helv.widthOfTextAtSize(derechaPie, 7.5);
    p.drawLine({ start: { x: M, y: FOOTER_Y + 11 }, end: { x: W - M, y: FOOTER_Y + 11 }, thickness: 0.5, color: RULE });
    p.drawText(recortar(pie, helv, 7.5, CONTENT_W - derechaW - 16), { x: M, y: FOOTER_Y, size: 7.5, font: helv, color: GREY });
    p.drawText(derechaPie, { x: W - M - derechaW, y: FOOTER_Y, size: 7.5, font: helv, color: GREY });
  });

  return doc.save();
}
