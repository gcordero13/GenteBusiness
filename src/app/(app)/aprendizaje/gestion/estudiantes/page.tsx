import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { aprendizajeFlags } from "../../actions";
import { listAvanceGeneral } from "../actions";
import { AvanceEstudiantes } from "./AvanceEstudiantes";

export default async function AvanceEstudiantesPage({ searchParams }: { searchParams: Promise<{ curso?: string }> }) {
  const flags = await aprendizajeFlags();
  if (!flags.canManage) redirect("/aprendizaje");
  const [{ curso }, { cursos, filas }] = await Promise.all([searchParams, listAvanceGeneral()]);
  const cursoInicial = cursos.some((c) => c.id === curso) ? curso : "";

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-6 p-4 sm:p-6 lg:p-8">
        <Link href="/aprendizaje/gestion" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />
          Volver a Gestión
        </Link>
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Avance de estudiantes</h1>
          <p className="text-sm text-muted-foreground">Quién está tomando cada curso y cuánto lleva.</p>
        </div>
        <AvanceEstudiantes key={cursoInicial} cursos={cursos} filas={filas} cursoInicial={cursoInicial} />
      </div>
    </div>
  );
}
