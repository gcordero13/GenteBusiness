"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, Dices, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { CUOTAS_MAX_LIMITE, ESTADOS_SOLICITUD, ESTADOS_VENTA } from "@/lib/venta/reglas";
import type { Interesado, PublicacionAdmin, SorteoRegistro } from "@/lib/venta/tipos";
import { Avatar, Insignia, fecha, fechaDia } from "../inventario-ti/piezas";
import { adjudicar, cambiarCuotasMax, retirarPublicacion, sortear } from "./actions";
import { BOTON_PRIMARIO, Confirmar, FotoVenta, Vacio, hoyRD, plural } from "./piezas";

const ORDEN: Record<PublicacionAdmin["estado"], number> = { abierta: 0, adjudicada: 1, retirada: 2 };

/**
 * TI's view of each publication with the people who asked for it. Open ones
 * first, since they are the ones waiting for a decision; withdrawn ones are
 * left out (the asset already went back to the inventory).
 */
export function Solicitudes({ publicaciones, resaltada }: { publicaciones: PublicacionAdmin[]; resaltada: string | null }) {
  const visibles = publicaciones
    .filter((p) => p.estado !== "retirada")
    .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || a.cierraEl.localeCompare(b.cierraEl));

  if (visibles.length === 0) return <Vacio>No hay publicaciones. Publica equipos desde la pestaña “Publicar equipos”.</Vacio>;
  return (
    <div className="space-y-4">
      {visibles.map((p) => (
        <TarjetaPublicacion key={p.id} p={p} resaltada={p.id === resaltada} />
      ))}
    </div>
  );
}

type Pendiente =
  | { tipo: "sortear" }
  | { tipo: "retirar" }
  | { tipo: "adjudicar"; solicitud: Interesado };

function TarjetaPublicacion({ p, resaltada }: { p: PublicacionAdmin; resaltada: boolean }) {
  const router = useRouter();
  const ref = useRef<HTMLElement>(null);
  const [confirmar, setConfirmar] = useState<Pendiente | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();

  // A link from the catalog, a notification or the inventory points at one
  // publication: bring it into view so TI doesn't hunt for it.
  useEffect(() => {
    if (resaltada) ref.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [resaltada]);

  const abierta = p.estado === "abierta";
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
      <header className="flex flex-wrap items-start gap-3 border-b px-4 py-3">
        <FotoVenta url={p.fotoUrl} icono={p.icono} nombre={titulo} className="size-14 shrink-0 rounded-xl border" />
        <div className="min-w-48 flex-1">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold leading-tight">
            {p.nombre}
            {p.estado === "adjudicada" && <Insignia tono="ok">Adjudicada</Insignia>}
            {p.venta && <Insignia tono={ESTADOS_VENTA[p.venta.estado].tono}>{`${p.venta.numero} · ${ESTADOS_VENTA[p.venta.estado].label}`}</Insignia>}
          </h3>
          {p.modelo && <p className="text-sm text-muted-foreground">{p.modelo}</p>}
          <p className="text-xs text-muted-foreground">
            <span className="font-mono">{p.etiqueta}</span> · {p.numero} · publicado {fecha(p.publicadoAt)} ·{" "}
            {cerro && abierta ? (
              <span className="font-medium text-amber-700 dark:text-amber-400">Cerró el {fechaDia(p.cierraEl)}</span>
            ) : (
              `cierra ${fechaDia(p.cierraEl)}`
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold tabular-nums">{formatoRD(p.precio)}</p>
          {p.valorLibros != null && <p className="text-xs text-muted-foreground">libros {formatoRD(p.valorLibros)}</p>}
        </div>
      </header>

      {abierta && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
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
            {activas.length >= 2 && (
              <Button type="button" size="sm" className={cn("gap-1.5", BOTON_PRIMARIO)} onClick={() => setConfirmar({ tipo: "sortear" })}>
                <Dices className="size-4" aria-hidden />
                Sortear entre {activas.length}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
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
        <p className="px-4 py-4 text-sm text-muted-foreground">Sin solicitudes todavía.</p>
      ) : (
        <ul className="divide-y" aria-label={`Solicitudes de ${p.numero}`}>
          {p.solicitudes.map((s) => {
            const ganador = s.estado === "ganadora";
            const estado = ESTADOS_SOLICITUD[s.estado];
            return (
              <li key={s.solicitudId} className={cn("flex flex-wrap items-center gap-3 px-4 py-2.5", ganador && "bg-emerald-50 dark:bg-emerald-950/30")}>
                <Avatar nombre={s.nombre} />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">{s.nombre}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.departamento ?? "Sin departamento"} · solicitó {fecha(s.solicitadoAt)} · {plural(s.cuotas, "cuota", "cuotas")}
                  </p>
                </div>
                {abierta && s.estado === "activa" ? (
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
      )}

      {p.sorteo && <BloqueSorteo sorteo={p.sorteo} />}

      {confirmar && (
        <Confirmar
          titulo={confirmar.tipo === "sortear" ? `Sortear ${p.numero}` : confirmar.tipo === "adjudicar" ? "Adjudicar equipo" : "Retirar publicación"}
          texto={
            confirmar.tipo === "sortear"
              ? `Se elegirá al azar un ganador entre las ${activas.length} solicitudes activas. El sorteo es auditable: se guardan la semilla, la fecha y el orden de los participantes. Se crea una venta pendiente de aprobación.`
              : confirmar.tipo === "adjudicar"
                ? `¿Adjudicar ${titulo} a ${confirmar.solicitud.nombre}? Se crea una venta pendiente de aprobación y las demás solicitudes quedan no adjudicadas.`
                : "El equipo vuelve a Archivado y se avisa a los interesados."
          }
          confirmar={confirmar.tipo === "sortear" ? "Sortear" : confirmar.tipo === "adjudicar" ? "Adjudicar" : "Retirar publicación"}
          peligro={confirmar.tipo === "retirar"}
          onConfirmar={() => ejecutar(confirmar)}
          onCerrar={() => setConfirmar(null)}
        />
      )}
    </article>
  );
}

/** What anyone needs to re-run the raffle and check it was fair. */
function BloqueSorteo({ sorteo }: { sorteo: SorteoRegistro }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(sorteo.semilla);
      setCopiado(true);
    } catch {
      // Clipboard blocked (insecure context / permissions): the seed is still selectable on screen.
    }
  }
  return (
    <details className="border-t px-4 py-2.5 text-sm">
      <summary className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#036E6C] dark:text-[#5fd6c6]">
        <ShieldCheck className="size-3.5" aria-hidden />
        Sorteo auditable
      </summary>
      <dl className="mt-2 grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Fecha</dt>
        <dd>{fecha(sorteo.realizadoAt)}</dd>
        <dt className="text-muted-foreground">Realizado por</dt>
        <dd>{sorteo.realizadoPor ?? "—"}</dd>
        <dt className="text-muted-foreground">Semilla</dt>
        <dd className="flex min-w-0 items-center gap-2">
          <code className="min-w-0 break-all rounded bg-muted px-1.5 py-0.5 font-mono select-all">{sorteo.semilla}</code>
          <button type="button" onClick={copiar} aria-label="Copiar semilla" className="shrink-0 rounded p-1 hover:bg-muted">
            <Copy className="size-3.5" aria-hidden />
          </button>
          {copiado && <span className="text-muted-foreground">Copiada</span>}
        </dd>
        <dt className="text-muted-foreground">Algoritmo</dt>
        <dd className="break-words">{sorteo.algoritmo}</dd>
        <dt className="text-muted-foreground">Participantes</dt>
        <dd>
          <ol className="list-decimal space-y-0.5 pl-4">
            {sorteo.participantes.map((x) => (
              <li key={x.solicitudId} className={cn(x.solicitudId === sorteo.ganadorSolicitudId && "font-semibold text-emerald-700 dark:text-emerald-400")}>
                {x.nombre} · {fecha(x.solicitadoAt)}
                {x.solicitudId === sorteo.ganadorSolicitudId && " · ganador"}
              </li>
            ))}
          </ol>
        </dd>
      </dl>
    </details>
  );
}
