import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generarCobroPdf } from "@/lib/inventario/cobroPdf";
import { cargarIncidente } from "@/app/(app)/inventario-ti/incidentes/actions";

export const runtime = "nodejs";

/** The company logo is decoration: a missing company or a slow or broken URL must not block the request. */
async function bajarLogo(empresa: string): Promise<Uint8Array | null> {
  if (!empresa) return null;
  try {
    const { data } = await createAdminClient().from("companies").select("logo_url").eq("name", empresa).maybeSingle();
    const url = (data as { logo_url: string | null } | null)?.logo_url;
    if (!url) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/**
 * The incident's charge request as a PDF, generated on the fly. cargarIncidente
 * only answers to TI ("Ver") and Recursos Humanos ("Autorizar") and returns null
 * for anyone else, so the request can't be downloaded by guessing its id.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const inc = await cargarIncidente(id);
  if (!inc) return NextResponse.json({ error: "Incidente no encontrado." }, { status: 404 });

  const pdf = await generarCobroPdf(inc, { logo: await bajarLogo(inc.empresa) });

  // Incident numbers are plain, but strip anything that could break the header just in case.
  const nombre = inc.numero.replace(/[^\w.-]+/g, "_") || "incidente";
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${nombre}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
