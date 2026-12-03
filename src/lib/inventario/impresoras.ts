// Impresoras (user, 2026-12-02): pure rules and texts of the printer
// monitoring — toner / ink levels read by the agent over SNMP, the alerts
// and the quotes sent to suppliers by WhatsApp or email. No server or React
// imports, so the screen, the server actions, the agent API and the daily
// email all use the same rules.

export type TipoSuministro = "toner" | "tinta" | "tambor" | "residuos" | "otro";
export type ColorSuministro = "negro" | "cian" | "magenta" | "amarillo";
export type EstadoImpresora = "lista" | "imprimiendo" | "calentando" | "advertencia" | "error" | "desconocido";
export type CanalCotizacion = "whatsapp" | "correo";
export type EstadoCotizacion = "enviada" | "cotizada" | "comprada" | "cancelada";
export type MonedaCotizacion = "DOP" | "USD";

export const TIPOS_SUMINISTRO: TipoSuministro[] = ["toner", "tinta", "tambor", "residuos", "otro"];
export const COLORES_SUMINISTRO: ColorSuministro[] = ["negro", "cian", "magenta", "amarillo"];
export const ESTADOS_IMPRESORA: EstadoImpresora[] = ["lista", "imprimiendo", "calentando", "advertencia", "error", "desconocido"];

/** Default alert threshold (%) and the allowed range. */
export const UMBRAL_POR_DEFECTO = 15;
export const UMBRAL_MIN = 1;
export const UMBRAL_MAX = 90;
/** How often the agent reads every printer (minutes). */
export const INTERVALO_LECTURA_MIN = 30;
/** A printer without a successful reading for longer than this is "Sin respuesta". */
export const HORAS_SIN_RESPUESTA = 24;

/** Swatch / bar color of each colorant; other supplies are gray. */
export const COLOR_HEX: Record<ColorSuministro, string> = {
  negro: "#111827",
  cian: "#06B6D4",
  magenta: "#DB2777",
  amarillo: "#EAB308",
};
export const COLOR_OTRO = "#9CA3AF";

export const ETIQUETA_COLOR: Record<ColorSuministro, string> = { negro: "Negro", cian: "Cian", magenta: "Magenta", amarillo: "Amarillo" };
export const ETIQUETA_TIPO: Record<TipoSuministro, string> = { toner: "Tóner", tinta: "Tinta", tambor: "Tambor", residuos: "Residuos", otro: "Otro" };
export const ETIQUETA_ESTADO_IMPRESORA: Record<EstadoImpresora, string> = {
  lista: "Lista",
  imprimiendo: "Imprimiendo",
  calentando: "Calentando",
  advertencia: "Advertencia",
  error: "Error",
  desconocido: "Estado desconocido",
};

export const ESTADOS_COTIZACION: Record<EstadoCotizacion, { label: string; tono: "info" | "warn" | "ok" | "grey" }> = {
  enviada: { label: "Enviada", tono: "info" },
  cotizada: { label: "Cotizada", tono: "warn" },
  comprada: { label: "Comprada", tono: "ok" },
  cancelada: { label: "Cancelada", tono: "grey" },
};
export const CANALES_COTIZACION: Record<CanalCotizacion, string> = { whatsapp: "WhatsApp", correo: "Correo" };
/** A quote still waiting for an answer or a purchase: its supplies are "En cotización". */
export const COTIZACION_ABIERTA: EstadoCotizacion[] = ["enviada", "cotizada"];

// ── Shapes shared by the server and the screen ───────────────────────────

export interface Suministro {
  indice: number;
  nombre: string;
  tipo: TipoSuministro;
  color: ColorSuministro | null;
  porcentaje: number | null;
  nivel: number | null;
  capacidad: number | null;
  /** The warehouse item (inv_stock_items, consumible) of this cartridge, when linked. */
  stockItemId?: string | null;
}

export interface Impresora {
  /** The inventory asset (inv_activos.id). */
  activoId: string;
  etiqueta: string;
  nombre: string;
  modelo: string | null;
  fabricante: string | null;
  serie: string | null;
  empresa: string | null;
  ip: string;
  comunidad: string;
  ubicacionId: string | null;
  ubicacion: string | null;
  contactoId: string | null;
  persona: string | null;
  proveedorId: string | null;
  proveedor: string | null;
  umbral: number;
  activa: boolean;
  ultimaLecturaAt: string | null;
  ultimaRespuestaAt: string | null;
  enLinea: boolean | null;
  estado: string | null;
  alertas: string[];
  modeloReportado: string | null;
  serieReportada: string | null;
  contadorPaginas: number | null;
  error: string | null;
  createdAt: string;
  /** Inactive printers: when "Dejar de monitorear" was used (its inventory event), when known. */
  desactivadaAt?: string | null;
  suministros: Suministro[];
}

export interface Proveedor {
  id: string;
  nombre: string;
  contacto: string | null;
  whatsapp: string | null;
  correo: string | null;
  notas: string | null;
  activo: boolean;
}

/** One line of a quote, as stored in inv_cotizaciones.items. */
export interface ItemCotizacion {
  activo_id: string;
  impresora: string;
  modelo: string | null;
  suministro_indice: number;
  suministro: string;
  porcentaje: number | null;
  cantidad: number;
}

export interface Cotizacion {
  id: string;
  proveedorId: string;
  proveedor: string;
  canal: CanalCotizacion;
  estado: EstadoCotizacion;
  items: ItemCotizacion[];
  mensaje: string;
  monto: number | null;
  moneda: MonedaCotizacion | null;
  notas: string | null;
  creadoPor: string | null;
  createdAt: string;
  actualizadoAt: string;
}

/** A consumable of the warehouse (toner, ink, drum…) a supply can be linked to. */
export interface TonerStock {
  id: string;
  nombre: string;
  modelo: string | null;
  compatibleCon: string | null;
  total: number;
  minimo: number;
  activo: boolean;
  /** Printer model keys it fits (claveModelo): every printer of those models uses it (migration 20261203120000). */
  modelosImpresora?: string[];
  /** The colorant it is (null: says none, e.g. a mono toner). */
  colorToner?: ColorSuministro | null;
  /** Toner, ink or drum (null: not said). */
  tipoSuministro?: "toner" | "tinta" | "tambor" | null;
}

/** A cartridge change detected from the readings (inv_impresora_cambios). */
export interface CambioToner {
  id: string;
  activoId: string;
  indice: number;
  suministro: string;
  stockItemId: string | null;
  porcentajeAntes: number | null;
  porcentajeDespues: number | null;
  contadorPaginas: number | null;
  paginasRendidas: number | null;
  detectadoAt: string;
  movimientoId: string | null;
  /** The exit was recorded without units on hand (or without a linked item). */
  sinExistencia: boolean;
  /** When TI registered the missing entry. */
  regularizadoAt: string | null;
}

/** A zone (inv_ubicaciones). */
export interface Zona {
  id: string;
  nombre: string;
  descripcion?: string | null;
}

export interface PermisosImpresoras {
  ver: boolean;
  editar: boolean;
}

export interface DatosImpresoras {
  permisos: PermisosImpresoras;
  impresoras: Impresora[];
  proveedores: Proveedor[];
  cotizaciones: Cotizacion[];
  ubicaciones: Zona[];
  /** Warehouse consumables (toner, ink…) the supplies can be linked to. */
  stock: TonerStock[];
  /** Latest cartridge changes (newest first) plus every exit still without stock. */
  cambios: CambioToner[];
  /** Active Agenda contacts (responsible person). */
  contactos: { id: string; nombre: string; departamento: string | null }[];
  /** "Impresoras" assets not monitored yet (or no longer): they can be monitored by adding their IP. */
  activosSinMonitorear: { id: string; etiqueta: string; nombre: string; modelo: string | null }[];
  /** Who sends quotes from this session (signs the message; reply-to of the email). */
  solicitante: { nombre: string; email: string | null };
}

// ── Validation ────────────────────────────────────────────────────────────

/** Dotted IPv4 with each part 0–255 and no leading zeros ("192.168.30.136"). */
export function esIPv4(ip: string | null | undefined): boolean {
  const partes = (ip ?? "").trim().split(".");
  if (partes.length !== 4) return false;
  return partes.every((p) => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) <= 255);
}

/**
 * The WhatsApp number as wa.me wants it: digits only, with the country code.
 * Dominican numbers written with 10 digits (809 / 829 / 849) get the "1".
 * Empty → null.
 */
export function normalizarWhatsApp(v: string | null | undefined): string | null {
  const d = (v ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 10 && /^(809|829|849)/.test(d)) return `1${d}`;
  return d;
}

/** A normalized WhatsApp number wa.me can open (8 to 15 digits). */
export const whatsappValido = (d: string | null | undefined): boolean => /^[0-9]{8,15}$/.test(d ?? "");

export const correoValido = (c: string | null | undefined): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((c ?? "").trim());

export const umbralValido = (n: number): boolean => Number.isInteger(n) && n >= UMBRAL_MIN && n <= UMBRAL_MAX;

// ── Levels and state ──────────────────────────────────────────────────────

/** 'bajo' at or under the threshold, 'desconocido' when the printer gives no %. */
export function estadoSuministro(porcentaje: number | null | undefined, umbral: number): "bajo" | "ok" | "desconocido" {
  if (porcentaje === null || porcentaje === undefined || !Number.isFinite(porcentaje)) return "desconocido";
  return porcentaje <= umbral ? "bajo" : "ok";
}

/**
 * No successful reading for more than 24 h. A printer never read counts from
 * when it was added (`creadaAt`); without that date it already counts.
 */
export function impresoraSinRespuesta(ultimaRespuestaAt: string | null | undefined, ahora: Date | number = Date.now(), creadaAt?: string | null): boolean {
  const desde = ultimaRespuestaAt ?? creadaAt ?? null;
  if (!desde) return true;
  const t = Date.parse(desde);
  if (Number.isNaN(t)) return true;
  const ms = typeof ahora === "number" ? ahora : ahora.getTime();
  return ms - t > HORAS_SIN_RESPUESTA * 3_600_000;
}

/** The agent should read it now: never read, or the IP / community changed after the last reading. */
export function leerYa(ultimaLecturaAt: string | null | undefined, actualizadoAt: string | null | undefined): boolean {
  if (!ultimaLecturaAt) return true;
  if (!actualizadoAt) return false;
  return Date.parse(actualizadoAt) > Date.parse(ultimaLecturaAt);
}

/** "hace un momento" / "hace 12 min" / "hace 3 h" / "hace 2 días". */
export function haceTexto(iso: string | null | undefined, ahora: number = Date.now()): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const min = Math.max(0, Math.floor((ahora - t) / 60_000));
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return `hace ${d} ${d === 1 ? "día" : "días"}`;
}

/** "En línea" / "Sin respuesta" / "Sin leer aún" for the card's dot. */
export function conexionImpresora(i: Pick<Impresora, "enLinea" | "ultimaLecturaAt" | "ultimaRespuestaAt" | "createdAt">, ahora: number = Date.now()): "en_linea" | "sin_respuesta" | "fuera_de_linea" | "sin_leer" {
  if (!i.ultimaLecturaAt) return impresoraSinRespuesta(null, ahora, i.createdAt) ? "sin_respuesta" : "sin_leer";
  if (impresoraSinRespuesta(i.ultimaRespuestaAt, ahora, i.createdAt)) return "sin_respuesta";
  return i.enLinea === false ? "fuera_de_linea" : "en_linea";
}

/** Where the printer is, for cards and messages: its zone, else its responsible person. */
export const zonaImpresora = (i: Pick<Impresora, "ubicacion" | "persona">): string | null => i.ubicacion ?? i.persona ?? null;

// ── Quotes ────────────────────────────────────────────────────────────────

export const claveSuministro = (activoId: string, indice: number): string => `${activoId}:${indice}`;

/** Supplies (activo:indice) already in an open quote, so they aren't asked twice. */
export function clavesEnCotizacion(cotizaciones: { estado: EstadoCotizacion; items: Pick<ItemCotizacion, "activo_id" | "suministro_indice">[] }[]): Set<string> {
  const claves = new Set<string>();
  for (const c of cotizaciones) {
    if (!COTIZACION_ABIERTA.includes(c.estado)) continue;
    for (const it of c.items ?? []) claves.add(claveSuministro(it.activo_id, Number(it.suministro_indice)));
  }
  return claves;
}

export function enCotizacionAbierta(
  cotizaciones: { estado: EstadoCotizacion; items: Pick<ItemCotizacion, "activo_id" | "suministro_indice">[] }[],
  activoId: string,
  indice: number,
): boolean {
  return clavesEnCotizacion(cotizaciones).has(claveSuministro(activoId, indice));
}

/** A low supply, flattened with its printer, for the alerts and the "Enviar a cotizar" flow. */
export interface SuministroBajo {
  clave: string;
  activoId: string;
  impresora: string;
  modelo: string | null;
  zona: string | null;
  empresa: string | null;
  proveedorId: string | null;
  indice: number;
  suministro: string;
  color: ColorSuministro | null;
  tipo: TipoSuministro;
  porcentaje: number;
  umbral: number;
  enCotizacion: boolean;
}

/** Supplies at or under the threshold on active printers, lowest first. */
export function suministrosBajos(impresoras: Impresora[], abiertas: Set<string>): SuministroBajo[] {
  const bajos: SuministroBajo[] = [];
  for (const i of impresoras) {
    if (!i.activa) continue;
    for (const s of i.suministros) {
      if (estadoSuministro(s.porcentaje, i.umbral) !== "bajo") continue;
      const clave = claveSuministro(i.activoId, s.indice);
      bajos.push({
        clave,
        activoId: i.activoId,
        impresora: i.nombre,
        modelo: i.modelo ?? i.modeloReportado,
        zona: zonaImpresora(i),
        empresa: i.empresa,
        proveedorId: i.proveedorId,
        indice: s.indice,
        suministro: s.nombre,
        color: s.color,
        tipo: s.tipo,
        porcentaje: s.porcentaje as number,
        umbral: i.umbral,
        enCotizacion: abiertas.has(clave),
      });
    }
  }
  return bajos.sort((a, b) => a.porcentaje - b.porcentaje || a.impresora.localeCompare(b.impresora, "es"));
}

/** Items grouped by supplier (the order they first appear), the ones without supplier last. */
export function agruparPorProveedor<T extends { proveedorId: string | null }>(items: T[]): { proveedorId: string | null; items: T[] }[] {
  const grupos = new Map<string | null, T[]>();
  for (const it of items) {
    const lista = grupos.get(it.proveedorId) ?? [];
    lista.push(it);
    grupos.set(it.proveedorId, lista);
  }
  return [...grupos.entries()]
    .map(([proveedorId, lista]) => ({ proveedorId, items: lista }))
    .sort((a, b) => Number(a.proveedorId === null) - Number(b.proveedorId === null));
}

export interface ItemMensaje {
  impresora: string;
  modelo: string | null;
  zona: string | null;
  empresa?: string | null;
  suministro: string;
  porcentaje: number | null;
  cantidad: number;
}

/** The pre-written quote request (Spanish), editable before sending. */
export function mensajeCotizacion(input: { proveedor?: { nombre: string; contacto?: string | null } | null; solicitante: string; items: ItemMensaje[] }): string {
  const saludo = input.proveedor?.contacto?.trim() || input.proveedor?.nombre?.trim();
  const lineas: string[] = [];
  lineas.push(saludo ? `Hola, ${saludo}. Buen día.` : "Hola, buen día.");
  lineas.push("");
  lineas.push(
    input.items.length === 1
      ? "Les escribimos del Departamento de Tecnología para solicitar cotización del siguiente suministro:"
      : "Les escribimos del Departamento de Tecnología para solicitar cotización de los siguientes suministros:",
  );
  lineas.push("");
  input.items.forEach((it, n) => {
    const cantidad = Math.max(1, Math.floor(it.cantidad || 1));
    lineas.push(`${n + 1}. ${it.suministro} — cantidad: ${cantidad}`);
    const impresora = it.modelo && it.modelo.trim() && it.modelo.trim() !== it.impresora.trim() ? `${it.impresora} (${it.modelo.trim()})` : it.impresora;
    lineas.push(`   Impresora: ${impresora}`);
    const donde = [it.empresa, it.zona].filter((x): x is string => !!x && !!x.trim()).join(" · ");
    if (donde) lineas.push(`   Ubicación: ${donde}`);
    lineas.push(`   Nivel actual: ${it.porcentaje === null || it.porcentaje === undefined ? "desconocido" : `${it.porcentaje} %`}`);
  });
  lineas.push("");
  lineas.push("Quedamos atentos a su cotización. Gracias.");
  lineas.push("");
  lineas.push(`Solicitado por: ${input.solicitante.trim() || "Departamento de Tecnología"}`);
  return lineas.join("\n");
}

/** https://wa.me/<digits>?text=<message> (opens WhatsApp with the message written; nothing is sent by the portal). */
export function enlaceWhatsApp(telefono: string, texto: string): string {
  const d = normalizarWhatsApp(telefono) ?? "";
  return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`;
}

/** Allowed state changes: enviada → cotizada → comprada / cancelada; closed quotes stay closed. */
export function transicionCotizacion(de: EstadoCotizacion, a: EstadoCotizacion): boolean {
  if (de === a) return de === "cotizada";
  if (de === "enviada") return a === "cotizada" || a === "comprada" || a === "cancelada";
  if (de === "cotizada") return a === "comprada" || a === "cancelada";
  return false;
}

// ── Summary and alerts ────────────────────────────────────────────────────

export interface ResumenImpresoras {
  monitoreadas: number;
  enLinea: number;
  sinRespuesta: number;
  tonerBajo: number;
  /** Low supplies not in an open quote yet. */
  porCotizar: number;
  cotizacionesAbiertas: number;
}

export function resumenImpresoras(impresoras: Impresora[], cotizaciones: Cotizacion[], ahora: number = Date.now()): ResumenImpresoras {
  const activas = impresoras.filter((i) => i.activa);
  const abiertas = clavesEnCotizacion(cotizaciones);
  const bajos = suministrosBajos(activas, abiertas);
  return {
    monitoreadas: activas.length,
    enLinea: activas.filter((i) => conexionImpresora(i, ahora) === "en_linea").length,
    sinRespuesta: activas.filter((i) => impresoraSinRespuesta(i.ultimaRespuestaAt, ahora, i.createdAt)).length,
    tonerBajo: bajos.length,
    porCotizar: bajos.filter((b) => !b.enCotizacion).length,
    cotizacionesAbiertas: cotizaciones.filter((c) => COTIZACION_ABIERTA.includes(c.estado)).length,
  };
}

/** The texts of the printer alerts (panel and daily email). */
export function detalleTonerBajo(b: Pick<SuministroBajo, "suministro" | "porcentaje" | "umbral" | "enCotizacion">): string {
  return [b.suministro, `${b.porcentaje} %`, `alerta al ${b.umbral} %`, b.enCotizacion && "En cotización"].filter(Boolean).join(" · ");
}

export function detalleSinRespuesta(i: Pick<Impresora, "ip" | "ultimaRespuestaAt" | "error">, ahora: number = Date.now()): string {
  const desde = i.ultimaRespuestaAt ? `Última lectura correcta ${haceTexto(i.ultimaRespuestaAt, ahora)}` : "Nunca ha respondido";
  return [desde, i.ip, i.error].filter(Boolean).join(" · ");
}

/** "123,456" pages with the Dominican thousands separator. */
export const formatoPaginas = (n: number | null | undefined): string | null => (n === null || n === undefined ? null : new Intl.NumberFormat("es-DO").format(n));
