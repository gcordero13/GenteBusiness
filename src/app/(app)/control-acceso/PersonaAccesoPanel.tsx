"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Clock, Link2, Link2Off, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { construirCambioPuertas, normalizarNombre, resumenCambio } from "@/lib/controlAcceso/reglas";
import type { ContactoAcceso, ControladoraAcceso, PermisosAcceso, PersonaAcceso } from "@/lib/controlAcceso/vista";
import { Panel, Insignia, fechaDia } from "../inventario-ti/piezas";
import { guardarPuertas, reintentarCambio, vincularContacto } from "./actions";
import { InsigniaCambio, RetirarAccesosDialog, SelectorPuertas, nombreGrupo } from "./piezas";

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

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta={`Accesos de ${persona.nombre}`}>
      <div className="border-b px-5 pt-5 pb-4 pr-12">
        <h2 className="text-lg leading-tight font-semibold">{persona.nombre}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
          Tarjeta {persona.tarjeta ?? "—"}
          {persona.grupo ? ` · ${nombreGrupo(persona.grupo)}` : ""}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Insignia tono={persona.permisos.length > 0 ? "ok" : "grey"}>
            {persona.permisos.length} {persona.permisos.length === 1 ? "puerta" : "puertas"}
          </Insignia>
          {persona.cambioPendiente && <InsigniaCambio estado={persona.cambioPendiente.estado} />}
          {persona.vigenteHasta && (
            <span>
              Vigente {persona.vigenteDesde ? `${fechaDia(persona.vigenteDesde)} → ` : "hasta "}
              {fechaDia(persona.vigenteHasta)}
            </span>
          )}
        </div>
      </div>

      <div className="space-y-5 px-5 py-5">
        {persona.cambioPendiente && (
          <div className="flex gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:bg-blue-950/40 dark:text-blue-200" role="status">
            <Clock className="mt-px size-3.5 shrink-0" aria-hidden />
            <span>
              Cambio en cola ({persona.cambioPendiente.estado === "aplicando" ? "el agente lo está aplicando" : "esperando al agente"})
              {resumenCambio(persona.cambioPendiente, nombres, persona.permisos) ? `: ${resumenCambio(persona.cambioPendiente, nombres, persona.permisos)}` : ""}. Las puertas se podrán editar cuando se aplique.
            </span>
          </div>
        )}
        {persona.ultimoError && (
          <div className="flex flex-wrap items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-900 dark:bg-red-950/40 dark:text-red-200" role="alert">
            <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
            <span className="flex-1">El último cambio no se aplicó: {persona.ultimoError.error ?? "error desconocido"}.</span>
            {permisos.editar && (
              <button
                type="button"
                onClick={() => ejecutar(() => reintentarCambio(persona.ultimoError!.id), "Reintento en cola")}
                disabled={pendiente}
                className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
              >
                <RotateCcw className="size-3.5" aria-hidden />
                Reintentar
              </button>
            )}
          </div>
        )}

        <section className="space-y-2" aria-labelledby="persona-agenda">
          <h3 id="persona-agenda" className="text-sm font-semibold">
            Persona de la Agenda
          </h3>
          {persona.contacto ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{persona.contacto.nombre}</p>
                <p className="text-xs text-muted-foreground">
                  {persona.contacto.departamento ?? "Sin departamento"} · {persona.vinculo === "auto" ? "vinculada por nombre" : "vinculada a mano"}
                </p>
              </div>
              {!persona.contacto.activo && <Insignia tono="bad">Desactivada en la Agenda</Insignia>}
              {permisos.editar && (
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setBuscando((b) => !b)} disabled={pendiente}>
                    Cambiar
                  </Button>
                  <Button variant="outline" size="sm" className="gap-1" onClick={() => vincular(null)} disabled={pendiente}>
                    <Link2Off className="size-3.5" aria-hidden />
                    Desvincular
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Sin vincular{persona.vinculo === "manual" ? " (decidido a mano)" : ""}. {permisos.editar ? "Búscala en la Agenda para vincularla." : ""}
            </p>
          )}
          {permisos.editar && (buscando || !persona.contacto) && (
            <div className="space-y-1">
              <label className="relative block">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Buscar en la Agenda…"
                  aria-label="Buscar persona en la Agenda"
                  className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
                />
              </label>
              {coincidencias.length > 0 && (
                <ul className="divide-y rounded-lg border bg-card" aria-label="Personas de la Agenda">
                  {coincidencias.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => vincular(c.id)} disabled={pendiente} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50">
                        <Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="flex-1 truncate font-medium">{c.nombre}</span>
                        <span className="truncate text-xs text-muted-foreground">{c.departamento ?? ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <section className="space-y-2" aria-labelledby="persona-puertas">
          <div className="flex items-baseline justify-between gap-2">
            <h3 id="persona-puertas" className="text-sm font-semibold">
              Puertas
            </h3>
            {hayCambios && !confirmando && <span className="text-xs text-[#036E6C] dark:text-[#5FD6D4]">{resumenCambio(cambio, nombres, persona.permisos)}</span>}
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
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </section>
      </div>

      {/* Always-visible footer: withdraw on the left, save on the right. */}
      {confirmando && hayCambios && (
        <div className="sticky bottom-0 mt-auto border-t bg-background px-5 py-3">
          <div className="space-y-2 rounded-xl border border-[#04B1AF] bg-[#04B1AF]/6 p-3" role="region" aria-label="Confirmar cambios">
            <p className="text-sm">
              Se enviará al agente: <span className="font-semibold">{resumenCambio(cambio, nombres, persona.permisos)}</span>
            </p>
            {cambio.quitar.length > 0 && <p className="text-xs text-muted-foreground">Solo se quitan las puertas que desmarcaste; las demás quedan como están.</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setConfirmando(false)} disabled={pendiente}>
                Volver
              </Button>
              <Button size="sm" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={guardar} disabled={pendiente}>
                {pendiente ? "Enviando…" : "Confirmar"}
              </Button>
            </div>
          </div>
        </div>
      )}
      {((!bloqueado && !confirmando) || (!confirmando && permisos.editar && persona.permisos.length > 0 && !persona.cambioPendiente && persona.tarjeta !== null)) && (
        <div className="sticky bottom-0 mt-auto flex flex-wrap items-center justify-between gap-2 border-t bg-background px-5 py-3">
          {permisos.editar && persona.permisos.length > 0 && !persona.cambioPendiente && persona.tarjeta !== null ? (
            <Button variant="outline" size="sm" className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40" onClick={() => setRetirando(true)}>
              Retirar todos los accesos
            </Button>
          ) : (
            <span />
          )}
          {!bloqueado && !confirmando && (
            <div className="flex gap-2">
              {hayCambios && (
                <Button variant="outline" size="sm" onClick={() => setMarcadas(inicial)} disabled={pendiente}>
                  Descartar
                </Button>
              )}
              <Button size="sm" onClick={() => setConfirmando(true)} disabled={!hayCambios || pendiente}>
                Guardar cambios
              </Button>
            </div>
          )}
        </div>
      )}
      {retirando && (
        <RetirarAccesosDialog
          persona={persona}
          puertas={persona.permisos.map((p) => nombrePuerta(p.puerta_id))}
          onCerrar={() => setRetirando(false)}
        />
      )}
    </Panel>
  );
}
