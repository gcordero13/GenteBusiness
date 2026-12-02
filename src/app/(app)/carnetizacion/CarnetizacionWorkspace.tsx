"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Eye, Printer, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { avisosDatos, ESTADOS_CARNET, type EstadoCarnet } from "@/lib/carnet/datos";
import { FILTROS_INICIALES, filtrarPersonas, kpisCarnet, type FiltrosCarnet } from "@/lib/carnet/lista";
import { Avatar, Insignia } from "../inventario-ti/piezas";
import type { DatosCarnetizacion, EmpresaCarnetizacion, PersonaCarnetizacion } from "./actions";
import { avisosEscena } from "./CarnetPreview";
import { DisenosTab } from "./DisenosTab";
import { HistorialTab } from "./HistorialTab";
import { PersonaPanel } from "./PersonaPanel";
import { VistaPreviaImpresion } from "./VistaPreviaImpresion";

export type PestanaCarnet = "colaboradores" | "historial" | "disenos";

const TONO = { neutral: "grey", ok: "ok", warn: "warn" } as const;
const POR_PAGINA = 60;

/** Keeps the address bar in step so a reload (or a shared link) opens the same thing. */
function ponerEnUrl(cambios: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(cambios)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  window.history.replaceState(null, "", url);
}

function cuantosAvisos(p: PersonaCarnetizacion, empresa: EmpresaCarnetizacion | undefined): number {
  return (
    avisosDatos(p.datos).length +
    avisosEscena({ texto: p.datos, fotoUrl: p.datos.fotoUrl, empresa: empresa?.nombre ?? p.contacto.empresa ?? "", marca: p.marca, opcion: p.opcion, logo: empresa?.logo ?? null }).length
  );
}

export function CarnetizacionWorkspace({ datos, tabInicial, personaInicial }: { datos: DatosCarnetizacion; tabInicial: PestanaCarnet; personaInicial: string | null }) {
  const router = useRouter();
  const { permisos, personas, empresas, departamentos } = datos;
  const [tab, setTab] = useState<PestanaCarnet>(tabInicial);
  const [filtros, setFiltros] = useState<FiltrosCarnet>(FILTROS_INICIALES);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [personaId, setPersonaId] = useState<string | null>(personaInicial);
  const [vistaPrevia, setVistaPrevia] = useState<string[] | null>(null);
  // A person opened from the print preview (to fix a warning) returns to it when their panel closes.
  const [volverAVista, setVolverAVista] = useState<string[] | null>(null);
  const [limite, setLimite] = useState(POR_PAGINA);

  const empresaDe = useMemo(() => new Map(empresas.map((e) => [e.id, e])), [empresas]);
  const porId = useMemo(() => new Map(personas.map((p) => [p.id, p])), [personas]);
  const resumen = useMemo(() => kpisCarnet(personas, datos.emitidosEsteMes), [personas, datos.emitidosEsteMes]);
  const visibles = useMemo(() => filtrarPersonas(personas, filtros), [personas, filtros]);
  const avisos = useMemo(() => new Map(personas.map((p) => [p.id, cuantosAvisos(p, p.contacto.empresaId ? empresaDe.get(p.contacto.empresaId) : undefined)])), [personas, empresaDe]);
  const deptosVisibles = departamentos.filter((d) => !filtros.empresaId || d.empresaId === filtros.empresaId);
  const persona = personaId ? (porId.get(personaId) ?? null) : null;
  const todasVisiblesMarcadas = visibles.length > 0 && visibles.every((p) => seleccion.has(p.id));
  const hayFiltros = JSON.stringify(filtros) !== JSON.stringify(FILTROS_INICIALES);

  const poner = (cambio: Partial<FiltrosCarnet>) => {
    setFiltros((f) => ({ ...f, ...cambio }));
    setLimite(POR_PAGINA);
  };
  function cambiarTab(t: PestanaCarnet) {
    setTab(t);
    ponerEnUrl({ tab: t === "colaboradores" ? null : t });
  }
  function abrirPersona(id: string | null) {
    if (id && !porId.has(id)) return; // e.g. a deactivated person from the history
    setPersonaId(id);
    ponerEnUrl({ persona: id });
  }
  function abrirDesdeVista(id: string) {
    setVolverAVista(vistaPrevia);
    setVistaPrevia(null);
    abrirPersona(id);
  }
  function cerrarPersona() {
    abrirPersona(null);
    if (volverAVista) setVistaPrevia(volverAVista);
    setVolverAVista(null);
  }
  function alternar(id: string) {
    setSeleccion((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  function alternarTodas() {
    setSeleccion((s) => {
      const n = new Set(s);
      if (todasVisiblesMarcadas) visibles.forEach((p) => n.delete(p.id));
      else visibles.forEach((p) => n.add(p.id));
      return n;
    });
  }

  const KPIS: { titulo: string; valor: number; nota: string; estado: "" | EstadoCarnet | null }[] = [
    { titulo: "Activos", valor: resumen.activos, nota: "colaboradores en la Agenda", estado: "" },
    { titulo: "Sin carnet", valor: resumen.sinCarnet, nota: "nunca se les ha emitido", estado: "sin_carnet" },
    { titulo: "Desactualizados", valor: resumen.desactualizados, nota: "cambió su nombre, puesto o foto", estado: "desactualizado" },
    { titulo: "Emitidos este mes", valor: resumen.emitidosEsteMes, nota: "ver en el Historial", estado: null },
  ];

  return (
    <div className="space-y-4 pb-20">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Carnetización</h1>
        <p className="text-sm text-muted-foreground">Carnets de los colaboradores con los datos de la Agenda: diseño por empresa, impresión en la impresora de carnets y su historial.</p>
      </div>

      <div role="tablist" aria-label="Secciones" className="flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-muted p-1">
        {(
          [
            { key: "colaboradores", label: "Colaboradores", n: personas.length },
            { key: "historial", label: "Historial", n: null },
            { key: "disenos", label: "Diseños", n: empresas.length },
          ] as const
        ).map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={tab === p.key}
            onClick={() => cambiarTab(p.key)}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors",
              tab === p.key ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
            )}
          >
            {p.label}
            {p.n !== null && <span className="tabular-nums opacity-70">{p.n}</span>}
          </button>
        ))}
      </div>

      {tab === "historial" ? (
        <HistorialTab empresas={empresas} onAbrirPersona={(id) => abrirPersona(id)} />
      ) : tab === "disenos" ? (
        <DisenosTab empresas={empresas} personas={personas} puedeElegir={permisos.administrar} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
            {KPIS.map((k) => {
              const activa = k.estado !== null && k.estado !== "" && filtros.estado === k.estado;
              return (
                <button
                  key={k.titulo}
                  type="button"
                  aria-pressed={k.estado ? activa : undefined}
                  onClick={() => (k.estado === null ? cambiarTab("historial") : poner({ estado: k.estado === "" || activa ? "" : k.estado }))}
                  className={cn("rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm transition-colors hover:border-[#04B1AF]", activa && "border-[#04B1AF] ring-1 ring-[#04B1AF]")}
                >
                  <span className="block text-xs text-muted-foreground">{k.titulo}</span>
                  <span className="block text-2xl font-semibold tabular-nums">{k.valor}</span>
                  <span className="block truncate text-xs text-muted-foreground">{k.nota}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-60 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={filtros.q}
                onChange={(e) => poner({ q: e.target.value })}
                placeholder="Buscar por nombre, puesto o departamento…"
                aria-label="Buscar colaboradores"
                className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
              />
            </label>
            <select aria-label="Empresa" value={filtros.empresaId} onChange={(e) => poner({ empresaId: e.target.value, departamentoId: "" })} className="h-9 rounded-lg border border-input bg-background px-2 text-sm">
              <option value="">Todas las empresas</option>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
            <select aria-label="Departamento" value={filtros.departamentoId} onChange={(e) => poner({ departamentoId: e.target.value })} className="h-9 max-w-56 rounded-lg border border-input bg-background px-2 text-sm">
              <option value="">Todos los departamentos</option>
              {deptosVisibles.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre}
                  {!filtros.empresaId && d.empresaId ? ` · ${empresaDe.get(d.empresaId)?.nombre ?? ""}` : ""}
                </option>
              ))}
            </select>
            <select aria-label="Estado" value={filtros.estado} onChange={(e) => poner({ estado: e.target.value as FiltrosCarnet["estado"] })} className="h-9 rounded-lg border border-input bg-background px-2 text-sm">
              <option value="">Todos los estados</option>
              {(Object.keys(ESTADOS_CARNET) as EstadoCarnet[]).map((e) => (
                <option key={e} value={e}>
                  {ESTADOS_CARNET[e].label}
                </option>
              ))}
            </select>
            {hayFiltros && (
              <button type="button" onClick={() => poner(FILTROS_INICIALES)} className="inline-flex items-center gap-1 text-sm font-medium text-[#036E6C] hover:underline">
                <X className="size-3.5" aria-hidden />
                Limpiar filtros
              </button>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              {visibles.length} {visibles.length === 1 ? "colaborador" : "colaboradores"}
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-2">
                    <input type="checkbox" checked={todasVisiblesMarcadas} onChange={alternarTodas} aria-label="Seleccionar todos los visibles" className="size-4 accent-[#036E6C]" />
                  </th>
                  <th className="px-3 py-2 font-medium">Colaborador</th>
                  <th className="px-3 py-2 font-medium">Departamento</th>
                  <th className="px-3 py-2 font-medium">Empresa</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {visibles.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-12 text-center text-muted-foreground">
                      {personas.length === 0 ? "No hay colaboradores activos en la Agenda." : "Nadie coincide con los filtros."}
                    </td>
                  </tr>
                ) : (
                  visibles.slice(0, limite).map((p) => {
                    const estado = ESTADOS_CARNET[p.estado];
                    const n = avisos.get(p.id) ?? 0;
                    const nombre = `${p.datos.nombre} ${p.datos.apellidos}`.trim();
                    return (
                      <tr key={p.id} className={cn("cursor-pointer hover:bg-muted/40", seleccion.has(p.id) && "bg-[#04B1AF]/6")} onClick={() => abrirPersona(p.id)}>
                        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={seleccion.has(p.id)} onChange={() => alternar(p.id)} aria-label={`Seleccionar a ${nombre}`} className="size-4 accent-[#036E6C]" />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2.5">
                            {p.datos.fotoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element -- Agenda photos live in Supabase storage; a plain thumbnail is enough.
                              <img src={p.datos.fotoUrl} alt="" loading="lazy" className="size-9 shrink-0 rounded-lg object-cover ring-1 ring-black/5" />
                            ) : (
                              <Avatar nombre={nombre} className="size-9 rounded-lg" />
                            )}
                            <div className="min-w-0">
                              <button type="button" className="block truncate text-left font-medium hover:underline" onClick={(e) => {
                                  e.stopPropagation();
                                  abrirPersona(p.id);
                                }}>
                                {nombre}
                              </button>
                              <span className="block truncate text-xs text-muted-foreground">{p.datos.puesto || "Sin puesto"}</span>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2">{p.datos.departamento || <span className="text-muted-foreground">—</span>}</td>
                        <td className="px-3 py-2">{p.contacto.empresa ?? <span className="text-muted-foreground">—</span>}</td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <Insignia tono={TONO[estado.tono]}>{estado.label}</Insignia>
                            {n > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300" title={`${n} ${n === 1 ? "aviso" : "avisos"}: abre su carnet para verlos`}>
                                <AlertTriangle className="size-3.5" aria-hidden />
                                <span className="sr-only">Avisos:</span>
                                {n}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {visibles.length > limite && (
            <div className="flex justify-center">
              <Button variant="outline" size="sm" onClick={() => setLimite((l) => l + POR_PAGINA * 2)}>
                Mostrar más ({visibles.length - limite} restantes)
              </Button>
            </div>
          )}

          {seleccion.size > 0 && (
            <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 md:pl-64" role="region" aria-label="Selección">
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-background/95 px-4 py-2.5 shadow-lg backdrop-blur">
                <span className="text-sm font-medium">
                  {seleccion.size} {seleccion.size === 1 ? "seleccionado" : "seleccionados"}
                </span>
                <button type="button" onClick={() => setSeleccion(new Set())} className="text-sm text-muted-foreground hover:underline">
                  Quitar selección
                </button>
                {permisos.editar ? (
                  <Button size="sm" className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={() => setVistaPrevia([...seleccion])}>
                    <Printer className="size-4" aria-hidden />
                    Imprimir {seleccion.size} {seleccion.size === 1 ? "carnet" : "carnets"}
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setVistaPrevia([...seleccion])}>
                    <Eye className="size-4" aria-hidden />
                    Vista previa de impresión
                  </Button>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {persona && (
        <PersonaPanel
          key={persona.id}
          persona={persona}
          empresa={persona.contacto.empresaId ? (empresaDe.get(persona.contacto.empresaId) ?? null) : null}
          puedeEditar={permisos.editar}
          onCerrar={cerrarPersona}
          onVistaPrevia={() => {
            setVolverAVista(null);
            abrirPersona(null);
            setVistaPrevia([persona.id]);
          }}
        />
      )}
      {vistaPrevia && (
        <VistaPreviaImpresion
          personas={vistaPrevia.map((id) => porId.get(id)).filter((p): p is PersonaCarnetizacion => Boolean(p))}
          empresas={empresas}
          puedeEditar={permisos.editar}
          onCerrar={() => setVistaPrevia(null)}
          onAbrirPersona={abrirDesdeVista}
          onImpreso={() => {
            setSeleccion(new Set());
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
