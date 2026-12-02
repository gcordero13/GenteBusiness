// Shapes of "Venta de activos" (user, 2026-12-01), shared by the server
// actions (src/app/(app)/venta-activos/actions.ts) and the screens.

import type { Condicion, OrigenVenta } from "./reglas";

export type { OrigenVenta };

export type EstadoPublicacion = "abierta" | "adjudicada" | "retirada";
export type EstadoSolicitud = "activa" | "retirada" | "ganadora" | "no_adjudicada" | "rechazada";
export type EstadoVenta = "por_aprobar" | "aprobada" | "rechazada" | "entregada" | "en_descuento";

export interface PermisosVenta {
  /** Catalog and own requests (every active employee). */
  ver: boolean;
  /** TI: publish, award, raffle, withdraw, prepare, deliver. */
  gestionar: boolean;
  /** Superuser: approve or reject sales. */
  aprobar: boolean;
  /** RRHH ("Autorizar" on Inventario de TI): register the payroll deduction. */
  rrhh: boolean;
  /**
   * Publisher ("Agregar", Fase C): upload and publish free articles, and
   * manage only the publications (and sales) they published themselves.
   */
  publicar: boolean;
}

/** An open publication as an employee sees it in the catalog. */
export interface PublicacionCatalogo {
  id: string;
  numero: string;
  /** Inventory equipment or a free article (Fase C). */
  origen: OrigenVenta;
  /** Null for an article (there's no inventory asset behind it). */
  activoId: string | null;
  /** The asset tag; null for an article. */
  etiqueta: string | null;
  /** The asset's name, or the article's title. */
  nombre: string;
  /** The inventory model; null for an article. */
  modelo: string | null;
  /** Inventory category, or the article's free-text category. */
  categoria: string | null;
  icono: string;
  /** Inventory: year of purchase. Article: the year its seller gave (e.g. a vehicle's model year). */
  anioCompra: number | null;
  /** The first photo (the cover), or null. */
  fotoUrl: string | null;
  /**
   * Signed URLs (1 h) of the publication's photos, in order. An inventory item
   * without its own photos falls back to its model's photo.
   */
  fotos: string[];
  /** True when `fotos` is the model's catalog shot (shown whole) instead of real photos (shown filling the frame). */
  fotosDelModelo: boolean;
  /** Article: where it is / where it is picked up. */
  ubicacion: string | null;
  condicion: Condicion;
  nota: string | null;
  precio: number;
  cuotasMax: number;
  /** YYYY-MM-DD */
  cierraEl: string;
  interesados: number;
  /** The viewer's active request on it, if any. */
  miSolicitud: { id: string; cuotas: number } | null;
}

export interface Interesado {
  solicitudId: string;
  contactoId: string;
  nombre: string;
  departamento: string | null;
  solicitadoAt: string;
  cuotas: number;
  estado: EstadoSolicitud;
}

export interface SorteoRegistro {
  semilla: string;
  algoritmo: string;
  realizadoAt: string;
  realizadoPor: string | null;
  participantes: { solicitudId: string; nombre: string; solicitadoAt: string }[];
  ganadorSolicitudId: string;
}

/** A publication with everything TI needs. */
export interface PublicacionAdmin extends Omit<PublicacionCatalogo, "miSolicitud"> {
  estado: EstadoPublicacion;
  /** Name of who published it. */
  publicadoPor: string | null;
  /** The viewer published it. */
  esMia: boolean;
  /** The viewer may manage it: TI always, a publisher only their own. */
  puedeGestionar: boolean;
  /** The stored photos (not the model fallback), so they can be removed or reordered. */
  fotosGestion: { id: string; url: string }[];
  costo: number | null;
  valorLibros: number | null;
  publicadoAt: string;
  /** Active requests first, then the rest (won, not awarded, withdrawn, rejected). */
  solicitudes: Interesado[];
  venta: { id: string; numero: string; estado: EstadoVenta } | null;
  sorteo: SorteoRegistro | null;
}

/** An inventory asset that may be published (available, archived or damaged, unassigned). */
export interface Elegible {
  activoId: string;
  etiqueta: string;
  nombre: string;
  modelo: string | null;
  categoria: string | null;
  icono: string;
  /** Inventory state: disponible | archivado | danado */
  estado: string;
  fotoUrl: string | null;
  fechaCompra: string | null;
  costo: number | null;
  valorLibros: number | null;
  precioSugerido: number | null;
  cuotasSugeridas: number;
}

export interface VentaResumen {
  id: string;
  numero: string;
  publicacionId: string;
  publicacionNumero: string;
  origen: OrigenVenta;
  /** Null for an article. */
  activoId: string | null;
  /** Null for an article. */
  etiqueta: string | null;
  nombre: string;
  modelo: string | null;
  contactoId: string;
  comprador: string;
  departamento: string | null;
  precio: number;
  cuotas: number;
  forma: "adjudicacion" | "sorteo";
  estado: EstadoVenta;
  creadaAt: string;
  aprobadaAt: string | null;
  entregadaAt: string | null;
  /** Signed URLs of the publication's photos (model photo fallback for inventory). */
  fotos: string[];
}

export interface MiSolicitudAbierta {
  solicitudId: string;
  publicacionId: string;
  nombre: string;
  modelo: string | null;
  precio: number;
  cuotas: number;
  cierraEl: string;
  solicitadoAt: string;
}

export interface MiCompra {
  ventaId: string;
  numero: string;
  origen: OrigenVenta;
  /** Signed URLs of the publication's photos (model photo fallback for inventory). */
  fotos: string[];
  nombre: string;
  modelo: string | null;
  precio: number;
  cuotas: number;
  estado: EstadoVenta;
  fecha: string;
}

export interface KpisVenta {
  publicados: number;
  solicitudes: number;
  porAprobar: number;
  vendidosAnio: number;
  /** Sum of the prices of sales delivered this year (recovered through payroll). */
  recuperadoAnio: number;
}

export interface DatosVenta {
  permisos: PermisosVenta;
  /** The viewer is an active Agenda contact, so they may ask to buy. */
  esColaborador: boolean;
  catalogo: PublicacionCatalogo[];
  misSolicitudes: MiSolicitudAbierta[];
  misCompras: MiCompra[];
  /**
   * For TI, approvers and publishers. A publisher who is neither TI nor an
   * approver only gets their own publications and the sales from them (KPIs
   * included) and no inventory to publish.
   */
  admin: {
    publicaciones: PublicacionAdmin[];
    elegibles: Elegible[];
    ventas: VentaResumen[];
    kpis: KpisVenta;
    ajustes: { porcentajeMinimo: number; diasCierre: number };
    /** Categories already in use (articles' and the inventory's), suggested when publishing an article. */
    categorias: string[];
    /** Companies that may sell an article (the seller on the acuse). */
    empresas: { id: string; nombre: string }[];
  } | null;
}

// ── Fase B ─────────────────────────────────────────────────────────────

/** Everything about one sale: the panel in Ventas and its acuse. */
export interface VentaDetalle extends VentaResumen {
  condicion: import("./reglas").Condicion;
  nota: string | null;
  categoria: string | null;
  /** Serial/IMEI/MAC of the asset; null for an article. */
  identificacion: string | null;
  /** The first photo, or null. */
  fotoUrl: string | null;
  /** Article: where it is picked up. */
  ubicacion: string | null;
  /** The asset's company: the seller on the acuse. */
  empresa: string;
  comprador: string;
  puesto: string | null;
  /** Preparation steps done: when and by whom. */
  checklist: Partial<Record<import("./reglas").PasoPreparacion, { hechoAt: string; por: string }>>;
  certificado: { nombre: string } | null;
  aprobadaPor: string | null;
  motivoRechazo: string | null;
  tecnicoNombre: string | null;
  firmaUrl: string | null;
  rrhhNombre: string | null;
  rrhhRegistradoAt: string | null;
  sorteo: SorteoRegistro | null;
  eventos: { id: string; tipo: string; detalle: string | null; quien: string | null; fecha: string }[];
  /** What the viewer may do with it. */
  puede: { aprobar: boolean; preparar: boolean; entregar: boolean; registrarDescuento: boolean };
}
