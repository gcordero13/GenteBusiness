import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cargarInventario } from "../actions";
import { ImportarSnipeIt } from "./ImportarSnipeIt";

// Snipe-IT CSV import (Fase 1, user 2026-12-01): only "Superusuario"
// (can_manage) may bulk-create assets and catalog entries.
export default async function ImportarSnipeItPage() {
  const datos = await cargarInventario();
  if (!datos?.permisos.administrar) redirect("/inventario-ti");

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-6 p-4 sm:p-6 lg:p-8">
        <Link href="/inventario-ti" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />
          Inventario de TI
        </Link>
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Importar desde Snipe-IT</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Sube el CSV exportado de Snipe-IT, revisa cómo se leyó cada columna y la vista previa, y luego importa. Los equipos
            cuya etiqueta ya existe se actualizan sin borrar datos; las asignaciones importadas quedan sin acuse.
          </p>
        </div>
        <ImportarSnipeIt
          contactos={datos.contactos}
          categorias={datos.categorias}
          ubicaciones={datos.ubicaciones}
          empresas={datos.empresas}
          existentes={datos.activos.map((a) => ({ id: a.id, etiqueta: a.etiqueta }))}
        />
      </div>
    </div>
  );
}
