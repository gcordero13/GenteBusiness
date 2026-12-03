"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock, CreditCard, DoorOpen, Link2Off, Plus, RotateCcw, Search, UserX, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { normalizarNombre, resumenCambio } from "@/lib/controlAcceso/reglas";
import { TIPOS_CAMBIO, type AgenteAcceso, type DatosControlAcceso, type DesactivadoConAcceso, type FilaHistorialAcceso, type PersonaAcceso } from "@/lib/controlAcceso/vista";
import { Insignia, fecha } from "../inventario-ti/piezas";
import { reintentarCambio } from "./actions";
import { HistorialAccesoTab } from "./HistorialAccesoTab";
import { NuevaTarjetaDialog } from "./NuevaTarjetaDialog";
import { PersonaAccesoPanel } from "./PersonaAccesoPanel";
import { PuertasTab } from "./PuertasTab";
import { AvatarPersona, ChipTarjeta, ChipsPuertas, EstadoTarjeta, InsigniaCambio, RetirarAccesosDialog, TEAL_TEXTO, haceCuanto, mismoNombre, nombreGrupo, useMinuto } from "./piezas";

export type PestanaAcceso = "tarjetas" | "puertas" | "historial";
/** "" = the first screen (only what needs attention now); "todas" = the whole list. */
type Filtro = "" | "todas" | "sin_vincular" | "pendientes";
type Nombres = { puerta: (id: number) => string; franja: (id: number) => string };

const POR_PAGINA = 60;
/** While something waits for the agent, reload every 15 s so the result shows up. */
const REFRESCO_MS = 15_000;
/** People touched lately, shown on the first screen. */
const RECIENTES = 8;

const FOCO = "outline-none focus-visible:ring-2 focus-visible:ring-[#04B1AF]/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const CONTROL =
  "h-11 rounded-xl border border-input bg-card text-sm shadow-xs transition-shadow focus-visible:border-[#04B1AF] focus-visible:ring-3 focus-visible:ring-[#04B1AF]/20 focus-visible:outline-none";

/** Keeps the address bar in step so a reload (or a shared link) opens the same thing. */
function ponerEnUrl(cambios: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(cambios)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  window.history.replaceState(null, "", url);
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-DO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Santo_Domingo" });
const FECHA_CORTA = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", timeZone: "America/Santo_Domingo" });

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
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [reintentando, setReintentando] = useState<string | null>(null);
  const [, iniciar] = useTransition();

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
  const { recientes, ultimoDe } = useMemo(() => {
    const vistos = new Set(atencion.map((p) => p.id));
    const out: PersonaAcceso[] = [];
    const ultimo = new Map<number, FilaHistorialAcceso>();
    for (const h of [...datos.historial].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      if (out.length >= RECIENTES) break;
      const p = h.personaId !== null ? porId.get(h.personaId) : undefined;
      if (!p || vistos.has(p.id)) continue;
      vistos.add(p.id);
      out.push(p);
      ultimo.set(p.id, h);
    }
    return { recientes: out, ultimoDe: ultimo };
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
  function filtrar(f: Filtro) {
    setFiltro(f);
    setLimite(POR_PAGINA);
  }
  function reintentar(id: string) {
    setErrorAccion(null);
    setReintentando(id);
    iniciar(async () => {
      const r = await reintentarCambio(id);
      setReintentando(null);
      if (r.error) return setErrorAccion(r.error);
      mostrarGuardado("Reintento en cola");
      router.refresh();
    });
  }

  const nPuertas = controladoras.reduce((s, c) => s + c.puertas.length, 0);
  const puertasActivas = controladoras.reduce((s, c) => s + c.puertas.filter((p) => p.habilitada).length, 0);
  const responden = controladoras.filter((c) => c.estado === "responde").length;
  const enCola = conPendientes + conError;
  const nombres: Nombres = { puerta: nombrePuerta, franja: nombreFranja };
  const fila = { nombres, onAbrir: abrirPersona, puedeReintentar: permisos.editar, reintentando, onReintentar: reintentar };

  const kpis: { clave: string; valor: number; unidad?: string; etiqueta: string; icono: LucideIcon; acento: Acento; filtro: Filtro | null; movil: boolean; titulo?: string; nombre?: string }[] = [
    {
      clave: "tarjetas",
      valor: personas.length,
      etiqueta: "Tarjetas",
      icono: CreditCard,
      acento: "teal",
      filtro: "todas",
      movil: true,
      titulo: nuevas.length > 0 ? `${nuevas.length} ${nuevas.length === 1 ? "nueva" : "nuevas"} en cola` : undefined,
    },
    {
      clave: "puertas",
      valor: puertasActivas,
      unidad: puertasActivas === 1 ? "puerta" : "puertas",
      etiqueta: controladoras.length === 0 ? "Sin datos del agente" : `${responden} de ${controladoras.length} controladoras responden`,
      icono: DoorOpen,
      nombre: "Puertas activas",
      acento: controladoras.length > 0 && responden < controladoras.length ? "amber" : "blue",
      filtro: null,
      movil: false,
    },
    {
      clave: "cola",
      valor: enCola,
      etiqueta: "En cola o con error",
      icono: Clock,
      acento: enCola > 0 ? "amber" : "slate",
      filtro: "pendientes",
      movil: true,
      titulo: conError > 0 ? `${conError} con error` : undefined,
    },
    { clave: "sin_vincular", valor: sinVincular, etiqueta: "Sin vincular a la Agenda", icono: Link2Off, acento: "slate", filtro: "sin_vincular", movil: false },
  ];

  return (
    <div className="space-y-5 pb-20">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">Control de acceso</h1>
            <PildoraAgente agente={agente} onClick={() => cambiarTab("puertas")} />
          </div>
          <p className="text-sm text-muted-foreground">Tarjetas y puertas de las oficinas en N3000: consulta, da y retira accesos. El agente del servidor aplica cada cambio.</p>
        </div>
        {permisos.agregar && (
          <Button className="h-11 gap-2 rounded-xl bg-[#036E6C] px-[18px] text-sm font-semibold text-white shadow-sm hover:bg-[#036E6C]/90" onClick={() => setNueva(true)}>
            <Plus className="size-4" aria-hidden />
            Nueva tarjeta
          </Button>
        )}
      </header>

      <section aria-label="Resumen" className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
        {kpis.map((k) => {
          const activa = tab === "tarjetas" && k.filtro !== null && filtro === k.filtro;
          return (
            <Kpi
              key={k.clave}
              {...k}
              activa={activa}
              onClick={() => {
                if (k.filtro === null) return cambiarTab("puertas");
                if (tab !== "tarjetas") cambiarTab("tarjetas");
                filtrar(activa ? "" : k.filtro);
              }}
            />
          );
        })}
      </section>

      {agente.estado !== "conectado" && (
        <div role="alert" className="flex items-center gap-3.5 rounded-2xl border border-amber-200 bg-card px-4 py-3 text-sm dark:border-amber-900/70">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300" aria-hidden>
            <AlertTriangle className="size-[18px]" />
          </span>
          <span className="leading-snug text-muted-foreground">
            {agente.estado === "nunca" ? (
              <>
                <strong className="font-semibold text-amber-800 dark:text-amber-300">El agente aún no se ha conectado.</strong> Los cambios quedan en cola hasta que se instale en el servidor de N3000.
              </>
            ) : (
              <>
                <strong className="font-semibold text-amber-800 dark:text-amber-300">El agente no responde</strong> desde {fecha(agente.ultimaConexionAt)}
                {agente.ultimaConexionAt ? ` a las ${hora(agente.ultimaConexionAt)}` : ""}. Los cambios quedan en cola y se aplican cuando vuelva.
              </>
            )}
          </span>
        </div>
      )}

      {desactivados.length > 0 && (
        <section aria-label="Desactivados con acceso" className="divide-y divide-red-100 overflow-hidden rounded-2xl border border-red-200 bg-card dark:divide-red-900/40 dark:border-red-900/60">
          {desactivados.map((d) => (
            <div key={d.personaId} className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-4 py-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" aria-hidden>
                <UserX className="size-[18px]" />
              </span>
              <p className="min-w-0 flex-[1_1_16rem] text-sm leading-snug text-muted-foreground">
                <button type="button" onClick={() => abrirPersona(d.personaId)} className={cn("rounded font-semibold text-red-700 hover:underline dark:text-red-300", FOCO)}>
                  {d.contactoNombre}
                </button>{" "}
                fue desactivado en la Agenda{d.desactivadoAt ? ` el ${FECHA_CORTA.format(new Date(d.desactivadoAt))}` : ""} y todavía abre {d.puertas} {d.puertas === 1 ? "puerta" : "puertas"}
                {d.tarjeta !== null ? ` (tarjeta ${d.tarjeta})` : ""}.
              </p>
              {d.pendiente ? (
                <Insignia tono="warn">Cambio en cola</Insignia>
              ) : (
                permisos.editar && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 rounded-[9px] border-red-300 px-3.5 text-[13px] font-semibold text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40"
                    onClick={() => setRetirar(d)}
                  >
                    Retirar acceso
                  </Button>
                )
              )}
            </div>
          ))}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Secciones" className="flex max-w-full shrink-0 gap-1 overflow-x-auto rounded-xl bg-muted p-1">
          {(
            [
              { key: "tarjetas", label: "Tarjetas", n: personas.length },
              { key: "puertas", label: "Puertas", n: nPuertas },
              { key: "historial", label: "Historial", n: null },
            ] as const
          ).map((p) => {
            const activa = tab === p.key;
            return (
              <button
                key={p.key}
                type="button"
                role="tab"
                aria-selected={activa}
                onClick={() => cambiarTab(p.key)}
                className={cn(
                  "inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-[9px] px-3.5 text-[13px] whitespace-nowrap transition-colors",
                  FOCO,
                  activa ? "bg-background font-semibold text-foreground shadow-sm dark:bg-zinc-700" : "font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
                {p.n !== null && <span className="text-xs tabular-nums opacity-60">{p.n}</span>}
              </button>
            );
          })}
        </div>
        {tab === "tarjetas" && (
          <>
            <label className="relative min-w-0 flex-[1_1_18rem]">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setLimite(POR_PAGINA);
                }}
                placeholder="Busca por número de tarjeta o nombre…"
                aria-label="Buscar tarjetas"
                className={cn(CONTROL, "w-full pr-3 pl-[42px] placeholder:text-muted-foreground/80")}
              />
            </label>
            <select aria-label="Filtro" value={filtro} onChange={(e) => filtrar(e.target.value as Filtro)} className={cn(CONTROL, "min-w-0 flex-[0_1_auto] px-3")}>
              <option value="">Lo de ahora</option>
              <option value="todas">Todas las tarjetas ({personas.length})</option>
              <option value="sin_vincular">Sin vincular a la Agenda ({sinVincular})</option>
              <option value="pendientes">Pendientes o con error ({enCola})</option>
            </select>
          </>
        )}
      </div>

      {tab === "puertas" ? (
        <PuertasTab controladoras={controladoras} agente={agente} />
      ) : tab === "historial" ? (
        <HistorialAccesoTab historial={datos.historial} nombrePuerta={nombrePuerta} nombreFranja={nombreFranja} puedeEditar={permisos.editar} onAbrirPersona={(id) => abrirPersona(id)} />
      ) : (
        <div className="space-y-6">
          {errorAccion && (
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {errorAccion}
            </p>
          )}
          {enInicio ? (
            <>
              {nuevas.length + atencion.length > 0 ? (
                <section aria-labelledby="acc-atencion" className="space-y-2.5">
                  <h2 id="acc-atencion" className="text-sm font-semibold">
                    Requieren atención <span className="font-medium text-muted-foreground">· en cola o con error</span>
                  </h2>
                  <ListaTarjetas etiqueta="Requieren atención" personas={atencion} nuevas={nuevas} grupos={datos.grupos} fila={fila} vacio="" />
                </section>
              ) : (
                <p className="flex items-center gap-3 rounded-2xl border bg-card px-4 py-3.5 text-sm text-muted-foreground">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" aria-hidden>
                    <CheckCircle2 className="size-[18px]" />
                  </span>
                  Todo al día: no hay cambios en cola ni con error.
                </p>
              )}
              {recientes.length > 0 && (
                <section aria-labelledby="acc-recientes" className="space-y-2.5">
                  <h2 id="acc-recientes" className="text-sm font-semibold">
                    Cambios recientes
                  </h2>
                  <ListaTarjetas etiqueta="Cambios recientes" personas={recientes} nuevas={[]} grupos={datos.grupos} fila={fila} ultimoDe={ultimoDe} vacio="" />
                </section>
              )}
              <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-zinc-300 px-4 py-4 text-center text-sm text-muted-foreground sm:flex-row dark:border-zinc-700">
                Para ver a alguien más, búscalo arriba.
                <Button variant="outline" className="h-9 rounded-[9px] px-3.5 text-[13px] font-semibold" onClick={() => filtrar("todas")}>
                  Ver las {personas.length} tarjetas
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="-mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {visibles.length + nuevasVisibles.length} {visibles.length + nuevasVisibles.length === 1 ? "tarjeta" : "tarjetas"}
                </span>
                <button type="button" onClick={() => {
                    setQ("");
                    filtrar("");
                  }} className={cn("rounded font-medium hover:underline", TEAL_TEXTO, FOCO)}>
                  Volver a lo de ahora
                </button>
              </div>
              <ListaTarjetas
                etiqueta="Tarjetas"
                personas={visibles.slice(0, limite)}
                nuevas={nuevasVisibles}
                grupos={datos.grupos}
                fila={fila}
                vacio={personas.length === 0 ? "Todavía no hay tarjetas: llegan con la primera lectura del agente." : "Ninguna tarjeta coincide con la búsqueda."}
              />
              {visibles.length > limite && (
                <div className="flex justify-center">
                  <Button variant="outline" className="h-9 rounded-[9px] px-4" onClick={() => setLimite((l) => l + POR_PAGINA * 2)}>
                    Mostrar más ({visibles.length - limite} restantes)
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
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

/** Agent status next to the title: green when connected, amber when silent, grey before its first connection. */
function PildoraAgente({ agente, onClick }: { agente: AgenteAcceso; onClick: () => void }) {
  const minuto = useMinuto();
  const hace = haceCuanto(agente.ultimaConexionAt, minuto);
  const e = {
    conectado: { texto: "Agente conectado", punto: "bg-emerald-500", caja: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
    sin_respuesta: { texto: "Sin respuesta", punto: "bg-amber-500", caja: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
    nunca: { texto: "Nunca se ha conectado", punto: "bg-zinc-400", caja: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300" },
  }[agente.estado];
  return (
    <button
      type="button"
      onClick={onClick}
      title={agente.version ? `Agente de N3000 · versión ${agente.version}` : "Agente de N3000"}
      className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-85", e.caja, FOCO)}
    >
      <span className="relative flex size-[7px]" aria-hidden>
        {agente.estado === "conectado" && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
        <span className={cn("relative inline-flex size-[7px] rounded-full", e.punto)} />
      </span>
      {e.texto}
      {agente.estado !== "nunca" && hace && <span className="font-medium opacity-80"> · {hace}</span>}
    </button>
  );
}

const ACENTOS = {
  teal: { caja: "", icono: "bg-[#E6F7F7] text-[#036E6C] dark:bg-[#04B1AF]/15 dark:text-[#5FD6D4]", texto: "" },
  blue: { caja: "", icono: "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300", texto: "" },
  amber: {
    caja: "border-amber-200 bg-amber-50 dark:border-amber-900/70 dark:bg-amber-950/30",
    icono: "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300",
    texto: "text-amber-900 dark:text-amber-200",
  },
  slate: { caja: "", icono: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300", texto: "" },
};
type Acento = keyof typeof ACENTOS;

function Kpi({
  valor,
  unidad,
  etiqueta,
  icono: Icono,
  acento,
  filtro,
  activa,
  movil,
  titulo,
  nombre,
  onClick,
}: {
  valor: number;
  unidad?: string;
  etiqueta: string;
  icono: LucideIcon;
  acento: Acento;
  filtro: Filtro | null;
  activa: boolean;
  movil: boolean;
  titulo?: string;
  nombre?: string;
  onClick: () => void;
}) {
  const a = ACENTOS[acento];
  return (
    <button
      type="button"
      aria-pressed={filtro !== null ? activa : undefined}
      aria-label={nombre ? `${nombre}: ${valor} (${etiqueta})` : `${etiqueta}: ${valor}${titulo ? ` (${titulo})` : ""}`}
      onClick={onClick}
      title={titulo}
      className={cn(
        "items-center gap-3.5 rounded-2xl border bg-card px-3.5 py-3 text-left transition-all hover:-translate-y-px hover:shadow-md sm:px-[18px] sm:py-4",
        movil ? "flex" : "hidden sm:flex",
        a.caja,
        FOCO,
        activa ? "border-[#04B1AF] ring-1 ring-[#04B1AF]" : "hover:border-[#04B1AF]/50",
      )}
    >
      <span className={cn("hidden size-11 shrink-0 items-center justify-center rounded-xl sm:flex", a.icono)} aria-hidden>
        <Icono className="size-[22px]" strokeWidth={1.8} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className={cn("text-[22px] leading-tight font-bold tabular-nums sm:text-[26px]", a.texto)}>
          {valor}
          {unidad && <span className="text-sm font-medium text-muted-foreground"> {unidad}</span>}
        </span>
        <span className={cn("truncate text-xs text-muted-foreground sm:text-[13px]", a.texto)}>{etiqueta}</span>
      </span>
    </button>
  );
}

type PropsFila = {
  nombres: Nombres;
  onAbrir: (id: number) => void;
  puedeReintentar: boolean;
  reintentando: string | null;
  onReintentar: (cambioId: string) => void;
};

// Phones: a stacked card per person (who + state, then card and doors).
// From md up: one row with columns, the list in a single card.
const GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,2.6fr)_minmax(0,1fr)] md:gap-4";
const LISTA = "space-y-2.5 md:space-y-0 md:divide-y md:overflow-hidden md:rounded-2xl md:border md:bg-card";
const ITEM = "relative rounded-2xl border bg-card p-3.5 md:rounded-none md:border-0 md:bg-transparent md:px-[18px] md:py-3.5";

function ListaTarjetas({
  etiqueta,
  personas,
  nuevas,
  grupos,
  fila,
  ultimoDe,
  vacio,
}: {
  etiqueta: string;
  personas: PersonaAcceso[];
  nuevas: DatosControlAcceso["nuevas"];
  grupos: DatosControlAcceso["grupos"];
  fila: PropsFila;
  ultimoDe?: Map<number, FilaHistorialAcceso>;
  vacio: string;
}) {
  if (personas.length === 0 && nuevas.length === 0)
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border bg-card px-4 py-12 text-center text-sm text-muted-foreground">
        <Search className="size-5 opacity-60" aria-hidden />
        {vacio}
      </div>
    );
  return (
    <ul aria-label={etiqueta} className={LISTA}>
      {nuevas.map((n) => (
        <li key={n.cambioId} className={cn(ITEM, "bg-[#04B1AF]/[0.04] md:bg-[#04B1AF]/[0.04]")}>
          <div className={GRID}>
            <div className="flex min-w-0 items-center gap-3">
              <span className={cn("flex size-[42px] shrink-0 items-center justify-center rounded-full border-2 border-dashed border-[#04B1AF]/60", TEAL_TEXTO)} aria-hidden>
                <Plus className="size-4" />
              </span>
              <div className="min-w-0 flex-1 overflow-hidden">
                <p className="truncate text-sm font-semibold">{n.nombre}</p>
                <p className="truncate text-xs text-muted-foreground">
                  Tarjeta nueva, aún no está en N3000{nombreGrupo(grupos.find((g) => g.id === n.grupoId)?.nombre ?? null) ? ` · ${nombreGrupo(grupos.find((g) => g.id === n.grupoId)?.nombre ?? null)}` : ""}
                </p>
              </div>
            </div>
            <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-1.5 md:contents">
              <ChipTarjeta tarjeta={n.tarjeta} />
              <ChipsPuertas permisos={[]} cambio={{ agregar: n.agregar }} nombrePuerta={fila.nombres.puerta} />
            </div>
            <div className="col-start-2 row-start-1 justify-self-end md:col-start-4">
              <InsigniaCambio estado={n.estado} />
            </div>
          </div>
        </li>
      ))}
      {personas.map((p) => (
        <FilaPersona key={p.id} persona={p} ultimo={ultimoDe?.get(p.id)} {...fila} />
      ))}
    </ul>
  );
}

function FilaPersona({ persona: p, ultimo, nombres, onAbrir, puedeReintentar, reintentando, onReintentar }: { persona: PersonaAcceso; ultimo?: FilaHistorialAcceso } & PropsFila) {
  const minuto = useMinuto();
  const principal = p.contacto?.nombre ?? p.nombre;
  const otroNombre = p.contacto && !mismoNombre(p.contacto.nombre, p.nombre);
  const departamento = p.contacto?.departamento ?? (p.contacto ? null : nombreGrupo(p.grupo) || null);
  const error = !p.cambioPendiente ? p.ultimoError : null;
  const errorId = error?.id;
  const botonReintentar = (clase: string) =>
    errorId && puedeReintentar ? (
      <Button
        type="button"
        variant="outline"
        onClick={() => onReintentar(errorId)}
        disabled={reintentando !== null}
        className={cn("relative z-10 h-[30px] gap-1 rounded-lg px-2.5 text-xs font-semibold", TEAL_TEXTO, clase)}
      >
        <RotateCcw className="size-3.5" aria-hidden />
        {reintentando === errorId ? "Reintentando…" : "Reintentar"}
      </Button>
    ) : null;

  let detalle: React.ReactNode;
  if (error) {
    detalle = <span className="line-clamp-2 block text-red-700 dark:text-red-300">{error.error ?? "El último cambio no se aplicó"}</span>;
  } else if (ultimo && !p.cambioPendiente) {
    const que = resumenCambio(ultimo, nombres) || TIPOS_CAMBIO[ultimo.tipo].toLowerCase();
    const cuando = haceCuanto(ultimo.createdAt, minuto);
    detalle = (
      <span className="block truncate">
        {[departamento, ultimo.tipo === "nueva" ? "tarjeta nueva" : que, cuando].filter(Boolean).join(" · ")}
      </span>
    );
  } else {
    detalle = (
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
        {p.contacto ? (
          <>
            {departamento && <span className="truncate">{departamento}</span>}
            {otroNombre && (
              <span className="truncate">
                {departamento && <span aria-hidden>· </span>}en N3000: <span>{p.nombre}</span>
              </span>
            )}
            {!p.contacto.activo && <span className="font-medium text-red-700 dark:text-red-300">· desactivada en la Agenda</span>}
          </>
        ) : (
          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
            <Link2Off className="size-3" aria-hidden />
            Sin vincular a la Agenda{departamento ? ` · ${departamento}` : ""}
          </span>
        )}
      </span>
    );
  }

  return (
    <li className={cn(ITEM, "transition-colors hover:bg-muted/40 md:hover:bg-muted/40 has-[button.fila:focus-visible]:bg-muted/40")}>
      <div className={GRID}>
        <div className="flex min-w-0 items-center gap-3">
          <AvatarPersona nombre={principal} foto={p.contacto?.foto} className={cn(p.contacto && !p.contacto.activo && "grayscale")} />
          <div className="min-w-0 flex-1 overflow-hidden">
            <button
              type="button"
              onClick={() => onAbrir(p.id)}
              className="fila block max-w-full truncate text-left text-sm font-semibold outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-[#04B1AF]/60 md:after:rounded-none"
            >
              {principal}
            </button>
            <div className="text-xs text-muted-foreground">{detalle}</div>
          </div>
        </div>
        <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-1.5 md:contents">
          <ChipTarjeta tarjeta={p.tarjeta} />
          <ChipsPuertas permisos={p.permisos} cambio={p.cambioPendiente} nombrePuerta={nombres.puerta} />
        </div>
        <div className="col-start-2 row-start-1 flex items-center gap-2 justify-self-end md:col-start-4">
          {ultimo && !p.cambioPendiente && !p.ultimoError ? <InsigniaCambio estado={ultimo.estado} /> : <EstadoTarjeta persona={p} />}
          {botonReintentar("hidden md:inline-flex")}
        </div>
        {errorId && puedeReintentar && <div className="col-span-2 row-start-3 md:hidden">{botonReintentar("h-10 w-full rounded-[10px] text-[13px]")}</div>}
      </div>
    </li>
  );
}
