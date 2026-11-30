"use client";

import { useState } from "react";
import { CheckCircle2, Search, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  filtrarEstudiantes,
  resumenAvance,
  type EstudianteAvance,
  type FiltroEstudiantes,
} from "@/lib/aprendizaje/estudiantes";

const FECHA = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santo_Domingo" });
const fecha = (iso: string | null) => (iso ? FECHA.format(new Date(iso)) : "—");

function iniciales(nombre: string) {
  const partes = nombre.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "?";
}

function Barra({ porcentaje, completo }: { porcentaje: number; completo: boolean }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      <div
        className={cn("h-full rounded-full", completo ? "bg-emerald-600" : "bg-[#04B1AF]")}
        style={{ width: `${porcentaje}%` }}
      />
    </div>
  );
}

// Students of a course and how far each one is (asked by the user 2026-11-29).
export function EstudiantesCurso({
  estudiantes,
  conEvaluacion,
  notaMinima,
}: {
  estudiantes: EstudianteAvance[];
  conEvaluacion: boolean;
  notaMinima: number;
}) {
  const [filtro, setFiltro] = useState<FiltroEstudiantes>("todos");
  const [busqueda, setBusqueda] = useState("");
  const resumen = resumenAvance(estudiantes);
  const filas = filtrarEstudiantes(estudiantes, filtro, busqueda);

  if (estudiantes.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed bg-card p-10 text-center">
        <Users className="size-8 text-muted-foreground" />
        <p className="font-semibold">Nadie ha empezado este curso todavía</p>
        <p className="max-w-md text-sm text-muted-foreground">
          Una persona aparece aquí cuando completa su primera lección o empieza un cuestionario.
        </p>
      </div>
    );
  }

  const chips: { key: FiltroEstudiantes; label: string; n: number }[] = [
    { key: "todos", label: "Todos", n: resumen.inscritos },
    { key: "en_progreso", label: "En progreso", n: resumen.enProgreso },
    { key: "completado", label: "Completados", n: resumen.completados },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Inscritos", valor: resumen.inscritos },
          { label: "En progreso", valor: resumen.enProgreso },
          { label: "Completados", valor: resumen.completados },
          { label: "Avance promedio", valor: `${resumen.avancePromedio}%` },
        ].map((t) => (
          <div key={t.label} className="rounded-xl border bg-card p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">{t.label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{t.valor}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={filtro === c.key}
            onClick={() => setFiltro(c.key)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors",
              filtro === c.key ? "border-[#036E6C] bg-[#036E6C] text-white" : "bg-background hover:bg-muted",
            )}
          >
            {c.label}
            <span className="tabular-nums opacity-80">{c.n}</span>
          </button>
        ))}
        <label className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar persona o departamento"
            aria-label="Buscar estudiante"
            className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
          />
        </label>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="hidden grid-cols-[minmax(0,2fr)_minmax(0,2fr)_6rem_7rem_7rem] gap-4 border-b bg-muted/40 px-4 py-2 text-xs font-semibold text-muted-foreground md:grid">
          <span>Persona</span>
          <span>Avance</span>
          <span className="text-right">Nota</span>
          <span>Inició</span>
          <span>Última actividad</span>
        </div>
        <ul className="divide-y">
          {filas.map((f) => {
            const completo = f.estado === "completado";
            const aprobada = f.nota !== null && f.nota >= notaMinima;
            return (
              <li
                key={f.appUserId}
                className="grid grid-cols-3 gap-x-3 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_6rem_7rem_7rem] md:items-center md:gap-4"
              >
                <div className="col-span-3 flex min-w-0 items-center gap-3 md:col-span-1">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#04B1AF]/15 text-xs font-bold text-[#036E6C]">
                    {iniciales(f.nombre)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{f.nombre}</p>
                    <p className="truncate text-xs text-muted-foreground">{f.departamento ?? f.email}</p>
                  </div>
                </div>
                <div className="col-span-3 space-y-1 md:col-span-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    {completo ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="size-3.5" />
                        Completado {fecha(f.completado)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">
                        {f.leccionesVistas} de {f.totalLecciones} lecciones
                      </span>
                    )}
                    <span className="font-semibold tabular-nums">{f.porcentaje}%</span>
                  </div>
                  <Barra porcentaje={f.porcentaje} completo={completo} />
                </div>
                <p className="text-sm md:text-right">
                  <span className="block text-[11px] text-muted-foreground md:hidden">Nota</span>
                  {!conEvaluacion || f.nota === null ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <span
                      className={cn(
                        "font-semibold tabular-nums",
                        aprobada ? "text-emerald-700 dark:text-emerald-400" : "text-orange-700 dark:text-orange-400",
                      )}
                    >
                      {f.nota}
                    </span>
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
                  <span className="block text-[11px] md:hidden">Inició</span>
                  {fecha(f.iniciado)}
                </p>
                <p className="text-sm text-muted-foreground">
                  <span className="block text-[11px] md:hidden">Última actividad</span>
                  {fecha(f.ultimaActividad)}
                </p>
              </li>
            );
          })}
          {filas.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted-foreground">Nadie coincide con la búsqueda.</li>}
        </ul>
      </div>
    </div>
  );
}
