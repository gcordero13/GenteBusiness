import type { EstadoAgente } from "./reglas";
import type { EstadoCambio, PermisoPuerta, TipoCambio } from "./tipos";

// What the Control de acceso screen receives from cargarControlAcceso().

export interface PermisosAcceso {
  /** Look up cards, doors and history. */
  ver: boolean;
  /** Give a new card. */
  agregar: boolean;
  /** Change / withdraw doors, link to the Agenda, retry failed changes. */
  editar: boolean;
}

export interface CambioResumen {
  id: string;
  tipo: TipoCambio;
  estado: EstadoCambio;
  error: string | null;
  createdAt: string;
  agregar: PermisoPuerta[];
  quitar: number[];
}

export interface ContactoVinculado {
  id: string;
  nombre: string;
  departamento: string | null;
  activo: boolean;
  /** The Agenda photo (contacts.photo_url), shown as the person's avatar. */
  foto: string | null;
}

export interface PersonaAcceso {
  id: number;
  consumerNo: string | null;
  nombre: string;
  tarjeta: number | null;
  grupoId: number | null;
  grupo: string | null;
  vigenteDesde: string | null;
  vigenteHasta: string | null;
  contacto: ContactoVinculado | null;
  vinculo: "auto" | "manual" | null;
  permisos: PermisoPuerta[];
  /** A change waiting for (or being applied by) the agent. */
  cambioPendiente: CambioResumen | null;
  /** The person's latest change, when it failed and nothing came after it. */
  ultimoError: CambioResumen | null;
}

/** A new card queued and not yet created in N3000. */
export interface TarjetaNueva {
  cambioId: string;
  tarjeta: number;
  nombre: string;
  grupoId: number | null;
  contactoId: string | null;
  estado: EstadoCambio;
  agregar: PermisoPuerta[];
  createdAt: string;
}

export interface PuertaAcceso {
  id: number;
  controladoraId: number;
  numero: number;
  nombre: string;
  habilitada: boolean;
  /** People holding it now. */
  personas: number;
}

export interface ControladoraAcceso {
  id: number;
  numero: number | null;
  sn: number;
  ip: string | null;
  zona: string | null;
  estado: string | null;
  ultimaRespuestaAt: string | null;
  puertas: PuertaAcceso[];
}

export interface FilaHistorialAcceso {
  id: string;
  tipo: TipoCambio;
  estado: EstadoCambio;
  error: string | null;
  intentos: number;
  motivo: string | null;
  creadoPor: string | null;
  createdAt: string;
  aplicadoAt: string | null;
  tarjeta: number | null;
  personaId: number | null;
  nombre: string;
  agregar: PermisoPuerta[];
  quitar: number[];
}

export interface AgenteAcceso {
  estado: EstadoAgente;
  ultimaConexionAt: string | null;
  version: string | null;
  ultimoSnapshotAt: string | null;
}

export interface ContactoAcceso {
  id: string;
  nombre: string;
  departamento: string | null;
}

/** Deactivated in the Agenda but still holding doors (never withdrawn automatically). */
export interface DesactivadoConAcceso {
  personaId: number;
  nombre: string;
  tarjeta: number | null;
  contactoNombre: string;
  desactivadoAt: string | null;
  puertas: number;
  pendiente: boolean;
}

export interface DatosControlAcceso {
  permisos: PermisosAcceso;
  personas: PersonaAcceso[];
  nuevas: TarjetaNueva[];
  controladoras: ControladoraAcceso[];
  franjas: { id: number; nombre: string }[];
  /** Only "COLABORADORES…" groups (for new cards). */
  grupos: { id: number; nombre: string }[];
  agente: AgenteAcceso;
  historial: FilaHistorialAcceso[];
  /** Active Agenda people, for linking and new cards. */
  contactos: ContactoAcceso[];
  desactivados: DesactivadoConAcceso[];
}

export const ESTADOS_CAMBIO: Record<EstadoCambio, { label: string; tono: "warn" | "info" | "ok" | "bad" }> = {
  pendiente: { label: "Pendiente", tono: "warn" },
  aplicando: { label: "Aplicando", tono: "info" },
  aplicado: { label: "Aplicado", tono: "ok" },
  error: { label: "Error", tono: "bad" },
};

export const TIPOS_CAMBIO: Record<TipoCambio, string> = {
  nueva: "Nueva tarjeta",
  puertas: "Cambio de puertas",
  retirar: "Retiro de accesos",
};
