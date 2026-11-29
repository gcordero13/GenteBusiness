"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MapPin, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { mostrarGuardado } from "@/components/Guardado";
import {
  createMaintenanceArea,
  setMaintenanceAreaStatus,
  updateMaintenanceArea,
  type MaintenanceAreaRow,
} from "../actions";

export function AreasManager({ areas }: { areas: MaintenanceAreaRow[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [nueva, setNueva] = useState("");
  const [editando, setEditando] = useState<string | null>(null);
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState<string | null>(null);

  function correr(accion: () => Promise<{ error?: string }>, mensaje: string, despues?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await accion();
      if (result.error) {
        setError(result.error);
        return;
      }
      despues?.();
      mostrarGuardado(mensaje);
      router.refresh();
    });
  }

  return (
    <div className="max-w-2xl space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (nueva.trim()) correr(() => createMaintenanceArea(nueva), "Área agregada", () => setNueva(""));
        }}
      >
        <label className="sr-only" htmlFor="nueva-area">
          Nombre del área
        </label>
        <Input
          id="nueva-area"
          value={nueva}
          onChange={(e) => setNueva(e.target.value)}
          placeholder="Nueva área, ej. Piso 2"
          className="flex-1"
        />
        <Button type="submit" disabled={isPending || !nueva.trim()} className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90">
          <Plus className="size-4" />
          Agregar
        </Button>
      </form>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {areas.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Todavía no hay áreas. Agrega la primera arriba.</p>
      ) : (
        <ul className="divide-y">
          {areas.map((a) => (
            <li key={a.id} className={`flex items-center gap-3 py-2.5 ${a.status === "inactivo" ? "opacity-55" : ""}`}>
              <MapPin className="size-4 shrink-0 text-[#036E6C]" />
              {editando === a.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    correr(() => updateMaintenanceArea(a.id, nombre), "Área guardada", () => setEditando(null));
                  }}
                >
                  <Input
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    aria-label="Nombre del área"
                    className="h-8 flex-1"
                    autoFocus
                  />
                  <Button type="submit" size="sm" disabled={isPending || !nombre.trim()}>
                    Guardar
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditando(null)}>
                    Cancelar
                  </Button>
                </form>
              ) : (
                <>
                  <span className="flex-1 text-sm font-medium">
                    {a.name}
                    {a.status === "inactivo" && <span className="ml-2 text-xs text-muted-foreground">(inactiva)</span>}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditando(a.id);
                      setNombre(a.name);
                    }}
                  >
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isPending}
                    className={a.status === "activo" ? "text-red-600" : "text-emerald-700"}
                    onClick={() =>
                      correr(
                        () => setMaintenanceAreaStatus(a.id, a.status === "activo" ? "inactivo" : "activo"),
                        a.status === "activo" ? "Área desactivada" : "Área activada",
                      )
                    }
                  >
                    {a.status === "activo" ? "Desactivar" : "Activar"}
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
