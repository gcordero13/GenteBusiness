import {
  LineCapStyle,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFOperator,
  PDFOperatorNames,
  StandardFonts,
  appendBezierCurve,
  clip,
  closePath,
  concatTransformationMatrix,
  drawObject,
  endPath,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSpacing,
  setFillingRgbColor,
  setGraphicsState,
  setLineCap,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import { ALTO, ANCHO, construirEscena, rectRedondeado, type Elemento, type Seg, type TextoCarnet } from "./geometria";
import { type MarcaCarnet, type OpcionCarnet } from "./diseno";
import { analizarLogo, dimensionesJpeg, formatoImagen, orientacionJpeg, type LogoAnalizado } from "./imagen";

// The badges as a PDF for a PVC card printer: one CR80 page per card
// (53.98 × 85.60 mm, portrait), full bleed, everything vector except the
// photo and the logo. It draws exactly the scene the on-screen preview draws
// (geometria.ts).

export interface CarnetRender {
  texto: TextoCarnet;
  empresa: string;
  marca: MarcaCarnet;
  opcion: OpcionCarnet;
  /** JPG or PNG bytes; anything else (or null) prints the silhouette. */
  foto: Uint8Array | null;
  /** The company logo. Pass the SAME array for cards of the same company: it's analyzed and embedded once. */
  logo: Uint8Array | null;
}

export interface OpcionesCarnetPdf {
  titulo?: string;
}

const K = 72 / 25.4; // mm → pt
const ALTO_PT = ALTO * K;
const X = (x: number) => x * K;
const Y = (y: number) => ALTO_PT - y * K;

function color(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
}

function trazar(d: Seg[]): PDFOperator[] {
  return d.map((s) => {
    switch (s[0]) {
      case "M":
        return moveTo(X(s[1]), Y(s[2]));
      case "L":
        return lineTo(X(s[1]), Y(s[2]));
      case "C":
        return appendBezierCurve(X(s[1]), Y(s[2]), X(s[3]), Y(s[4]), X(s[5]), Y(s[6]));
      default:
        return closePath();
    }
  });
}

interface LogoPdf {
  analizado: LogoAnalizado;
  color: PDFImage | null;
  /** The same logo as a white silhouette (white pixels + the logo's own alpha as soft mask). */
  blanco: PDFRef | null;
}

interface FotoPdf {
  imagen: PDFImage;
  orientacion: number;
}

/** Per-page drawing helpers (resources such as opacity states and gradients are page-local). */
class Lienzo {
  private estados = new Map<number, PDFName>();
  private sombreados = 0;
  constructor(
    private doc: PDFDocument,
    private page: PDFPage,
    private fuentes: { normal: PDFFont; negrita: PDFFont },
  ) {}

  private ops(...o: PDFOperator[]) {
    this.page.pushOperators(...o);
  }

  private opacidad(o: number | undefined): PDFOperator[] {
    if (o === undefined || o >= 1) return [];
    let nombre = this.estados.get(o);
    if (!nombre) {
      nombre = this.page.node.newExtGState("GS", this.doc.context.obj({ Type: "ExtGState", ca: o, CA: o }));
      this.estados.set(o, nombre);
    }
    return [setGraphicsState(nombre)];
  }

  private recorte(d: Seg[] | undefined): PDFOperator[] {
    return d ? [...trazar(d), clip(), endPath()] : [];
  }

  /** A true vector axial gradient (PDF shading type 2), the same math as the SVG linearGradient. */
  private sombreado(g: { x1: number; y1: number; x2: number; y2: number; de: string; a: string }): PDFName {
    const ref = this.doc.context.register(
      this.doc.context.obj({
        ShadingType: 2,
        ColorSpace: "DeviceRGB",
        Coords: [X(g.x1), Y(g.y1), X(g.x2), Y(g.y2)],
        Function: { FunctionType: 2, Domain: [0, 1], C0: color(g.de), C1: color(g.a), N: 1 },
        Extend: [true, true],
      }),
    );
    const { Resources } = this.page.node.normalizedEntries();
    let dict = Resources.lookupMaybe(PDFName.of("Shading"), PDFDict);
    if (!dict) {
      dict = this.doc.context.obj({});
      Resources.set(PDFName.of("Shading"), dict);
    }
    const nombre = PDFName.of(`Sh${++this.sombreados}`);
    dict.set(nombre, ref);
    return nombre;
  }

  forma(e: Extract<Elemento, { tipo: "forma" }>) {
    if (typeof e.pintura === "string") {
      this.ops(pushGraphicsState(), ...this.recorte(e.recorte), ...this.opacidad(e.opacidad), setFillingRgbColor(...color(e.pintura)), ...trazar(e.d), fill(), popGraphicsState());
      return;
    }
    const sh = this.sombreado(e.pintura);
    this.ops(
      pushGraphicsState(),
      ...this.recorte(e.recorte),
      ...this.opacidad(e.opacidad),
      ...trazar(e.d),
      clip(),
      endPath(),
      PDFOperator.of(PDFOperatorNames.ShadingFill, [sh]),
      popGraphicsState(),
    );
  }

  trazo(e: Extract<Elemento, { tipo: "trazo" }>) {
    this.ops(
      pushGraphicsState(),
      ...this.recorte(e.recorte),
      ...this.opacidad(e.opacidad),
      setStrokingRgbColor(...color(e.color)),
      setLineWidth(e.grosor * K),
      setLineCap(e.redondo ? LineCapStyle.Round : LineCapStyle.Butt),
      ...trazar(e.d),
      stroke(),
      popGraphicsState(),
    );
  }

  texto(e: Extract<Elemento, { tipo: "texto" }>) {
    const font = e.negrita ? this.fuentes.negrita : this.fuentes.normal;
    const seguro = [...e.texto]
      .filter((ch) => {
        try {
          font.encodeText(ch);
          return true;
        } catch {
          return false; // Never let one odd character break a whole batch.
        }
      })
      .join("");
    if (!seguro) return;
    if (e.espaciado) this.ops(setCharacterSpacing(e.espaciado * K));
    this.page.drawText(seguro, { x: X(e.x), y: Y(e.y), size: e.tam, font, color: rgb(...color(e.color)) });
    if (e.espaciado) this.ops(setCharacterSpacing(0));
  }

  foto(e: Extract<Elemento, { tipo: "foto" }>, foto: FotoPdf) {
    const { imagen, orientacion } = foto;
    const girada = orientacion >= 5; // 5..8 swap width and height
    const dw = girada ? imagen.height : imagen.width;
    const dh = girada ? imagen.width : imagen.height;
    // Cover: fill the frame, centered, cropping the overflow (same as SVG "xMidYMid slice").
    const s = Math.max(e.w / dw, e.h / dh);
    const DW = dw * s * K;
    const DH = dh * s * K;
    const L = X(e.x + (e.w - dw * s) / 2);
    const B = Y(e.y + (e.h - dh * s) / 2) - DH;
    const matriz: [number, number, number, number, number, number] =
      orientacion === 3
        ? [-DW, 0, 0, -DH, L + DW, B + DH]
        : orientacion === 6
          ? [0, -DH, DW, 0, L, B + DH]
          : orientacion === 8
            ? [0, DH, -DW, 0, L + DW, B]
            : [DW, 0, 0, DH, L, B];
    const nombre = this.page.node.newXObject("Foto", imagen.ref);
    this.ops(pushGraphicsState(), ...this.recorte(rectRedondeado(e.x, e.y, e.w, e.h, e.radio)), concatTransformationMatrix(...matriz), drawObject(nombre), popGraphicsState());
  }

  logo(e: Extract<Elemento, { tipo: "logo" }>, logo: LogoPdf) {
    const ref = e.variante === "blanco" && logo.blanco ? logo.blanco : logo.color?.ref;
    if (!ref) return;
    const { recorte, ancho, alto } = logo.analizado.info;
    // Scale so the visible part of the file lands exactly on the box; the trimmed margins fall outside the clip.
    const sx = e.w / recorte.w;
    const sy = e.h / recorte.h;
    const izquierda = e.x - recorte.x * sx;
    const arriba = e.y - recorte.y * sy;
    const nombre = this.page.node.newXObject("Logo", ref);
    this.ops(
      pushGraphicsState(),
      ...this.recorte([["M", e.x, e.y], ["L", e.x + e.w, e.y], ["L", e.x + e.w, e.y + e.h], ["L", e.x, e.y + e.h], ["Z"]]),
      concatTransformationMatrix(ancho * sx * K, 0, 0, alto * sy * K, X(izquierda), Y(arriba + alto * sy)),
      drawObject(nombre),
      popGraphicsState(),
    );
  }
}

async function prepararLogo(doc: PDFDocument, bytes: Uint8Array | null): Promise<LogoPdf | null> {
  const analizado = await analizarLogo(bytes).catch(() => null);
  if (!analizado || !analizado.info.usable || !bytes) return analizado ? { analizado, color: null, blanco: null } : null;
  let imagen: PDFImage | null = null;
  try {
    imagen = analizado.formato === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    imagen = null;
  }
  let blanco: PDFRef | null = null;
  const png = analizado.png;
  if (png && analizado.alfaBlanco) {
    const mascara = doc.context.flateStream(analizado.alfaBlanco, {
      Type: "XObject",
      Subtype: "Image",
      Width: png.ancho,
      Height: png.alto,
      BitsPerComponent: 8,
      ColorSpace: "DeviceGray",
      Decode: [0, 1],
    });
    const refMascara = doc.context.register(mascara);
    const blancos = new Uint8Array(png.ancho * png.alto * 3).fill(255);
    blanco = doc.context.register(
      doc.context.flateStream(blancos, {
        Type: "XObject",
        Subtype: "Image",
        Width: png.ancho,
        Height: png.alto,
        BitsPerComponent: 8,
        ColorSpace: "DeviceRGB",
        SMask: refMascara,
      }),
    );
  }
  if (!imagen) return { analizado: { ...analizado, info: { ...analizado.info, usable: false } }, color: null, blanco: null };
  return { analizado, color: imagen, blanco };
}

async function prepararFoto(doc: PDFDocument, bytes: Uint8Array | null): Promise<FotoPdf | null> {
  if (!bytes) return null;
  const formato = formatoImagen(bytes);
  try {
    if (formato === "jpg") {
      if (!dimensionesJpeg(bytes)) return null;
      return { imagen: await doc.embedJpg(bytes), orientacion: orientacionJpeg(bytes) };
    }
    if (formato === "png") return { imagen: await doc.embedPng(bytes), orientacion: 1 };
  } catch {
    // Corrupt file: the silhouette is printed instead.
  }
  return null;
}

/** All the cards, one page each, in order. */
export async function generarCarnetsPdf(cards: CarnetRender[], opciones: OpcionesCarnetPdf = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(opciones.titulo ?? "Carnets");
  doc.setCreator("Gente Sánchez Business");
  doc.setProducer("Gente Sánchez Business");
  const fuentes = {
    normal: await doc.embedFont(StandardFonts.Helvetica),
    negrita: await doc.embedFont(StandardFonts.HelveticaBold),
  };
  const logos = new Map<Uint8Array | null, Promise<LogoPdf | null>>();

  for (const card of cards) {
    if (!logos.has(card.logo)) logos.set(card.logo, prepararLogo(doc, card.logo));
    const logo = await logos.get(card.logo)!;
    const foto = await prepararFoto(doc, card.foto);
    const escena = construirEscena({
      texto: card.texto,
      tieneFoto: Boolean(foto),
      empresa: card.empresa,
      marca: card.marca,
      opcion: card.opcion,
      logo: logo?.analizado.info ?? null,
    });

    const page = doc.addPage([ANCHO * K, ALTO_PT]);
    // Printers use the trim box to know the card's edges; it's the whole page (full bleed).
    page.setTrimBox(0, 0, ANCHO * K, ALTO_PT);
    const lienzo = new Lienzo(doc, page, fuentes);
    for (const e of escena.elementos) {
      if (e.tipo === "forma") lienzo.forma(e);
      else if (e.tipo === "trazo") lienzo.trazo(e);
      else if (e.tipo === "texto") lienzo.texto(e);
      else if (e.tipo === "foto" && foto) lienzo.foto(e, foto);
      else if (e.tipo === "logo" && logo) lienzo.logo(e, logo);
    }
  }
  return doc.save();
}
