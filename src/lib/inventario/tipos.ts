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
  | "archivado"
  // Venta de activos (2026-12-01): only that module moves an asset into these.
  | "publicado"
  | "vendido";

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

/**
 * A catalog model (user, 2026-12-01): assets pick one so the same equipment
 * is named the same way everywhere, and its photo shows on the act.
 */
export interface Modelo {
  id: string;
  nombre: string;
  fabricante: string | null;
  categoriaId: string | null;
  numeroModelo: string | null;
  /** Short-lived signed URL of the photo (private bucket); null = no photo. */
  fotoUrl: string | null;
  notas: string | null;
  /** How many assets use it (it can only be deleted at 0). */
  activos: number;
}

export interface Activo {
  id: string;
  etiqueta: string;
  nombre: string;
  /** The catalog model; null = none linked (then `modelo` is free text). */
  modeloId: string | null;
  /** The model's name as text: the catalog model's name when linked. */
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
  /** Signed URL of the model's photo as it was when the line was added; null = none. */
  fotoUrl?: string | null;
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
  /** "Autorizar": approves or rejects payroll charges (Recursos Humanos). */
  autorizar: boolean;
}

// ── Incidents and payroll charges (Fase 3, user 2026-12-01) ─────────────

export type TipoIncidente = "dano" | "robo" | "perdida";
export type EstadoIncidente = "borrador" | "rrhh" | "aprobado" | "rechazado" | "cobrado";
export type BaseCobro = "libros" | "estimado";

export interface Incidente {
  id: string;
  numero: string;
  tipo: TipoIncidente;
  estado: EstadoIncidente;
  /** YYYY-MM-DD */
  fechaIncidente: string;
  descripcion: string;
  activoId: string;
  activo: {
    etiqueta: string;
    nombre: string;
    modelo: string | null;
    categoria: string | null;
    identificacion: string | null;
    costo: number | null;
    fechaCompra: string | null;
    vidaUtilMeses: number | null;
  };
  contactoId: string | null;
  persona: { nombre: string; puesto: string | null; departamento: string | null; empresa: string | null } | null;
  /** The company named on the charge request (the asset's, else the person's). */
  empresa: string;
  base: BaseCobro;
  valorLibros: number;
  montoEstimado: number | null;
  justificacion: string | null;
  /** 100, 50 or 0 */
  porcentaje: number;
  /** 1, 2, 3 or 6 */
  cuotas: number;
  total: number;
  evidencias: { id: string; nombre: string; esDenuncia: boolean }[];
  creadoPor: string;
  creadoAt: string;
  enviadoAt: string | null;
  resueltoPor: string | null;
  resueltoAt: string | null;
  motivoRechazo: string | null;
  cobradoAt: string | null;
}
