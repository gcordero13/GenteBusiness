// Shared shapes of the IT inventory (Fase 1, user 2026-12-01). The server
// actions build them from the inv_* tables; the pure rules and the UI use
// them. See docs/superpowers/specs/2026-12-01-inventario-ti-design.md.

export type EstadoActivo =
  | "disponible"
  | "asignado"
  | "pendiente"
  | "en_reparacion"
  | "danado"
  | "robado"
  | "archivado";

export type EstadoActa = "pendiente" | "firmado";
export type TipoActa = "entrega" | "devolucion";

export interface Categoria {
  id: string;
  nombre: string;
  vidaUtilMeses: number;
  icono: string;
}

export interface Ubicacion {
  id: string;
  nombre: string;
  esAlmacen: boolean;
}

export interface Empresa {
  id: string;
  nombre: string;
  logoUrl: string | null;
}

/** A person: an Agenda contact. */
export interface Contacto {
  id: string;
  nombre: string;
  email: string | null;
  puesto: string | null;
  extension: string | null;
  departamento: string | null;
  empresaId: string | null;
  empresa: string | null;
  activo: boolean;
  /** When they were deactivated (ISO), null while active. */
  inactivoDesde: string | null;
}

export interface Activo {
  id: string;
  etiqueta: string;
  nombre: string;
  modelo: string | null;
  fabricante: string | null;
  categoriaId: string | null;
  categoria: string | null;
  icono: string;
  vidaUtilMeses: number | null;
  serie: string | null;
  mac: string | null;
  imei: string | null;
  imei2: string | null;
  empresaId: string | null;
  empresa: string | null;
  ubicacionId: string | null;
  ubicacion: string | null;
  estado: EstadoActivo;
  contactoId: string | null;
  /** The holder's name, when it's a person. */
  persona: string | null;
  /** Assigned to a place instead of a person, e.g. "Puesto · Ext. 128". */
  puesto: string | null;
  asignadoAt: string | null;
  prestamoHasta: string | null;
  actaEntregaId: string | null;
  /** State of the act that delivered it to its current holder; null = no act (imported). */
  acuse: EstadoActa | null;
  fechaCompra: string | null;
  costo: number | null;
  garantiaMeses: number | null;
  ordenCompra: string | null;
  proveedor: string | null;
  notas: string | null;
}

export interface ActaResumen {
  id: string;
  numero: string;
  tipo: TipoActa;
  contactoId: string;
  persona: string;
  fecha: string;
  estado: EstadoActa;
  equipos: number;
}

export interface ActaItem {
  etiqueta: string;
  nombre: string;
  modelo: string | null;
  categoria: string | null;
  identificacion: string | null;
  asignadoAt: string | null;
  /** Delivery acts: when this line was signed (null = pending). Return acts: always null. */
  firmadoAt?: string | null;
}

/** Everything the act document and its PDF need. */
export interface ActaDocumento {
  id: string;
  numero: string;
  tipo: TipoActa;
  fecha: string;
  estado: EstadoActa;
  firmadoAt: string | null;
  notas: string | null;
  persona: { nombre: string; puesto: string | null; departamento: string | null; extension: string | null };
  empresa: string;
  tecnicoNombre: string;
  items: ActaItem[];
}

export interface PermisosInventario {
  ver: boolean;
  crear: boolean;
  editar: boolean;
  borrar: boolean;
  administrar: boolean;
}
