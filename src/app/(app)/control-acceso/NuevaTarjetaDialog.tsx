"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CreditCard, Search, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { normalizarNombre, validarTarjeta } from "@/lib/controlAcceso/reglas";
import type { ContactoAcceso, ControladoraAcceso } from "@/lib/controlAcceso/vista";
import { Avatar } from "../inventario-ti/piezas";
import { crearTarjeta } from "./actions";
import { SelectorPuertas, TEAL_TEXTO, nombreGrupo } from "./piezas";

const CAMPO =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus-visible:border-[#04B1AF] focus-visible:ring-3 focus-visible:ring-[#04B1AF]/20 focus-visible:outline-none aria-invalid:border-red-400";

/** The N3000 group whose name holds the person's Agenda department, if any. */
function grupoSugerido(departamento: string | null, grupos: { id: number; nombre: string }[]): number | null {
  const d = normalizarNombre(departamento);
  if (!d) return null;
  return grupos.find((g) => normalizarNombre(nombreGrupo(g.nombre)) === d)?.id ?? grupos.find((g) => normalizarNombre(g.nombre).includes(d))?.id ?? null;
}

function Paso({ n, titulo, nota, hecho, children }: { n: number; titulo: string; nota?: string; hecho: boolean; children: React.ReactNode }) {
  return (
    <section className="space-y-3" aria-label={titulo}>
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums transition-colors",
            hecho ? "bg-[#04B1AF] text-white" : "bg-muted text-muted-foreground ring-1 ring-border",
          )}
          aria-hidden
        >
          {hecho ? <Check className="size-3.5" /> : n}
        </span>
        <h3 className="text-sm font-semibold">{titulo}</h3>
        {nota && <span className="text-xs text-muted-foreground">{nota}</span>}
      </div>
      <div className="space-y-3 pl-[34px]">{children}</div>
    </section>
  );
}

function Etiqueta({ children }: { children: React.ReactNode }) {
  return <span className="text-xs font-medium text-muted-foreground">{children}</span>;
}

/** A new card: number, who (Agenda person or a free name), N3000 group and doors. */
export function NuevaTarjetaDialog({
  contactos,
  grupos,
  controladoras,
  franjas,
  tarjetasUsadas,
  onCerrar,
}: {
  contactos: ContactoAcceso[];
  grupos: { id: number; nombre: string }[];
  controladoras: ControladoraAcceso[];
  franjas: { id: number; nombre: string }[];
  /** Cards already in the portal (in scope or queued), to warn before sending. */
  tarjetasUsadas: Map<number, string>;
  onCerrar: () => void;
}) {
  const router = useRouter();
  const [tarjeta, setTarjeta] = useState("");
  const [deAgenda, setDeAgenda] = useState(true);
  const [contactoId, setContactoId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [nombre, setNombre] = useState("");
  const [grupoId, setGrupoId] = useState<number | "">("");
  const [marcadas, setMarcadas] = useState<Map<number, number>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  const validada = tarjeta.trim() ? validarTarjeta(tarjeta) : null;
  const usadaPor = validada?.ok ? tarjetasUsadas.get(validada.tarjeta) : undefined;
  const contacto = contactoId ? contactos.find((c) => c.id === contactoId) : undefined;
  const coincidencias = useMemo(() => {
    const palabras = normalizarNombre(q).split(" ").filter(Boolean);
    if (palabras.length === 0) return [];
    return contactos.filter((c) => palabras.every((w) => normalizarNombre(`${c.nombre} ${c.departamento ?? ""}`).includes(w))).slice(0, 6);
  }, [q, contactos]);

  const nombrePuerta = useMemo(() => {
    const m = new Map(controladoras.flatMap((c) => c.puertas.map((p) => [p.id, p.nombre] as const)));
    return (id: number) => m.get(id) ?? `Puerta ${id}`;
  }, [controladoras]);
  const nombreFranja = (id: number) => franjas.find((f) => f.id === id)?.nombre ?? `Horario ${id}`;
  const grupo = grupoId === "" ? null : grupos.find((g) => g.id === grupoId);

  const tarjetaLista = Boolean(validada?.ok && !usadaPor);
  const personaLista = Boolean((!deAgenda || contactoId) && nombre.trim());
  const paso1Listo = tarjetaLista && personaLista && grupoId !== "";
  const puertasListas = marcadas.size > 0;

  function elegir(c: ContactoAcceso) {
    setContactoId(c.id);
    setQ("");
    // N3000 keeps names in capitals without accents.
    setNombre(c.nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().slice(0, 50));
    const sugerido = grupoSugerido(c.departamento, grupos);
    if (sugerido !== null && grupoId === "") setGrupoId(sugerido);
  }

  function crear() {
    setError(null);
    if (!validada?.ok) return setError(validada && !validada.ok ? validada.error : "Escribe el número de la tarjeta.");
    if (usadaPor) return setError(`La tarjeta ${validada.tarjeta} ya está asignada a ${usadaPor}.`);
    if (deAgenda && !contactoId) return setError("Elige a la persona de la Agenda.");
    if (!nombre.trim()) return setError("Escribe el nombre de la persona.");
    if (grupoId === "") return setError("Elige el grupo de N3000.");
    if (marcadas.size === 0) return setError("Marca al menos una puerta.");
    iniciar(async () => {
      const r = await crearTarjeta({
        tarjeta: validada.tarjeta,
        contacto_id: deAgenda ? contactoId : null,
        nombre,
        grupo_id: grupoId,
        puertas: [...marcadas].map(([puerta_id, franja_id]) => ({ puerta_id, franja_id })),
      });
      if (r.error) return setError(r.error);
      mostrarGuardado("Tarjeta en cola");
      router.refresh();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-[4%] max-h-[92vh] gap-0 p-0 sm:max-w-4xl">
        <DialogHeader className="sticky top-0 z-10 flex-row items-center gap-3 border-b bg-popover/95 px-5 py-4 pr-12 backdrop-blur">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5FD6D4]" aria-hidden>
            <CreditCard className="size-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <DialogTitle className="text-lg font-semibold">Nueva tarjeta</DialogTitle>
            <DialogDescription>El agente la crea en N3000 y la sube a las puertas marcadas. Vigencia: desde hoy hasta el 31/12/2099 23:59.</DialogDescription>
          </div>
        </DialogHeader>

        <div className="grid min-h-0 md:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="space-y-7 px-5 py-5">
            <Paso n={1} titulo="Tarjeta y persona" hecho={paso1Listo}>
              <label className="block space-y-1.5">
                <Etiqueta>Número de tarjeta</Etiqueta>
                <span className="relative block">
                  <CreditCard className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <input
                    value={tarjeta}
                    onChange={(e) => setTarjeta(e.target.value)}
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="Ej. 7711598"
                    className={cn(CAMPO, "pl-9 font-medium tabular-nums")}
                    aria-invalid={validada ? !validada.ok || Boolean(usadaPor) : undefined}
                  />
                </span>
                {validada && !validada.ok && <span className="block text-xs text-red-600 dark:text-red-400">{validada.error}</span>}
                {usadaPor && <span className="block text-xs text-red-600 dark:text-red-400">Ya está asignada a {usadaPor}.</span>}
              </label>

              <div className="space-y-2">
                <div role="radiogroup" aria-label="Persona" className="flex gap-1 rounded-xl bg-muted p-1 text-sm">
                  {[
                    { v: true, label: "De la Agenda" },
                    { v: false, label: "Nombre libre (contratista)" },
                  ].map((o) => (
                    <button
                      key={o.label}
                      type="button"
                      role="radio"
                      aria-checked={deAgenda === o.v}
                      onClick={() => {
                        setDeAgenda(o.v);
                        if (!o.v) setContactoId(null);
                      }}
                      className={cn("flex-1 rounded-lg px-2 py-1.5 transition-colors", deAgenda === o.v ? "bg-background font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground")}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                {deAgenda &&
                  (contacto ? (
                    <div className="flex items-center gap-3 rounded-xl border border-[#04B1AF]/50 bg-[#04B1AF]/[0.06] px-3 py-2 text-sm">
                      <Avatar nombre={contacto.nombre} className="size-8 text-xs" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{contacto.nombre}</span>
                        <span className="block truncate text-xs text-muted-foreground">{contacto.departamento ?? "Sin departamento"}</span>
                      </span>
                      <button type="button" onClick={() => setContactoId(null)} className={cn("text-xs font-medium hover:underline", TEAL_TEXTO)}>
                        Cambiar
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label className="relative block">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en la Agenda…" aria-label="Buscar persona en la Agenda" className={cn(CAMPO, "pl-9")} />
                      </label>
                      {coincidencias.length > 0 && (
                        <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-sm">
                          {coincidencias.map((c) => (
                            <li key={c.id}>
                              <button type="button" onClick={() => elegir(c)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-muted/50">
                                <Avatar nombre={c.nombre} />
                                <span className="min-w-0 flex-1 truncate font-medium">{c.nombre}</span>
                                <span className="truncate text-xs text-muted-foreground">{c.departamento ?? ""}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <Etiqueta>Nombre en N3000</Etiqueta>
                  <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={50} className={CAMPO} />
                </label>
                <label className="block space-y-1.5">
                  <Etiqueta>Grupo de N3000</Etiqueta>
                  <select value={grupoId} onChange={(e) => setGrupoId(e.target.value ? Number(e.target.value) : "")} className={CAMPO}>
                    <option value="">Elige el grupo…</option>
                    {grupos.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.nombre}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </Paso>

            <Paso n={2} titulo="Puertas" nota="toca las puertas que abrirá" hecho={puertasListas}>
              <SelectorPuertas controladoras={controladoras} franjas={franjas} marcadas={marcadas} onCambiar={setMarcadas} deshabilitado={pendiente} />
            </Paso>
          </div>

          {/* 3 · Live summary of what will be sent. */}
          <aside aria-label="Resumen" className="border-t bg-muted/30 px-5 py-5 md:border-t-0 md:border-l">
            <div className="space-y-4 md:sticky md:top-24">
              <div className="flex items-center gap-2.5">
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                    paso1Listo && puertasListas ? "bg-[#036E6C] text-white" : "bg-muted text-muted-foreground ring-1 ring-border",
                  )}
                  aria-hidden
                >
                  3
                </span>
                <h3 className="text-sm font-semibold">Confirmar</h3>
              </div>

              {/* A card-shaped preview. */}
              <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-[#036E6C] to-[#0B2545] p-4 text-white shadow-md">
                <span className="absolute -top-8 -right-8 size-24 rounded-full bg-white/10" aria-hidden />
                <span className="flex items-center gap-2 text-[11px] font-medium tracking-wide text-white/70 uppercase">
                  <CreditCard className="size-3.5" aria-hidden />
                  Tarjeta
                </span>
                <span className="mt-1 block text-xl font-semibold tracking-wider tabular-nums">{validada?.ok ? validada.tarjeta : "———"}</span>
                <span className="mt-3 flex items-center gap-2">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/15" aria-hidden>
                    <UserRound className="size-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{nombre.trim() || "Sin nombre"}</span>
                    <span className="block truncate text-[11px] text-white/70">{grupo ? nombreGrupo(grupo.nombre) : "Sin grupo"}</span>
                  </span>
                </span>
              </div>

              <dl className="space-y-2.5 text-xs">
                <div>
                  <dt className="text-muted-foreground">Persona</dt>
                  <dd className="font-medium">{deAgenda ? (contacto ? `${contacto.nombre} (Agenda)` : "Falta elegirla en la Agenda") : "Contratista, sin Agenda"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    Puertas <span className="tabular-nums">({marcadas.size})</span>
                  </dt>
                  <dd className="mt-1">
                    {marcadas.size === 0 ? (
                      <span className="text-muted-foreground italic">Ninguna marcada</span>
                    ) : (
                      <ul className="space-y-1">
                        {[...marcadas].map(([id, f]) => (
                          <li key={id} className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium">{nombrePuerta(id)}</span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">{nombreFranja(f)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Vigencia</dt>
                  <dd className="font-medium">Desde hoy hasta el 31/12/2099</dd>
                </div>
              </dl>
            </div>
          </aside>
        </div>

        <DialogFooter className="sticky bottom-0 z-10 mx-0 mb-0 items-center gap-2 bg-popover/95 px-5 py-3.5 backdrop-blur sm:justify-between">
          <div className="min-h-5 flex-1 text-sm">
            {error && (
              <p role="alert" className="text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" className="h-9 px-4" onClick={onCerrar} disabled={pendiente}>
              Cancelar
            </Button>
            <Button type="button" className="h-9 bg-[#036E6C] px-4 text-white hover:bg-[#036E6C]/90" onClick={crear} disabled={pendiente}>
              {pendiente ? "Enviando…" : "Crear tarjeta"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
