import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generarAcuseVentaPdf } from "@/lib/venta/ventaPdf";
import { cargarVentaDetalle } from "@/app/(app)/venta-activos/ventaActions";

export const runtime = "nodejs";

/**
 * Logo, model photo and signature are fetched by URL (the photo and the
 * signature come as signed URLs): a slow or broken one must not block the
 * acuse, which then goes out without it.
 */
async function bajar(url: string | null | undefined): Promise<Uint8Array | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** The seller company's logo, looked up by its name. */
async function urlLogo(empresa: string): Promise<string | null> {
  if (!empresa) return null;
  try {
    const { data } = await createAdminClient().from("companies").select("logo_url").eq("name", empresa).limit(1).maybeSingle();
    return (data as { logo_url: string | null } | null)?.logo_url ?? null;
  } catch {
    return null;
  }
}

/**
 * The "Acuse de venta" as a PDF, generated on the fly. cargarVentaDetalle
 * applies the same rule as the on-screen acuse (TI, approvers, RRHH or the
 * buyer) and returns null for anyone else, so it can't be downloaded by
 * guessing its id.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const venta = await cargarVentaDetalle(id);
  if (!venta) return NextResponse.json({ error: "Acuse no encontrado." }, { status: 404 });

  const [logo, foto, firma] = await Promise.all([
    urlLogo(venta.empresa).then(bajar),
    bajar(venta.fotoUrl),
    bajar(venta.firmaUrl),
  ]);
  const pdf = await generarAcuseVentaPdf(venta, { logo, foto, firma });

  // Sale numbers are plain (e.g. "VTA-2026-0001"), but strip anything that could break the header just in case.
  const nombre = venta.numero.replace(/[^\w.-]+/g, "_") || "acuse-venta";
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${nombre}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
