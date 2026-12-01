"use client";

import { useState, useTransition } from "react";
import { mostrarGuardado } from "@/components/Guardado";

// Pieces shared by the cards of the inventory's Ajustes (models, categories,
// locations), so every card saves, fails and looks the same way.

type Resultado = { error?: string };

/** Runs a server action, shows its error in the card and the "Guardado" pill on success. */
export function useAccion() {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function correr(accion: () => Promise<Resultado>, alTerminar?: () => void, aviso = "Guardado") {
    setError(null);
    iniciar(async () => {
      const r = await accion();
      if (r.error) {
        setError(r.error);
        return;
      }
      mostrarGuardado(aviso);
      alTerminar?.();
    });
  }
  return { pendiente, error, setError, correr };
}

export const SELECT_CLASES =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export function Tarjeta({
  icono,
  titulo,
  descripcion,
  error,
  children,
}: {
  icono: React.ReactNode;
  titulo: string;
  descripcion: string;
  error: string | null;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]">{icono}</span>
        <div className="min-w-0">
          <h2 className="font-semibold">{titulo}</h2>
          <p className="text-sm text-muted-foreground">{descripcion}</p>
        </div>
      </div>
      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
      {children}
    </section>
  );
}

export const enUso = (n: number) => (n === 1 ? "1 equipo" : `${n} equipos`);
