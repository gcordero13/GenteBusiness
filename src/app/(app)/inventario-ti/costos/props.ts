import type { Activo, Contacto, Empresa, PermisosInventario } from "@/lib/inventario/tipos";

/** Props every cost tab receives from InventarioWorkspace; each loads its own data with its server actions. */
export interface PropsPestanaCostos {
  permisos: PermisosInventario;
  contactos: Contacto[];
  activos: Activo[];
  empresas: Empresa[];
}
