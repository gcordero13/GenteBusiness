import { notFound, redirect } from "next/navigation";
import { aprendizajeFlags } from "../../actions";
import { getCursoGestion, listEstudiantesCurso, listPreguntas } from "../actions";
import { CursoEditor } from "./CursoEditor";

export default async function CursoGestionPage({
  params,
  searchParams,
}: {
  params: Promise<{ cursoId: string }>;
  searchParams: Promise<{ pestana?: string }>;
}) {
  const flags = await aprendizajeFlags();
  if (!flags.canManage) redirect("/aprendizaje");

  const { cursoId } = await params;
  const { pestana } = await searchParams;
  const [curso, preguntas, estudiantes] = await Promise.all([
    getCursoGestion(cursoId),
    listPreguntas(cursoId),
    listEstudiantesCurso(cursoId),
  ]);
  if (!curso) notFound();

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 p-4 sm:p-6 lg:p-8">
        {/* key: after router.refresh() the editor's local form state resets to the saved values */}
        <CursoEditor
          key={curso.id}
          curso={curso}
          preguntas={preguntas}
          estudiantes={estudiantes}
          pestanaInicial={pestana === "estudiantes" ? "estudiantes" : "contenido"}
        />
      </div>
    </div>
  );
}
