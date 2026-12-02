"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpDown, Camera, CheckCircle2, Dices, FileText, Hourglass, MousePointerClick, PackageOpen, Receipt, SearchX, ShieldCheck, ShoppingBag, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { CONDICIONES, ESTADOS_SOLICITUD, ESTADOS_VENTA, condicionesSolicitud, montosCuotas, type Condicion } from "@/lib/venta/reglas";
import type { MiCompra, MiSolicitudAbierta, PublicacionCatalogo } from "@/lib/venta/tipos";
import { Insignia, fecha, fechaDia } from "../inventario-ti/piezas";
import { retirarSolicitud } from "./actions";
import { SolicitarDialog } from "./SolicitarDialog";
import { BOTON_PRIMARIO, CAMPO, ChipCierre, FOCO, FotoVenta, Galeria, PasosVenta, TEXTO_TEAL, Vacio, ajusteFotos, fechaFlexible, lineaProducto, plural } from "./piezas";

export type OrdenCatalogo = "recientes" | "precio" | "cierre";

const ORDENES: { clave: OrdenCatalogo; label: string }[] = [
  { clave: "recientes", label: "Más recientes" },
  { clave: "precio", label: "Menor precio" },
  { clave: "cierre", label: "Cierra pronto" },
];

/**
 * Client-side filter and sort of the catalog (the server already sends every
 * open publication). "Más recientes" goes by the PUB number, which grows with
 * each publication, since the catalog rows carry no publish date.
 */
export function filtrarCatalogo(
  publicaciones: PublicacionCatalogo[],
  { categoria, condicion, orden }: { categoria: string | null; condicion: Condicion | null; orden: OrdenCatalogo },
): PublicacionCatalogo[] {
  const lista = publicaciones.filter((p) => (!categoria || p.categoria === categoria) && (!condicion || p.condicion === condicion));
  const porNumero = (a: PublicacionCatalogo, b: PublicacionCatalogo) => b.numero.localeCompare(a.numero, "es", { numeric: true });
  return lista.sort((a, b) =>
    orden === "precio" ? a.precio - b.precio || porNumero(a, b) : orden === "cierre" ? a.cierraEl.localeCompare(b.cierraEl) || porNumero(a, b) : porNumero(a, b),
  );
}

/** One filter chip; aria-pressed tells screen readers which one is on. */
function Chip({ activo, onClick, children }: { activo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors",
        FOCO,
        activo
          ? "border-[#036E6C] bg-[#036E6C] font-medium text-white dark:border-[#04B1AF] dark:bg-[#04B1AF]/25 dark:text-[#bff3ee]"
          : "bg-card text-muted-foreground hover:border-[#04B1AF]/60 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/** The friendly intro of the employee storefront: what this is and how buying works, in three steps. */
function Portada({ total }: { total: number }) {
  const pasos = [
    { icono: MousePointerClick, titulo: "Elige y di «Me interesa»", texto: "Escoge en cuántas cuotas quieres pagarlo." },
    { icono: Dices, titulo: "Se adjudica o se sortea al cierre", texto: "Si hay varios interesados, el sorteo es auditable." },
    { icono: Wallet, titulo: "Pagas por descuento de nómina", texto: "Sin trámites: te avisamos cuando esté listo." },
  ];
  return (
    <section
      aria-labelledby="titulo-portada-catalogo"
      className="relative overflow-hidden rounded-3xl border border-[#04B1AF]/25 bg-gradient-to-br from-[#04B1AF]/18 via-[#04B1AF]/6 to-card p-5 sm:p-6"
    >
      {/* Decorative rings, like the Aprendizaje portal's banner, so both employee portals feel related. */}
      <svg aria-hidden viewBox="0 0 200 200" className="pointer-events-none absolute -top-20 -right-16 size-72 text-[#04B1AF] opacity-15" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="100" cy="100" r="40" />
        <circle cx="100" cy="100" r="65" />
        <circle cx="100" cy="100" r="90" />
      </svg>
      <div className="relative grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:items-center">
        <div className="space-y-1.5">
          <p className={cn("inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase", TEXTO_TEAL)}>
            <ShoppingBag className="size-3.5" aria-hidden />
            Catálogo para colaboradores
          </p>
          <h2 id="titulo-portada-catalogo" className="text-xl font-bold tracking-tight text-[#12264a] sm:text-2xl dark:text-white">
            Equipos y artículos disponibles para ti
          </h2>
          <p className="text-sm text-muted-foreground">
            {total === 0 ? "Pronto habrá nuevas publicaciones." : `${plural(total, "publicación", "publicaciones")} ahora mismo, a precio de colaborador.`}
          </p>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">¿Cómo funciona?</h3>
          <ol className="grid gap-2 sm:grid-cols-3">
            {pasos.map((p, i) => (
              <li key={p.titulo} className="flex items-start gap-2.5 rounded-2xl bg-white/75 p-3 shadow-sm ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10">
                <span className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#036E6C] text-white" aria-hidden>
                  <p.icono className="size-4.5" />
                  <span className="absolute -top-1.5 -right-1.5 flex size-4.5 items-center justify-center rounded-full bg-[#12264a] text-[10px] font-bold ring-2 ring-white dark:ring-zinc-900">
                    {i + 1}
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] leading-snug font-semibold">{p.titulo}</span>
                  <span className="block text-xs text-muted-foreground">{p.texto}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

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
  const [detalle, setDetalle] = useState<PublicacionCatalogo | null>(null);
  const [categoria, setCategoria] = useState<string | null>(null);
  const [condicion, setCondicion] = useState<Condicion | null>(null);
  const [orden, setOrden] = useState<OrdenCatalogo>("recientes");

  const categorias = useMemo(() => {
    const cuenta = new Map<string, number>();
    for (const p of publicaciones) if (p.categoria) cuenta.set(p.categoria, (cuenta.get(p.categoria) ?? 0) + 1);
    return [...cuenta].sort((a, b) => a[0].localeCompare(b[0], "es"));
  }, [publicaciones]);
  const condiciones = (Object.keys(CONDICIONES) as Condicion[]).filter((c) => publicaciones.some((p) => p.condicion === c));
  const visibles = useMemo(() => filtrarCatalogo(publicaciones, { categoria, condicion, orden }), [publicaciones, categoria, condicion, orden]);
  const filtrando = categoria !== null || condicion !== null;

  function limpiar() {
    setCategoria(null);
    setCondicion(null);
  }

  return (
    <div className="space-y-4">
      <Portada total={publicaciones.length} />

      {publicaciones.length === 0 ? (
        <Vacio icono={PackageOpen} pista="Cuando se publiquen equipos o artículos aparecerán aquí.">
          No hay equipos publicados en este momento.
        </Vacio>
      ) : (
        <>
          {publicaciones.length > 1 && (
            <div className="flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-sm lg:flex-row lg:items-center">
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {categorias.length > 1 && (
                  <div role="group" aria-label="Filtrar por categoría" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
                    <Chip activo={categoria === null} onClick={() => setCategoria(null)}>
                      Todas
                    </Chip>
                    {categorias.map(([c, n]) => (
                      <Chip key={c} activo={categoria === c} onClick={() => setCategoria(categoria === c ? null : c)}>
                        {c}
                        <span className="tabular-nums opacity-70">{n}</span>
                      </Chip>
                    ))}
                  </div>
                )}
                {condiciones.length > 1 && (
                  <div role="group" aria-label="Filtrar por condición" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
                    <Chip activo={condicion === null} onClick={() => setCondicion(null)}>
                      Cualquier condición
                    </Chip>
                    {condiciones.map((c) => (
                      <Chip key={c} activo={condicion === c} onClick={() => setCondicion(condicion === c ? null : c)}>
                        {CONDICIONES[c].label}
                      </Chip>
                    ))}
                  </div>
                )}
              </div>
              <label className="flex shrink-0 items-center gap-2 text-sm">
                <ArrowUpDown className="size-4 text-muted-foreground" aria-hidden />
                <span className="text-muted-foreground">Ordenar</span>
                <select aria-label="Ordenar equipos" value={orden} onChange={(e) => setOrden(e.target.value as OrdenCatalogo)} className={cn(CAMPO, "w-40 rounded-full")}>
                  {ORDENES.map((o) => (
                    <option key={o.clave} value={o.clave}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {filtrando && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {plural(visibles.length, "equipo", "equipos")} de {publicaciones.length}
            </p>
          )}

          {visibles.length === 0 ? (
            <Vacio
              icono={SearchX}
              pista="Prueba con otra categoría o condición."
              accion={
                <Button type="button" variant="outline" size="sm" onClick={limpiar}>
                  Quitar filtros
                </Button>
              }
            >
              Ningún equipo coincide con los filtros.
            </Vacio>
          ) : (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" aria-label="Equipos publicados">
              {visibles.map((p) => (
                <TarjetaCatalogo
                  key={p.id}
                  p={p}
                  esColaborador={esColaborador}
                  modo={modo}
                  onSolicitar={() => setSolicitar(p)}
                  onVerSolicitudes={() => onVerSolicitudes?.(p.id)}
                  onVerDetalle={() => setDetalle(p)}
                />
              ))}
            </ul>
          )}
        </>
      )}
      {detalle && (
        <DetalleProducto
          // The open product follows refreshed data (e.g. after withdrawing a request) instead of a stale copy.
          p={publicaciones.find((x) => x.id === detalle.id) ?? detalle}
          esColaborador={esColaborador}
          modo={modo}
          onCerrar={() => setDetalle(null)}
          onSolicitar={() => {
            setDetalle(null);
            setSolicitar(detalle);
          }}
          onVerSolicitudes={() => onVerSolicitudes?.(detalle.id)}
        />
      )}
      {solicitar && <SolicitarDialog key={solicitar.id} publicacion={solicitar} onCerrar={() => setSolicitar(null)} />}
    </div>
  );
}

/** "desde RD$ 1,017" per installment at the most installments allowed: the financing line of a store. */
function cuotaDesde(p: PublicacionCatalogo) {
  return montosCuotas(p.precio, Math.max(1, p.cuotasMax))[0];
}

/** The financing line under the price; a single-payment item says so instead of "desde". */
function Financiamiento({ p, className }: { p: PublicacionCatalogo; className?: string }) {
  return p.cuotasMax > 1 ? (
    <p className={cn("text-[13px]", className)}>
      <span className={cn("font-semibold", TEXTO_TEAL)}>
        desde <span className="tabular-nums">{formatoRD(cuotaDesde(p))}</span>/cuota
      </span>{" "}
      <span className="text-muted-foreground">· hasta {p.cuotasMax} cuotas por nómina</span>
    </p>
  ) : (
    <p className={cn("text-[13px] font-semibold", TEXTO_TEAL, className)}>En un solo descuento por nómina</p>
  );
}

/**
 * What the viewer can do with a publication, shared by the card and the
 * product detail so both behave the same: ask to buy, see their request (and
 * withdraw it), or, in TI's preview, jump to its requests.
 */
function AccionCompra({
  p,
  esColaborador,
  modo,
  onSolicitar,
  onVerSolicitudes,
  grande = false,
}: {
  p: PublicacionCatalogo;
  esColaborador: boolean;
  modo: "colaborador" | "admin";
  onSolicitar: () => void;
  onVerSolicitudes: () => void;
  grande?: boolean;
}) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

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
    <div className="relative z-10 space-y-1.5">
      {modo === "admin" ? (
        <Button type="button" variant="outline" className={cn("w-full rounded-xl", grande ? "h-11" : "h-10")} onClick={onVerSolicitudes}>
          Ver solicitudes
        </Button>
      ) : p.miSolicitud ? (
        <div className={cn("flex items-center gap-2 rounded-xl bg-emerald-50 px-3 dark:bg-emerald-950/40", grande ? "h-11" : "h-10")}>
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-emerald-800 dark:text-emerald-300">
            Solicitud enviada · {plural(p.miSolicitud.cuotas, "cuota", "cuotas")}
          </span>
          <button
            type="button"
            disabled={pendiente}
            onClick={retirar}
            aria-label="Retirar mi solicitud"
            className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium underline-offset-2 hover:underline disabled:opacity-50", TEXTO_TEAL, FOCO)}
          >
            {pendiente ? "Retirando…" : "Retirar"}
          </button>
        </div>
      ) : esColaborador ? (
        <Button
          type="button"
          className={cn("w-full gap-2 rounded-xl text-sm font-semibold shadow-sm shadow-[#036E6C]/20", grande ? "h-11 text-[15px]" : "h-10", BOTON_PRIMARIO)}
          onClick={onSolicitar}
        >
          <ShoppingBag className="size-4" aria-hidden />
          Me interesa
        </Button>
      ) : (
        <p className="rounded-xl bg-muted px-3 py-2.5 text-center text-xs text-muted-foreground">Solo colaboradores activos pueden solicitar</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

type PropsTarjeta = {
  p: PublicacionCatalogo;
  esColaborador: boolean;
  modo: "colaborador" | "admin";
  onSolicitar: () => void;
  onVerSolicitudes: () => void;
};

/** The eyebrow over a product's name: its category, else what kind of thing it is. */
const categoriaDe = (p: PublicacionCatalogo) => p.categoria ?? (p.origen === "articulo" ? "Artículo" : "Equipo");

/**
 * One product card of the catalog. Exported so the article form previews
 * exactly this card; there (`vistaPrevia`) a price of 0 means "not typed yet"
 * rather than free.
 */
export function TarjetaCatalogo({ p, onVerDetalle, vistaPrevia = false, ...accion }: PropsTarjeta & { onVerDetalle: () => void; vistaPrevia?: boolean }) {
  const condicion = CONDICIONES[p.condicion];
  const sinPrecio = vistaPrevia && !(p.precio > 0);
  const titulo = p.modelo ?? p.nombre;
  const linea = lineaProducto(p);

  return (
    <li
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-3xl border bg-card shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-xl hover:shadow-[#12264a]/8 focus-within:ring-2 focus-within:ring-[#04B1AF]/50",
        p.miSolicitud && "border-emerald-300 dark:border-emerald-800",
      )}
      aria-label={titulo}
    >
      <div className="relative overflow-hidden">
        <FotoVenta url={p.fotoUrl} icono={p.icono} nombre={titulo} tamano="lg" ajuste={ajusteFotos(p)} className="h-52 transition-transform duration-300 group-hover:scale-[1.04]" />
        <span className="absolute top-3 left-3 [&>span]:shadow-sm">
          <Insignia tono={condicion.tono}>{condicion.label}</Insignia>
        </span>
        <ChipCierre cierraEl={p.cierraEl} className="absolute top-3 right-3" />
        {p.interesados > 0 && (
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-[#12264a]/85 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
            <Users className="size-3" aria-hidden />
            {plural(p.interesados, "interesado", "interesados")}
          </span>
        )}
        {/* More than one photo: say so, like a store's gallery hint; the detail shows them all. */}
        {p.fotos.length > 1 && !p.fotosDelModelo && (
          <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-full bg-[#12264a]/85 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
            <Camera className="size-3" aria-hidden />
            {plural(p.fotos.length, "foto", "fotos")}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="space-y-0.5">
          <p className={cn("text-[11px] font-semibold tracking-wide uppercase", TEXTO_TEAL)}>{categoriaDe(p)}</p>
          <h3 className="leading-snug font-bold text-[#12264a] dark:text-white">
            {/* Stretched over the whole card (::after) so any click opens the product, like an online store; the CTA sits above it. */}
            <button
              type="button"
              onClick={onVerDetalle}
              aria-label={`Ver detalle de ${titulo}`}
              className="text-left outline-none after:absolute after:inset-0 after:rounded-3xl focus-visible:underline"
            >
              {titulo}
            </button>
          </h3>
          {linea && <p className="text-xs text-muted-foreground">{linea}</p>}
        </div>
        {p.nota && <p className="line-clamp-2 text-sm text-muted-foreground">{p.nota}</p>}
        <div className="mt-auto space-y-0.5">
          <p className={cn("text-[26px] leading-none font-extrabold tracking-tight tabular-nums", sinPrecio && "text-muted-foreground/60")}>{sinPrecio ? "RD$ —" : formatoRD(p.precio)}</p>
          {sinPrecio ? <p className="text-[13px] text-muted-foreground">Escribe el precio para ver las cuotas</p> : <Financiamiento p={p} />}
        </div>
        <AccionCompra p={p} {...accion} />
      </div>
    </li>
  );
}

/**
 * The product page, as a dialog: big photo, price and financing table,
 * specifications and TI's note as the description, with the call to action
 * pinned at the bottom so it never scrolls away on a phone.
 */
function DetalleProducto({ p, onCerrar, ...accion }: PropsTarjeta & { onCerrar: () => void }) {
  const condicion = CONDICIONES[p.condicion];
  const titulo = p.modelo ?? p.nombre;
  const articulo = p.origen === "articulo";
  const opciones = Array.from({ length: Math.max(1, p.cuotasMax) }, (_, i) => i + 1);
  const insignia = (
    <Insignia key="c" tono={condicion.tono}>
      {condicion.label}
    </Insignia>
  );
  // An article has no model or purchase record: its year and where it's picked up matter instead.
  const specs: [string, React.ReactNode][] = articulo
    ? [
        ["Categoría", p.categoria ?? "—"],
        ["Año", p.anioCompra ?? "—"],
        ["Condición", insignia],
        ["Se retira en", p.ubicacion ?? "—"],
        ["Cierre de solicitudes", fechaDia(p.cierraEl)],
      ]
    : [
        ["Categoría", p.categoria ?? "—"],
        ["Modelo", p.modelo ?? "—"],
        ["Año de compra", p.anioCompra ?? "—"],
        ["Condición", insignia],
        ["Cierre de solicitudes", fechaDia(p.cierraEl)],
      ];
  const lineaAnio = articulo ? (p.anioCompra ? `Año ${p.anioCompra}` : null) : p.anioCompra ? `Comprado en ${p.anioCompra}` : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 flex max-h-[94dvh] -translate-y-1/2 flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] md:overflow-hidden">
          <Galeria
            fotos={p.fotos}
            nombre={titulo}
            icono={p.icono}
            ajuste={ajusteFotos(p)}
            className={cn("h-72 sm:h-96 md:h-full md:min-h-[30rem]", ajusteFotos(p) === "contain" && "[&_[role=group]_img]:p-10")}
          >
            <span className="absolute top-4 left-4 [&>span]:shadow-sm">
              <Insignia tono={condicion.tono}>{condicion.label}</Insignia>
            </span>
            <ChipCierre cierraEl={p.cierraEl} className="absolute bottom-4 left-4" />
          </Galeria>
          <div className="flex min-h-0 flex-col md:overflow-y-auto">
            <div className="space-y-5 p-5 sm:p-6">
              <DialogHeader className="gap-1 pr-6">
                <p className={cn("text-xs font-semibold tracking-wide uppercase", TEXTO_TEAL)}>{categoriaDe(p)}</p>
                <DialogTitle className="text-xl leading-tight font-bold text-[#12264a] sm:text-2xl dark:text-white">{titulo}</DialogTitle>
                <DialogDescription className="text-xs">
                  {[lineaAnio, articulo && p.ubicacion ? `Se retira en ${p.ubicacion}` : null, plural(p.interesados, "interesado", "interesados")].filter(Boolean).join(" · ")}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-1">
                <p className="text-3xl font-extrabold tracking-tight tabular-nums">{formatoRD(p.precio)}</p>
                <Financiamiento p={p} />
              </div>

              <section aria-labelledby="titulo-financiamiento" className="space-y-2">
                <h3 id="titulo-financiamiento" className="text-sm font-semibold">
                  Paga por descuento de nómina
                </h3>
                <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {opciones.map((n) => (
                    <li key={n} className="rounded-xl border bg-muted/30 px-2.5 py-2">
                      <span className="block text-[11px] text-muted-foreground">{n === 1 ? "1 pago" : `${n} cuotas de`}</span>
                      <span className="block text-sm font-semibold tabular-nums">{formatoRD(montosCuotas(p.precio, n)[0])}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {p.nota && (
                <section aria-labelledby="titulo-descripcion" className="space-y-1.5">
                  <h3 id="titulo-descripcion" className="text-sm font-semibold">
                    Descripción
                  </h3>
                  <p className="text-sm whitespace-pre-line text-muted-foreground">{p.nota}</p>
                </section>
              )}

              <section aria-labelledby="titulo-especificaciones" className="space-y-1.5">
                <h3 id="titulo-especificaciones" className="text-sm font-semibold">
                  Especificaciones
                </h3>
                <dl className="divide-y rounded-xl border text-sm">
                  {specs.map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-3 px-3 py-2">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="min-w-0 text-right font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
                {/* Identifiers in small print: handy when talking to TI, not a selling point. */}
                <p className="text-[11px] text-muted-foreground">
                  {p.etiqueta && (
                    <>
                      <span className="font-mono">{p.etiqueta}</span> ·{" "}
                    </>
                  )}
                  {p.numero}
                </p>
              </section>

              <p className="flex items-start gap-2 rounded-xl bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
                <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden />
                {condicionesSolicitud(p.origen)}
              </p>
            </div>
          </div>
        </div>
        {/* Pinned call to action: the price stays next to the button while the details scroll. */}
        <div className="flex items-center gap-3 border-t bg-card px-5 py-3 sm:px-6">
          <div className="hidden min-w-0 sm:block">
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="font-bold tabular-nums">{formatoRD(p.precio)}</p>
          </div>
          <div className="min-w-0 flex-1 sm:ml-auto sm:max-w-sm">
            <AccionCompra p={p} {...accion} grande />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** "Mis compras": requests still waiting for the close, then the purchases with their sale state. */
export function MisCompras({ solicitudes, compras }: { solicitudes: MiSolicitudAbierta[]; compras: MiCompra[] }) {
  return (
    <div className="space-y-8">
      <section className="space-y-3" aria-labelledby="titulo-solicitudes-abiertas">
        <TituloSeccion id="titulo-solicitudes-abiertas" icono={Hourglass} n={solicitudes.length}>
          Solicitudes abiertas
        </TituloSeccion>
        {solicitudes.length === 0 ? (
          <Vacio icono={Hourglass} pista="Pide un equipo desde el Catálogo con «Me interesa».">
            No tienes solicitudes abiertas.
          </Vacio>
        ) : (
          <ul className="grid gap-3 xl:grid-cols-2">
            {solicitudes.map((s) => (
              <FilaSolicitud key={s.solicitudId} s={s} />
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3" aria-labelledby="titulo-mis-compras">
        <TituloSeccion id="titulo-mis-compras" icono={Receipt} n={compras.length}>
          Mis compras
        </TituloSeccion>
        {compras.length === 0 ? (
          <Vacio icono={ShoppingBag} pista="Cuando te adjudiquen un equipo verás aquí cada paso, hasta el descuento por nómina.">
            Aún no has comprado equipos.
          </Vacio>
        ) : (
          <ul className="grid gap-3 xl:grid-cols-2">
            {compras.map((c) => (
              <TarjetaCompra key={c.ventaId} c={c} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function TituloSeccion({ id, icono: Icono, n, children }: { id: string; icono: typeof Receipt; n: number; children: React.ReactNode }) {
  return (
    <h2 id={id} className="flex items-center gap-2 text-base font-semibold">
      <span className="flex size-7 items-center justify-center rounded-lg bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]" aria-hidden>
        <Icono className="size-4" />
      </span>
      {children}
      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{n}</span>
    </h2>
  );
}

// What the buyer should read about their order right now, in their words
// (the badge keeps the official state name).
const MENSAJE_COMPRA: Record<MiCompra["estado"], string> = {
  por_aprobar: "¡Te lo adjudicaron! Falta la aprobación de la venta.",
  // Approved means TI is preparing it (erasure, accounts…); the buyer only needs to know they'll hear back.
  aprobada: "Te avisaremos cuando esté listo para retirar",
  entregada: "Entregado · Recursos Humanos aplicará el descuento.",
  en_descuento: "Pagando por descuento de nómina.",
  rechazada: "Esta venta no fue aprobada.",
};

/** One purchase as an order being tracked: summary, stepper and its acuse. */
function TarjetaCompra({ c }: { c: MiCompra }) {
  const estado = ESTADOS_VENTA[c.estado];
  return (
    <li className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
        <span>
          Pedido <span className="font-mono font-medium text-foreground">{c.numero}</span> · {fechaFlexible(c.fecha)}
        </span>
        <Insignia tono={estado.tono}>{estado.label}</Insignia>
      </div>
      <div className="space-y-4 p-4">
        <div className="flex items-start gap-3">
          {c.fotos[0] ? (
            <FotoVenta url={c.fotos[0]} icono="otro" nombre={c.modelo ?? c.nombre} ajuste={c.origen === "articulo" ? "cover" : "contain"} className="size-12 shrink-0 rounded-xl border" />
          ) : (
            <span
              className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#04B1AF]/20 to-[#04B1AF]/5 text-[#036E6C] dark:text-[#5fd6c6]"
              aria-hidden
            >
              <ShoppingBag className="size-5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="leading-tight font-semibold">{c.modelo ?? c.nombre}</p>
            <p className="text-xs text-muted-foreground">
              {formatoRD(c.precio)} · {plural(c.cuotas, "cuota", "cuotas")} de {formatoRD(montosCuotas(c.precio, c.cuotas)[0])} por nómina
            </p>
            <p className={cn("mt-1 text-xs font-medium", c.estado === "rechazada" ? "text-red-700 dark:text-red-400" : TEXTO_TEAL)}>{MENSAJE_COMPRA[c.estado]}</p>
          </div>
        </div>
        <PasosVenta estado={c.estado} />
        <div className="flex justify-end border-t pt-3">
          <a
            href={`/venta-activos/acuse/${c.ventaId}`}
            aria-label={`Ver acuse de ${c.numero}`}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors hover:border-[#04B1AF]/60 hover:bg-[#04B1AF]/8",
              TEXTO_TEAL,
              FOCO,
            )}
          >
            <FileText className="size-3.5" aria-hidden />
            Ver acuse
          </a>
        </div>
      </div>
    </li>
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
    <li className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 shadow-sm">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300" aria-hidden>
        <Hourglass className="size-5" />
      </span>
      <div className="min-w-0 flex-1 basis-48 text-sm">
        <p className="font-semibold">
          {s.modelo ?? s.nombre}
          {s.modelo && <span className="font-normal text-muted-foreground"> · {s.nombre}</span>}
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
      <div className="flex items-center gap-2">
        <Insignia tono={ESTADOS_SOLICITUD.activa.tono}>{ESTADOS_SOLICITUD.activa.label}</Insignia>
        <Button type="button" variant="outline" size="sm" disabled={pendiente} onClick={retirar}>
          {pendiente ? "Retirando…" : "Retirar"}
        </Button>
      </div>
    </li>
  );
}
