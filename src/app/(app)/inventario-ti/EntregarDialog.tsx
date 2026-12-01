"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { garantia } from "@/lib/inventario/valor";
import { esTelefonoIp, sinAcentos } from "@/lib/inventario/lista";
import type { Activo, Contacto, Ubicacion } from "@/lib/inventario/tipos";
import { entregarEquipos } from "./actions";
import { Avatar, IconoActivo } from "./piezas";

function Paso({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="text-sm font-semibold">
        {n}. {titulo}
      </h3>
      {children}
    </section>
  );
}

function Opcion({ activa, onClick, children }: { activa: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-[13px]",
        activa ? "border-[#04B1AF] bg-[#04B1AF]/12 font-medium text-[#036E6C] dark:text-[#5fd6c6]" : "hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";

// Check-out: to a person (with a delivery act they sign) or to a seat /
// place (IP phones, printers, shared equipment), as in the approved mockup.
export function EntregarDialog({
  activos,
  contactos,
  ubicaciones,
  inicial,
  onCerrar,
}: {
  activos: Activo[];
  contactos: Contacto[];
  ubicaciones: Ubicacion[];
  inicial: { contactoId?: string; activoIds?: string[] };
  onCerrar: () => void;
}) {
  const router = useRouter();
  const preseleccion = activos.filter((a) => inicial.activoIds?.includes(a.id));
  const [modo, setModo] = useState<"persona" | "puesto">(
    !inicial.contactoId && preseleccion.length > 0 && preseleccion.every(esTelefonoIp) ? "puesto" : "persona",
  );
  const [contactoId, setContactoId] = useState<string | null>(inicial.contactoId ?? null);
  const [buscarPersona, setBuscarPersona] = useState("");
  const [ubicacionId, setUbicacionId] = useState(ubicaciones.find((u) => !u.esAlmacen)?.id ?? "");
  const [extension, setExtension] = useState("");
  const [elegidos, setElegidos] = useState<string[]>(preseleccion.filter((a) => a.estado === "disponible").map((a) => a.id));
  const [buscarEquipo, setBuscarEquipo] = useState("");
  const [prestamo, setPrestamo] = useState(false);
  const [prestamoHasta, setPrestamoHasta] = useState("");
  const [notas, setNotas] = useState("");
  const [firma, setFirma] = useState<"pantalla" | "correo">("pantalla");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  const persona = contactoId ? (contactos.find((c) => c.id === contactoId) ?? null) : null;
  const equiposDe = (id: string) => activos.filter((a) => a.contactoId === id);

  const candidatos = useMemo(() => {
    const q = sinAcentos(buscarPersona.trim());
    if (!q) return [];
    return contactos
      .filter((c) => c.activo && sinAcentos(`${c.nombre} ${c.departamento ?? ""} ${c.puesto ?? ""}`).includes(q))
      .slice(0, 6);
  }, [contactos, buscarPersona]);

  const disponibles = useMemo(() => {
    const q = sinAcentos(buscarEquipo.trim());
    return activos.filter(
      (a) =>
        (a.estado === "disponible" || elegidos.includes(a.id)) &&
        (!q || sinAcentos(`${a.nombre} ${a.etiqueta} ${a.modelo ?? ""} ${a.serie ?? ""} ${a.categoria ?? ""}`).includes(q)),
    );
  }, [activos, buscarEquipo, elegidos]);

  const seleccion = activos.filter((a) => elegidos.includes(a.id));

  // A person who already has something of the same kind: maybe a duplicate,
  // maybe a replacement whose old unit still has to be retired.
  const duplicados: string[] = [];
  if (modo === "persona" && persona) {
    const suyos = equiposDe(persona.id);
    for (const cat of new Set(seleccion.map((a) => a.categoria).filter((c): c is string => !!c))) {
      const ya = suyos.filter((a) => a.categoria === cat);
      if (ya.length > 0) {
        duplicados.push(
          `${persona.nombre.split(" ")[0]} ya tiene ${ya.length} en ${cat} (${ya.map((a) => a.etiqueta).join(", ")}). Verifica que no sea un duplicado o un reemplazo pendiente de retiro.`,
        );
      }
    }
  }

  const ipAPersona = modo === "persona" && seleccion.some(esTelefonoIp);
  const listo = seleccion.length > 0 && (modo === "persona" ? !!persona : !!ubicacionId) && (!prestamo || !!prestamoHasta);

  function alternar(id: string) {
    setElegidos((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  }

  function entregar() {
    setError(null);
    iniciar(async () => {
      const r = await entregarEquipos({
        destino: modo === "persona" ? { tipo: "persona", contactoId: persona!.id } : { tipo: "puesto", ubicacionId, extension },
        activoIds: elegidos,
        prestamoHasta: prestamo ? prestamoHasta : null,
        notas,
        firma,
      });
      if (r.error) return setError(r.error);
      router.refresh();
      onCerrar();
      if (modo === "puesto") {
        mostrarGuardado("Equipos asignados al puesto");
      } else if (firma === "pantalla" && r.actaId) {
        mostrarGuardado("Equipos asignados · falta la firma");
        router.push(`/acuses/${r.actaId}`);
      } else {
        mostrarGuardado(r.aviso ? "Equipos asignados" : `Asignado · acuse enviado por correo a ${persona!.nombre}`);
        if (r.aviso) window.alert(r.aviso);
      }
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 gap-5 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Entregar equipo</DialogTitle>
          <DialogDescription>El equipo queda asignado y, si es a una persona, se genera su acuse de entrega.</DialogDescription>
        </DialogHeader>

        <Paso n={1} titulo="Asignar a">
          <div className="flex gap-2">
            <Opcion activa={modo === "persona"} onClick={() => setModo("persona")}>
              Persona
            </Opcion>
            <Opcion activa={modo === "puesto"} onClick={() => setModo("puesto")}>
              Puesto / ubicación
            </Opcion>
          </div>
          {modo === "persona" ? (
            persona ? (
              <div className="flex items-center gap-3 rounded-xl border border-[#04B1AF] bg-[#04B1AF]/8 px-3 py-2.5">
                <Avatar nombre={persona.nombre} />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">{persona.nombre}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[persona.puesto, persona.departamento].filter(Boolean).join(" · ")} ·{" "}
                    {equiposDe(persona.id).length ? `${equiposDe(persona.id).length} equipos` : "Sin equipos"}
                  </p>
                </div>
                <button type="button" className="text-xs font-medium text-[#036E6C] underline" onClick={() => setContactoId(null)}>
                  Cambiar persona
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="relative block">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <input
                    autoFocus
                    className={`${CAMPO} pl-8`}
                    value={buscarPersona}
                    onChange={(e) => setBuscarPersona(e.target.value)}
                    placeholder="Buscar colaborador por nombre o departamento…"
                    aria-label="Buscar colaborador"
                  />
                </label>
                {buscarPersona.trim() && candidatos.length === 0 && (
                  <p className="text-xs text-muted-foreground">Sin resultados. Los usuarios inactivos no aparecen.</p>
                )}
                {candidatos.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setContactoId(c.id)}
                    className="flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left hover:bg-muted/50"
                  >
                    <Avatar nombre={c.nombre} />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block font-medium">{c.nombre}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[c.puesto, c.departamento].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </span>
                    <span className="flex gap-1">
                      {equiposDe(c.id).length === 0 ? (
                        <span className="text-xs text-muted-foreground">Sin equipos</span>
                      ) : (
                        equiposDe(c.id)
                          .slice(0, 4)
                          .map((e) => <IconoActivo key={e.id} icono={e.icono} className="size-6" />)
                      )}
                    </span>
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              <select aria-label="Ubicación" className={CAMPO} value={ubicacionId} onChange={(e) => setUbicacionId(e.target.value)}>
                {ubicaciones.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre}
                  </option>
                ))}
              </select>
              <input aria-label="Extensión" className={CAMPO} value={extension} onChange={(e) => setExtension(e.target.value)} placeholder="Extensión (opcional)" inputMode="numeric" />
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Úsalo para teléfonos IP, impresoras o equipos de uso compartido: no dependen de una persona.
              </p>
            </div>
          )}
        </Paso>

        <Paso n={2} titulo="Equipos disponibles">
          <label className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              className={`${CAMPO} pl-8`}
              value={buscarEquipo}
              onChange={(e) => setBuscarEquipo(e.target.value)}
              onKeyDown={(e) => {
                // A USB scanner types the tag and presses Enter: pick the exact match.
                if (e.key !== "Enter") return;
                e.preventDefault();
                const exacto = activos.find((a) => a.estado === "disponible" && a.etiqueta.toLowerCase() === buscarEquipo.trim().toLowerCase());
                if (exacto && !elegidos.includes(exacto.id)) {
                  setElegidos((v) => [...v, exacto.id]);
                  setBuscarEquipo("");
                }
              }}
              placeholder="Buscar o escanear etiqueta (GSB-…)"
              aria-label="Buscar equipo"
            />
          </label>
          <ul className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
            {disponibles.length === 0 && <li className="text-sm text-muted-foreground">No hay equipos disponibles con esa búsqueda.</li>}
            {disponibles.map((a) => {
              const g = garantia(a.fechaCompra, a.garantiaMeses);
              const on = elegidos.includes(a.id);
              return (
                <li key={a.id}>
                  <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2", on && "border-[#04B1AF] bg-[#04B1AF]/8")}>
                    <input type="checkbox" className="size-4 accent-[#04B1AF]" checked={on} onChange={() => alternar(a.id)} />
                    <IconoActivo icono={a.icono} />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block truncate font-medium">{a.nombre}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {a.etiqueta}
                        {a.modelo && ` · ${a.modelo}`}
                      </span>
                    </span>
                    {g && <span className="shrink-0 text-xs text-muted-foreground">{g.diasRestantes < 0 ? "Garantía vencida" : `Garantía ${g.texto}`}</span>}
                  </label>
                </li>
              );
            })}
          </ul>
          {[...duplicados, ...(ipAPersona ? ["Los teléfonos IP suelen asignarse al puesto, no a la persona."] : [])].map((t) => (
            <p key={t} className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {t}
            </p>
          ))}
        </Paso>

        <Paso n={3} titulo="Detalles">
          <div className="flex flex-wrap gap-2">
            <Opcion activa={!prestamo} onClick={() => setPrestamo(false)}>
              Asignación permanente
            </Opcion>
            <Opcion activa={prestamo} onClick={() => setPrestamo(true)}>
              Préstamo temporal
            </Opcion>
          </div>
          {prestamo && (
            <label className="block max-w-xs space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Devolver antes del</span>
              <input type="date" className={CAMPO} value={prestamoHasta} onChange={(e) => setPrestamoHasta(e.target.value)} />
            </label>
          )}
          {modo === "persona" && (
            <>
              <textarea
                className="min-h-14 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Notas: estado del equipo, accesorios incluidos (cargador, mouse, funda)…"
                aria-label="Notas de entrega"
              />
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Acuse de recibo</p>
                <div className="flex flex-wrap gap-2">
                  <Opcion activa={firma === "pantalla"} onClick={() => setFirma("pantalla")}>
                    Firmar ahora en pantalla
                  </Opcion>
                  <Opcion activa={firma === "correo"} onClick={() => setFirma("correo")}>
                    Enviar por correo para firma
                  </Opcion>
                </div>
              </div>
            </>
          )}
        </Paso>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground">
            {seleccion.length} {seleccion.length === 1 ? "equipo" : "equipos"} →{" "}
            {modo === "persona" ? (persona?.nombre ?? "elige a la persona") : (ubicaciones.find((u) => u.id === ubicacionId)?.nombre ?? "elige la ubicación")}
          </span>
          <span className="flex gap-2">
            <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
              Cancelar
            </Button>
            <Button type="button" className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90" disabled={!listo || pendiente} onClick={entregar}>
              {pendiente ? "Entregando…" : "Entregar"}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
