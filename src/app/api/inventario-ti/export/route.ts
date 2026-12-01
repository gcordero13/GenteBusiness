import { cargarInventario } from "@/app/(app)/inventario-ti/actions";
import { toCsv } from "@/lib/csv";
import { filasExportacion } from "@/lib/inventario/exportCsv";

export const runtime = "nodejs";

// Exportar CSV of the IT inventory: every asset with its holder, for whoever
// has "Ver" on inventario_ti (cargarInventario checks it).
export async function GET() {
  const datos = await cargarInventario();
  if (!datos) return Response.json({ error: "No tienes permiso para ver el Inventario de TI." }, { status: 403 });

  const hoy = new Date();
  // The BOM tells Excel the file is UTF-8; without it "Categoría" opens as "CategorÃ­a".
  const csv = "\uFEFF" + toCsv(filasExportacion(datos.activos, datos.contactos, hoy));
  const fecha = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(hoy);

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="inventario-ti-${fecha}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
