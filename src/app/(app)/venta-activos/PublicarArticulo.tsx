"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CalendarDays, Check, CheckCircle2, Eye, PartyPopper, Plus, Sparkles, Store, ThumbsUp, Upload, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import {
  CATEGORIA_MAX,
  CONDICIONES,
  CUOTAS_MAX_LIMITE,
  DESCRIPCION_MAX,
  MAX_FOTOS,
  PRECIO_MAX,
  TITULO_MAX,
  UBICACION_MAX,
  cuotasSugeridas,
  montosCuotas,
  type Condicion,
} from "@/lib/venta/reglas";
import type { PublicacionCatalogo } from "@/lib/venta/tipos";
import { publicarArticulo, subirFotoPublicacion } from "./articulosActions";
import { TarjetaCatalogo } from "./Catalogo";
import { FotosEditor, liberarUrl, mover, prepararFotos, urlLocal, type FotoEditable, type ProgresoFotos } from "./FotosEditor";
import { BOTON_PRIMARIO, FOCO, TEXTO_TEAL, diasParaCierre, hoyRD, plural, sumarDias } from "./piezas";

// Venta de activos, Fase C (user, 2026-12-01): "Artículo nuevo". Anyone with
// "Agregar" (and TI) publishes a company article that isn't IT inventory —
// furniture, a vehicle, anything — with real photos. The publication is
// created first and its photos go up one per request afterwards, so a slow
// connection or a failed photo never loses the publication.
//
// Redesign (user, 2026-12-01: "quiero que se vea mucho mejor"): four numbered
// steps on the left (photos first, since they sell), and on the right the
// real catalog card as it will look plus a readiness checklist, so whoever
// publishes sees what employees will see before pressing the button.

/** The form's inputs: taller than the app's default, like a store's seller form. */
export const ENTRADA =
  "h-11 w-full rounded-xl border border-input bg-background px-3.5 text-[15px] shadow-xs outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 focus-visible:border-[#04B1AF] focus-visible:ring-3 focus-visible:ring-[#04B1AF]/20 aria-invalid:border-red-500 aria-invalid:ring-3 aria-invalid:ring-red-500/15 disabled:opacity-60";

/** Why each condition, in one line, so publishers grade alike and buyers know what to expect. */
const CONDICION_DETALLE: Record<Condicion, { texto: string; icono: LucideIcon; color: string }> = {
  muy_bueno: { texto: "Como nuevo, sin marcas de uso visibles.", icono: Sparkles, color: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" },
  bueno: { texto: "Uso normal y funciona bien; marcas leves.", icono: ThumbsUp, color: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300" },
  con_detalles: { texto: "Funciona, pero tiene desperfectos que describes.", icono: Wrench, color: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300" },
};

/** Common first categories, offered next to the ones already in use so the catalog's filters stay tidy. */
const CATEGORIAS_BASE = ["Mobiliario", "Vehículos", "Electrodomésticos", "Equipos de oficina"];

const DIAS_RAPIDOS = [7, 10, 15];

const FECHA_LARGA = new Intl.DateTimeFormat("es-DO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

type CampoArticulo = "titulo" | "categoria" | "precio" | "anio" | "cierre";

const ID: Record<CampoArticulo, string> = {
  titulo: "articulo-titulo",
  categoria: "articulo-categoria",
  precio: "articulo-precio",
  anio: "articulo-anio",
  cierre: "articulo-cierre",
};

/** "4500.5" → "4,500.5": thousands separators while typing, decimals kept as typed. */
export function conMiles(v: string): string {
  const [entero, decimales] = v.split(".");
  const conComas = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decimales === undefined ? conComas : `${conComas}.${decimales}`;
}

/** What was typed in the price, as a plain number string: digits and one point with up to 2 decimals. */
export function limpiarPrecio(v: string): string {
  const [entero = "", ...resto] = v.replace(/[^\d.]/g, "").split(".");
  const sinCeros = entero.replace(/^0+(?=\d)/, "");
  return resto.length ? `${sinCeros}.${resto.join("").slice(0, 2)}` : sinCeros;
}

let secuencia = 0;
const nuevaClave = () => `local-${Date.now()}-${secuencia++}`;

export function PublicarArticulo({
  ajustes,
  categorias,
  empresas,
  onVerCatalogo,
}: {
  ajustes: { diasCierre: number };
  categorias: string[];
  empresas: { id: string; nombre: string }[];
  /** Opens the catalog view after publishing (the workspace switches tab). */
  onVerCatalogo?: () => void;
}) {
  const router = useRouter();
  const [titulo, setTitulo] = useState("");
  const [categoria, setCategoria] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [condicion, setCondicion] = useState<Condicion>("bueno");
  const [anio, setAnio] = useState("");
  const [empresa, setEmpresa] = useState(empresas.length === 1 ? empresas[0].id : "");
  const [ubicacion, setUbicacion] = useState("");
  const [precio, setPrecio] = useState("");
  const [cuotas, setCuotas] = useState(1);
  // Until the installments are picked by hand they follow the price (cheap items get fewer).
  const [cuotasTocadas, setCuotasTocadas] = useState(false);
  const [cierre, setCierre] = useState(() => sumarDias(hoyRD(), ajustes.diasCierre));
  const [fotos, setFotos] = useState<FotoEditable[]>([]);
  const [avisosFotos, setAvisosFotos] = useState<string[]>([]);
  const [progresoFotos, setProgresoFotos] = useState<ProgresoFotos | null>(null);
  // Field errors show once someone tried to publish, not while they're still typing the first time.
  const [intentado, setIntentado] = useState(false);
  const [errorServidor, setErrorServidor] = useState<string | null>(null);
  const [progreso, setProgreso] = useState<string | null>(null);
  // After publishing, the card as it went out; its photos' blob: URLs stay alive until "Publicar otro".
  const [publicado, setPublicado] = useState<{ numero: string; titulo: string; cierre: string; fallos: string[]; tarjeta: PublicacionCatalogo; fotos: FotoEditable[] } | null>(
    null,
  );
  const [pendiente, setPendiente] = useState(false);

  // Local previews are blob: URLs; free them when the form goes away.
  const fotosRef = useRef(fotos);
  useEffect(() => {
    fotosRef.current = [...fotos, ...(publicado?.fotos ?? [])];
  }, [fotos, publicado]);
  useEffect(() => () => fotosRef.current.forEach((f) => liberarUrl(f.url)), []);

  const hoy = hoyRD();
  const preparando = progresoFotos !== null;
  const ocupado = pendiente || preparando;
  const precioN = Number(precio);
  const precioVista = precio.trim() && Number.isFinite(precioN) && precioN > 0 ? precioN : null;
  const anioN = anio.trim() ? Number(anio) : null;
  const anioMax = Number(hoy.slice(0, 4)) + 1;
  const anioValido = anioN != null && Number.isInteger(anioN) && anioN >= 1900 && anioN <= anioMax ? anioN : null;
  const sugeridas = precioVista != null ? cuotasSugeridas(precioVista) : null;

  // The same rules as the server, in the order the old form checked them.
  const errores: Partial<Record<CampoArticulo, string>> = {};
  if (!titulo.trim()) errores.titulo = "Escribe el nombre del artículo";
  if (!categoria.trim()) errores.categoria = "Indica la categoría";
  if (precioVista == null) errores.precio = "Indica un precio";
  else if (precioVista > PRECIO_MAX) errores.precio = "Revisa el precio: es demasiado alto";
  if (anioN != null && anioValido == null) errores.anio = `Revisa el año (de 1900 a ${anioMax})`;
  if (!cierre) errores.cierre = "Indica la fecha de cierre de solicitudes";
  else if (cierre < hoy) errores.cierre = "La fecha de cierre debe ser hoy o una fecha futura";
  const visibles = intentado ? errores : {};
  const pendientesCampos = (Object.keys(ID) as CampoArticulo[]).filter((c) => errores[c]);
  const primerError = pendientesCampos[0];
  const mensaje =
    (intentado && primerError && `${errores[primerError]}${pendientesCampos.length > 1 ? ` · y ${pendientesCampos.length - 1} más por revisar` : ""}`) || errorServidor;

  const lista = [
    { clave: "titulo", label: "Título", ok: !!titulo.trim() },
    { clave: "categoria", label: "Categoría", ok: !!categoria.trim() },
    { clave: "foto", label: "Al menos 1 foto", ok: fotos.length > 0, recomendado: true },
    { clave: "precio", label: "Precio", ok: !errores.precio },
    { clave: "cierre", label: "Fecha de cierre", ok: !errores.cierre },
  ];
  const listos = lista.filter((x) => x.ok).length;

  // What employees will see, built from the form as it is right now.
  const vista: PublicacionCatalogo = {
    id: "vista-previa",
    numero: "",
    origen: "articulo",
    activoId: null,
    etiqueta: null,
    // Not the field's label ("Nombre del artículo"): the card names itself with it.
    nombre: titulo.trim() || "Título del artículo",
    modelo: null,
    categoria: categoria.trim() || "Categoría",
    icono: "otro",
    anioCompra: anioValido,
    fotoUrl: fotos[0]?.url || null,
    fotos: fotos.map((f) => f.url).filter(Boolean),
    fotosDelModelo: false,
    ubicacion: ubicacion.trim() || null,
    condicion,
    nota: descripcion.trim() || null,
    precio: precioVista ?? 0,
    cuotasMax: cuotas,
    cierraEl: cierre && cierre >= hoy ? cierre : hoy,
    interesados: 0,
    miSolicitud: null,
  };

  function cambiarPrecio(v: string) {
    const limpio = limpiarPrecio(v);
    setPrecio(limpio);
    const n = Number(limpio);
    if (!cuotasTocadas && n > 0) setCuotas(cuotasSugeridas(n));
  }

  async function agregar(archivos: File[]) {
    setProgresoFotos({ hecho: 0, total: archivos.length });
    try {
      const { listas, errores: fuera } = await prepararFotos(archivos, MAX_FOTOS - fotos.length, setProgresoFotos);
      setAvisosFotos(fuera);
      setFotos((prev) => [...prev, ...listas.map((archivo) => ({ key: nuevaClave(), url: urlLocal(archivo), nombre: archivo.name, archivo }))]);
    } finally {
      setProgresoFotos(null);
    }
  }

  function quitar(f: FotoEditable) {
    liberarUrl(f.url);
    setFotos((prev) => prev.filter((x) => x.key !== f.key));
  }

  function limpiar({ liberarFotos = true } = {}) {
    if (liberarFotos) fotos.forEach((f) => liberarUrl(f.url));
    setTitulo("");
    setCategoria("");
    setDescripcion("");
    setCondicion("bueno");
    setAnio("");
    setUbicacion("");
    setPrecio("");
    setCuotas(1);
    setCuotasTocadas(false);
    setCierre(sumarDias(hoyRD(), ajustes.diasCierre));
    setFotos([]);
    setAvisosFotos([]);
    setIntentado(false);
  }

  async function publicar() {
    setIntentado(true);
    setErrorServidor(null);
    if (primerError) {
      // Take them to the first thing to fix instead of leaving them to hunt for it.
      document.getElementById(ID[primerError])?.focus();
      return;
    }
    if (precioVista == null) return;
    setPendiente(true);
    try {
      setProgreso("Publicando…");
      const r = await publicarArticulo({
        titulo: titulo.trim(),
        categoria: categoria.trim(),
        descripcion: descripcion.trim() || null,
        condicion,
        anio: anioN,
        companyId: empresa || null,
        ubicacion: ubicacion.trim() || null,
        precio: precioVista,
        cuotasMax: cuotas,
        cierraEl: cierre,
      });
      if (r.error || !r.id) return setErrorServidor(r.error ?? "No se pudo publicar el artículo.");

      // One photo per request, in the order shown (the first is the cover).
      const fallos: string[] = [];
      for (const [i, f] of fotos.entries()) {
        if (!f.archivo) continue;
        setProgreso(`Subiendo fotos ${i + 1} de ${fotos.length}…`);
        try {
          const subida = await subirFotoPublicacion(r.id, f.archivo);
          if (subida.error) fallos.push(`${f.nombre}: ${subida.error}`);
        } catch {
          fallos.push(`${f.nombre}: no se pudo subir`);
        }
      }
      router.refresh();
      const nombre = titulo.trim();
      setPublicado({ numero: r.numero ?? "La publicación", titulo: nombre, cierre, fallos, tarjeta: { ...vista, numero: r.numero ?? "" }, fotos });
      limpiar({ liberarFotos: false });
      if (fallos.length) {
        // The publication stays: say which photos are missing so they can be added from Solicitudes › Editar.
        mostrarGuardado(`${r.numero ?? "Artículo"} publicado · faltan ${fallos.length} foto(s)`);
      } else {
        mostrarGuardado(`${nombre} publicado en el catálogo`);
      }
    } finally {
      setPendiente(false);
      setProgreso(null);
    }
  }

  if (publicado) {
    return (
      <Publicado
        {...publicado}
        onOtro={() => {
          publicado.fotos.forEach((f) => liberarUrl(f.url));
          setPublicado(null);
        }}
        onVerCatalogo={onVerCatalogo}
      />
    );
  }

  const sugerencias = [...new Set([...categorias, ...CATEGORIAS_BASE])].slice(0, 8);
  const diasCierre = cierre ? diasParaCierre(cierre, hoy) : null;

  return (
    <div className="grid gap-5 max-md:pb-36 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-4">
        <Paso n={1} id="paso-fotos" titulo="Fotos" descripcion="Las fotos reales venden más: muéstralo de frente, de lado y sus detalles." listo={fotos.length > 0}
          extra={<span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground tabular-nums">{fotos.length}/{MAX_FOTOS}</span>}
        >
          <FotosEditor
            id="fotos-articulo-nuevo"
            fotos={fotos}
            ocupado={ocupado}
            progreso={progresoFotos}
            onAgregar={agregar}
            onQuitar={quitar}
            onMover={(desde, hasta) => setFotos((prev) => mover(prev, desde, hasta))}
          />
          {avisosFotos.length > 0 && (
            <ul className="space-y-0.5 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {avisosFotos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </Paso>

        <Paso n={2} id="paso-informacion" titulo="Información" descripcion="Lo que el colaborador necesita para decidirse." listo={!!titulo.trim() && !!categoria.trim()}>
          <Campo id={ID.titulo} etiqueta="Nombre del artículo" error={visibles.titulo} contador={<Contador n={titulo.length} max={TITULO_MAX} />}>
            <input
              id={ID.titulo}
              className={ENTRADA}
              value={titulo}
              maxLength={TITULO_MAX}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ej.: Escritorio ejecutivo en L"
              aria-invalid={!!visibles.titulo}
              aria-describedby={visibles.titulo ? `${ID.titulo}-error` : undefined}
            />
          </Campo>

          <Campo id={ID.categoria} etiqueta="Categoría" error={visibles.categoria}>
            <input
              id={ID.categoria}
              className={ENTRADA}
              list="categorias-articulo"
              value={categoria}
              maxLength={CATEGORIA_MAX}
              onChange={(e) => setCategoria(e.target.value)}
              placeholder="Escribe o elige una"
              aria-invalid={!!visibles.categoria}
              aria-describedby={visibles.categoria ? `${ID.categoria}-error` : undefined}
            />
            {/* Suggests the categories already in use so the catalog's filters stay tidy. */}
            <datalist id="categorias-articulo">
              {sugerencias.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <div role="group" aria-label="Categorías sugeridas" className="flex flex-wrap gap-1.5 pt-0.5">
              {sugerencias.map((c) => {
                const activa = categoria.trim().toLowerCase() === c.toLowerCase();
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={activa}
                    onClick={() => setCategoria(c)}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors",
                      FOCO,
                      activa
                        ? "border-[#036E6C] bg-[#036E6C] font-medium text-white dark:border-[#04B1AF] dark:bg-[#04B1AF]/25 dark:text-[#bff3ee]"
                        : "bg-card text-muted-foreground hover:border-[#04B1AF]/60 hover:text-foreground",
                    )}
                  >
                    {activa ? <Check className="size-3" aria-hidden /> : <Plus className="size-3" aria-hidden />}
                    {c}
                  </button>
                );
              })}
            </div>
          </Campo>

          <Campo id="articulo-descripcion" etiqueta="Descripción" opcional contador={<Contador n={descripcion.length} max={DESCRIPCION_MAX} />}>
            <textarea
              id="articulo-descripcion"
              rows={4}
              className={cn(ENTRADA, "h-auto min-h-28 resize-y py-2.5 leading-relaxed")}
              value={descripcion}
              maxLength={DESCRIPCION_MAX}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Medidas, material, qué incluye, detalles o desperfectos…"
            />
          </Campo>

          <fieldset className="space-y-1.5">
            <legend className="mb-1.5 text-[13px] font-medium">Condición</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {(Object.keys(CONDICIONES) as Condicion[]).map((c) => {
                const d = CONDICION_DETALLE[c];
                const activa = condicion === c;
                return (
                  <label
                    key={c}
                    className={cn(
                      "relative flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#04B1AF]/60",
                      activa ? "border-[#04B1AF] bg-[#04B1AF]/[0.07]" : "border-border bg-card hover:border-[#04B1AF]/45",
                    )}
                  >
                    <input type="radio" name="condicion-articulo" value={c} checked={activa} onChange={() => setCondicion(c)} className="sr-only" />
                    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", d.color)} aria-hidden>
                      <d.icono className="size-4.5" />
                    </span>
                    <span className="min-w-0 pr-4">
                      <span className="block text-sm font-semibold">{CONDICIONES[c].label}</span>
                      <span className="block text-xs leading-snug text-muted-foreground">{d.texto}</span>
                    </span>
                    {activa && <CheckCircle2 className="absolute top-2.5 right-2.5 size-4 text-[#04B1AF]" aria-hidden />}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <Campo id={ID.anio} etiqueta="Año" opcional error={visibles.anio}>
              <input
                id={ID.anio}
                type="number"
                inputMode="numeric"
                min={1900}
                max={anioMax}
                className={ENTRADA}
                value={anio}
                onChange={(e) => setAnio(e.target.value)}
                placeholder="Ej.: 2019"
                aria-invalid={!!visibles.anio}
                aria-describedby={visibles.anio ? `${ID.anio}-error` : undefined}
              />
            </Campo>
            <Campo id="articulo-empresa" etiqueta="Empresa que vende" opcional>
              <select id="articulo-empresa" className={ENTRADA} value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
                <option value="">Sin especificar</option>
                {empresas.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nombre}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
        </Paso>

        <Paso n={3} id="paso-precio" titulo="Precio y pago" descripcion="Se paga por descuento de nómina, en las cuotas que el colaborador elija." listo={precioVista != null && !errores.precio}>
          <Campo
            id={ID.precio}
            etiqueta="Precio de venta"
            error={visibles.precio}
            ayuda={sugeridas != null ? `Para este precio sugerimos hasta ${plural(sugeridas, "cuota", "cuotas")}.` : "En pesos dominicanos."}
          >
            <div className="relative sm:max-w-xs">
              <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm font-semibold text-muted-foreground" aria-hidden>
                RD$
              </span>
              <input
                id={ID.precio}
                inputMode="decimal"
                autoComplete="off"
                className={cn(ENTRADA, "h-12 pl-12 text-xl font-bold tracking-tight tabular-nums")}
                value={conMiles(precio)}
                onChange={(e) => cambiarPrecio(e.target.value)}
                placeholder="0"
                aria-invalid={!!visibles.precio}
                aria-describedby={visibles.precio ? `${ID.precio}-error` : `${ID.precio}-ayuda`}
              />
            </div>
          </Campo>

          <fieldset className="space-y-2">
            <legend className="mb-1.5 flex w-full items-center justify-between gap-2 text-[13px] font-medium">
              Cuotas máximas
              {sugeridas != null && cuotas !== sugeridas && (
                <button
                  type="button"
                  onClick={() => {
                    setCuotas(sugeridas);
                    setCuotasTocadas(false);
                  }}
                  className={cn("rounded text-xs font-semibold underline-offset-2 hover:underline", TEXTO_TEAL, FOCO)}
                >
                  Usar sugerencia ({sugeridas})
                </button>
              )}
            </legend>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
              {Array.from({ length: CUOTAS_MAX_LIMITE }, (_, i) => i + 1).map((n) => {
                const activa = cuotas === n;
                return (
                  <label
                    key={n}
                    className={cn(
                      "relative flex h-11 cursor-pointer flex-col items-center justify-center rounded-xl border text-sm font-semibold tabular-nums transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#04B1AF]/60",
                      activa ? "border-[#036E6C] bg-[#036E6C] text-white shadow-sm shadow-[#036E6C]/25" : "bg-card hover:border-[#04B1AF]/60",
                      !activa && n <= cuotas && "border-[#04B1AF]/40 bg-[#04B1AF]/[0.07]",
                    )}
                  >
                    <input
                      type="radio"
                      name="cuotas-articulo"
                      value={n}
                      checked={activa}
                      onChange={() => {
                        setCuotas(n);
                        setCuotasTocadas(true);
                      }}
                      className="sr-only"
                    />
                    <span aria-hidden>{n}</span>
                    {sugeridas === n && <span className={cn("absolute -top-1.5 size-2.5 rounded-full ring-2 ring-card", activa ? "bg-amber-300" : "bg-[#04B1AF]")} aria-hidden />}
                    <span className="sr-only">{plural(n, "cuota", "cuotas")}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-[#04B1AF]/[0.08] px-3.5 py-3 dark:bg-[#04B1AF]/12">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#036E6C] text-white" aria-hidden>
                <Wallet className="size-4.5" />
              </span>
              <p className="min-w-0 text-sm" aria-live="polite">
                {precioVista == null ? (
                  <span className="text-muted-foreground">Escribe el precio para ver cuánto pagaría por cuota.</span>
                ) : cuotas > 1 ? (
                  <>
                    <span className={cn("font-bold", TEXTO_TEAL)}>
                      {plural(cuotas, "cuota", "cuotas")} de <span className="tabular-nums">{formatoRD(montosCuotas(precioVista, cuotas)[0])}</span>
                    </span>
                    <span className="block text-xs text-muted-foreground">El colaborador elige de 1 a {cuotas} al pedirlo · total {formatoRD(precioVista)}</span>
                  </>
                ) : (
                  <>
                    <span className={cn("font-bold", TEXTO_TEAL)}>Un solo descuento de {formatoRD(precioVista)}</span>
                    <span className="block text-xs text-muted-foreground">Sube las cuotas para hacerlo más fácil de pagar.</span>
                  </>
                )}
              </p>
            </div>
          </fieldset>
        </Paso>

        <Paso n={4} id="paso-cierre" titulo="Retiro y cierre" descripcion="Dónde se entrega y hasta cuándo se puede pedir." listo={!errores.cierre}>
          <Campo id="articulo-ubicacion" etiqueta="Ubicación o lugar de retiro" opcional contador={<Contador n={ubicacion.length} max={UBICACION_MAX} />}>
            <input
              id="articulo-ubicacion"
              className={ENTRADA}
              value={ubicacion}
              maxLength={UBICACION_MAX}
              onChange={(e) => setUbicacion(e.target.value)}
              placeholder="Ej.: Almacén de la sede central"
            />
          </Campo>
          <Campo
            id={ID.cierre}
            etiqueta="Cierre de solicitudes"
            error={visibles.cierre}
            ayuda={
              cierre && cierre >= hoy
                ? `Cierra el ${FECHA_LARGA.format(new Date(`${cierre}T00:00:00Z`))} · ${diasCierre === 0 ? "último día hoy" : plural(diasCierre ?? 0, "día", "días")} para pedirlo. Si hay varios interesados, se sortea.`
                : undefined
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                id={ID.cierre}
                type="date"
                className={cn(ENTRADA, "w-auto min-w-44")}
                value={cierre}
                min={hoy}
                onChange={(e) => setCierre(e.target.value)}
                aria-invalid={!!visibles.cierre}
                aria-describedby={visibles.cierre ? `${ID.cierre}-error` : `${ID.cierre}-ayuda`}
              />
              <div role="group" aria-label="Cerrar en" className="flex gap-1.5">
                {DIAS_RAPIDOS.map((d) => {
                  const fecha = sumarDias(hoy, d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={cierre === fecha}
                      onClick={() => setCierre(fecha)}
                      className={cn(
                        "inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition-colors",
                        FOCO,
                        cierre === fecha ? "border-[#036E6C] bg-[#036E6C] text-white" : "bg-card hover:border-[#04B1AF]/60",
                      )}
                    >
                      {d} días
                    </button>
                  );
                })}
              </div>
            </div>
          </Campo>
        </Paso>
      </div>

      <aside aria-label="Vista previa y publicación" className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:pb-1">
        <section aria-label="Vista previa del artículo" className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Eye className="size-3.5" aria-hidden />
            Así lo verán los colaboradores
          </p>
          {/* The real catalog card, inert: it looks exactly like the store but can't be clicked here. */}
          <ul inert className="list-none">
            <TarjetaCatalogo p={vista} esColaborador modo="colaborador" vistaPrevia onSolicitar={() => {}} onVerSolicitudes={() => {}} onVerDetalle={() => {}} />
          </ul>
        </section>

        <section aria-labelledby="titulo-lista-publicar" className="rounded-2xl border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 id="titulo-lista-publicar" className="text-sm font-semibold">
              Lista para publicar
            </h3>
            <span className={cn("text-xs font-semibold tabular-nums", listos === lista.length ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
              {listos} de {lista.length}
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-300" style={{ width: `${(listos / lista.length) * 100}%` }} />
          </div>
          <ul aria-label="Lista para publicar" className="mt-3 space-y-2">
            {lista.map((x) => (
              <li key={x.clave} className="flex items-center gap-2.5 text-sm">
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full",
                    x.ok ? "bg-emerald-500 text-white" : x.recomendado ? "border-2 border-dashed border-amber-400" : "border-2 border-muted-foreground/30",
                  )}
                  aria-hidden
                >
                  {x.ok && <Check className="size-3" strokeWidth={3.5} />}
                </span>
                <span className={cn(x.ok ? "text-foreground" : "text-muted-foreground")}>
                  <span className="sr-only">{x.ok ? "Listo: " : "Falta: "}</span>
                  {x.label}
                </span>
                {x.recomendado && !x.ok && <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">Recomendado</span>}
              </li>
            ))}
          </ul>
        </section>

        {/* On a phone this bar sticks to the bottom of the screen so the button is always at hand. */}
        <div className="space-y-2 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:bg-background/95 max-md:px-4 max-md:pt-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.25)] max-md:backdrop-blur">
          {mensaje && (
            <p role="alert" className="flex items-start gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300">
              <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
              {mensaje}
            </p>
          )}
          <div className="flex items-center gap-3">
            <div className="min-w-0 md:hidden">
              <p className="text-[11px] text-muted-foreground">
                {listos} de {lista.length} listos
              </p>
              <p className="truncate font-bold tabular-nums">{precioVista != null ? formatoRD(precioVista) : "RD$ —"}</p>
            </div>
            <Button
              type="button"
              className={cn("h-12 flex-1 gap-2 rounded-xl text-[15px] font-semibold shadow-md shadow-[#036E6C]/25 md:w-full", BOTON_PRIMARIO)}
              disabled={ocupado}
              onClick={publicar}
            >
              <Upload className="size-4" aria-hidden />
              {pendiente ? (progreso ?? "Publicando…") : "Publicar artículo"}
            </Button>
          </div>
          {pendiente && progreso && (
            <p role="status" className="text-center text-xs text-muted-foreground">
              {progreso}
            </p>
          )}
          <p className="text-center text-xs text-muted-foreground max-md:hidden">Se verá en el catálogo hasta la fecha de cierre. Un superusuario aprueba cada venta.</p>
        </div>
      </aside>
    </div>
  );
}

/** One numbered step of the form; the number turns into a check once its required parts are done. */
function Paso({
  n,
  id,
  titulo,
  descripcion,
  listo,
  extra,
  children,
}: {
  n: number;
  id: string;
  titulo: string;
  descripcion: string;
  listo: boolean;
  extra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-titulo`} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <header className="flex items-start gap-3 border-b bg-gradient-to-r from-[#04B1AF]/[0.06] to-transparent px-4 py-3.5 sm:px-5">
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors",
            listo ? "bg-emerald-500 text-white" : "bg-[#12264a] text-white dark:bg-white/15",
          )}
          aria-hidden
        >
          {listo ? <Check className="size-4" strokeWidth={3} /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-titulo`} className="text-[15px] leading-tight font-semibold text-[#12264a] dark:text-white">
            {titulo}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{descripcion}</p>
        </div>
        {extra}
      </header>
      <div className="space-y-5 p-4 sm:p-5">{children}</div>
    </section>
  );
}

/** A labelled field with its counter, hint or inline error (linked by id for screen readers). */
function Campo({
  id,
  etiqueta,
  opcional = false,
  contador,
  error,
  ayuda,
  children,
}: {
  id: string;
  etiqueta: string;
  opcional?: boolean;
  contador?: React.ReactNode;
  error?: string;
  ayuda?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium">
          {etiqueta}
          {opcional && <span className="font-normal text-muted-foreground"> (opcional)</span>}
        </label>
        {contador}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
          <AlertCircle className="size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : (
        ayuda && (
          <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
            {ayuda}
          </p>
        )
      )}
    </div>
  );
}

function Contador({ n, max }: { n: number; max: number }) {
  return <span className={cn("text-[11px] tabular-nums", n >= max * 0.9 ? "font-semibold text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>{n}/{max}</span>;
}

/** After publishing: what happened, the photos that didn't make it, and where to go next. */
function Publicado({
  numero,
  titulo,
  cierre,
  fallos,
  tarjeta,
  onOtro,
  onVerCatalogo,
}: {
  numero: string;
  titulo: string;
  cierre: string;
  fallos: string[];
  tarjeta: PublicacionCatalogo;
  onOtro: () => void;
  onVerCatalogo?: () => void;
}) {
  return (
    <section
      aria-labelledby="titulo-publicado"
      className="relative mx-auto grid max-w-4xl items-center gap-6 overflow-hidden rounded-3xl border border-[#04B1AF]/25 bg-gradient-to-br from-[#04B1AF]/15 via-card to-card p-5 shadow-sm sm:p-8 md:grid-cols-[18rem_minmax(0,1fr)]"
    >
      <svg aria-hidden viewBox="0 0 200 200" className="pointer-events-none absolute -top-16 -right-14 size-64 text-[#04B1AF] opacity-15" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="100" cy="100" r="40" />
        <circle cx="100" cy="100" r="65" />
        <circle cx="100" cy="100" r="90" />
      </svg>
      {/* The card exactly as it went out: "this is now in the store". */}
      <ul inert className="relative mx-auto w-full max-w-72 list-none">
        <TarjetaCatalogo p={tarjeta} esColaborador modo="colaborador" onSolicitar={() => {}} onVerSolicitudes={() => {}} onVerDetalle={() => {}} />
      </ul>
      <div className="relative text-center md:text-left">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/30 md:mx-0" aria-hidden>
          <PartyPopper className="size-6" />
        </span>
        <h3 id="titulo-publicado" className="mt-4 text-xl font-bold tracking-tight text-[#12264a] sm:text-2xl dark:text-white">
          ¡Publicado en el catálogo!
        </h3>
        <p className="mt-1.5 text-sm text-muted-foreground">
          <span className="font-mono font-medium text-foreground">{numero}</span> · {titulo} ya está a la vista de los colaboradores. Las solicitudes cierran el{" "}
          {FECHA_LARGA.format(new Date(`${cierre}T00:00:00Z`))}.
        </p>
        {fallos.length > 0 && (
          <div role="alert" className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="font-medium">{numero} se publicó, pero algunas fotos no se pudieron subir:</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {fallos.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <p className="mt-1 text-xs">Agrégalas desde Solicitudes › Editar.</p>
          </div>
        )}
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row md:justify-start">
          {onVerCatalogo ? (
            <Button type="button" variant="outline" className="h-11 gap-2 rounded-xl" onClick={onVerCatalogo}>
              <Store className="size-4" aria-hidden />
              Ver en el catálogo
            </Button>
          ) : (
            <a
              href="/venta-activos?tab=vista"
              className={cn("inline-flex h-11 items-center justify-center gap-2 rounded-xl border bg-background px-4 text-sm font-medium hover:bg-muted", FOCO)}
            >
              <Store className="size-4" aria-hidden />
              Ver en el catálogo
            </a>
          )}
          <Button type="button" className={cn("h-11 gap-2 rounded-xl font-semibold", BOTON_PRIMARIO)} onClick={onOtro}>
            <Plus className="size-4" aria-hidden />
            Publicar otro
          </Button>
        </div>
        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <CalendarDays className="size-3.5" aria-hidden />
          Te avisaremos por correo al cierre para adjudicarlo.
        </p>
      </div>
    </section>
  );
}
