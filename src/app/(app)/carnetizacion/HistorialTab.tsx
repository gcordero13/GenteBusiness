"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { toCsv } from "@/lib/csv";
import { MOTIVOS_CARNET, esMotivo, type MotivoCarnet } from "@/lib/carnet/datos";
import { sinAcentos } from "@/lib/carnet/lista";
import { historialCarnets, type FilaHistorial } from "./actions";

const FECHA_HORA = new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santo_Domingo" });

/** Issued badges: who, when, which design and why; filterable and exportable to CSV. */
export function HistorialTab({ empresas, onAbrirPersona }: { empresas: { id: string; nombre: string }[]; onAbrirPersona: (id: string) => void }) {
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [empresaId, setEmpresaId] = useState("");
  const [motivo, setMotivo] = useState<MotivoCarnet | "">("");
  const [q, setQ] = useState("");
  const [filas, setFilas] = useState<FilaHistorial[] | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vigente = true;
    // The server filters (dates, company, reason) re-query; the text search filters what's loaded.
    historialCarnets({ desde: desde || null, hasta: hasta || null, empresaId: empresaId || null, motivo: motivo || null }).then((r) => {
      if (!vigente) return;
      setFilas(r ?? []);
      setCargando(false);
    });
    return () => {
      vigente = false;
    };
  }, [desde, hasta, empresaId, motivo]);

  const visibles = useMemo(() => {
    const palabras = sinAcentos(q.trim()).split(/\s+/).filter(Boolean);
    return (filas ?? []).filter((f) => {
      if (palabras.length === 0) return true;
      const t = sinAcentos(`${f.persona} ${f.puesto ?? ""} ${f.departamento ?? ""} ${f.emitidoPor ?? ""} ${f.notas ?? ""}`);
      return palabras.every((w) => t.includes(w));
    });
  }, [filas, q]);

  function exportar() {
    const csv = toCsv([
      ["Fecha", "Persona", "Puesto", "Departamento", "Empresa", "Diseño", "Motivo", "Notas", "Emitido por"],
      ...visibles.map((f) => [
        FECHA_HORA.format(new Date(f.emitidoAt)),
        f.persona,
        f.puesto,
        f.departamento,
        f.empresa,
        `Opción ${f.opcion}`,
        MOTIVOS_CARNET[f.motivo] ?? f.motivo,
        f.notas,
        f.emitidoPor,
      ]),
    ]);
    // BOM so Excel opens the accents right.
    const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `historial-carnets-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const control = "h-9 rounded-lg border border-input bg-background px-2 text-sm";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="relative min-w-56 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar persona, puesto o quién emitió…" aria-label="Buscar en el historial" className={`${control} w-full pr-3 pl-8`} />
        </label>
        <label className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          Desde
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={control} />
        </label>
        <label className="flex flex-col gap-0.5 text-xs text-muted-foreground">
          Hasta
          <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className={control} />
        </label>
        <select aria-label="Empresa" value={empresaId} onChange={(e) => setEmpresaId(e.target.value)} className={control}>
          <option value="">Todas las empresas</option>
          {empresas.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nombre}
            </option>
          ))}
        </select>
        <select aria-label="Motivo" value={motivo} onChange={(e) => setMotivo(esMotivo(e.target.value) ? e.target.value : "")} className={control}>
          <option value="">Todos los motivos</option>
          {(Object.keys(MOTIVOS_CARNET) as MotivoCarnet[]).map((m) => (
            <option key={m} value={m}>
              {MOTIVOS_CARNET[m]}
            </option>
          ))}
        </select>
        <button type="button" onClick={exportar} disabled={visibles.length === 0} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted disabled:opacity-50">
          <Download className="size-4" aria-hidden />
          Exportar CSV
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Fecha</th>
              <th className="px-3 py-2 font-medium">Persona</th>
              <th className="px-3 py-2 font-medium">Empresa</th>
              <th className="px-3 py-2 font-medium">Diseño</th>
              <th className="px-3 py-2 font-medium">Motivo</th>
              <th className="px-3 py-2 font-medium">Emitido por</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {cargando ? (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                  Cargando historial…
                </td>
              </tr>
            ) : visibles.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                  {filas && filas.length > 0 ? "Ningún carnet coincide con la búsqueda." : "Todavía no se ha emitido ningún carnet con estos filtros."}
                </td>
              </tr>
            ) : (
              visibles.map((f) => (
                <tr key={f.id} className="hover:bg-muted/40">
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{FECHA_HORA.format(new Date(f.emitidoAt))}</td>
                  <td className="px-3 py-2">
                    <button type="button" onClick={() => onAbrirPersona(f.contactoId)} className="text-left font-medium hover:underline">
                      {f.persona}
                    </button>
                    {f.puesto && <span className="block text-xs text-muted-foreground">{f.puesto}</span>}
                  </td>
                  <td className="px-3 py-2">{f.empresa ?? "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap">Opción {f.opcion}</td>
                  <td className="px-3 py-2">
                    {MOTIVOS_CARNET[f.motivo] ?? f.motivo}
                    {f.notas && <span className="block text-xs text-muted-foreground">{f.notas}</span>}
                  </td>
                  <td className="px-3 py-2">{f.emitidoPor ?? "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {filas && filas.length >= 2000 && <p className="text-xs text-muted-foreground">Se muestran los 2000 más recientes; usa las fechas para ver otros.</p>}
    </div>
  );
}
