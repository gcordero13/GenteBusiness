// Inactive people who still hold equipment: the red banners, the bell line
// and the 8:00 email to TI all come from here so they say the same thing.
import { esTelefonoIp } from "./lista";
import type { Activo, Contacto } from "./tipos";

const DIA_MS = 86_400_000;

export function haceDias(dias: number): string {
  if (dias <= 0) return "hoy";
  if (dias === 1) return "ayer";
  return `hace ${dias} días`;
}

export interface InactivoConEquipos {
  contacto: Contacto;
  /** Whole days since deactivation; 0 when the date is unknown. */
  dias: number;
  equipos: Activo[];
  /** Counted apart: they normally stay on the seat for the next person. */
  telefonosIp: Activo[];
  otros: Activo[];
}

export function inactivosConEquipos(
  contactos: Contacto[],
  activos: Activo[],
  hoy: Date = new Date(),
): InactivoConEquipos[] {
  return contactos
    .filter((c) => !c.activo)
    .map((contacto) => {
      const equipos = activos.filter((a) => a.contactoId === contacto.id);
      const desde = contacto.inactivoDesde ? new Date(contacto.inactivoDesde).getTime() : null;
      return {
        contacto,
        dias: desde === null ? 0 : Math.max(0, Math.floor((hoy.getTime() - desde) / DIA_MS)),
        equipos,
        telefonosIp: equipos.filter(esTelefonoIp),
        otros: equipos.filter((a) => !esTelefonoIp(a)),
      };
    })
    .filter((i) => i.equipos.length > 0)
    // Longest overdue first: that equipment has been out of control the longest.
    .sort((a, b) => b.dias - a.dias || a.contacto.nombre.localeCompare(b.contacto.nombre, "es"));
}

const plural = (n: number, uno: string, varios: string) => (n === 1 ? `1 ${uno}` : `${n} ${varios}`);

export function textoAlerta(item: InactivoConEquipos): string {
  const inicio = `El usuario de ${item.contacto.nombre} se inactivó ${haceDias(item.dias)}`;
  const telefonos = item.telefonosIp.length;
  if (item.otros.length > 0) {
    const equipos = plural(item.otros.length, "equipo asignado", "equipos asignados");
    const extra = telefonos > 0 ? ` y ${plural(telefonos, "teléfono IP", "teléfonos IP")}` : "";
    return `${inicio} y aún tiene ${equipos}${extra}`;
  }
  // Only phones left: usually fine (they stay on the desk) but must be moved to the seat.
  const ext = item.contacto.extension?.trim();
  if (telefonos === 1 && ext) return `${inicio}: solo le queda el teléfono IP de la ext. ${ext}`;
  const quedan = telefonos === 1 ? "queda" : "quedan";
  return `${inicio}: solo le ${quedan} ${plural(telefonos, "teléfono IP", "teléfonos IP")} sin pasar al puesto`;
}
