"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Clock, Link2, Link2Off, RotateCcw, Search, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { construirCambioPuertas, normalizarNombre, resumenCambio } from "@/lib/controlAcceso/reglas";
import type { ContactoAcceso, ControladoraAcceso, PermisosAcceso, PersonaAcceso } from "@/lib/controlAcceso/vista";
import { Insignia, fechaDia } from "../inventario-ti/piezas";
import { guardarPuertas, reintentarCambio, vincularContacto } from "./actions";
import { AvatarPersona, ChipTarjeta, ChipsCambio, InsigniaCambio, PanelLateral, RetirarAccesosDialog, SelectorPuertas, TEAL_TEXTO, mismoNombre, nombreGrupo } from "./piezas";

export function PersonaAccesoPanel({
  persona,
  controladoras,
  franjas,
  contactos,
  permisos,
  onCerrar,
}: {
  persona: PersonaAcceso;
  controladoras: ControladoraAcceso[];
  franjas: { id: number; nombre: string }[];
  contactos: ContactoAcceso[];
  permisos: PermisosAcceso;
  onCerrar: () => void;
}) {
  const router = useRouter();
  const inicial = useMemo(() => new Map(persona.permisos.map((p) => [p.puerta_id, p.franja_id])), [persona.permisos]);
  const [marcadas, setMarcadas] = useState<Map<number, number>>(inicial);
  const [confirmando, setConfirmando] = useState(false);
  const [retirando, setRetirando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const [buscando, setBuscando] = useState(false);
  const [q, setQ] = useState("");

  const nombrePuerta = useMemo(() => {
    const m = new Map(controladoras.flatMap((c) => c.puertas.map((p) => [p.id, p.nombre] as const)));
    return (id: number) => m.get(id) ?? `Puerta ${id}`;
  }, [controladoras]);
  const nombreFranja = useMemo(() => {
    const m = new Map(franjas.map((f) => [f.id, f.nombre]));
    return (id: number) => m.get(id) ?? `Horario ${id}`;
  }, [franjas]);
  const nombres = { puerta: nombrePuerta, franja: nombreFranja };

  const marcadasLista = [...marcadas].map(([puerta_id, franja_id]) => ({ puerta_id, franja_id }));
  const cambio = construirCambioPuertas(persona.permisos, marcadasLista);
  const hayCambios = cambio.agregar.length > 0 || cambio.quitar.length > 0;
  const bloqueado = !permisos.editar || persona.cambioPendiente !== null || persona.tarjeta === null;
  const actuales = useMemo(() => new Set(persona.permisos.map((p) => p.puerta_id)), [persona.permisos]);
  const puedeRetirar = permisos.editar && persona.permisos.length > 0 && !persona.cambioPendiente && persona.tarjeta !== null;

  const coincidencias = useMemo(() => {
    const palabras = normalizarNombre(q).split(" ").filter(Boolean);
    if (palabras.length === 0) return [];
    return contactos.filter((c) => palabras.every((w) => normalizarNombre(`${c.nombre} ${c.departamento ?? ""}`).includes(w))).slice(0, 6);
  }, [q, contactos]);

  function ejecutar(accion: () => Promise<{ error?: string }>, aviso: string, despues?: () => void) {
    setError(null);
    iniciar(async () => {
      const r = await accion();
      if (r.error) return setError(r.error);
      mostrarGuardado(aviso);
      despues?.();
      router.refresh();
    });
  }

  const guardar = () => ejecutar(() => guardarPuertas(persona.id, marcadasLista), "Cambio en cola", () => setConfirmando(false));
  const vincular = (contactoId: string | null) =>
    ejecutar(() => vincularContacto(persona.id, contactoId), contactoId ? "Vinculado" : "Desvinculado", () => {
      setBuscando(false);
      setQ("");
    });

  const principal = persona.contacto?.nombre ?? persona.nombre;
  const resumenPendiente = persona.cambioPendiente ? resumenCambio(persona.cambioPendiente, nombres, persona.permisos) : "";

  const otroNombre = persona.contacto && !mismoNombre(persona.contacto.nombre, persona.nombre);
  const datosLinea = [
    persona.contacto?.departamento ?? (nombreGrupo(persona.grupo) || null),
    persona.vigenteHasta ? `vigente ${persona.vigenteDesde ? `${fechaDia(persona.vigenteDesde)} → ` : "hasta "}${fechaDia(persona.vigenteHasta)}` : null,
  ].filter(Boolean);

  return (
    <PanelLateral onCerrar={onCerrar} etiqueta={`Accesos de ${persona.nombre}`}>
      {/* Header: who, which card, until when, and the Agenda link. */}
      <div className="space-y-4 border-b px-5 pt-6 pb-5 sm:px-[26px]">
        <div className="flex items-start gap-4 pr-8">
          <AvatarPersona nombre={principal} foto={persona.contacto?.foto} className={cn("size-16 text-[22px]", persona.contacto && !persona.contacto.activo && "grayscale")} />
          <div className="min-w-0 flex-1 space-y-1.5">
            <h2 className="text-xl leading-tight font-bold tracking-tight">{principal}</h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <ChipTarjeta tarjeta={persona.tarjeta} />
              {datosLinea.length > 0 && <span className="text-[13px] text-muted-foreground">{datosLinea.join(" · ")}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Insignia tono={persona.permisos.length > 0 ? "ok" : "grey"}>
                {persona.permisos.length} {persona.permisos.length === 1 ? "puerta" : "puertas"}
              </Insignia>
              {persona.grupo && (
                <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase" title={`Grupo de N3000: ${persona.grupo}`}>
                  {nombreGrupo(persona.grupo)}
                </span>
              )}
              {persona.cambioPendiente && <InsigniaCambio estado={persona.cambioPendiente.estado} />}
            </div>
          </div>
        </div>

        <section aria-labelledby="persona-agenda" className="space-y-2">
          <h3 id="persona-agenda" className="sr-only">
            Persona de la Agenda
          </h3>
          {persona.contacto ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/70 px-3 py-2.5">
              <Link2 className={cn("size-[18px] shrink-0", TEAL_TEXTO)} aria-hidden />
              <p className="min-w-0 flex-[1_1_12rem] text-[13px] leading-snug">
                <span className="font-semibold">Vinculada a la Agenda</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {persona.vinculo === "auto" ? "por nombre" : "a mano"}
                  {otroNombre ? ` · en N3000 se llama ${persona.nombre}` : ""}
                </span>
              </p>
              {!persona.contacto.activo && <Insignia tono="bad">Desactivada en la Agenda</Insignia>}
              {permisos.editar && (
                <div className="flex gap-1.5">
                  <Button variant="outline" size="sm" className="h-[30px] rounded-lg bg-background px-2.5 text-xs font-semibold" onClick={() => setBuscando((b) => !b)} disabled={pendiente}>
                    Cambiar
                  </Button>
                  <Button variant="outline" size="sm" className="h-[30px] gap-1 rounded-lg bg-background px-2.5 text-xs font-semibold" onClick={() => vincular(null)} disabled={pendiente}>
                    <Link2Off className="size-3.5" aria-hidden />
                    Desvincular
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-xl bg-amber-50 px-3 py-2.5 text-[13px] dark:bg-amber-950/30">
              <Link2Off className="size-[18px] shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
              <p className="leading-snug text-muted-foreground">
                <span className="font-semibold text-amber-800 dark:text-amber-300">Sin vincular a la Agenda{persona.vinculo === "manual" ? " (decidido a mano)" : ""}.</span>{" "}
                {permisos.editar ? "Búscala para vincularla." : ""}
              </p>
            </div>
          )}
          {permisos.editar && (buscando || !persona.contacto) && (
            <div className="space-y-1.5">
              <label className="relative block">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Buscar en la Agenda…"
                  aria-label="Buscar persona en la Agenda"
                  className="h-10 w-full rounded-xl border border-input bg-background pr-3 pl-9 text-sm focus-visible:border-[#04B1AF] focus-visible:ring-3 focus-visible:ring-[#04B1AF]/20 focus-visible:outline-none"
                />
              </label>
              {coincidencias.length > 0 && (
                <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-sm" aria-label="Personas de la Agenda">
                  {coincidencias.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => vincular(c.id)} disabled={pendiente} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-muted/50">
                        <AvatarPersona nombre={c.nombre} className="size-7 text-[10.5px]" />
                        <span className="min-w-0 flex-1 truncate font-medium">{c.nombre}</span>
                        <span className="truncate text-xs text-muted-foreground">{c.departamento ?? ""}</span>
                        <Link2 className={cn("size-3.5 shrink-0", TEAL_TEXTO)} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>

      <div className="flex-1 space-y-[18px] px-5 py-5 sm:px-[26px]">
        {persona.cambioPendiente && (
          <div className="flex gap-2.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200" role="status">
            <Clock className="mt-px size-4 shrink-0" aria-hidden />
            <span>
              Cambio en cola ({persona.cambioPendiente.estado === "aplicando" ? "el agente lo está aplicando" : "esperando al agente"})
              {resumenPendiente ? `: ${resumenPendiente}` : ""}. Las puertas se podrán editar cuando se aplique.
            </span>
          </div>
        )}
        {persona.ultimoError && (
          <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200" role="alert">
            <AlertTriangle className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">El último cambio no se aplicó: {persona.ultimoError.error ?? "error desconocido"}.</span>
            {permisos.editar && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => ejecutar(() => reintentarCambio(persona.ultimoError!.id), "Reintento en cola")}
                disabled={pendiente}
                className="h-[30px] gap-1 rounded-lg border-red-200 bg-background text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900 dark:text-red-300"
              >
                <RotateCcw className="size-3.5" aria-hidden />
                Reintentar
              </Button>
            )}
          </div>
        )}

        <section className="space-y-3" aria-labelledby="persona-puertas">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 id="persona-puertas" className="text-[15px] font-semibold">
              Puertas
            </h3>
            {hayCambios && !confirmando ? (
              <span className={cn("text-xs font-semibold", TEAL_TEXTO)}>{resumenCambio(cambio, nombres, persona.permisos).replace(/, /g, " · ")}</span>
            ) : (
              !bloqueado && <span className="text-xs text-muted-foreground">Toca una puerta para dar o quitar el acceso</span>
            )}
          </div>
          <SelectorPuertas
            controladoras={controladoras}
            franjas={franjas}
            marcadas={marcadas}
            onCambiar={(m) => {
              setMarcadas(m);
              setConfirmando(false);
            }}
            deshabilitado={bloqueado || pendiente}
            actuales={actuales}
          />
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          )}
        </section>
      </div>

      {/* Always-visible footer: withdraw on the left, save on the right. Saving asks
          for an explicit confirmation with the summary of what goes to the agent. */}
      {(confirmando && hayCambios) || !bloqueado || puedeRetirar ? (
        <div
          className="sticky bottom-0 mt-auto space-y-3 border-t bg-background/95 px-5 pt-3.5 pb-[18px] backdrop-blur sm:px-[26px]"
          {...(confirmando && hayCambios ? { role: "region", "aria-label": "Confirmar cambios" } : {})}
        >
          {confirmando && hayCambios && (
            <div className="space-y-1.5 rounded-xl border border-[#9EDFDE] bg-[#E6F7F7] px-3.5 py-3 text-[13px] text-[#03514F] dark:border-[#04B1AF]/40 dark:bg-[#04B1AF]/10 dark:text-[#9FE6E4]">
              <p>
                <strong className="font-semibold">Se enviará al agente:</strong> <span>{resumenCambio(cambio, nombres, persona.permisos)}</span>
              </p>
              <ChipsCambio cambio={cambio} nombres={nombres} actuales={persona.permisos} />
              {cambio.quitar.length > 0 && <p className="text-xs opacity-80">Solo se quitan las puertas que desmarcaste; las demás quedan como están.</p>}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {puedeRetirar ? (
              <Button
                variant="outline"
                className="h-10 gap-1.5 rounded-[10px] border-red-300 px-3.5 text-[13px] font-semibold text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40"
                onClick={() => setRetirando(true)}
              >
                <ShieldOff className="size-4" aria-hidden />
                Retirar todos los accesos
              </Button>
            ) : (
              <span />
            )}
            {confirmando && hayCambios ? (
              <div className="flex gap-2">
                <Button variant="outline" className="h-10 rounded-[10px] px-3.5 text-[13px] font-semibold" onClick={() => setConfirmando(false)} disabled={pendiente}>
                  Volver
                </Button>
                <Button className="h-10 rounded-[10px] bg-[#036E6C] px-[18px] text-[13px] font-semibold text-white hover:bg-[#036E6C]/90" onClick={guardar} disabled={pendiente}>
                  {pendiente ? "Enviando…" : "Confirmar y enviar"}
                </Button>
              </div>
            ) : (
              !bloqueado && (
                <div className="flex gap-2">
                  {hayCambios && (
                    <Button variant="outline" className="h-10 rounded-[10px] px-3.5 text-[13px] font-semibold" onClick={() => setMarcadas(inicial)} disabled={pendiente}>
                      Descartar
                    </Button>
                  )}
                  <Button className="h-10 rounded-[10px] bg-[#036E6C] px-[18px] text-[13px] font-semibold text-white hover:bg-[#036E6C]/90" onClick={() => setConfirmando(true)} disabled={!hayCambios || pendiente}>
                    Guardar cambios
                  </Button>
                </div>
              )
            )}
          </div>
        </div>
      ) : null}
      {retirando && <RetirarAccesosDialog persona={persona} puertas={persona.permisos.map((p) => nombrePuerta(p.puerta_id))} onCerrar={() => setRetirando(false)} />}
    </PanelLateral>
  );
}
