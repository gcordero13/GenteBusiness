"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, History, List, Plus, Search, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { normalizarNombre } from "@/lib/controlAcceso/reglas";
import type { DatosControlAcceso, DesactivadoConAcceso, PersonaAcceso } from "@/lib/controlAcceso/vista";
import { Insignia, fecha } from "../inventario-ti/piezas";
import { HistorialAccesoTab } from "./HistorialAccesoTab";
import { NuevaTarjetaDialog } from "./NuevaTarjetaDialog";
import { PersonaAccesoPanel } from "./PersonaAccesoPanel";
import { PuertasTab } from "./PuertasTab";
import { ChipsPuertas, InsigniaCambio, RetirarAccesosDialog, nombreGrupo } from "./piezas";

export type PestanaAcceso = "tarjetas" | "puertas" | "historial";
/** "" = the first screen (only what needs attention now); "todas" = the whole list. */
type Filtro = "" | "todas" | "sin_vincular" | "pendientes";

const POR_PAGINA = 60;
/** While something waits for the agent, reload every 15 s so the result shows up. */
const REFRESCO_MS = 15_000;
/** People touched lately, shown on the first screen. */
const RECIENTES = 8;

/** Keeps the address bar in step so a reload (or a shared link) opens the same thing. */
function ponerEnUrl(cambios: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(cambios)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  window.history.replaceState(null, "", url);
}

export function ControlAccesoWorkspace({ datos, tabInicial, personaInicial }: { datos: DatosControlAcceso; tabInicial: PestanaAcceso; personaInicial: number | null }) {
  const router = useRouter();
  const { permisos, personas, nuevas, controladoras, franjas, agente, desactivados } = datos;
  const [tab, setTab] = useState<PestanaAcceso>(tabInicial);
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("");
  const [personaId, setPersonaId] = useState<number | null>(personaInicial);
  const [nueva, setNueva] = useState(false);
  const [retirar, setRetirar] = useState<DesactivadoConAcceso | null>(null);
  const [limite, setLimite] = useState(POR_PAGINA);

  const porId = useMemo(() => new Map(personas.map((p) => [p.id, p])), [personas]);
  const nombrePuerta = useMemo(() => {
    const m = new Map(controladoras.flatMap((c) => c.puertas.map((p) => [p.id, p.nombre] as const)));
    return (id: number) => m.get(id) ?? `Puerta ${id}`;
  }, [controladoras]);
  const nombreFranja = useMemo(() => {
    const m = new Map(franjas.map((f) => [f.id, f.nombre]));
    return (id: number) => m.get(id) ?? `Horario ${id}`;
  }, [franjas]);
  const tarjetasUsadas = useMemo(() => {
    const m = new Map<number, string>();
    for (const p of personas) if (p.tarjeta !== null) m.set(p.tarjeta, p.nombre);
    for (const n of nuevas) m.set(n.tarjeta, `${n.nombre} (en cola)`);
    return m;
  }, [personas, nuevas]);

  const conPendientes = personas.filter((p) => p.cambioPendiente).length + nuevas.length;
  const sinVincular = personas.filter((p) => !p.contacto).length;

  useEffect(() => {
    if (conPendientes === 0) return;
    const t = setInterval(() => router.refresh(), REFRESCO_MS);
    return () => clearInterval(t);
  }, [conPendientes, router]);

  const coincide = useMemo(() => {
    const texto = q.trim();
    const palabras = normalizarNombre(texto).split(" ").filter(Boolean);
    const digitos = /^\d+$/.test(texto) ? texto : null;
    return (tarjeta: number | null, ...nombres: (string | null | undefined)[]) => {
      if (palabras.length === 0) return true;
      if (digitos && tarjeta !== null && String(tarjeta).includes(digitos)) return true;
      const t = normalizarNombre(nombres.filter(Boolean).join(" "));
      return palabras.every((w) => t.includes(w));
    };
  }, [q]);

  const visibles = useMemo(
    () =>
      personas.filter((p) => {
        if (filtro === "sin_vincular" && p.contacto) return false;
        if (filtro === "pendientes" && !p.cambioPendiente && !p.ultimoError) return false;
        return coincide(p.tarjeta, p.nombre, p.contacto?.nombre, p.grupo);
      }),
    [personas, filtro, coincide],
  );
  const nuevasVisibles = filtro === "sin_vincular" ? [] : nuevas.filter((n) => coincide(n.tarjeta, n.nombre));
  const persona = personaId !== null ? (porId.get(personaId) ?? null) : null;

  // First screen (user 2026-12-02: "solo quiero ver los que necesito ver
  // ahora"): no search and no filter -> only what needs attention plus the
  // people touched lately; the full list is one click away.
  const enInicio = q.trim() === "" && filtro === "";
  const atencion = useMemo(() => personas.filter((p) => p.cambioPendiente || p.ultimoError), [personas]);
  const conError = atencion.filter((p) => !p.cambioPendiente).length;
  const recientes = useMemo(() => {
    const vistos = new Set(atencion.map((p) => p.id));
    const out: PersonaAcceso[] = [];
    for (const h of [...datos.historial].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      if (out.length >= RECIENTES) break;
      const p = h.personaId !== null ? porId.get(h.personaId) : undefined;
      if (!p || vistos.has(p.id)) continue;
      vistos.add(p.id);
      out.push(p);
    }
    return out;
  }, [datos.historial, porId, atencion]);

  function cambiarTab(t: PestanaAcceso) {
    setTab(t);
    ponerEnUrl({ tab: t === "tarjetas" ? null : t });
  }
  function abrirPersona(id: number | null) {
    if (id !== null && !porId.has(id)) return;
    setPersonaId(id);
    ponerEnUrl({ persona: id === null ? null : String(id) });
  }

  const nPuertas = controladoras.reduce((s, c) => s + c.puertas.length, 0);

  return (
    <div className="space-y-4 pb-20">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Control de acceso</h1>
          <p className="text-sm text-muted-foreground">Tarjetas y puertas de las oficinas en N3000: consulta, da y retira accesos. El agente del servidor aplica cada cambio.</p>
        </div>
        {permisos.agregar && (
          <Button className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={() => setNueva(true)}>
            <Plus className="size-4" aria-hidden />
            Nueva tarjeta
          </Button>
        )}
      </div>

      {agente.estado !== "conectado" && (
        <div role="alert" className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {agente.estado === "nunca" ? (
              <>
                <strong>El agente aún no se ha conectado.</strong> Los cambios quedan en cola hasta que se instale en el servidor de N3000.
              </>
            ) : (
              <>
                <strong>El agente no responde</strong> desde {fecha(agente.ultimaConexionAt)}
                {agente.ultimaConexionAt ? ` a las ${new Date(agente.ultimaConexionAt).toLocaleTimeString("es-DO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Santo_Domingo" })}` : ""}. Los
                cambios quedan en cola y se aplican cuando vuelva.
              </>
            )}
          </span>
        </div>
      )}

      {desactivados.length > 0 && (
        <section aria-label="Desactivados con acceso" className="space-y-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          <p className="flex items-center gap-2 font-semibold">
            <UserX className="size-4 shrink-0" aria-hidden />
            {desactivados.length === 1 ? "1 persona desactivada en la Agenda todavía tiene acceso" : `${desactivados.length} personas desactivadas en la Agenda todavía tienen acceso`}
          </p>
          <ul className="space-y-1">
            {desactivados.map((d) => (
              <li key={d.personaId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <button type="button" onClick={() => abrirPersona(d.personaId)} className="font-medium hover:underline">
                  {d.contactoNombre}
                </button>
                <span className="text-xs opacity-80 tabular-nums">
                  Tarjeta {d.tarjeta ?? "—"} · {d.puertas} {d.puertas === 1 ? "puerta" : "puertas"}
                  {d.desactivadoAt ? ` · desactivada el ${fecha(d.desactivadoAt)}` : ""}
                </span>
                {d.pendiente ? (
                  <Insignia tono="warn">Cambio en cola</Insignia>
                ) : (
                  permisos.editar && (
                    <Button size="sm" variant="outline" className="h-7 border-red-300 bg-background text-red-700 hover:bg-red-100 dark:border-red-900 dark:text-red-300" onClick={() => setRetirar(d)}>
                      Retirar acceso
                    </Button>
                  )
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div role="tablist" aria-label="Secciones" className="flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-muted p-1">
        {(
          [
            { key: "tarjetas", label: "Tarjetas", n: personas.length },
            { key: "puertas", label: "Puertas", n: nPuertas },
            { key: "historial", label: "Historial", n: null },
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

      {tab === "puertas" ? (
        <PuertasTab controladoras={controladoras} agente={agente} />
      ) : tab === "historial" ? (
        <HistorialAccesoTab historial={datos.historial} nombrePuerta={nombrePuerta} nombreFranja={nombreFranja} puedeEditar={permisos.editar} onAbrirPersona={(id) => abrirPersona(id)} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-60 flex-1 sm:max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setLimite(POR_PAGINA);
                }}
                placeholder="Busca una tarjeta o una persona…"
                aria-label="Buscar tarjetas"
                className="h-10 w-full rounded-lg border border-input bg-background pr-3 pl-9 text-sm"
              />
            </label>
            <select
              aria-label="Filtro"
              value={filtro}
              onChange={(e) => {
                setFiltro(e.target.value as Filtro);
                setLimite(POR_PAGINA);
              }}
              className="h-10 rounded-lg border border-input bg-background px-2 text-sm"
            >
              <option value="">Lo de ahora</option>
              <option value="todas">Todas las tarjetas ({personas.length})</option>
              <option value="sin_vincular">Sin vincular a la Agenda ({sinVincular})</option>
              <option value="pendientes">Pendientes o con error ({conPendientes + conError})</option>
            </select>
            {!enInicio && (
              <span className="ml-auto text-xs text-muted-foreground">
                {visibles.length + nuevasVisibles.length} {visibles.length + nuevasVisibles.length === 1 ? "tarjeta" : "tarjetas"}
              </span>
            )}
          </div>

          {enInicio ? (
            <div className="space-y-5">
              {nuevas.length + atencion.length > 0 ? (
                <section aria-labelledby="acc-atencion" className="space-y-2">
                  <h2 id="acc-atencion" className="flex items-center gap-2 text-sm font-semibold">
                    <AlertTriangle className="size-4 text-amber-600" aria-hidden />
                    Requieren atención
                    <span className="font-normal text-muted-foreground">· en cola o con error</span>
                  </h2>
                  <TablaTarjetas personas={atencion} nuevas={nuevas} grupos={datos.grupos} nombrePuerta={nombrePuerta} onAbrir={abrirPersona} vacio="" />
                </section>
              ) : (
                <p className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
                  <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
                  Todo al día: no hay cambios en cola ni con error.
                </p>
              )}
              {recientes.length > 0 && (
                <section aria-labelledby="acc-recientes" className="space-y-2">
                  <h2 id="acc-recientes" className="flex items-center gap-2 text-sm font-semibold">
                    <History className="size-4 text-muted-foreground" aria-hidden />
                    Cambios recientes
                  </h2>
                  <TablaTarjetas personas={recientes} nuevas={[]} grupos={datos.grupos} nombrePuerta={nombrePuerta} onAbrir={abrirPersona} vacio="" />
                </section>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-4 text-sm text-muted-foreground">
                <span>
                  Para ver a alguien, búscalo por tarjeta o nombre. Hay {personas.length} {personas.length === 1 ? "tarjeta" : "tarjetas"} en total.
                </span>
                <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setFiltro("todas")}>
                  <List className="size-4" aria-hidden />
                  Ver todas
                </Button>
              </div>
            </div>
          ) : (
            <>
              <TablaTarjetas
                personas={visibles.slice(0, limite)}
                nuevas={nuevasVisibles}
                grupos={datos.grupos}
                nombrePuerta={nombrePuerta}
                onAbrir={abrirPersona}
                vacio={personas.length === 0 ? "Todavía no hay tarjetas: llegan con la primera lectura del agente." : "Ninguna tarjeta coincide con la búsqueda."}
              />
              {visibles.length > limite && (
                <div className="flex justify-center">
                  <Button variant="outline" size="sm" onClick={() => setLimite((l) => l + POR_PAGINA * 2)}>
                    Mostrar más ({visibles.length - limite} restantes)
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {persona && (
        <PersonaAccesoPanel
          key={`${persona.id}:${persona.permisos.map((p) => `${p.puerta_id}-${p.franja_id}`).join(",")}:${persona.cambioPendiente?.id ?? ""}`}
          persona={persona}
          controladoras={controladoras}
          franjas={franjas}
          contactos={datos.contactos}
          permisos={permisos}
          onCerrar={() => abrirPersona(null)}
        />
      )}
      {nueva && (
        <NuevaTarjetaDialog contactos={datos.contactos} grupos={datos.grupos} controladoras={controladoras} franjas={franjas} tarjetasUsadas={tarjetasUsadas} onCerrar={() => setNueva(false)} />
      )}
      {retirar && (
        <RetirarAccesosDialog
          persona={{ id: retirar.personaId, nombre: retirar.contactoNombre, tarjeta: retirar.tarjeta }}
          puertas={(porId.get(retirar.personaId)?.permisos ?? []).map((p) => nombrePuerta(p.puerta_id))}
          motivoInicial="Persona desactivada en la Agenda"
          onCerrar={() => setRetirar(null)}
        />
      )}
    </div>
  );
}

function TablaTarjetas({
  personas,
  nuevas,
  grupos,
  nombrePuerta,
  onAbrir,
  vacio,
}: {
  personas: PersonaAcceso[];
  nuevas: DatosControlAcceso["nuevas"];
  grupos: DatosControlAcceso["grupos"];
  nombrePuerta: (id: number) => string;
  onAbrir: (id: number) => void;
  vacio: string;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Tarjeta</th>
            <th className="px-3 py-2 font-medium">Persona</th>
            <th className="px-3 py-2 font-medium">Grupo</th>
            <th className="px-3 py-2 font-medium">Puertas</th>
            <th className="px-3 py-2 font-medium">Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {nuevas.map((n) => (
            <tr key={n.cambioId} className="bg-[#04B1AF]/4">
              <td className="px-3 py-2 font-medium tabular-nums">{n.tarjeta}</td>
              <td className="px-3 py-2">
                <span className="block font-medium">{n.nombre}</span>
                <span className="block text-xs text-muted-foreground">Tarjeta nueva, aún no está en N3000</span>
              </td>
              <td className="px-3 py-2 text-xs">{nombreGrupo(grupos.find((g) => g.id === n.grupoId)?.nombre ?? null) || "—"}</td>
              <td className="px-3 py-2">
                <ChipsPuertas permisos={n.agregar} nombrePuerta={nombrePuerta} />
              </td>
              <td className="px-3 py-2">
                <InsigniaCambio estado={n.estado} />
              </td>
            </tr>
          ))}
          {personas.length === 0 && nuevas.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-3 py-12 text-center text-muted-foreground">
                {vacio}
              </td>
            </tr>
          ) : (
            personas.map((p) => <FilaPersona key={p.id} persona={p} nombrePuerta={nombrePuerta} onAbrir={() => onAbrir(p.id)} />)
          )}
        </tbody>
      </table>
    </div>
  );
}

function FilaPersona({ persona: p, nombrePuerta, onAbrir }: { persona: PersonaAcceso; nombrePuerta: (id: number) => string; onAbrir: () => void }) {
  return (
    <tr className="cursor-pointer hover:bg-muted/40" onClick={onAbrir}>
      <td className="px-3 py-2 font-medium tabular-nums">{p.tarjeta ?? "—"}</td>
      <td className="px-3 py-2">
        <button
          type="button"
          className="block text-left font-medium hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            onAbrir();
          }}
        >
          {p.nombre}
        </button>
        {p.contacto ? (
          <span className={cn("block truncate text-xs", p.contacto.activo ? "text-muted-foreground" : "text-red-700 dark:text-red-300")}>
            {p.contacto.nombre}
            {p.contacto.departamento ? ` · ${p.contacto.departamento}` : ""}
            {!p.contacto.activo ? " · desactivada" : ""}
          </span>
        ) : (
          <span className="block text-xs text-amber-700 dark:text-amber-300">Sin vincular a la Agenda</span>
        )}
      </td>
      <td className="px-3 py-2 text-xs">{nombreGrupo(p.grupo) || "—"}</td>
      <td className="px-3 py-2">
        <ChipsPuertas permisos={p.permisos} nombrePuerta={nombrePuerta} />
      </td>
      <td className="px-3 py-2">
        {p.cambioPendiente ? (
          <InsigniaCambio estado={p.cambioPendiente.estado} />
        ) : p.ultimoError ? (
          <InsigniaCambio estado="error" />
        ) : (
          <span className="text-xs text-muted-foreground">Al día</span>
        )}
      </td>
    </tr>
  );
}
