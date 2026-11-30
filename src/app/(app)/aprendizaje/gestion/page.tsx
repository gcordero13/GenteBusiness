import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CATEGORY_LABELS, STATUS_LABELS } from "@/lib/aprendizaje/types";
import { aprendizajeFlags } from "../actions";
import { listCursosGestion, listModulos, listTutorialesGestion, listVistasTutoriales } from "./actions";
import { NuevoCursoDialog } from "./NuevoCursoDialog";
import { TutorialesGestion } from "./TutorialesGestion";

export default async function AprendizajeGestionPage() {
  const flags = await aprendizajeFlags();
  if (!flags.canManage) redirect("/aprendizaje");
  const [cursos, tutoriales, modulos, vistas] = await Promise.all([
    listCursosGestion(),
    listTutorialesGestion(),
    listModulos(),
    listVistasTutoriales(),
  ]);

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-6 p-4 sm:p-6 lg:p-8">
        <Link href="/aprendizaje" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />
          Volver al catálogo
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Aprende · Gestión</h1>
            <p className="text-sm text-muted-foreground">Crea cursos, historias y tutoriales.</p>
          </div>
          <Link
            href="/aprendizaje/gestion/estudiantes"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#036E6C] px-3.5 text-sm font-medium text-white hover:bg-[#036E6C]/90"
          >
            <Users className="size-4" />
            Avance de estudiantes
          </Link>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">Cursos e historias</h2>
          <NuevoCursoDialog />
        </div>
        <div className="rounded-xl border bg-card shadow-sm">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Título</TableHead>
                <TableHead>Categoría</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="text-right">Lecciones</TableHead>
                <TableHead className="text-right">Estudiantes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cursos.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Link href={`/aprendizaje/gestion/${c.id}`} className="font-medium text-[#04B1AF] hover:underline">
                      {c.title}
                    </Link>
                  </TableCell>
                  <TableCell>{CATEGORY_LABELS[c.category]}</TableCell>
                  <TableCell>
                    <Badge variant={c.status === "publicado" ? "default" : c.status === "borrador" ? "secondary" : "outline"}>
                      {STATUS_LABELS[c.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{c.leccionCount}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {c.inscritos === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <Link
                        href={`/aprendizaje/gestion/estudiantes?curso=${c.id}`}
                        className="hover:underline"
                        title={`${c.completados} de ${c.inscritos} lo completaron`}
                      >
                        {c.inscritos}
                        <span className="text-muted-foreground"> · {c.completados} completados</span>
                      </Link>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {cursos.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    Todavía no hay cursos. Crea el primero.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        <TutorialesGestion tutoriales={tutoriales} modulos={modulos} vistas={vistas} />
      </div>
    </div>
  );
}
