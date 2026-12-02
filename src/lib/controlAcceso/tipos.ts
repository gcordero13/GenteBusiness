// Control de acceso (N3000): the JSON contract between the portal and the
// agent on the N3000 server (access-agent/). Spanish snake_case, exactly as in
// docs/superpowers/plans/2026-12-02-control-acceso.md ("Shared contract") -
// the C# agent is built against it, so field names must not change.

export type TipoCambio = "nueva" | "puertas" | "retirar";
export type EstadoCambio = "pendiente" | "aplicando" | "aplicado" | "error";

/** A door a person holds, with its time profile (N3000 t_b_ControlSeg id; 1 = any time). */
export interface PermisoPuerta {
  puerta_id: number;
  franja_id: number;
}

/** What the agent receives for each change (GET /api/control-acceso/agente/cambios). */
export interface DatosCambioAgente {
  tarjeta: number;
  /** N3000 f_ConsumerID; absent for "nueva". */
  persona_id?: number;
  /** "nueva" only. */
  nombre?: string;
  /** "nueva" only (t_b_Group.f_GroupID). */
  grupo_id?: number;
  agregar: PermisoPuerta[];
  quitar: number[];
}

export interface CambioAgente {
  id: string;
  tipo: TipoCambio;
  /** Display name of the user who queued it (for N3000's operation log). */
  creado_por: string;
  datos: DatosCambioAgente;
}

export interface RespuestaCambios {
  cambios: CambioAgente[];
}

/** A person in scope as N3000 has it now (snapshot and result). */
export interface PersonaN3k {
  n3k_id: number;
  consumer_no: string | null;
  nombre: string;
  tarjeta: number | null;
  grupo_id: number | null;
  vigente_desde: string | null;
  vigente_hasta: string | null;
  /** Only the managed doors. */
  permisos: PermisoPuerta[];
}

/** POST /api/control-acceso/agente/resultado */
export interface ResultadoAgente {
  id: string;
  ok: boolean;
  error?: string | null;
  /** The person's current state in N3000; present when ok. */
  persona?: PersonaN3k | null;
}

export interface ControladoraN3k {
  n3k_id: number;
  numero: number | null;
  sn: number;
  ip: string | null;
  zona: string | null;
  responde: boolean;
}

export interface PuertaN3k {
  n3k_id: number;
  controladora_id: number;
  numero: number;
  nombre: string;
  habilitada: boolean;
}

export interface FranjaN3k {
  n3k_id: number;
  nombre: string;
}

export interface GrupoN3k {
  n3k_id: number;
  nombre: string;
}

/** POST /api/control-acceso/agente/snapshot */
export interface SnapshotAgente {
  version: string;
  controladoras: ControladoraN3k[];
  puertas: PuertaN3k[];
  franjas: FranjaN3k[];
  grupos: GrupoN3k[];
  personas: PersonaN3k[];
}

/** What the portal stores in acc_cambios.datos (persona_id lives in its own column). */
export interface DatosCambio {
  tarjeta: number;
  nombre?: string;
  grupo_id?: number;
  contacto_id?: string | null;
  agregar?: PermisoPuerta[];
  quitar?: number[];
}
