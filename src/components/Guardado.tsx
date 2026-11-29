"use client";

import { useEffect, useState } from "react";

// A small "Guardado ✓" pill with a check that draws itself, shown after a
// successful save anywhere in the app (asked by the user 2026-11-29).
// Call mostrarGuardado() after the save succeeds; <GuardadoHost /> lives
// once in the AppShell and shows it.

const EVENTO = "gente:guardado";
const DURACION_MS = 1700;

export function mostrarGuardado(texto = "Guardado") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<string>(EVENTO, { detail: texto }));
}

export function GuardadoHost() {
  const [aviso, setAviso] = useState<{ id: number; texto: string } | null>(null);

  useEffect(() => {
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    function alGuardar(e: Event) {
      const texto = (e as CustomEvent<string>).detail || "Guardado";
      setAviso({ id: Date.now(), texto });
      clearTimeout(temporizador);
      temporizador = setTimeout(() => setAviso(null), DURACION_MS);
    }
    window.addEventListener(EVENTO, alGuardar);
    return () => {
      window.removeEventListener(EVENTO, alGuardar);
      clearTimeout(temporizador);
    };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-[100] flex justify-center px-4"
    >
      {aviso && (
        <div
          key={aviso.id}
          className="guardado-pastilla flex items-center gap-2 rounded-full bg-[#036E6C] py-2 pr-4 pl-2 text-sm font-semibold text-white shadow-lg shadow-black/15"
        >
          <svg viewBox="0 0 24 24" className="size-7" aria-hidden="true">
            <circle className="guardado-circulo" cx="12" cy="12" r="11" fill="white" fillOpacity="0.22" />
            <path
              className="guardado-trazo"
              d="M7 12.5l3.2 3.2L17 9"
              fill="none"
              stroke="white"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {aviso.texto}
        </div>
      )}
    </div>
  );
}
