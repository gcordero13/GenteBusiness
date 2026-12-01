import { redirect } from "next/navigation";
import { cargarInventario } from "../actions";
import { AjustesInventario } from "./AjustesInventario";

// Ajustes of the IT inventory (Fase 1): models, categories and locations, only for
// "Superusuario" (can_manage). Everyone else goes back to the inventory.
export default async function AjustesInventarioPage() {
  const datos = await cargarInventario();
  if (!datos?.permisos.administrar) redirect("/inventario-ti");

  // How many assets use each category / location, so the screen can say why
  // one can't be deleted before the person tries.
  const usoCategorias: Record<string, number> = {};
  const usoUbicaciones: Record<string, number> = {};
  for (const a of datos.activos) {
    if (a.categoriaId) usoCategorias[a.categoriaId] = (usoCategorias[a.categoriaId] ?? 0) + 1;
    if (a.ubicacionId) usoUbicaciones[a.ubicacionId] = (usoUbicaciones[a.ubicacionId] ?? 0) + 1;
  }

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="mx-auto w-full max-w-4xl min-w-0 p-4 sm:p-6 lg:p-8">
        <AjustesInventario
          modelos={datos.modelos}
          categorias={datos.categorias}
          ubicaciones={datos.ubicaciones}
          usoCategorias={usoCategorias}
          usoUbicaciones={usoUbicaciones}
        />
      </div>
    </div>
  );
}
