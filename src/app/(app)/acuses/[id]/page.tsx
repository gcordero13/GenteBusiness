import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { verActa } from "../../inventario-ti/actions";
import { ActaDocumentoVista } from "./ActaDocumentoVista";

// Lives outside /inventario-ti on purpose: the person in the act has no
// access to the module, yet must be able to open and sign their own act.
// verActa decides who may see it (TI with "Ver", or the person) and returns
// null for everyone else, which we answer with a plain 404.
export default async function AcusePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const vista = await verActa(id);
  if (!vista) notFound();

  const volver = vista.esTi
    ? { href: "/inventario-ti?tab=acuses", texto: "Inventario de TI" }
    : { href: "/mis-equipos", texto: "Mis equipos" };

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent print:bg-none">
      <div className="w-full min-w-0 space-y-4 p-4 sm:p-6 lg:p-8 print:p-0">
        <Link
          href={volver.href}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {volver.texto}
        </Link>
        {/* key: after signing, router.refresh() brings the signed act; the pad and its local state start over */}
        <ActaDocumentoVista key={`${vista.acta.id}-${vista.acta.estado}`} vista={vista} />
      </div>
    </div>
  );
}
