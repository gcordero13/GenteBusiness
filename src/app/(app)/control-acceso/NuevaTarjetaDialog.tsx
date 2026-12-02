"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { normalizarNombre, validarTarjeta } from "@/lib/controlAcceso/reglas";
import type { ContactoAcceso, ControladoraAcceso } from "@/lib/controlAcceso/vista";
import { crearTarjeta } from "./actions";
import { SelectorPuertas, nombreGrupo } from "./piezas";

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

/** The N3000 group whose name holds the person's Agenda department, if any. */
function grupoSugerido(departamento: string | null, grupos: { id: number; nombre: string }[]): number | null {
  const d = normalizarNombre(departamento);
  if (!d) return null;
  return grupos.find((g) => normalizarNombre(nombreGrupo(g.nombre)) === d)?.id ?? grupos.find((g) => normalizarNombre(g.nombre).includes(d))?.id ?? null;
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
      <DialogContent className="top-[5%] max-h-[90vh] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nueva tarjeta</DialogTitle>
          <DialogDescription>El agente la crea en N3000 y la sube a las puertas marcadas. Vigencia: desde hoy hasta el 31/12/2099 23:59.</DialogDescription>
        </DialogHeader>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Número de tarjeta</span>
          <input value={tarjeta} onChange={(e) => setTarjeta(e.target.value)} inputMode="numeric" maxLength={10} placeholder="Ej. 7711598" className={cn(CAMPO, "tabular-nums")} aria-invalid={validada ? !validada.ok || Boolean(usadaPor) : undefined} />
          {validada && !validada.ok && <span className="block text-xs text-red-600">{validada.error}</span>}
          {usadaPor && <span className="block text-xs text-red-600">Ya está asignada a {usadaPor}.</span>}
        </label>

        <div className="space-y-2">
          <div role="radiogroup" aria-label="Persona" className="flex gap-1 rounded-lg bg-muted p-1 text-sm">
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
                className={cn("flex-1 rounded-md px-2 py-1", deAgenda === o.v ? "bg-background font-semibold shadow-sm" : "text-muted-foreground")}
              >
                {o.label}
              </button>
            ))}
          </div>
          {deAgenda &&
            (contacto ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{contacto.nombre}</span>
                  {contacto.departamento && <span className="text-muted-foreground"> · {contacto.departamento}</span>}
                </span>
                <button type="button" onClick={() => setContactoId(null)} className="text-xs font-medium text-[#036E6C] hover:underline dark:text-[#5FD6D4]">
                  Cambiar
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                <label className="relative block">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en la Agenda…" aria-label="Buscar persona en la Agenda" className={cn(CAMPO, "pl-8")} />
                </label>
                {coincidencias.length > 0 && (
                  <ul className="divide-y rounded-lg border bg-card">
                    {coincidencias.map((c) => (
                      <li key={c.id}>
                        <button type="button" onClick={() => elegir(c)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50">
                          <span className="flex-1 truncate font-medium">{c.nombre}</span>
                          <span className="truncate text-xs text-muted-foreground">{c.departamento ?? ""}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Nombre en N3000</span>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={50} className={CAMPO} />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Grupo de N3000</span>
          <select value={grupoId} onChange={(e) => setGrupoId(e.target.value ? Number(e.target.value) : "")} className={CAMPO}>
            <option value="">Elige el grupo…</option>
            {grupos.map((g) => (
              <option key={g.id} value={g.id}>
                {g.nombre}
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Puertas</span>
          <SelectorPuertas controladoras={controladoras} franjas={franjas} marcadas={marcadas} onCambiar={setMarcadas} deshabilitado={pendiente} />
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={crear} disabled={pendiente}>
            {pendiente ? "Enviando…" : "Crear tarjeta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
