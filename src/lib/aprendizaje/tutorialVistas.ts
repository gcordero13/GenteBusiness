// Who watched each tutorial and who still hasn't (user, 2026-11-30), for
// Gestión › Tutoriales. Pure: the action loads the rows.

export interface Reproduccion {
  app_user_id: string;
  tutorial_id: string;
  primera_vez: string;
  ultima_vez: string;
  veces: number;
  terminado_at: string | null;
}

export interface PersonaTutorial {
  appUserId: string;
  /** Contact name, or the email when there is none. */
  nombre: string;
  email: string;
  departamento: string | null;
}

export interface VistaPersona extends PersonaTutorial {
  primeraVez: string;
  ultimaVez: string;
  veces: number;
  /** Watched the uploaded video to the end. */
  terminado: boolean;
}

export interface VistasTutorial {
  /** Everyone who opened it, latest first (also people who no longer have the module). */
  vieron: VistaPersona[];
  /** Active people who should see it (they have the module) and haven't opened it, by name. */
  faltan: PersonaTutorial[];
}

export function vistasPorTutorial(input: {
  tutoriales: { id: string; moduleKey: string | null }[];
  usuariosActivos: { id: string; roleProfileId: string | null }[];
  /** Module key → role profiles with any permission on it. */
  perfilesPorModulo: ReadonlyMap<string, ReadonlySet<string>>;
  reproducciones: Reproduccion[];
  personas: ReadonlyMap<string, { nombre: string | null; email: string; departamento: string | null }>;
}): Record<string, VistasTutorial> {
  const persona = (id: string): PersonaTutorial => {
    const p = input.personas.get(id);
    return { appUserId: id, nombre: p?.nombre || p?.email || "Usuario sin nombre", email: p?.email ?? "", departamento: p?.departamento ?? null };
  };

  const resultado: Record<string, VistasTutorial> = {};
  for (const t of input.tutoriales) {
    const vistas = input.reproducciones.filter((r) => r.tutorial_id === t.id);
    const yaVieron = new Set(vistas.map((r) => r.app_user_id));
    const perfiles = t.moduleKey === null ? null : (input.perfilesPorModulo.get(t.moduleKey) ?? new Set<string>());
    const audiencia = input.usuariosActivos.filter(
      (u) => perfiles === null || (u.roleProfileId !== null && perfiles.has(u.roleProfileId)),
    );

    resultado[t.id] = {
      vieron: vistas
        .map((r) => ({
          ...persona(r.app_user_id),
          primeraVez: r.primera_vez,
          ultimaVez: r.ultima_vez,
          veces: r.veces,
          terminado: r.terminado_at !== null,
        }))
        .sort((a, b) => b.ultimaVez.localeCompare(a.ultimaVez)),
      faltan: audiencia
        .filter((u) => !yaVieron.has(u.id))
        .map((u) => persona(u.id))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    };
  }
  return resultado;
}

const sinAcentos = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Name/email search plus department ("" = all). */
export function filtrarPersonas<T extends PersonaTutorial>(lista: T[], busqueda: string, departamento: string): T[] {
  const q = sinAcentos(busqueda.trim());
  return lista.filter(
    (p) => (!departamento || p.departamento === departamento) && (!q || sinAcentos(`${p.nombre} ${p.email}`).includes(q)),
  );
}

/** Departments present in a tutorial's lists, alphabetical. */
export function departamentosDeVistas(v: VistasTutorial): string[] {
  return [...new Set([...v.vieron, ...v.faltan].map((p) => p.departamento).filter((d): d is string => d !== null))].sort((a, b) =>
    a.localeCompare(b, "es"),
  );
}
