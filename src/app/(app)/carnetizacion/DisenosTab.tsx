"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check } from "lucide-react";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { NOMBRES_OPCION, OPCIONES_CARNET, type OpcionCarnet } from "@/lib/carnet/diseno";
import type { TextoCarnet } from "@/lib/carnet/geometria";
import { guardarPlantilla, type EmpresaCarnetizacion, type PersonaCarnetizacion } from "./actions";
import { CarnetPreview } from "./CarnetPreview";

const EJEMPLO: TextoCarnet = { nombre: "María José", apellidos: "Pérez Gómez", puesto: "Analista de Compras", departamento: "Compras" };

/**
 * One row per company with its 4 layouts drawn with its own logo and colors;
 * picking one makes it the design of every badge of that company.
 */
export function DisenosTab({ empresas, personas, puedeElegir }: { empresas: EmpresaCarnetizacion[]; personas: PersonaCarnetizacion[]; puedeElegir: boolean }) {
  return (
    <div className="space-y-6">
      {!puedeElegir && <p className="text-sm text-muted-foreground">Solo quien tiene «Gestionar» en Carnetización puede cambiar el diseño de una empresa.</p>}
      {empresas.map((e) => (
        <FilaEmpresa
          key={e.id}
          empresa={e}
          // A real person of the company (with photo, when there is one) shows the design best.
          ejemplo={personas.find((p) => p.contacto.empresaId === e.id && p.datos.fotoUrl) ?? personas.find((p) => p.contacto.empresaId === e.id) ?? null}
          puedeElegir={puedeElegir}
        />
      ))}
      {empresas.length === 0 && <p className="text-sm text-muted-foreground">No hay empresas registradas.</p>}
    </div>
  );
}

function FilaEmpresa({ empresa, ejemplo, puedeElegir }: { empresa: EmpresaCarnetizacion; ejemplo: PersonaCarnetizacion | null; puedeElegir: boolean }) {
  const router = useRouter();
  const [elegida, setElegida] = useState<OpcionCarnet>(empresa.opcion);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  const texto: TextoCarnet = ejemplo ? { nombre: ejemplo.datos.nombre, apellidos: ejemplo.datos.apellidos, puesto: ejemplo.datos.puesto, departamento: ejemplo.datos.departamento } : EJEMPLO;

  function elegir(opcion: OpcionCarnet) {
    if (!puedeElegir || opcion === elegida) return;
    const anterior = elegida;
    setElegida(opcion);
    setError(null);
    start(async () => {
      const r = await guardarPlantilla(empresa.id, opcion);
      if (r.error) {
        setElegida(anterior);
        setError(r.error);
        return;
      }
      mostrarGuardado("Diseño guardado");
      router.refresh();
    });
  }

  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5" aria-labelledby={`emp-${empresa.id}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`emp-${empresa.id}`} className="text-base font-semibold">
          {empresa.nombre}
        </h2>
        <span className="text-xs text-muted-foreground">
          {ejemplo ? `Ejemplo con ${ejemplo.datos.nombre} ${ejemplo.datos.apellidos}` : "Ejemplo con datos de muestra"}
          {pendiente && " · guardando…"}
        </span>
      </div>
      {empresa.avisoLogo && (
        <p className="mb-3 flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
          {empresa.avisoLogo}
        </p>
      )}
      {error && (
        <p role="alert" className="mb-3 text-sm text-red-600">
          {error}
        </p>
      )}
      <div role="radiogroup" aria-label={`Diseño de carnet de ${empresa.nombre}`} className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {OPCIONES_CARNET.map((o) => {
          const activa = o === elegida;
          return (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={activa}
              disabled={!puedeElegir && !activa}
              onClick={() => elegir(o)}
              className={cn(
                "group relative flex flex-col items-center gap-2 rounded-xl border-2 p-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-[#04B1AF] focus-visible:outline-none",
                activa ? "border-[#04B1AF] bg-[#04B1AF]/6" : "border-transparent hover:border-border",
                !puedeElegir && "cursor-default",
              )}
            >
              <CarnetPreview
                texto={texto}
                fotoUrl={ejemplo?.datos.fotoUrl ?? null}
                empresa={empresa.nombre}
                marca={empresa.marca}
                opcion={o}
                logo={empresa.logo}
                titulo={`${NOMBRES_OPCION[o]} para ${empresa.nombre}`}
                className="h-auto w-full max-w-[220px] rounded-[8px] shadow-md ring-1 ring-black/5"
              />
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {activa && <Check className="size-4 text-[#036E6C]" aria-hidden />}
                {NOMBRES_OPCION[o]}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
