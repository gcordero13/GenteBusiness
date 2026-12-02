// What goes on a person's ID badge (Carnetización), built from their Agenda
// contact plus the per-person display overrides Gestión Humana may set, and
// whether the last printed badge is still current.

export interface ContactoCarnet {
  id: string;
  /** contacts.first_name — one or more first names. */
  nombres: string;
  /** contacts.last_name — usually both surnames. */
  apellidos: string;
  puesto: string | null;
  departamento: string | null;
  empresaId: string | null;
  empresa: string | null;
  fotoUrl: string | null;
}

/** Per-person overrides (carnet_ajustes_persona); null or blank = use the Agenda's value. */
export interface AjustePersona {
  nombre: string | null;
  apellidos: string | null;
  puesto: string | null;
  departamento: string | null;
}

/** The text and photo actually printed. */
export interface DatosCarnet {
  nombre: string;
  apellidos: string;
  puesto: string;
  departamento: string;
  fotoUrl: string | null;
  empresaId: string | null;
}

/** The snapshot stored with each issued badge (carnets row). */
export interface EmisionCarnet extends DatosCarnet {
  emitidoAt: string;
}

export type EstadoCarnet = "sin_carnet" | "emitido" | "desactualizado";

export const ESTADOS_CARNET: Record<EstadoCarnet, { label: string; tono: "neutral" | "ok" | "warn" }> = {
  sin_carnet: { label: "Sin carnet", tono: "neutral" },
  emitido: { label: "Emitido", tono: "ok" },
  desactualizado: { label: "Desactualizado", tono: "warn" },
};

export type AvisoCarnet = "sin_foto" | "foto_formato" | "sin_puesto" | "sin_departamento" | "nombre_largo" | "puesto_largo";

export const TEXTO_AVISO: Record<AvisoCarnet, string> = {
  sin_foto: "Sin foto en la Agenda: el carnet saldrá con una silueta.",
  foto_formato: "La foto no es JPG ni PNG y no se puede imprimir; súbela de nuevo en JPG o PNG.",
  sin_puesto: "Sin puesto en la Agenda.",
  sin_departamento: "Sin departamento en la Agenda.",
  nombre_largo: "El nombre no cabe completo ni con la letra al mínimo; acórtalo en «Texto del carnet».",
  puesto_largo: "El puesto no cabe completo; acórtalo en «Texto del carnet».",
};

export type MotivoCarnet = "nuevo" | "reposicion_perdida" | "reposicion_dano" | "cambio_datos" | "otro";

export const MOTIVOS_CARNET: Record<MotivoCarnet, string> = {
  nuevo: "Nuevo ingreso",
  reposicion_perdida: "Reposición por pérdida",
  reposicion_dano: "Reposición por daño",
  cambio_datos: "Cambio de datos",
  otro: "Otro",
};

export function esMotivo(valor: unknown): valor is MotivoCarnet {
  return typeof valor === "string" && valor in MOTIVOS_CARNET;
}

// Typographic characters people paste from Word, mapped to what the card's
// fonts (WinAnsi / Latin-1) can print; accented Spanish letters are kept.
const SUSTITUTOS: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "…": "...",
  " ": " ",
};

/**
 * Text safe to print: NFC (so "é" typed as e + accent stays one letter the
 * font has), typographic quotes and dashes replaced, anything outside Latin-1
 * (emoji, other scripts) dropped, spaces collapsed.
 */
export function limpiarTexto(texto: string | null | undefined): string {
  return [...(texto ?? "").normalize("NFC")]
    .map((ch) => SUSTITUTOS[ch] ?? ch)
    .join("")
    .replace(/[^\x20-\x7e\xa1-\xff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PARTICULAS = new Set(["de", "del", "la", "las", "los", "y", "e", "da", "di", "van", "von"]);

function capitalizarPalabra(palabra: string): string {
  return palabra
    .split("-")
    .map((p) => (p ? p.charAt(0).toLocaleUpperCase("es") + p.slice(1).toLocaleLowerCase("es") : p))
    .join("-");
}

/**
 * "CARMEN RAFELINA" or "carmen rafelina" → "Carmen Rafelina" (particles like
 * "de la" stay lowercase). Names already typed in mixed case are left exactly
 * as written: they may carry intended capitals ("McKenzie", "De Los Santos").
 */
export function capitalizarNombre(texto: string): string {
  const t = limpiarTexto(texto);
  if (!t || (t !== t.toLocaleUpperCase("es") && t !== t.toLocaleLowerCase("es"))) return t;
  return t
    .split(" ")
    .map((w, i) => (i > 0 && PARTICULAS.has(w.toLocaleLowerCase("es")) ? w.toLocaleLowerCase("es") : capitalizarPalabra(w)))
    .join(" ");
}

const usar = (ajuste: string | null | undefined, agenda: string) => {
  const a = limpiarTexto(ajuste);
  return a || agenda;
};

/** The badge's data: the Agenda's, with each non-blank override taking its place. */
export function datosCarnet(contacto: ContactoCarnet, ajuste: AjustePersona | null): DatosCarnet {
  return {
    nombre: usar(ajuste?.nombre, capitalizarNombre(contacto.nombres)),
    apellidos: usar(ajuste?.apellidos, capitalizarNombre(contacto.apellidos)),
    puesto: usar(ajuste?.puesto, limpiarTexto(contacto.puesto)),
    departamento: usar(ajuste?.departamento, limpiarTexto(contacto.departamento)),
    fotoUrl: contacto.fotoUrl?.trim() || null,
    empresaId: contacto.empresaId,
  };
}

/** The Agenda's own values, for "Restaurar desde la Agenda". */
export function datosAgenda(contacto: ContactoCarnet): Omit<DatosCarnet, "fotoUrl" | "empresaId"> {
  return {
    nombre: capitalizarNombre(contacto.nombres),
    apellidos: capitalizarNombre(contacto.apellidos),
    puesto: limpiarTexto(contacto.puesto),
    departamento: limpiarTexto(contacto.departamento),
  };
}

/** pdf-lib embeds only JPG and PNG; a photo saved as anything else can't be printed. */
export function fotoImprimible(url: string | null): boolean {
  if (!url) return false;
  const ruta = url.split(/[?#]/)[0].toLowerCase();
  const ext = ruta.match(/\.([a-z0-9]+)$/)?.[1];
  // No extension: we can't tell from the URL, so assume it's fine (the PDF falls back to the silhouette).
  return !ext || ext === "jpg" || ext === "jpeg" || ext === "png" || ext === "jfif";
}

/** Photos under this size print visibly soft on a 300 dpi card printer (the frame is ~24 × 29 mm). */
export const FOTO_MINIMA = { ancho: 280, alto: 340 };

export function fotoBajaResolucion(ancho: number, alto: number): boolean {
  return ancho < FOTO_MINIMA.ancho || alto < FOTO_MINIMA.alto;
}

/** Warnings that don't depend on the layout (the layout ones come from the scene: nombre_largo, puesto_largo). */
export function avisosDatos(datos: DatosCarnet): AvisoCarnet[] {
  const avisos: AvisoCarnet[] = [];
  if (!datos.fotoUrl) avisos.push("sin_foto");
  else if (!fotoImprimible(datos.fotoUrl)) avisos.push("foto_formato");
  if (!datos.puesto) avisos.push("sin_puesto");
  if (!datos.departamento) avisos.push("sin_departamento");
  return avisos;
}

const igual = (a: string | null | undefined, b: string | null | undefined) => limpiarTexto(a) === limpiarTexto(b);

/**
 * Sin carnet → never issued. Desactualizado → what would print today differs
 * from the last issued badge (name, position, department, photo or company).
 * A change of the company's design alone doesn't count: the person's badge
 * still says the right thing.
 */
export function estadoCarnet(actual: DatosCarnet, ultimo: EmisionCarnet | null): EstadoCarnet {
  if (!ultimo) return "sin_carnet";
  const mismo =
    igual(actual.nombre, ultimo.nombre) &&
    igual(actual.apellidos, ultimo.apellidos) &&
    igual(actual.puesto, ultimo.puesto) &&
    igual(actual.departamento, ultimo.departamento) &&
    (actual.fotoUrl ?? "") === (ultimo.fotoUrl ?? "") &&
    (actual.empresaId ?? "") === (ultimo.empresaId ?? "");
  return mismo ? "emitido" : "desactualizado";
}
