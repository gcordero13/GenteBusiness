import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generarActaPdf } from "@/lib/inventario/actaPdf";
import { cargarActa } from "@/app/(app)/inventario-ti/actions";

export const runtime = "nodejs";

/** The company logo is decoration: a slow or broken URL must not block the act. */
async function bajarLogo(url: string | null): Promise<Uint8Array | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** The person's signature lives in a private bucket, so it's read with the service role. */
async function bajarFirma(path: string | null): Promise<Uint8Array | null> {
  if (!path) return null;
  try {
    const { data } = await createAdminClient().storage.from("inventario-firmas").download(path);
    return data ? new Uint8Array(await data.arrayBuffer()) : null;
  } catch {
    return null; // The PDF still goes out, with an empty signature line.
  }
}

/**
 * The model photos of the act's lines, aligned with them. Each distinct photo
 * is downloaded once (lines of the same model share it); one that fails just
 * leaves its line with the placeholder box.
 */
async function bajarFotos(paths: (string | null)[]): Promise<(Uint8Array | null)[]> {
  const admin = createAdminClient();
  const porPath = new Map<string, Promise<Uint8Array | null>>();
  for (const p of paths) {
    if (!p || porPath.has(p)) continue;
    porPath.set(
      p,
      admin.storage
        .from("inventario-modelos")
        .download(p)
        .then(async ({ data }) => (data ? new Uint8Array(await data.arrayBuffer()) : null))
        .catch(() => null),
    );
  }
  return Promise.all(paths.map((p) => (p ? porPath.get(p)! : null)));
}

/**
 * The act as a PDF, generated on the fly. cargarActa applies the same rule as
 * the /acuses page (TI with "Ver", or the person in the act) and returns null
 * for anyone else, so the act can't be downloaded by guessing its id.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const datos = await cargarActa(id);
  if (!datos) return NextResponse.json({ error: "Acuse no encontrado." }, { status: 404 });

  const [logo, firmaPersona, fotos] = await Promise.all([bajarLogo(datos.logoUrl), bajarFirma(datos.firmaPath), bajarFotos(datos.fotoPaths)]);
  const pdf = await generarActaPdf(datos.documento, { logo, firmaPersona, fotos });

  // Act numbers are plain (e.g. "ACT-E-2026-0001"), but strip anything that could break the header just in case.
  const nombre = datos.documento.numero.replace(/[^\w.-]+/g, "_") || "acuse";
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${nombre}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
