"use client";

import { useState } from "react";
import { BookOpen, CheckCircle2, ChevronDown, Search, User, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  FILTROS_INICIALES,
  SIN_DEPARTAMENTO,
  agruparPorCurso,
  agruparPorPersona,
  departamentosDe,
  filtrarAvance,
  resumenGeneral,
  type AvanceFila,
  type FiltroEstado,
  type FiltrosAvance,
} from "@/lib/aprendizaje/estudiantes";

const FECHA = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santo_Domingo" });
const fecha = (iso: string | null) => (iso ? FECHA.format(new Date(iso)) : "—");

function iniciales(nombre: string) {
  const partes = nombre.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "?";
}

function Barra({ porcentaje, completo }: { porcentaje: number; completo?: boolean }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      <div className={cn("h-full rounded-full", completo ? "bg-emerald-600" : "bg-[#04B1AF]")} style={{ width: `${porcentaje}%` }} />
    </div>
  );
}

function Nota({ nota }: { nota: number | null }) {
  if (nota === null) return <span className="text-muted-foreground">—</span>;
  return <span className="font-semibold tabular-nums">{nota}</span>;
}

/** One person in one course: the line shown when a group is opened. */
function LineaAvance({ fila, titulo }: { fila: AvanceFila; titulo: string }) {
  const completo = fila.estado === "completado";
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_4rem_7rem]">
      <p className="min-w-0 truncate text-sm font-medium">{titulo}</p>
      <div className="col-span-2 row-start-2 space-y-1 sm:col-span-1 sm:row-start-auto">
        <div className="flex items-center justify-between gap-2 text-xs">
          {completo ? (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-3.5" />
              Completado {fecha(fila.completado)}
            </span>
          ) : (
            <span className="text-muted-foreground">
              {fila.leccionesVistas} de {fila.totalLecciones} lecciones
            </span>
          )}
          <span className="font-semibold tabular-nums">{fila.porcentaje}%</span>
        </div>
        <Barra porcentaje={fila.porcentaje} completo={completo} />
      </div>
      <p className="text-right text-sm">
        <span className="text-xs text-muted-foreground sm:hidden">Nota </span>
        <Nota nota={fila.nota} />
      </p>
      <p className="hidden text-sm text-muted-foreground sm:block">{fecha(fila.ultimaActividad)}</p>
    </li>
  );
}

function Grupo({
  abierto,
  onAlternar,
  icono,
  titulo,
  subtitulo,
  detalle,
  avance,
  nota,
  children,
}: {
  abierto: boolean;
  onAlternar: () => void;
  icono: React.ReactNode;
  titulo: string;
  subtitulo: string;
  detalle: string;
  avance: number;
  nota: number | null;
  children: React.ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        aria-expanded={abierto}
        onClick={onAlternar}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-left hover:bg-muted/40 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_5rem_1.5rem]"
      >
        <span className="flex min-w-0 items-center gap-3">
          {icono}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{titulo}</span>
            <span className="block truncate text-xs text-muted-foreground">{subtitulo}</span>
          </span>
        </span>
        <span className="col-span-2 row-start-2 space-y-1 sm:col-span-1 sm:row-start-auto">
          <span className="flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">{detalle}</span>
            <span className="font-semibold tabular-nums">{avance}%</span>
          </span>
          <Barra porcentaje={avance} completo={avance === 100} />
        </span>
        <span className="text-right text-sm">
          <span className="block text-[11px] text-muted-foreground">Nota prom.</span>
          <Nota nota={nota} />
        </span>
        <ChevronDown
          className={cn("hidden size-4 text-muted-foreground transition-transform sm:block", abierto && "rotate-180")}
        />
      </button>
      {abierto && <ul className="divide-y border-t bg-muted/20 px-4 sm:pl-16">{children}</ul>}
    </li>
  );
}

type Vista = "persona" | "curso";

// General view of every student in every course (asked by the user
// 2026-11-29): by person or by course, filtered by course, department,
// status and name.
export function AvanceEstudiantes({
  cursos,
  filas,
  cursoInicial = "",
}: {
  cursos: { id: string; titulo: string }[];
  filas: AvanceFila[];
  cursoInicial?: string;
}) {
  const [filtros, setFiltros] = useState<FiltrosAvance>({ ...FILTROS_INICIALES, cursoId: cursoInicial });
  const [vista, setVista] = useState<Vista>(cursoInicial ? "curso" : "persona");
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set(cursoInicial ? [cursoInicial] : []));

  const filtradas = filtrarAvance(filas, filtros);
  const resumen = resumenGeneral(filtradas);
  const departamentos = departamentosDe(filas);
  const hayFiltros =
    filtros.busqueda !== "" || filtros.cursoId !== "" || filtros.departamento !== "" || filtros.estado !== "todos";
  const cambiar = (c: Partial<FiltrosAvance>) => setFiltros((f) => ({ ...f, ...c }));
  const alternar = (id: string) =>
    setAbiertos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (filas.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed bg-card p-10 text-center">
        <Users className="size-8 text-muted-foreground" />
        <p className="font-semibold">Nadie ha empezado un curso todavía</p>
        <p className="max-w-md text-sm text-muted-foreground">
          Una persona aparece aquí cuando completa su primera lección o empieza un cuestionario.
        </p>
      </div>
    );
  }

  const estados: { key: FiltroEstado; label: string }[] = [
    { key: "todos", label: "Todos" },
    { key: "en_progreso", label: "En progreso" },
    { key: "completado", label: "Completados" },
  ];
  const select = "h-9 rounded-lg border border-input bg-background px-2 text-sm";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Personas", valor: resumen.personas },
          { label: "Cursos en progreso", valor: resumen.enProgreso },
          { label: "Cursos completados", valor: resumen.completados },
          { label: "Avance promedio", valor: `${resumen.avancePromedio}%` },
        ].map((t) => (
          <div key={t.label} className="rounded-xl border bg-card p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">{t.label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{t.valor}</p>
          </div>
        ))}
      </div>

      <div className="space-y-3 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={filtros.busqueda}
              onChange={(e) => cambiar({ busqueda: e.target.value })}
              placeholder="Buscar estudiante"
              aria-label="Buscar estudiante"
              className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
            />
          </label>
          <select aria-label="Curso" value={filtros.cursoId} onChange={(e) => cambiar({ cursoId: e.target.value })} className={cn(select, "max-w-full sm:w-56")}>
            <option value="">Todos los cursos</option>
            {cursos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.titulo}
              </option>
            ))}
          </select>
          <select
            aria-label="Departamento"
            value={filtros.departamento}
            onChange={(e) => cambiar({ departamento: e.target.value })}
            className={cn(select, "max-w-full sm:w-52")}
          >
            <option value="">Todos los departamentos</option>
            {departamentos.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
            <option value={SIN_DEPARTAMENTO}>Sin departamento</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {estados.map((e) => (
            <button
              key={e.key}
              type="button"
              aria-pressed={filtros.estado === e.key}
              onClick={() => cambiar({ estado: e.key })}
              className={cn(
                "inline-flex h-8 items-center rounded-full border px-3 text-sm transition-colors",
                filtros.estado === e.key ? "border-[#036E6C] bg-[#036E6C] text-white" : "bg-background hover:bg-muted",
              )}
            >
              {e.label}
            </button>
          ))}
          {hayFiltros && (
            <button
              type="button"
              onClick={() => setFiltros(FILTROS_INICIALES)}
              className="inline-flex h-8 items-center gap-1 rounded-full px-2 text-sm text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
              Limpiar filtros
            </button>
          )}
          <div role="tablist" aria-label="Agrupar" className="ml-auto flex gap-0.5 rounded-xl bg-muted p-1">
            {(
              [
                { key: "persona", label: "Por persona", icon: User },
                { key: "curso", label: "Por curso", icon: BookOpen },
              ] as const
            ).map((v) => (
              <button
                key={v.key}
                type="button"
                role="tab"
                aria-selected={vista === v.key}
                onClick={() => setVista(v.key)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors",
                  vista === v.key ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                <v.icon className="size-4" />
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        {filtradas.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">Nadie coincide con los filtros.</p>
        ) : vista === "persona" ? (
          <ul className="divide-y">
            {agruparPorPersona(filtradas).map((p) => (
              <Grupo
                key={p.appUserId}
                abierto={abiertos.has(p.appUserId)}
                onAlternar={() => alternar(p.appUserId)}
                icono={
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#04B1AF]/15 text-xs font-bold text-[#036E6C]">
                    {iniciales(p.nombre)}
                  </span>
                }
                titulo={p.nombre}
                subtitulo={p.departamento ?? p.email}
                detalle={`${p.cursos.length} ${p.cursos.length === 1 ? "curso" : "cursos"} · ${p.completados} completado${p.completados === 1 ? "" : "s"}`}
                avance={p.avancePromedio}
                nota={p.notaPromedio}
              >
                {p.cursos.map((c) => (
                  <LineaAvance key={c.cursoId} fila={c} titulo={c.cursoTitulo} />
                ))}
              </Grupo>
            ))}
          </ul>
        ) : (
          <ul className="divide-y">
            {agruparPorCurso(filtradas).map((g) => (
              <Grupo
                key={g.cursoId}
                abierto={abiertos.has(g.cursoId)}
                onAlternar={() => alternar(g.cursoId)}
                icono={
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#04B1AF]/15 text-[#036E6C]">
                    <BookOpen className="size-4" />
                  </span>
                }
                titulo={g.titulo}
                subtitulo={`${g.estudiantes.length} ${g.estudiantes.length === 1 ? "estudiante" : "estudiantes"}`}
                detalle={`${g.completados} completado${g.completados === 1 ? "" : "s"}`}
                avance={g.avancePromedio}
                nota={g.notaPromedio}
              >
                {g.estudiantes.map((e) => (
                  <LineaAvance
                    key={e.appUserId}
                    fila={e}
                    titulo={e.departamento ? `${e.nombre} · ${e.departamento}` : e.nombre}
                  />
                ))}
              </Grupo>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
