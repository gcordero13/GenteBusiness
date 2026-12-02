"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageIcon, ListChecks, Tag, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import {
  CATEGORIA_MAX,
  CONDICIONES,
  CUOTAS_MAX_LIMITE,
  DESCRIPCION_MAX,
  MAX_FOTOS,
  TITULO_MAX,
  UBICACION_MAX,
  cuotasSugeridas,
  type Condicion,
} from "@/lib/venta/reglas";
import { publicarArticulo, subirFotoPublicacion } from "./articulosActions";
import { FotosEditor, liberarUrl, mover, prepararFotos, urlLocal, type FotoEditable } from "./FotosEditor";
import { BOTON_PRIMARIO, CAMPO, VistaPreviaTarjeta, hoyRD, lineaProducto, sumarDias } from "./piezas";

// Venta de activos, Fase C (user, 2026-12-01): "Artículo nuevo". Anyone with
// "Agregar" (and TI) publishes a company article that isn't IT inventory —
// furniture, a vehicle, anything — with real photos. The publication is
// created first and its photos go up one per request afterwards, so a slow
// connection or a failed photo never loses the publication.

const ETIQUETA = "block text-xs font-medium text-muted-foreground";

function Seccion({ titulo, icono: Icono, children }: { titulo: string; icono: typeof Tag; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span className="flex size-7 items-center justify-center rounded-lg bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]" aria-hidden>
          <Icono className="size-4" />
        </span>
        {titulo}
      </h3>
      {children}
    </section>
  );
}

let secuencia = 0;
const nuevaClave = () => `local-${Date.now()}-${secuencia++}`;

export function PublicarArticulo({
  ajustes,
  categorias,
  empresas,
}: {
  ajustes: { diasCierre: number };
  categorias: string[];
  empresas: { id: string; nombre: string }[];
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
  const [error, setError] = useState<string | null>(null);
  const [progreso, setProgreso] = useState<string | null>(null);
  const [fallidas, setFallidas] = useState<{ numero: string; fotos: string[] } | null>(null);
  const [preparando, setPreparando] = useState(false);
  const [pendiente, setPendiente] = useState(false);

  // Local previews are blob: URLs; free them when the form goes away.
  const fotosRef = useRef(fotos);
  useEffect(() => {
    fotosRef.current = fotos;
  }, [fotos]);
  useEffect(() => () => fotosRef.current.forEach((f) => liberarUrl(f.url)), []);

  const ocupado = pendiente || preparando;
  const precioN = Number(precio);
  const precioVista = precio.trim() && Number.isFinite(precioN) && precioN > 0 ? precioN : null;
  const anioN = anio.trim() ? Number(anio) : null;

  function cambiarPrecio(v: string) {
    setPrecio(v);
    const n = Number(v);
    if (!cuotasTocadas && n > 0) setCuotas(cuotasSugeridas(n));
  }

  async function agregar(archivos: File[]) {
    setPreparando(true);
    try {
      const { listas, errores } = await prepararFotos(archivos, MAX_FOTOS - fotos.length);
      setAvisosFotos(errores);
      setFotos((prev) => [...prev, ...listas.map((archivo) => ({ key: nuevaClave(), url: urlLocal(archivo), nombre: archivo.name, archivo }))]);
    } finally {
      setPreparando(false);
    }
  }

  function quitar(f: FotoEditable) {
    liberarUrl(f.url);
    setFotos((prev) => prev.filter((x) => x.key !== f.key));
  }

  function limpiar() {
    fotos.forEach((f) => liberarUrl(f.url));
    setTitulo("");
    setCategoria("");
    setDescripcion("");
    setCondicion("bueno");
    setAnio("");
    setUbicacion("");
    setPrecio("");
    setCuotas(1);
    setCuotasTocadas(false);
    setFotos([]);
    setAvisosFotos([]);
  }

  async function publicar() {
    if (!titulo.trim()) return setError("Escribe el nombre del artículo");
    if (!categoria.trim()) return setError("Indica la categoría");
    if (precioVista == null) return setError("Indica un precio");
    if (anioN != null && (!Number.isInteger(anioN) || anioN < 1900 || anioN > Number(hoyRD().slice(0, 4)) + 1)) return setError("Revisa el año");
    if (!cierre) return setError("Indica la fecha de cierre de solicitudes");
    setError(null);
    setFallidas(null);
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
      if (r.error || !r.id) return setError(r.error ?? "No se pudo publicar el artículo.");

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
      limpiar();
      if (fallos.length) {
        // The publication stays: say which photos are missing so they can be added from Solicitudes › Editar.
        setFallidas({ numero: r.numero ?? "La publicación", fotos: fallos });
        mostrarGuardado(`${r.numero ?? "Artículo"} publicado · faltan ${fallos.length} foto(s)`);
      } else {
        mostrarGuardado(`${titulo.trim()} publicado en el catálogo`);
      }
    } finally {
      setPendiente(false);
      setProgreso(null);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start">
      <div className="min-w-0 space-y-4">
        {fallidas && (
          <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="font-medium">{fallidas.numero} se publicó, pero algunas fotos no se pudieron subir:</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {fallidas.fotos.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <p className="mt-1 text-xs">Agrégalas desde Solicitudes › Editar.</p>
          </div>
        )}

        <Seccion titulo="Fotos" icono={ImageIcon}>
          <FotosEditor
            id="fotos-articulo-nuevo"
            fotos={fotos}
            ocupado={ocupado}
            onAgregar={agregar}
            onQuitar={quitar}
            onMover={(desde, hasta) => setFotos((prev) => mover(prev, desde, hasta))}
          />
          {preparando && (
            <p role="status" className="text-xs text-muted-foreground">
              Preparando fotos…
            </p>
          )}
          {avisosFotos.length > 0 && (
            <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-400">
              {avisosFotos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </Seccion>

        <Seccion titulo="Detalles del artículo" icono={Tag}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <span className={ETIQUETA}>Nombre del artículo</span>
              <input
                className={CAMPO}
                value={titulo}
                maxLength={TITULO_MAX}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ej.: Escritorio ejecutivo en L"
                aria-invalid={error === "Escribe el nombre del artículo"}
              />
            </label>
            <label className="space-y-1">
              <span className={ETIQUETA}>Categoría</span>
              <input
                className={CAMPO}
                list="categorias-articulo"
                value={categoria}
                maxLength={CATEGORIA_MAX}
                onChange={(e) => setCategoria(e.target.value)}
                placeholder="Ej.: Mobiliario, Vehículos"
                aria-invalid={error === "Indica la categoría"}
              />
              {/* Suggests the categories already in use so the catalog's filters stay tidy. */}
              <datalist id="categorias-articulo">
                {categorias.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="space-y-1">
              <span className={ETIQUETA}>Condición</span>
              <select className={CAMPO} value={condicion} onChange={(e) => setCondicion(e.target.value as Condicion)}>
                {(Object.keys(CONDICIONES) as Condicion[]).map((c) => (
                  <option key={c} value={c}>
                    {CONDICIONES[c].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className={ETIQUETA}>Descripción</span>
              <textarea
                rows={4}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm"
                value={descripcion}
                maxLength={DESCRIPCION_MAX}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Medidas, detalles o desperfectos, qué incluye…"
              />
            </label>
            <label className="space-y-1">
              <span className={ETIQUETA}>Año (opcional)</span>
              <input
                type="number"
                inputMode="numeric"
                min={1900}
                className={CAMPO}
                value={anio}
                onChange={(e) => setAnio(e.target.value)}
                placeholder="Ej.: 2019"
                aria-invalid={error === "Revisa el año"}
              />
            </label>
            <label className="space-y-1">
              <span className={ETIQUETA}>Empresa que vende</span>
              <select className={CAMPO} value={empresa} onChange={(e) => setEmpresa(e.target.value)}>
                <option value="">Sin especificar</option>
                {empresas.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className={ETIQUETA}>Ubicación o lugar de retiro</span>
              <input
                className={CAMPO}
                value={ubicacion}
                maxLength={UBICACION_MAX}
                onChange={(e) => setUbicacion(e.target.value)}
                placeholder="Ej.: Almacén de la sede central"
              />
            </label>
          </div>
        </Seccion>

        <Seccion titulo="Precio y cierre" icono={ListChecks}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className={ETIQUETA}>Precio de venta</span>
              <input
                type="number"
                min={1}
                step={100}
                inputMode="numeric"
                className={CAMPO}
                value={precio}
                onChange={(e) => cambiarPrecio(e.target.value)}
                placeholder="RD$"
                aria-invalid={error === "Indica un precio"}
              />
            </label>
            <label className="space-y-1">
              <span className={ETIQUETA}>Cuotas máximas</span>
              <select
                className={CAMPO}
                value={cuotas}
                onChange={(e) => {
                  setCuotas(Number(e.target.value));
                  setCuotasTocadas(true);
                }}
              >
                {Array.from({ length: CUOTAS_MAX_LIMITE }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="col-span-2 space-y-1 sm:col-span-1">
              <span className={ETIQUETA}>Cierre de solicitudes</span>
              <input type="date" className={CAMPO} value={cierre} min={hoyRD()} onChange={(e) => setCierre(e.target.value)} />
            </label>
          </div>
        </Seccion>
      </div>

      <div className="space-y-3 lg:sticky lg:top-4">
        <VistaPreviaTarjeta
          etiqueta="Vista previa del artículo"
          className="bg-card"
          fotoUrl={fotos[0]?.url || null}
          icono="otro"
          ajuste="cover"
          titulo={titulo.trim()}
          categoria={categoria.trim() || "Categoría"}
          linea={lineaProducto({ origen: "articulo", anioCompra: anioN, ubicacion: ubicacion.trim() || null }) || undefined}
          condicion={condicion}
          nota={descripcion}
          precio={precioVista}
          cuotas={cuotas}
          fotos={fotos.length}
        />
        <Button type="button" className={cn("h-11 w-full gap-2 text-[15px] font-semibold", BOTON_PRIMARIO)} disabled={ocupado} onClick={publicar}>
          <Upload className="size-4" aria-hidden />
          {pendiente ? (progreso ?? "Publicando…") : "Publicar artículo"}
        </Button>
        {pendiente && progreso && (
          <p role="status" className="text-center text-xs text-muted-foreground">
            {progreso}
          </p>
        )}
        {error && (
          <p role="alert" className="text-center text-xs text-red-600">
            {error}
          </p>
        )}
        <p className="text-center text-xs text-muted-foreground">Los colaboradores lo verán en el catálogo hasta la fecha de cierre. Un superusuario aprueba cada venta.</p>
      </div>
    </div>
  );
}
