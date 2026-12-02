"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Search } from "lucide-react";
import { mostrarGuardado } from "@/components/Guardado";
import { normalizarNombre, resumenCambio } from "@/lib/controlAcceso/reglas";
import type { EstadoCambio } from "@/lib/controlAcceso/tipos";
import { ESTADOS_CAMBIO, TIPOS_CAMBIO, type FilaHistorialAcceso } from "@/lib/controlAcceso/vista";
import { reintentarCambio } from "./actions";
import { InsigniaCambio } from "./piezas";

const FECHA_HORA = new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santo_Domingo" });

/** Every change: who, when, what, and how it went; failed ones can be retried. */
export function HistorialAccesoTab({
  historial,
  nombrePuerta,
  nombreFranja,
  puedeEditar,
  onAbrirPersona,
}: {
  historial: FilaHistorialAcceso[];
  nombrePuerta: (id: number) => string;
  nombreFranja: (id: number) => string;
  puedeEditar: boolean;
  onAbrirPersona: (id: number) => void;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState<EstadoCambio | "">("");
  const [error, setError] = useState<string | null>(null);
  const [reintentando, setReintentando] = useState<string | null>(null);
  const [, iniciar] = useTransition();

  const visibles = useMemo(() => {
    const palabras = normalizarNombre(q).split(" ").filter(Boolean);
    return historial.filter((f) => {
      if (estado && f.estado !== estado) return false;
      if (palabras.length === 0) return true;
      const t = normalizarNombre(`${f.tarjeta ?? ""} ${f.nombre} ${f.creadoPor ?? ""} ${f.motivo ?? ""}`);
      return palabras.every((w) => t.includes(w));
    });
  }, [historial, q, estado]);

  function reintentar(id: string) {
    setError(null);
    setReintentando(id);
    iniciar(async () => {
      const r = await reintentarCambio(id);
      setReintentando(null);
      if (r.error) return setError(r.error);
      mostrarGuardado("Reintento en cola");
      router.refresh();
    });
  }

  const control = "h-9 rounded-lg border border-input bg-background px-2 text-sm";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-56 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar tarjeta, nombre o quién lo hizo…" aria-label="Buscar en el historial" className={`${control} w-full pr-3 pl-8`} />
        </label>
        <select aria-label="Estado" value={estado} onChange={(e) => setEstado(e.target.value as EstadoCambio | "")} className={control}>
          <option value="">Todos los estados</option>
          {(Object.keys(ESTADOS_CAMBIO) as EstadoCambio[]).map((k) => (
            <option key={k} value={k}>
              {ESTADOS_CAMBIO[k].label}
            </option>
          ))}
        </select>
        <span className="ml-auto text-xs text-muted-foreground">Últimos {historial.length} cambios</span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Fecha</th>
              <th className="px-3 py-2 font-medium">Tarjeta</th>
              <th className="px-3 py-2 font-medium">Cambio</th>
              <th className="px-3 py-2 font-medium">Por</th>
              <th className="px-3 py-2 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {visibles.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-10 text-center text-muted-foreground">
                  {historial.length === 0 ? "Todavía no se ha hecho ningún cambio desde el portal." : "Ningún cambio coincide con la búsqueda."}
                </td>
              </tr>
            ) : (
              visibles.map((f) => (
                <tr key={f.id} className="align-top hover:bg-muted/40">
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{FECHA_HORA.format(new Date(f.createdAt))}</td>
                  <td className="px-3 py-2">
                    {f.personaId !== null ? (
                      <button type="button" onClick={() => onAbrirPersona(f.personaId!)} className="text-left font-medium hover:underline">
                        {f.nombre || "—"}
                      </button>
                    ) : (
                      <span className="font-medium">{f.nombre || "—"}</span>
                    )}
                    <span className="block text-xs text-muted-foreground tabular-nums">{f.tarjeta ?? "—"}</span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="block text-xs font-medium text-muted-foreground">{TIPOS_CAMBIO[f.tipo]}</span>
                    <span className="block">{resumenCambio(f, { puerta: nombrePuerta, franja: nombreFranja }) || "—"}</span>
                    {f.motivo && <span className="block text-xs text-muted-foreground">Motivo: {f.motivo}</span>}
                  </td>
                  <td className="px-3 py-2">{f.creadoPor ?? "—"}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <InsigniaCambio estado={f.estado} />
                      {f.estado === "error" && puedeEditar && (
                        <button
                          type="button"
                          onClick={() => reintentar(f.id)}
                          disabled={reintentando !== null}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#036E6C] hover:underline disabled:opacity-50 dark:text-[#5FD6D4]"
                        >
                          <RotateCcw className="size-3.5" aria-hidden />
                          {reintentando === f.id ? "Reintentando…" : "Reintentar"}
                        </button>
                      )}
                    </div>
                    {f.error && <span className="mt-1 block max-w-72 text-xs text-red-700 dark:text-red-300">{f.error}</span>}
                    {f.estado === "aplicado" && f.aplicadoAt && <span className="mt-1 block text-xs text-muted-foreground tabular-nums">{FECHA_HORA.format(new Date(f.aplicadoAt))}</span>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
