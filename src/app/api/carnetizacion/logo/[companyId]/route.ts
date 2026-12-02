import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { pngBlanco } from "@/lib/carnet/imagen";
import { logoEmpresa, sesionCarnet } from "@/app/(app)/carnetizacion/servidor";

export const runtime = "nodejs";

/**
 * The company logo as the white silhouette printed on the badge header, for
 * the on-screen preview: it's computed exactly like the PDF does it (real
 * transparency, or a white background keyed out), so both look the same.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params;
  const { user, permisos } = await sesionCarnet();
  if (!user || !permisos.ver) return NextResponse.json({ error: "No tienes acceso a Carnetización." }, { status: 403 });
  const { data } = await createAdminClient().from("companies").select("logo_url").eq("id", companyId).maybeSingle();
  const { analizado } = await logoEmpresa((data as { logo_url: string | null } | null)?.logo_url ?? null);
  const png = analizado ? pngBlanco(analizado) : null;
  if (!png) return NextResponse.json({ error: "Logo no disponible." }, { status: 404 });
  return new NextResponse(Buffer.from(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" },
  });
}
