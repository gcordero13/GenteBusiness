"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dices, Inbox, Pencil, Trophy, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { CONDICIONES, CUOTAS_MAX_LIMITE, ESTADOS_SOLICITUD, ESTADOS_VENTA } from "@/lib/venta/reglas";
import type { Interesado, PublicacionAdmin } from "@/lib/venta/tipos";
import { Avatar, Insignia, fecha, fechaDia } from "../inventario-ti/piezas";
import { adjudicar, cambiarCuotasMax, retirarPublicacion, sortear } from "./actions";
import { EditarPublicacionDialog } from "./EditarPublicacionDialog";
import { BloqueSorteo, BOTON_PRIMARIO, ChipArticulo, Confirmar, FotoVenta, Vacio, ajusteFotos, hoyRD, plural } from "./piezas";

/** A quiet bordered chip for a publication's identifiers and dates. */
function Meta({ children, mono = false, className }: { children: React.ReactNode; mono?: boolean; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-md border bg-background px-1.5 py-0.5 whitespace-nowrap", mono && "font-mono", className)}>{children}</span>;
}

const ORDEN: Record<PublicacionAdmin["estado"], number> = { abierta: 0, adjudicada: 1, retirada: 2 };

/**
 * TI's view of each publication with the people who asked for it. Open ones
 * first, since they are the ones waiting for a decision; withdrawn ones are
 * left out (the asset already went back to the inventory). A publisher (Fase
 * C) only receives their own publications; actions show only where the
 * viewer may manage (puedeGestionar), so an approver just looks.
 */
export function Solicitudes({
  publicaciones,
  resaltada,
  categorias = [],
}: {
  publicaciones: PublicacionAdmin[];
  resaltada: string | null;
  /** Suggestions for an article's category when editing it. */
  categorias?: string[];
}) {
  const visibles = publicaciones
    .filter((p) => p.estado !== "retirada")
    .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || a.cierraEl.localeCompare(b.cierraEl));

  if (visibles.length === 0)
    return (
      <Vacio icono={Inbox} pista="Publica equipos o artículos desde la pestaña “Publicar”.">
        No hay publicaciones.
      </Vacio>
    );
  return (
    <div className="space-y-4">
      {visibles.map((p) => (
        <TarjetaPublicacion key={p.id} p={p} resaltada={p.id === resaltada} categorias={categorias} />
      ))}
    </div>
  );
}

type Pendiente =
  | { tipo: "sortear" }
  | { tipo: "retirar" }
  | { tipo: "adjudicar"; solicitud: Interesado };

function TarjetaPublicacion({ p, resaltada, categorias }: { p: PublicacionAdmin; resaltada: boolean; categorias: string[] }) {
  const router = useRouter();
  const ref = useRef<HTMLElement>(null);
  const [confirmar, setConfirmar] = useState<Pendiente | null>(null);
  const [editando, setEditando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();

  // A link from the catalog, a notification or the inventory points at one
  // publication: bring it into view so TI doesn't hunt for it.
  useEffect(() => {
    if (resaltada) ref.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [resaltada]);

  const abierta = p.estado === "abierta";
  // Open and the viewer may manage it: the actions bar shows.
  const gestionable = abierta && p.puedeGestionar;
  const articulo = p.origen === "articulo";
  const activas = p.solicitudes.filter((s) => s.estado === "activa");
  const cerro = p.cierraEl < hoyRD();
  const titulo = p.modelo ?? p.nombre;

  function cambiarMax(n: number) {
    setError(null);
    iniciar(async () => {
      const r = await cambiarCuotasMax(p.id, n);
      if (r.error) return setError(r.error);
      router.refresh();
      mostrarGuardado(
        r.ajustadas ? `Hasta ${plural(n, "cuota", "cuotas")} · ${plural(r.ajustadas, "solicitud ajustada", "solicitudes ajustadas")}` : "Cuotas máximas actualizadas",
      );
    });
  }

  async function ejecutar(accion: Pendiente) {
    setError(null);
    let aviso: string;
    let r: { error?: string };
    if (accion.tipo === "sortear") {
      const s = await sortear(p.id);
      r = s;
      aviso = `Sorteo: ganó ${s.ganador ?? "—"}`;
    } else if (accion.tipo === "adjudicar") {
      r = await adjudicar(p.id, accion.solicitud.solicitudId);
      aviso = `Adjudicado a ${accion.solicitud.nombre}`;
    } else {
      r = await retirarPublicacion(p.id);
      aviso = "Publicación retirada";
    }
    setConfirmar(null);
    if (r.error) return setError(r.error);
    router.refresh();
    mostrarGuardado(aviso);
  }

  return (
    <article
      ref={ref}
      id={`publicacion-${p.id}`}
      aria-label={`${titulo} · ${p.numero}`}
      className={cn("scroll-mt-4 overflow-hidden rounded-2xl border bg-card shadow-sm", resaltada && "border-[#04B1AF] ring-2 ring-[#04B1AF]/60")}
    >
      <header className="flex flex-wrap items-start gap-4 p-4">
        <FotoVenta url={p.fotoUrl} icono={p.icono} nombre={titulo} tamano="md" ajuste={ajusteFotos(p)} className="size-20 shrink-0 rounded-2xl border" />
        <div className="min-w-0 flex-1 basis-56 space-y-1.5">
          <h3 className="flex flex-wrap items-center gap-2 leading-tight font-semibold">
            {p.nombre}
            <ChipArticulo origen={p.origen} />
            {p.estado === "adjudicada" && <Insignia tono="ok">Adjudicada</Insignia>}
            {p.venta && <Insignia tono={ESTADOS_VENTA[p.venta.estado].tono}>{`${p.venta.numero} · ${ESTADOS_VENTA[p.venta.estado].label}`}</Insignia>}
          </h3>
          {p.modelo && <p className="text-sm text-muted-foreground">{p.modelo}</p>}
          {articulo && (p.categoria || p.ubicacion) && (
            <p className="text-sm text-muted-foreground">{[p.categoria, p.ubicacion ? `se retira en ${p.ubicacion}` : null].filter(Boolean).join(" · ")}</p>
          )}
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Meta>{p.numero}</Meta>
            {p.etiqueta && <Meta mono>{p.etiqueta}</Meta>}
            <Meta>
              publicado {fecha(p.publicadoAt)}
              {p.publicadoPor && ` por ${p.esMia ? "ti" : p.publicadoPor}`}
            </Meta>
            {cerro && abierta ? (
              <Meta className="border-amber-300 bg-amber-50 font-medium text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
                Cerró el {fechaDia(p.cierraEl)}
              </Meta>
            ) : (
              <Meta>cierra {fechaDia(p.cierraEl)}</Meta>
            )}
            <Insignia tono={CONDICIONES[p.condicion].tono}>{CONDICIONES[p.condicion].label}</Insignia>
          </p>
        </div>
        <div className="ml-auto text-right">
          <p className="text-xl font-bold tracking-tight tabular-nums">{formatoRD(p.precio)}</p>
          {p.valorLibros != null && <p className="text-xs text-muted-foreground">libros {formatoRD(p.valorLibros)}</p>}
        </div>
      </header>

      {gestionable && (
        <div className="flex flex-wrap items-center gap-2 border-y bg-muted/30 px-4 py-2.5">
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Hasta</span>
            <select
              aria-label={`Cuotas máximas de ${p.numero}`}
              value={p.cuotasMax}
              disabled={guardando}
              onChange={(e) => cambiarMax(Number(e.target.value))}
              className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
            >
              {Array.from({ length: CUOTAS_MAX_LIMITE }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {plural(n, "cuota", "cuotas")}
                </option>
              ))}
            </select>
          </label>
          <span className="ml-auto flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-8 gap-1.5" onClick={() => setEditando(true)} aria-label={`Editar ${p.numero}`}>
              <Pencil className="size-3.5" aria-hidden />
              Editar
            </Button>
            {activas.length >= 2 && (
              <Button type="button" className={cn("h-8 gap-1.5", BOTON_PRIMARIO)} onClick={() => setConfirmar({ tipo: "sortear" })}>
                <Dices className="size-4" aria-hidden />
                Sortear entre {activas.length}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="h-8 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
              onClick={() => setConfirmar({ tipo: "retirar" })}
            >
              Retirar publicación
            </Button>
          </span>
        </div>
      )}

      {error && (
        <p role="alert" className="px-4 pt-3 text-sm text-red-600">
          {error}
        </p>
      )}

      {p.solicitudes.length === 0 ? (
        <p className={cn("flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground", !gestionable && "border-t")}>
          <Users className="size-4" aria-hidden />
          Sin solicitudes todavía.
        </p>
      ) : (
        <>
          <p className={cn("px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground", !gestionable && "border-t")}>
            {plural(p.solicitudes.length, "solicitud", "solicitudes")}
          </p>
          <ul className="space-y-1 px-2 pb-2" aria-label={`Solicitudes de ${p.numero}`}>
            {p.solicitudes.map((s) => {
              const ganador = s.estado === "ganadora";
              const estado = ESTADOS_SOLICITUD[s.estado];
              const apagada = s.estado === "retirada" || s.estado === "no_adjudicada" || s.estado === "rechazada";
              return (
                <li
                  key={s.solicitudId}
                  className={cn(
                    "flex flex-wrap items-center gap-3 rounded-xl px-2.5 py-2",
                    ganador ? "bg-emerald-50 ring-1 ring-emerald-200 dark:bg-emerald-950/30 dark:ring-emerald-900" : "hover:bg-muted/40",
                  )}
                >
                  <span className="relative">
                    <Avatar nombre={s.nombre} className={cn("size-9 text-xs", apagada && "opacity-50")} />
                    {ganador && (
                      <span className="absolute -right-1 -bottom-1 flex size-4.5 items-center justify-center rounded-full bg-amber-400 text-white ring-2 ring-card" aria-hidden>
                        <Trophy className="size-2.5" />
                      </span>
                    )}
                  </span>
                  <div className="min-w-0 flex-1 basis-40 text-sm">
                    <p className={cn("font-medium", apagada && "text-muted-foreground")}>{s.nombre}</p>
                    <p className="text-xs text-muted-foreground">
                      {s.departamento ?? "Sin departamento"} · solicitó {fecha(s.solicitadoAt)}
                    </p>
                  </div>
                  <span className="rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums">{plural(s.cuotas, "cuota", "cuotas")}</span>
                  {gestionable && s.estado === "activa" ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => setConfirmar({ tipo: "adjudicar", solicitud: s })}>
                      Adjudicar
                    </Button>
                  ) : (
                    <Insignia tono={estado.tono}>{estado.label}</Insignia>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {p.sorteo && <BloqueSorteo sorteo={p.sorteo} />}

      {confirmar && (
        <Confirmar
          titulo={confirmar.tipo === "sortear" ? `Sortear ${p.numero}` : confirmar.tipo === "adjudicar" ? (articulo ? "Adjudicar artículo" : "Adjudicar equipo") : "Retirar publicación"}
          texto={
            confirmar.tipo === "sortear"
              ? `Se elegirá al azar un ganador entre las ${activas.length} solicitudes activas. El sorteo es auditable: se guardan la semilla, la fecha y el orden de los participantes. Se crea una venta pendiente de aprobación.`
              : confirmar.tipo === "adjudicar"
                ? `¿Adjudicar ${titulo} a ${confirmar.solicitud.nombre}? Se crea una venta pendiente de aprobación y las demás solicitudes quedan no adjudicadas.`
                : articulo
                  ? "La publicación se cierra y se avisa a los interesados."
                  : "El equipo vuelve a Archivado y se avisa a los interesados."
          }
          confirmar={confirmar.tipo === "sortear" ? "Sortear" : confirmar.tipo === "adjudicar" ? "Adjudicar" : "Retirar publicación"}
          peligro={confirmar.tipo === "retirar"}
          onConfirmar={() => ejecutar(confirmar)}
          onCerrar={() => setConfirmar(null)}
        />
      )}
      {editando && <EditarPublicacionDialog p={p} categorias={categorias} onCerrar={() => setEditando(false)} />}
    </article>
  );
}
