import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { esMotivo, fotoImprimible, limpiarTexto, type MotivoCarnet } from "@/lib/carnet/datos";
import { generarCarnetsPdf, type CarnetRender } from "@/lib/carnet/carnetPdf";
import { bajarImagen } from "@/lib/carnet/imagen";
import {
  cargarAjustes,
  cargarContactos,
  cargarEmpresas,
  cargarPlantillas,
  insertarEmisiones,
  logoEmpresa,
  resolverPersonas,
  sesionCarnet,
} from "@/app/(app)/carnetizacion/servidor";

export const runtime = "nodejs";
// A big batch downloads many photos.
export const maxDuration = 60;

const MAX_CARNETS = 200;

/** Downloads with a small pool so a 200-card batch doesn't open 200 connections at once. */
async function enParalelo<T, R>(items: T[], limite: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const salida: R[] = new Array(items.length);
  let siguiente = 0;
  await Promise.all(
    Array.from({ length: Math.min(limite, items.length) }, async () => {
      while (siguiente < items.length) {
        const i = siguiente++;
        salida[i] = await fn(items[i]);
      }
    }),
  );
  return salida;
}

function fechaDominicana(): string {
  return new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
}

/**
 * The badges of `ids` as one CR80 PDF (one page per person, in the order
 * given). With registrar=1 the printing is also logged (needs "Editar" and a
 * motivo); without it, it's just a preview (needs "Ver").
 */
async function responder(parametros: { ids: string; motivo: string | null; notas: string | null; registrar: boolean }) {
  const { user, permisos } = await sesionCarnet();
  if (!user || !permisos.ver) return NextResponse.json({ error: "No tienes acceso a Carnetización." }, { status: 403 });
  if (parametros.registrar && !permisos.editar) return NextResponse.json({ error: "No tienes permiso para registrar carnets." }, { status: 403 });
  if (parametros.registrar && !esMotivo(parametros.motivo)) return NextResponse.json({ error: "Falta el motivo de la emisión." }, { status: 400 });

  const ids = [...new Set(parametros.ids.split(",").map((s) => s.trim()).filter((s) => /^[0-9a-f-]{36}$/i.test(s)))];
  if (ids.length === 0) return NextResponse.json({ error: "No hay personas seleccionadas." }, { status: 400 });
  if (ids.length > MAX_CARNETS) return NextResponse.json({ error: `Máximo ${MAX_CARNETS} carnets por lote.` }, { status: 400 });

  const admin = createAdminClient();
  const [contactos, ajustes, plantillas, empresas] = await Promise.all([cargarContactos(admin, ids), cargarAjustes(admin, ids), cargarPlantillas(admin), cargarEmpresas(admin)]);
  const porId = new Map(resolverPersonas(contactos, ajustes, new Map(), plantillas).map((p) => [p.contacto.id, p]));
  const personas = ids.map((id) => porId.get(id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
  if (personas.length === 0) return NextResponse.json({ error: "No se encontraron las personas." }, { status: 404 });

  const logoUrl = new Map(empresas.map((e) => [e.id, e.logo_url]));
  const fotos = await enParalelo(personas, 6, (p) => (p.datos.fotoUrl && fotoImprimible(p.datos.fotoUrl) ? bajarImagen(p.datos.fotoUrl) : Promise.resolve(null)));
  const cards: CarnetRender[] = [];
  for (const [i, p] of personas.entries()) {
    // Same bytes object per company: the PDF embeds each logo once.
    const { bytes } = await logoEmpresa(p.contacto.empresaId ? (logoUrl.get(p.contacto.empresaId) ?? null) : null);
    cards.push({
      texto: { nombre: p.datos.nombre, apellidos: p.datos.apellidos, puesto: p.datos.puesto, departamento: p.datos.departamento },
      empresa: p.contacto.empresa ?? "Sánchez Business & Corp",
      marca: p.marca,
      opcion: p.opcion,
      foto: fotos[i],
      logo: bytes,
    });
  }
  const pdf = await generarCarnetsPdf(cards, { titulo: personas.length === 1 ? `Carnet de ${cards[0].texto.nombre} ${cards[0].texto.apellidos}` : `Carnets (${personas.length})` });

  if (parametros.registrar) {
    const r = await insertarEmisiones(admin, user.id, personas, parametros.motivo as MotivoCarnet, limpiarTexto(parametros.notas).slice(0, 500) || null);
    if (r.error) return NextResponse.json({ error: r.error }, { status: 500 });
  }

  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      // Inline: opens in the browser's viewer, ready to send to the card printer.
      "Content-Disposition": `inline; filename="carnets-${fechaDominicana()}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  return responder({ ids: q.get("ids") ?? "", motivo: q.get("motivo"), notas: q.get("notas"), registrar: q.get("registrar") === "1" });
}

/** Same as GET, from a form (no URL length limit for big batches). */
export async function POST(request: Request) {
  const f = await request.formData();
  const texto = (k: string) => {
    const v = f.get(k);
    return typeof v === "string" ? v : null;
  };
  return responder({ ids: texto("ids") ?? "", motivo: texto("motivo"), notas: texto("notas"), registrar: texto("registrar") === "1" });
}
