"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, FileText, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { formatoRD } from "@/lib/inventario/valor";
import { CONDICIONES, ESTADOS_SOLICITUD, ESTADOS_VENTA, montosCuotas, textoHastaCuotas } from "@/lib/venta/reglas";
import type { MiCompra, MiSolicitudAbierta, PublicacionCatalogo } from "@/lib/venta/tipos";
import { Insignia, fecha, fechaDia } from "../inventario-ti/piezas";
import { retirarSolicitud } from "./actions";
import { SolicitarDialog } from "./SolicitarDialog";
import { BOTON_PRIMARIO, FotoVenta, Vacio, fechaFlexible, plural } from "./piezas";

/**
 * The employee catalog. `modo="admin"` is TI's read-only "Vista del catálogo":
 * the same cards, but each one leads to its requests instead of asking to buy.
 */
export function Catalogo({
  publicaciones,
  esColaborador,
  modo = "colaborador",
  onVerSolicitudes,
}: {
  publicaciones: PublicacionCatalogo[];
  esColaborador: boolean;
  modo?: "colaborador" | "admin";
  onVerSolicitudes?: (publicacionId: string) => void;
}) {
  const [solicitar, setSolicitar] = useState<PublicacionCatalogo | null>(null);

  if (publicaciones.length === 0) return <Vacio>No hay equipos publicados en este momento.</Vacio>;

  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Equipos publicados">
        {publicaciones.map((p) => (
          <TarjetaCatalogo
            key={p.id}
            p={p}
            esColaborador={esColaborador}
            modo={modo}
            onSolicitar={() => setSolicitar(p)}
            onVerSolicitudes={() => onVerSolicitudes?.(p.id)}
          />
        ))}
      </ul>
      {solicitar && <SolicitarDialog key={solicitar.id} publicacion={solicitar} onCerrar={() => setSolicitar(null)} />}
    </>
  );
}

function TarjetaCatalogo({
  p,
  esColaborador,
  modo,
  onSolicitar,
  onVerSolicitudes,
}: {
  p: PublicacionCatalogo;
  esColaborador: boolean;
  modo: "colaborador" | "admin";
  onSolicitar: () => void;
  onVerSolicitudes: () => void;
}) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const condicion = CONDICIONES[p.condicion];
  const titulo = p.modelo ?? p.nombre;

  function retirar() {
    if (!p.miSolicitud) return;
    const id = p.miSolicitud.id;
    setError(null);
    iniciar(async () => {
      const r = await retirarSolicitud(id);
      if (r.error) return setError(r.error);
      router.refresh();
      mostrarGuardado("Solicitud retirada");
    });
  }

  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm" aria-label={titulo}>
      <div className="relative">
        <FotoVenta url={p.fotoUrl} icono={p.icono} nombre={titulo} className="h-40" />
        <span className="absolute top-2.5 left-2.5">
          <Insignia tono={condicion.tono}>{condicion.label}</Insignia>
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div>
          <h3 className="font-semibold leading-tight">{p.nombre}</h3>
          {p.modelo && <p className="text-sm text-muted-foreground">{p.modelo}</p>}
          <p className="text-xs text-muted-foreground">
            {[p.categoria, p.anioCompra ? `comprado en ${p.anioCompra}` : null].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
        {p.nota && <p className="text-sm">{p.nota}</p>}
        <div className="mt-auto pt-1">
          <p className="text-2xl font-bold tabular-nums text-[#036E6C] dark:text-[#5fd6c6]">{formatoRD(p.precio)}</p>
          <p className="text-xs text-muted-foreground">{textoHastaCuotas(p.precio, p.cuotasMax, formatoRD)}</p>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="size-3.5" aria-hidden />
            Cierra {fechaDia(p.cierraEl)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Users className="size-3.5" aria-hidden />
            {plural(p.interesados, "interesado", "interesados")}
          </span>
        </p>

        {modo === "admin" ? (
          <Button type="button" variant="outline" size="sm" onClick={onVerSolicitudes}>
            Ver solicitudes
          </Button>
        ) : p.miSolicitud ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Insignia tono="ok">Solicitud enviada · {plural(p.miSolicitud.cuotas, "cuota", "cuotas")}</Insignia>
            <button
              type="button"
              disabled={pendiente}
              onClick={retirar}
              className="text-xs font-medium text-[#036E6C] underline-offset-2 hover:underline disabled:opacity-50 dark:text-[#5fd6c6]"
            >
              {pendiente ? "Retirando…" : "Retirar mi solicitud"}
            </button>
          </div>
        ) : esColaborador ? (
          <Button type="button" size="sm" className={BOTON_PRIMARIO} onClick={onSolicitar}>
            Me interesa
          </Button>
        ) : (
          <p className="rounded-lg bg-muted px-3 py-2 text-center text-xs text-muted-foreground">Solo colaboradores activos pueden solicitar</p>
        )}
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}

/** "Mis compras": requests still waiting for the close, then the purchases with their sale state. */
export function MisCompras({ solicitudes, compras }: { solicitudes: MiSolicitudAbierta[]; compras: MiCompra[] }) {
  return (
    <div className="space-y-6">
      <section className="space-y-2" aria-labelledby="titulo-solicitudes-abiertas">
        <h2 id="titulo-solicitudes-abiertas" className="text-sm font-semibold">
          Solicitudes abiertas
        </h2>
        {solicitudes.length === 0 ? (
          <Vacio>No tienes solicitudes abiertas.</Vacio>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {solicitudes.map((s) => (
              <FilaSolicitud key={s.solicitudId} s={s} />
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-2" aria-labelledby="titulo-mis-compras">
        <h2 id="titulo-mis-compras" className="text-sm font-semibold">
          Mis compras
        </h2>
        {compras.length === 0 ? (
          <Vacio>Aún no has comprado equipos.</Vacio>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {compras.map((c) => {
              const estado = ESTADOS_VENTA[c.estado];
              return (
                <li key={c.ventaId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium">
                      {c.modelo ?? c.nombre} · <span className="font-mono text-xs">{c.numero}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatoRD(c.precio)} · {plural(c.cuotas, "cuota", "cuotas")} de {formatoRD(montosCuotas(c.precio, c.cuotas)[0])} por nómina ·{" "}
                      {fechaFlexible(c.fecha)}
                    </p>
                    {/* Approved means TI is preparing it (erasure, accounts…); the buyer only needs to know they'll hear back. */}
                    {c.estado === "aprobada" && <p className="text-xs text-[#036E6C] dark:text-[#5fd6c6]">Te avisaremos cuando esté listo para retirar</p>}
                  </div>
                  <Insignia tono={estado.tono}>{estado.label}</Insignia>
                  <a
                    href={`/venta-activos/acuse/${c.ventaId}`}
                    aria-label={`Ver acuse de ${c.numero}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#036E6C] hover:underline dark:text-[#5fd6c6]"
                  >
                    <FileText className="size-3.5" aria-hidden />
                    Ver acuse
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function FilaSolicitud({ s }: { s: MiSolicitudAbierta }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function retirar() {
    setError(null);
    iniciar(async () => {
      const r = await retirarSolicitud(s.solicitudId);
      if (r.error) return setError(r.error);
      router.refresh();
      mostrarGuardado("Solicitud retirada");
    });
  }
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">
          {s.nombre}
          {s.modelo && <span className="font-normal text-muted-foreground"> · {s.modelo}</span>}
        </p>
        <p className="text-xs text-muted-foreground">
          Solicitado {fecha(s.solicitadoAt)} · {formatoRD(s.precio)} en {plural(s.cuotas, "cuota", "cuotas")} · cierra {fechaDia(s.cierraEl)}
        </p>
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
      </div>
      <Insignia tono={ESTADOS_SOLICITUD.activa.tono}>{ESTADOS_SOLICITUD.activa.label}</Insignia>
      <Button type="button" variant="outline" size="sm" disabled={pendiente} onClick={retirar}>
        {pendiente ? "Retirando…" : "Retirar"}
      </Button>
    </li>
  );
}
