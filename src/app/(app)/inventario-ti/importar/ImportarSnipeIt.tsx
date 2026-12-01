"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { parseCsv } from "@/lib/csv";
import { mostrarGuardado } from "@/components/Guardado";
import { ESTADOS, TONO_CLASES } from "@/lib/inventario/estados";
import {
  CAMPOS_IMPORT,
  leerCsvSnipeIt,
  parsearFila,
  planImportacion,
  type CampoImport,
  type FilaPlan,
} from "@/lib/inventario/snipeit";
import type { Categoria, Contacto, Empresa, Ubicacion } from "@/lib/inventario/tipos";
import { importarActivos } from "./actions";

// Snipe-IT CSV import (Fase 1, user 2026-12-01) in three steps: pick the
// file, check how its columns were recognized, and preview what each row will
// do before anything is written. Everything up to "Importar" happens in the
// browser with the pure planner, so adjusting a column re-plans instantly.

type Paso = 1 | 2 | 3;
type Filtro = "todas" | "avisos" | "omitidas";

const POR_PAGINA = 100;
const NO_IMPORTAR = "";

interface Archivo {
  nombre: string;
  encabezados: string[];
  /** Data rows as raw cells, kept so a mapping change can re-read them. */
  crudas: string[][];
}

/** File.text() where the browser has it, FileReader otherwise (older engines and jsdom). */
function leerTexto(archivo: File): Promise<string> {
  if (typeof archivo.text === "function") return archivo.text();
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result ?? ""));
    lector.onerror = () => reject(lector.error);
    lector.readAsText(archivo);
  });
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function Pasos({ paso }: { paso: Paso }) {
  const pasos = ["Archivo", "Columnas", "Vista previa"];
  return (
    <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Pasos">
      {pasos.map((p, i) => {
        const n = (i + 1) as Paso;
        const hecho = n < paso;
        const actual = n === paso;
        return (
          <li key={p} className="flex items-center gap-2" aria-current={actual ? "step" : undefined}>
            <span
              className={cn(
                "flex size-6 items-center justify-center rounded-full text-xs font-bold",
                actual ? "bg-[#036E6C] text-white" : hecho ? "bg-[#04B1AF]/20 text-[#036E6C]" : "bg-muted text-muted-foreground",
              )}
            >
              {hecho ? <Check className="size-3.5" /> : n}
            </span>
            <span className={cn(actual ? "font-semibold text-foreground" : "text-muted-foreground")}>{p}</span>
            {i < pasos.length - 1 && <span className="mx-1 h-px w-6 bg-border" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

function BadgeAccion({ accion }: { accion: FilaPlan["accion"] }) {
  const estilos: Record<FilaPlan["accion"], { label: string; clase: string }> = {
    nueva: { label: "Nueva", clase: "bg-[#04B1AF]/15 text-[#036E6C] dark:text-[#5fd6d4]" },
    actualizar: { label: "Actualiza", clase: TONO_CLASES.info },
    omitir: { label: "Omitida", clase: TONO_CLASES.grey },
  };
  const e = estilos[accion];
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap", e.clase)}>{e.label}</span>;
}

export function ImportarSnipeIt({
  contactos,
  categorias,
  ubicaciones,
  empresas,
  existentes,
}: {
  contactos: Contacto[];
  categorias: Categoria[];
  ubicaciones: Ubicacion[];
  empresas: Empresa[];
  existentes: { id: string; etiqueta: string }[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [paso, setPaso] = useState<Paso>(1);
  const [archivo, setArchivo] = useState<Archivo | null>(null);
  const [mapa, setMapa] = useState<(CampoImport | null)[]>([]);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [pagina, setPagina] = useState(0);
  const [arrastrando, setArrastrando] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [importando, setImportando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parcial, setParcial] = useState(false);

  const filas = useMemo(() => (archivo ? archivo.crudas.map((r) => parsearFila(r, mapa)) : []), [archivo, mapa]);
  const plan = useMemo(
    () => planImportacion({ filas, existentes, contactos, categorias, ubicaciones, empresas }),
    [filas, existentes, contactos, categorias, ubicaciones, empresas],
  );
  const nombreContacto = useMemo(() => new Map(contactos.map((c) => [c.id, c.nombre])), [contactos]);
  const categoriasNuevas = useMemo(
    () => new Set(plan.categoriasNuevas.map((c) => c.trim().toLowerCase())),
    [plan.categoriasNuevas],
  );

  const tieneIdentidad = mapa.includes("etiqueta") || mapa.includes("nombre");
  const aImportar = plan.resumen.nuevas + plan.resumen.actualizar;

  const visibles = plan.filas.filter((f) =>
    filtro === "omitidas" ? f.accion === "omitir" : filtro === "avisos" ? f.accion !== "omitir" && f.avisos.length > 0 : true,
  );
  const paginas = Math.max(1, Math.ceil(visibles.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, paginas - 1);
  const enPagina = visibles.slice(paginaActual * POR_PAGINA, (paginaActual + 1) * POR_PAGINA);

  async function elegir(f: File | undefined) {
    if (!f) return;
    setError(null);
    setParcial(false);
    if (!/\.csv$/i.test(f.name) && f.type !== "text/csv") {
      setError("Elige un archivo .csv exportado de Snipe-IT.");
      return;
    }
    setLeyendo(true);
    try {
      const texto = (await leerTexto(f)).replace(/^﻿/, "");
      const leido = leerCsvSnipeIt(texto);
      if (leido.encabezados.length === 0) {
        setError("El archivo está vacío.");
        return;
      }
      // The same rows leerCsvSnipeIt read, but raw, so remapping a column can
      // parse them again without asking for the file.
      const crudas = parseCsv(texto)
        .filter((fila) => fila.some((v) => v.trim() !== ""))
        .slice(1);
      if (crudas.length === 0) {
        setError("El archivo solo tiene encabezados, sin equipos.");
        return;
      }
      setArchivo({ nombre: f.name, encabezados: leido.encabezados, crudas });
      setMapa(leido.mapa);
      setFiltro("todas");
      setPagina(0);
      setPaso(2);
    } catch {
      setError("No se pudo leer el archivo.");
    } finally {
      setLeyendo(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function cambiarCampo(indice: number, valor: string) {
    const campo = valor === NO_IMPORTAR ? null : (valor as CampoImport);
    setMapa((prev) =>
      prev.map((c, i) => {
        if (i === indice) return campo;
        // One field per column: two columns feeding "Etiqueta" would silently
        // let the last non-empty cell win.
        return campo && c === campo ? null : c;
      }),
    );
  }

  function reiniciar() {
    setArchivo(null);
    setMapa([]);
    setError(null);
    setParcial(false);
    setPaso(1);
  }

  async function importar() {
    if (aImportar === 0 || importando) return;
    setImportando(true);
    setError(null);
    setParcial(false);
    try {
      // Omitted rows and the warnings stay here: the server does not need
      // them and the request has a size limit.
      const enviar = plan.filas.filter((f) => f.accion !== "omitir").map((f) => ({ ...f, avisos: [] }));
      const res = await importarActivos(enviar, { categorias: plan.categoriasNuevas, ubicaciones: plan.ubicacionesNuevas });
      if (res.error) {
        setError(res.error);
        setParcial((res.creados ?? 0) + (res.actualizados ?? 0) > 0);
        return;
      }
      mostrarGuardado(`Importados ${res.creados ?? 0} · actualizados ${res.actualizados ?? 0}`);
      router.push("/inventario-ti");
    } catch {
      setError("No se pudo importar. Inténtalo de nuevo.");
    } finally {
      setImportando(false);
    }
  }

  const ejemplo = (i: number) => archivo?.crudas.find((r) => (r[i] ?? "").trim() !== "")?.[i]?.trim() ?? "";
  const boton =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50";
  const botonPrimario = cn(boton, "bg-[#04B1AF] text-white hover:bg-[#036E6C]");
  const botonSecundario = cn(boton, "border bg-background hover:bg-muted");

  return (
    <div className="space-y-4">
      <Pasos paso={paso} />

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">
            <p>{error}</p>
            {parcial && (
              <Link href="/inventario-ti" className="font-semibold underline">
                Ver el inventario
              </Link>
            )}
          </div>
        </div>
      )}

      {paso === 1 && (
        <div className="rounded-xl border bg-card p-4 shadow-sm sm:p-6">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setArrastrando(true);
            }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={(e) => {
              e.preventDefault();
              setArrastrando(false);
              void elegir(e.dataTransfer.files?.[0]);
            }}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed p-10 text-center transition-colors",
              arrastrando ? "border-[#04B1AF] bg-[#04B1AF]/10" : "border-border hover:border-[#04B1AF]/60 hover:bg-muted/40",
            )}
          >
            <span className="flex size-12 items-center justify-center rounded-full bg-[#04B1AF]/15 text-[#036E6C]">
              {leyendo ? <Loader2 className="size-6 animate-spin" /> : <Upload className="size-6" />}
            </span>
            <span className="font-semibold">Arrastra aquí el archivo CSV o haz clic para elegirlo</span>
            <span className="max-w-md text-sm text-muted-foreground">
              En Snipe-IT: Activos → Exportar (CSV). Se aceptan encabezados en inglés o español.
            </span>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              aria-label="Archivo CSV de Snipe-IT"
              className="sr-only"
              onChange={(e) => void elegir(e.target.files?.[0])}
            />
          </label>
        </div>
      )}

      {paso === 2 && archivo && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 text-sm shadow-sm">
            <FileSpreadsheet className="size-4 text-[#036E6C]" />
            <span className="font-semibold">{archivo.nombre}</span>
            <span className="text-muted-foreground">
              · {plural(archivo.crudas.length, "fila", "filas")} · {plural(archivo.encabezados.length, "columna", "columnas")}
            </span>
            <button type="button" onClick={reiniciar} className="ml-auto inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
              Elegir otro archivo
            </button>
          </div>

          {!tieneIdentidad && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              Ninguna columna está asignada a Etiqueta ni a Nombre: sin una de las dos no se puede importar ningún equipo.
            </div>
          )}

          <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
            <div className="border-b px-4 py-3">
              <h2 className="font-semibold">Columnas del archivo</h2>
              <p className="text-sm text-muted-foreground">Revisa a qué dato corresponde cada columna. Las que no reconozcamos quedan sin importar.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs font-semibold text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2">Columna en el CSV</th>
                    <th className="px-4 py-2">Ejemplo</th>
                    <th className="px-4 py-2">Se importa como</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {archivo.encabezados.map((h, i) => (
                    <tr key={`${h}-${i}`}>
                      <td className="px-4 py-2 font-medium">{h || <span className="text-muted-foreground">(sin título)</span>}</td>
                      <td className="max-w-56 truncate px-4 py-2 text-muted-foreground">{ejemplo(i) || "—"}</td>
                      <td className="px-4 py-2">
                        <select
                          aria-label={`Campo para «${h}»`}
                          value={mapa[i] ?? NO_IMPORTAR}
                          onChange={(e) => cambiarCampo(i, e.target.value)}
                          className={cn(
                            "h-9 w-full min-w-44 rounded-lg border border-input bg-background px-2 text-sm",
                            mapa[i] ? "font-medium text-foreground" : "text-muted-foreground",
                          )}
                        >
                          <option value={NO_IMPORTAR}>— No importar —</option>
                          {CAMPOS_IMPORT.map((c) => (
                            <option key={c.campo} value={c.campo}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!tieneIdentidad}
              onClick={() => {
                setPagina(0);
                setPaso(3);
              }}
              className={botonPrimario}
            >
              Ver vista previa
              <ArrowRight className="size-4" />
            </button>
          </div>
        </div>
      )}

      {paso === 3 && archivo && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { label: "Nuevas", valor: plan.resumen.nuevas, clase: "text-[#036E6C]" },
              { label: "Se actualizan", valor: plan.resumen.actualizar, clase: "text-blue-700 dark:text-blue-300" },
              { label: "Omitidas", valor: plan.resumen.omitidas, clase: "text-muted-foreground" },
              { label: "Con avisos", valor: plan.resumen.conAvisos, clase: "text-amber-700 dark:text-amber-300" },
            ].map((t) => (
              <div key={t.label} className="rounded-xl border bg-card p-4 shadow-sm" data-testid={`resumen-${t.label}`}>
                <p className="text-xs font-semibold text-muted-foreground">{t.label}</p>
                <p className={cn("mt-1 text-2xl font-bold tabular-nums", t.clase)}>{t.valor}</p>
              </div>
            ))}
          </div>

          {(plan.categoriasNuevas.length > 0 || plan.ubicacionesNuevas.length > 0) && (
            <div className="space-y-2 rounded-xl border bg-card p-3 text-sm shadow-sm">
              {[
                { titulo: "Categorías nuevas", nombres: plan.categoriasNuevas },
                { titulo: "Ubicaciones nuevas", nombres: plan.ubicacionesNuevas },
              ]
                .filter((g) => g.nombres.length > 0)
                .map((g) => (
                  <div key={g.titulo} className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 font-semibold">{g.titulo}:</span>
                    {g.nombres.map((n) => (
                      <span key={n} className="rounded-full bg-[#04B1AF]/15 px-2 py-0.5 text-xs font-medium text-[#036E6C] dark:text-[#5fd6d4]">
                        {n}
                      </span>
                    ))}
                  </div>
                ))}
              <p className="text-xs text-muted-foreground">Se crean al importar.</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "todas", label: "Todas" },
                { key: "avisos", label: "Con avisos" },
                { key: "omitidas", label: "Omitidas" },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={filtro === f.key}
                onClick={() => {
                  setFiltro(f.key);
                  setPagina(0);
                }}
                className={cn(
                  "inline-flex h-8 items-center rounded-full border px-3 text-sm transition-colors",
                  filtro === f.key ? "border-[#036E6C] bg-[#036E6C] text-white" : "bg-background hover:bg-muted",
                )}
              >
                {f.label}
              </button>
            ))}
            <span className="ml-auto text-sm text-muted-foreground">{plural(visibles.length, "fila", "filas")}</span>
          </div>

          <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
            {enPagina.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">Ninguna fila coincide con el filtro.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left text-xs font-semibold whitespace-nowrap text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-right">Fila #</th>
                      <th className="px-3 py-2">Acción</th>
                      <th className="px-3 py-2">Etiqueta</th>
                      <th className="px-3 py-2">Nombre</th>
                      <th className="px-3 py-2">Categoría</th>
                      <th className="px-3 py-2">Estado</th>
                      <th className="px-3 py-2">Asignado a</th>
                      <th className="px-3 py-2">Avisos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {enPagina.map((f) => {
                      const estado = ESTADOS[f.estado];
                      const persona = f.contactoId ? nombreContacto.get(f.contactoId) : null;
                      const textoPersona = f.asignadoA ?? f.emailAsignado;
                      return (
                        <tr key={f.numero} className={cn("align-top", f.accion === "omitir" && "text-muted-foreground")}>
                          <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{f.numero}</td>
                          <td className="px-3 py-2">
                            <BadgeAccion accion={f.accion} />
                          </td>
                          <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{f.etiqueta ?? <span className="text-muted-foreground">Automática</span>}</td>
                          <td className="max-w-64 px-3 py-2">
                            <span className="line-clamp-2">{f.nombre ?? "—"}</span>
                            {f.modelo && f.modelo !== f.nombre && <span className="block truncate text-xs text-muted-foreground">{f.modelo}</span>}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {f.categoria ?? "—"}
                            {f.categoria && categoriasNuevas.has(f.categoria.trim().toLowerCase()) && (
                              <span className="ml-1 text-xs text-[#036E6C] dark:text-[#5fd6d4]">(nueva)</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {f.accion !== "omitir" && (
                              <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap", TONO_CLASES[estado.tono])}>
                                {estado.label}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {persona ? (
                              <span className="whitespace-nowrap">{persona}</span>
                            ) : textoPersona ? (
                              <span className="font-medium text-amber-700 dark:text-amber-400" title="No se encontró en la Agenda">
                                {textoPersona}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="min-w-56 px-3 py-2">
                            {f.avisos.length > 0 ? (
                              <ul className="space-y-0.5 text-xs text-amber-800 dark:text-amber-300">
                                {f.avisos.map((a, i) => (
                                  <li key={i} className="flex gap-1">
                                    <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                                    <span>{a}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {paginas > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-sm">
                <span className="text-muted-foreground">
                  Filas {paginaActual * POR_PAGINA + 1}–{Math.min((paginaActual + 1) * POR_PAGINA, visibles.length)} de {visibles.length}
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={paginaActual === 0} onClick={() => setPagina(paginaActual - 1)} className={cn(botonSecundario, "h-8 px-3")}>
                    Anterior
                  </button>
                  <span className="tabular-nums">
                    {paginaActual + 1} / {paginas}
                  </span>
                  <button
                    type="button"
                    disabled={paginaActual >= paginas - 1}
                    onClick={() => setPagina(paginaActual + 1)}
                    className={cn(botonSecundario, "h-8 px-3")}
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={() => setPaso(2)} disabled={importando} className={botonSecundario}>
              <ArrowLeft className="size-4" />
              Volver a las columnas
            </button>
            <button type="button" onClick={() => void importar()} disabled={aImportar === 0 || importando} className={botonPrimario}>
              {importando && <Loader2 className="size-4 animate-spin" />}
              {importando ? "Importando…" : `Importar ${plural(aImportar, "activo", "activos")}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
