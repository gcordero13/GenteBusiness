"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  FileDown,
  FileSpreadsheet,
  Info,
  Loader2,
  Package,
  PartyPopper,
  Plus,
  RefreshCw,
  Store,
  Trash2,
  Upload,
  UploadCloud,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { CONDICIONES, CUOTAS_MAX_LIMITE, MAX_FOTOS, cuotasSugeridas, type Condicion } from "@/lib/venta/reglas";
import {
  COLUMNA,
  MAX_FILAS_IMPORTAR,
  buscarEmpresa,
  construirPlantillaXlsx,
  decodificarCsv,
  filasDesdeTabla,
  leerCondicion,
  leerFecha,
  leerNumero,
  tablaDesdeCsv,
  tablaDesdeXlsx,
  validarFila,
  type ArticuloImportado,
  type CampoImportar,
  type ErroresFila,
  type ValoresFila,
} from "@/lib/venta/importarArticulos";
import { publicarArticulo, subirFotoPublicacion } from "./articulosActions";
import { liberarUrl, prepararFotos, urlLocal, type FotoEditable, type ProgresoFotos } from "./FotosEditor";
import { BOTON_PRIMARIO, FOCO, TEXTO_TEAL, hoyRD, plural } from "./piezas";

// Venta de activos (user, 2026-12-01: "si se puede importar mucho mejor"):
// many articles at once from the Excel template (or a CSV). The file is read
// and checked in the browser; every row shows what's wrong, can be fixed in
// place and gets its own photos; then the valid rows are published one after
// the other with the same server actions as the single form (publish, then
// one request per photo), so a failure only affects its row and can be retried.

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** A sheet of 200 rows is a few hundred KB; anything far bigger is the wrong file. */
const MAX_ARCHIVO_BYTES = 5 * 1024 * 1024;

const CELDA =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none transition-[border-color,box-shadow] focus-visible:border-[#04B1AF] focus-visible:ring-3 focus-visible:ring-[#04B1AF]/20 aria-invalid:border-red-500 aria-invalid:ring-2 aria-invalid:ring-red-500/15 disabled:opacity-60";

type EstadoFila = "lista" | "publicando" | "publicada" | "fallida";

interface FilaUI {
  key: string;
  /** Row number in the sheet, so people can find it in Excel. */
  numero: number;
  valores: ValoresFila;
  fotos: FotoEditable[];
  progresoFotos: ProgresoFotos | null;
  avisosFotos: string[];
  /** Showing the inline editor (rows with errors start open). */
  abierta: boolean;
  estado: EstadoFila;
  numeroPublicacion?: string;
  error?: string;
  fallosFotos?: string[];
}

let secuencia = 0;
const nuevaClave = (prefijo: string) => `${prefijo}-${Date.now()}-${secuencia++}`;

/** A File's bytes (jsdom and older browsers lack Blob.arrayBuffer). */
function bytesDe(archivo: File): Promise<ArrayBuffer> {
  if (typeof archivo.arrayBuffer === "function") return archivo.arrayBuffer();
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(lector.result as ArrayBuffer);
    lector.onerror = () => reject(lector.error);
    lector.readAsArrayBuffer(archivo);
  });
}

const FECHA_CORTA = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", timeZone: "UTC" });

export function ImportarArticulos({ empresas, onVerCatalogo }: { empresas: { id: string; nombre: string }[]; onVerCatalogo?: () => void }) {
  const router = useRouter();
  const [archivo, setArchivo] = useState<string | null>(null);
  const [filas, setFilas] = useState<FilaUI[]>([]);
  const [omitidas, setOmitidas] = useState(0);
  const [faltantes, setFaltantes] = useState<string[]>([]);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [descargando, setDescargando] = useState(false);
  const [soloErrores, setSoloErrores] = useState(false);
  const [encima, setEncima] = useState(false);
  const [publicando, setPublicando] = useState<{ hecho: number; total: number; texto: string } | null>(null);

  // Local photo previews are blob: URLs; free them when the screen goes away.
  const filasRef = useRef(filas);
  useEffect(() => {
    filasRef.current = filas;
  }, [filas]);
  useEffect(() => () => filasRef.current.forEach((f) => f.fotos.forEach((x) => liberarUrl(x.url))), []);

  const hoy = hoyRD();
  const ctx = useMemo(() => ({ hoy, empresas }), [hoy, empresas]);
  const validadas = filas.map((f) => ({ f, ...validarFila(f.valores, ctx) }));
  const pendientes = validadas.filter((v) => v.f.estado !== "publicada");
  const porCorregir = pendientes.filter((v) => !v.articulo);
  type Validada = (typeof validadas)[number];
  const porPublicar = pendientes.filter((v): v is Validada & { articulo: ArticuloImportado } => !!v.articulo);
  const publicadas = filas.filter((f) => f.estado === "publicada").length;
  const reintento = porPublicar.length > 0 && porPublicar.every((v) => v.f.estado === "fallida");
  const ocupado = publicando !== null || leyendo;
  const todoPublicado = filas.length > 0 && publicadas === filas.length;
  const visibles = soloErrores ? validadas.filter((v) => v.f.estado !== "publicada" && !v.articulo) : validadas;

  function actualizar(key: string, cambio: Partial<FilaUI> | ((f: FilaUI) => Partial<FilaUI>)) {
    setFilas((prev) => prev.map((f) => (f.key === key ? { ...f, ...(typeof cambio === "function" ? cambio(f) : cambio) } : f)));
  }

  async function descargarPlantilla() {
    setDescargando(true);
    try {
      const datos = await construirPlantillaXlsx({ empresas: empresas.map((e) => e.nombre), hoy });
      const url = URL.createObjectURL(new Blob([datos], { type: XLSX_MIME }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "plantilla-articulos-venta.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setErrorArchivo("No se pudo generar la plantilla. Inténtalo de nuevo.");
    } finally {
      setDescargando(false);
    }
  }

  function reiniciar() {
    filas.forEach((f) => f.fotos.forEach((x) => liberarUrl(x.url)));
    setFilas([]);
    setArchivo(null);
    setOmitidas(0);
    setFaltantes([]);
    setErrorArchivo(null);
    setSoloErrores(false);
  }

  async function cargar(file: File | undefined) {
    if (!file || ocupado) return;
    setErrorArchivo(null);
    const nombre = file.name.toLowerCase();
    const esCsv = nombre.endsWith(".csv");
    if (!esCsv && !nombre.endsWith(".xlsx")) {
      return setErrorArchivo(nombre.endsWith(".xls") ? "Ese es el formato antiguo de Excel: guárdalo como .xlsx o .csv." : "Sube la plantilla de Excel (.xlsx) o un archivo .csv.");
    }
    if (file.size > MAX_ARCHIVO_BYTES) return setErrorArchivo("El archivo pesa más de 5 MB. ¿Es la plantilla correcta?");
    setLeyendo(true);
    try {
      const bytes = await bytesDe(file);
      const tabla = esCsv ? tablaDesdeCsv(decodificarCsv(bytes)) : await tablaDesdeXlsx(bytes);
      const r = filasDesdeTabla(tabla);
      if (r.error) return setErrorArchivo(r.error);
      filas.forEach((f) => f.fotos.forEach((x) => liberarUrl(x.url)));
      setFilas(
        r.filas.map((f) => ({
          key: nuevaClave("fila"),
          numero: f.numero,
          valores: f.valores,
          fotos: [],
          progresoFotos: null,
          avisosFotos: [],
          abierta: !validarFila(f.valores, ctx).articulo,
          estado: "lista",
        })),
      );
      setArchivo(file.name);
      setOmitidas(r.omitidas);
      setFaltantes(r.faltantes);
      setSoloErrores(false);
    } catch {
      setErrorArchivo("No pudimos leer el archivo. ¿Es la plantilla de Excel (.xlsx) o un .csv?");
    } finally {
      setLeyendo(false);
    }
  }

  async function agregarFotos(key: string, archivos: File[]) {
    const fila = filas.find((f) => f.key === key);
    if (!fila || !archivos.length) return;
    actualizar(key, { progresoFotos: { hecho: 0, total: archivos.length } });
    try {
      const { listas, errores } = await prepararFotos(archivos, MAX_FOTOS - fila.fotos.length, (p) => actualizar(key, { progresoFotos: p }));
      actualizar(key, (f) => ({
        avisosFotos: errores,
        fotos: [...f.fotos, ...listas.map((a) => ({ key: nuevaClave("foto"), url: urlLocal(a), nombre: a.name, archivo: a }))],
      }));
    } finally {
      actualizar(key, { progresoFotos: null });
    }
  }

  function quitarFoto(key: string, foto: FotoEditable) {
    liberarUrl(foto.url);
    actualizar(key, (f) => ({ fotos: f.fotos.filter((x) => x.key !== foto.key) }));
  }

  function quitarFila(key: string) {
    filas.find((f) => f.key === key)?.fotos.forEach((x) => liberarUrl(x.url));
    setFilas((prev) => prev.filter((f) => f.key !== key));
  }

  async function publicarTodo() {
    // A snapshot: the rows lock while publishing, so nothing changes underneath.
    const lote = porPublicar.map((v) => ({ key: v.f.key, articulo: v.articulo, fotos: v.f.fotos }));
    if (!lote.length) return;
    let ok = 0;
    let fallidas = 0;
    for (const [i, item] of lote.entries()) {
      setPublicando({ hecho: i, total: lote.length, texto: `Publicando ${i + 1} de ${lote.length}: ${item.articulo.titulo}` });
      actualizar(item.key, { estado: "publicando", error: undefined, fallosFotos: undefined });
      let r: Awaited<ReturnType<typeof publicarArticulo>>;
      try {
        r = await publicarArticulo(item.articulo);
      } catch {
        r = { error: "No se pudo conectar con el servidor." };
      }
      if (r.error || !r.id) {
        fallidas++;
        actualizar(item.key, { estado: "fallida", error: r.error ?? "No se pudo publicar el artículo.", abierta: true });
        continue;
      }
      // Then its photos, one per request and in order (the first is the cover).
      const fallos: string[] = [];
      for (const [n, f] of item.fotos.entries()) {
        if (!f.archivo) continue;
        setPublicando({ hecho: i + n / item.fotos.length, total: lote.length, texto: `Subiendo fotos de «${item.articulo.titulo}» (${n + 1} de ${item.fotos.length})` });
        try {
          const subida = await subirFotoPublicacion(r.id, f.archivo);
          if (subida.error) fallos.push(`${f.nombre}: ${subida.error}`);
        } catch {
          fallos.push(`${f.nombre}: no se pudo subir`);
        }
      }
      ok++;
      actualizar(item.key, { estado: "publicada", numeroPublicacion: r.numero, fallosFotos: fallos, abierta: false });
    }
    setPublicando(null);
    setSoloErrores(false);
    if (ok) {
      router.refresh();
      mostrarGuardado(
        fallidas
          ? `${plural(ok, "artículo publicado", "artículos publicados")} · ${fallidas} con error`
          : `${plural(ok, "artículo publicado", "artículos publicados")} en el catálogo`,
      );
    }
  }

  const entradaArchivo = (
    <input
      id="archivo-importar"
      type="file"
      accept={`.xlsx,.csv,${XLSX_MIME},text/csv`}
      aria-label="Subir archivo de artículos"
      className="sr-only"
      disabled={ocupado}
      onChange={(e) => {
        void cargar(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );

  const avisoError = errorArchivo && (
    <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {errorArchivo}
    </p>
  );

  if (!archivo) {
    return (
      <div className="space-y-4">
        {entradaArchivo}
        <section
          aria-labelledby="titulo-importar"
          className="relative overflow-hidden rounded-3xl border border-[#04B1AF]/25 bg-gradient-to-br from-[#04B1AF]/15 via-[#04B1AF]/5 to-card p-5 sm:p-6"
        >
          <svg aria-hidden viewBox="0 0 200 200" className="pointer-events-none absolute -top-20 -right-16 size-72 text-[#04B1AF] opacity-15" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="100" cy="100" r="40" />
            <circle cx="100" cy="100" r="65" />
            <circle cx="100" cy="100" r="90" />
          </svg>
          <div className="relative space-y-1.5">
            <p className={cn("inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase", TEXTO_TEAL)}>
              <FileSpreadsheet className="size-3.5" aria-hidden />
              Importar desde Excel
            </p>
            <h3 id="titulo-importar" className="text-xl font-bold tracking-tight text-[#12264a] dark:text-white">
              Publica muchos artículos a la vez
            </h3>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Ideal para una mudanza o una renovación de mobiliario: llena la plantilla, súbela, revisa cada fila, agrega fotos y publica todo de una vez.
            </p>
          </div>
          <ol className="relative mt-5 grid gap-3 md:grid-cols-3">
            <Paso n={1} titulo="Descarga la plantilla" texto="Trae listas de condición y empresa, y una fila de ejemplo.">
              <Button type="button" className={cn("mt-3 h-10 gap-2 rounded-xl font-semibold", BOTON_PRIMARIO)} disabled={descargando} onClick={descargarPlantilla}>
                {descargando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileDown className="size-4" aria-hidden />}
                {descargando ? "Preparando…" : "Descargar plantilla"}
              </Button>
            </Paso>
            <Paso n={2} titulo="Llénala en Excel" texto="Un artículo por fila. Título, categoría, condición, precio y cierre son obligatorios." />
            <Paso n={3} titulo="Súbela y revisa" texto="Corrige lo que falte, agrega fotos a cada artículo y publica." />
          </ol>
        </section>

        <label
          htmlFor="archivo-importar"
          onDragOver={(e) => {
            e.preventDefault();
            setEncima(true);
          }}
          onDragLeave={() => setEncima(false)}
          onDrop={(e) => {
            e.preventDefault();
            setEncima(false);
            void cargar(e.dataTransfer?.files?.[0]);
          }}
          className={cn(
            "group flex min-h-48 cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed bg-card px-4 py-8 text-center transition-colors",
            encima ? "border-[#04B1AF] bg-[#04B1AF]/10" : "border-[#04B1AF]/35 hover:border-[#04B1AF]/70 hover:bg-[#04B1AF]/[0.04]",
            ocupado && "pointer-events-none opacity-60",
          )}
        >
          <span className="flex size-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-600/25 transition-transform group-hover:scale-105" aria-hidden>
            {leyendo ? <Loader2 className="size-6 animate-spin" /> : <UploadCloud className="size-6" />}
          </span>
          <span className="space-y-1">
            <span className="block text-[15px] font-semibold text-[#12264a] dark:text-white">{leyendo ? "Leyendo el archivo…" : encima ? "Suelta el archivo aquí" : "Arrastra aquí tu archivo"}</span>
            <span className="block text-sm text-muted-foreground">
              o <span className={cn("font-semibold underline-offset-2 group-hover:underline", TEXTO_TEAL)}>elígelo en tu equipo</span> · Excel (.xlsx) o CSV · hasta {MAX_FILAS_IMPORTAR} artículos
            </span>
          </span>
        </label>
        {avisoError}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {entradaArchivo}
      {todoPublicado && (
        <section
          aria-labelledby="titulo-importados"
          className="flex flex-col items-center gap-3 rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-card p-6 text-center sm:flex-row sm:text-left dark:border-emerald-900 dark:from-emerald-950/40"
        >
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/30" aria-hidden>
            <PartyPopper className="size-6" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 id="titulo-importados" className="text-lg font-bold text-[#12264a] dark:text-white">
              ¡Listo! {plural(publicadas, "artículo publicado", "artículos publicados")}
            </h3>
            <p className="text-sm text-muted-foreground">Ya están a la vista de los colaboradores. Te avisaremos al cierre para adjudicarlos.</p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            {onVerCatalogo ? (
              <Button type="button" variant="outline" className="h-10 gap-2 rounded-xl" onClick={onVerCatalogo}>
                <Store className="size-4" aria-hidden />
                Ver en el catálogo
              </Button>
            ) : (
              <a href="/venta-activos?tab=vista" className={cn("inline-flex h-10 items-center justify-center gap-2 rounded-xl border bg-background px-4 text-sm font-medium hover:bg-muted", FOCO)}>
                <Store className="size-4" aria-hidden />
                Ver en el catálogo
              </a>
            )}
            <Button type="button" className={cn("h-10 gap-2 rounded-xl font-semibold", BOTON_PRIMARIO)} onClick={reiniciar}>
              <FileSpreadsheet className="size-4" aria-hidden />
              Importar otro archivo
            </Button>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3 shadow-sm sm:p-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" aria-hidden>
          <FileSpreadsheet className="size-5" />
        </span>
        <div className="min-w-0 flex-1 basis-52">
          <p className="truncate font-semibold">{archivo}</p>
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground" aria-live="polite">
            <span>{plural(filas.length, "artículo", "artículos")}</span>
            {porPublicar.length > 0 && <span className="font-medium text-[#036E6C] dark:text-[#5fd6c6]">{plural(porPublicar.length, "listo", "listos")}</span>}
            {porCorregir.length > 0 && <span className="font-medium text-red-600 dark:text-red-400">{porCorregir.length} por corregir</span>}
            {publicadas > 0 && <span className="font-medium text-emerald-700 dark:text-emerald-400">{plural(publicadas, "publicado", "publicados")}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" size="sm" className="gap-1.5" disabled={descargando} onClick={descargarPlantilla}>
            <FileDown className="size-4" aria-hidden />
            Plantilla
          </Button>
          <label
            htmlFor="archivo-importar"
            className={cn(
              "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium transition-colors hover:bg-muted has-[:disabled]:opacity-50",
              ocupado && "pointer-events-none opacity-50",
            )}
          >
            <RefreshCw className="size-3.5" aria-hidden />
            Cambiar archivo
          </label>
        </div>
      </div>
      {avisoError}

      {(omitidas > 0 || faltantes.length > 0) && (
        <div className="space-y-1 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
          {omitidas > 0 && (
            <p className="flex items-center gap-1.5">
              <Info className="size-3.5 shrink-0" aria-hidden />
              Omitimos {omitidas === 1 ? "la fila de ejemplo" : `${omitidas} filas de ejemplo`} de la plantilla.
            </p>
          )}
          {faltantes.length > 0 && (
            <p className="flex items-center gap-1.5">
              <Info className="size-3.5 shrink-0" aria-hidden />
              El archivo no tiene {faltantes.length === 1 ? "la columna" : "las columnas"} {faltantes.join(", ")}: complétalas en cada fila.
            </p>
          )}
        </div>
      )}

      {porCorregir.length > 0 && porCorregir.length < pendientes.length && (
        <div role="group" aria-label="Mostrar" className="flex gap-1.5">
          {(
            [
              [false, `Todos (${filas.length})`],
              [true, `Por corregir (${porCorregir.length})`],
            ] as const
          ).map(([valor, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={soloErrores === valor}
              onClick={() => setSoloErrores(valor)}
              className={cn(
                "inline-flex h-8 items-center rounded-full border px-3 text-[13px] transition-colors",
                FOCO,
                soloErrores === valor ? "border-[#036E6C] bg-[#036E6C] font-medium text-white" : "bg-card text-muted-foreground hover:border-[#04B1AF]/60 hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <ul aria-label="Artículos a importar" className="space-y-3">
        {visibles.map(({ f, errores, articulo }) => (
          <FilaImportacion
            key={f.key}
            fila={f}
            errores={errores}
            articulo={articulo}
            empresas={empresas}
            ocupado={publicando !== null}
            onCambiar={(campo, valor) => actualizar(f.key, (x) => ({ valores: { ...x.valores, [campo]: valor } }))}
            onAbrir={() => actualizar(f.key, (x) => ({ abierta: !x.abierta }))}
            onQuitar={() => quitarFila(f.key)}
            onAgregarFotos={(a) => void agregarFotos(f.key, a)}
            onQuitarFoto={(foto) => quitarFoto(f.key, foto)}
          />
        ))}
      </ul>

      {!todoPublicado && (
        // Sticks to the bottom of the screen while scrolling a long file, so the button and progress stay in view.
        <div className="sticky bottom-2 z-20 space-y-2.5 rounded-2xl border bg-card/95 p-3 shadow-lg shadow-[#12264a]/10 backdrop-blur sm:p-4">
          {publicando && (
            <div role="status" className="space-y-1.5">
              <p className="truncate text-xs font-medium text-muted-foreground">{publicando.texto}</p>
              <div
                className="h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Progreso de la publicación"
                aria-valuemin={0}
                aria-valuemax={publicando.total}
                aria-valuenow={Math.floor(publicando.hecho)}
              >
                <div className="h-full rounded-full bg-gradient-to-r from-[#04B1AF] to-[#036E6C] transition-[width] duration-300" style={{ width: `${(publicando.hecho / publicando.total) * 100}%` }} />
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 basis-52 text-sm text-muted-foreground">
              {porPublicar.length === 0
                ? "Corrige las filas marcadas para poder publicarlas."
                : porCorregir.length
                  ? `Se publicarán las ${plural(porPublicar.length, "fila lista", "filas listas")}; ${plural(porCorregir.length, "fila queda", "filas quedan")} para después.`
                  : "Todo listo. Cada artículo se publica con sus fotos, uno por uno."}
            </p>
            <Button
              type="button"
              className={cn("h-11 gap-2 rounded-xl px-5 text-[15px] font-semibold shadow-md shadow-[#036E6C]/25 max-sm:w-full", BOTON_PRIMARIO)}
              disabled={ocupado || porPublicar.length === 0}
              onClick={publicarTodo}
            >
              {publicando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : reintento ? <RefreshCw className="size-4" aria-hidden /> : <Upload className="size-4" aria-hidden />}
              {publicando
                ? "Publicando…"
                : porPublicar.length === 0
                  ? "Publicar"
                  : reintento
                  ? `Reintentar ${plural(porPublicar.length, "artículo", "artículos")}`
                  : `Publicar ${plural(porPublicar.length, "artículo", "artículos")}`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Paso({ n, titulo, texto, children }: { n: number; titulo: string; texto: string; children?: React.ReactNode }) {
  return (
    <li className="flex flex-col rounded-2xl bg-white/75 p-4 shadow-sm ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10">
      <span className="flex items-center gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#12264a] text-xs font-bold text-white dark:bg-white/15" aria-hidden>
          {n}
        </span>
        <span className="text-sm font-semibold">{titulo}</span>
      </span>
      <span className="mt-1.5 block text-xs text-muted-foreground">{texto}</span>
      {children && <span className="mt-auto">{children}</span>}
    </li>
  );
}

/** The one-line summary of a row: what the catalog card will say. */
function resumen(v: ValoresFila, articulo: ArticuloImportado | null): string {
  const condicion = leerCondicion(v.condicion);
  const precio = leerNumero(v.precio);
  const escritas = leerNumero(v.cuotas);
  const cuotas =
    articulo?.cuotasMax ??
    (escritas && Number.isInteger(escritas) && escritas >= 1 && escritas <= CUOTAS_MAX_LIMITE ? escritas : precio && precio > 0 ? cuotasSugeridas(precio) : null);
  const cierre = leerFecha(v.cierre);
  return [
    v.categoria.trim(),
    condicion ? CONDICIONES[condicion].label : null,
    precio && precio > 0 ? formatoRD(precio) : null,
    cuotas ? `hasta ${plural(cuotas, "cuota", "cuotas")}` : null,
    cierre ? `cierra ${FECHA_CORTA.format(new Date(`${cierre}T00:00:00Z`))}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function ChipEstado({ fila, errores }: { fila: FilaUI; errores: number }) {
  const base = "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap";
  if (fila.estado === "publicada") {
    return (
      <span className={cn(base, "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300")}>
        <CheckCircle2 className="size-3.5" aria-hidden />
        Publicado · {fila.numeroPublicacion ?? ""}
      </span>
    );
  }
  if (fila.estado === "publicando") {
    return (
      <span className={cn(base, "bg-[#04B1AF]/12", TEXTO_TEAL)}>
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        Publicando…
      </span>
    );
  }
  if (errores) {
    return (
      <span className={cn(base, "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300")}>
        <AlertCircle className="size-3.5" aria-hidden />
        {errores === 1 ? "1 error" : `${errores} errores`}
      </span>
    );
  }
  if (fila.estado === "fallida") {
    return (
      <span className={cn(base, "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300")}>
        <AlertCircle className="size-3.5" aria-hidden />
        No se publicó
      </span>
    );
  }
  return (
    <span className={cn(base, "bg-[#04B1AF]/12", TEXTO_TEAL)}>
      <CheckCircle2 className="size-3.5" aria-hidden />
      Lista
    </span>
  );
}

function FilaImportacion({
  fila,
  errores,
  articulo,
  empresas,
  ocupado,
  onCambiar,
  onAbrir,
  onQuitar,
  onAgregarFotos,
  onQuitarFoto,
}: {
  fila: FilaUI;
  errores: ErroresFila;
  articulo: ArticuloImportado | null;
  empresas: { id: string; nombre: string }[];
  ocupado: boolean;
  onCambiar: (campo: CampoImportar, valor: string) => void;
  onAbrir: () => void;
  onQuitar: () => void;
  onAgregarFotos: (archivos: File[]) => void;
  onQuitarFoto: (foto: FotoEditable) => void;
}) {
  const [encima, setEncima] = useState(false);
  const { numero, valores: v, fotos } = fila;
  const publicada = fila.estado === "publicada";
  const bloqueada = ocupado || publicada;
  const nErrores = publicada ? 0 : Object.keys(errores).length;
  const idFotos = `fotos-${fila.key}`;
  const idEditor = `editor-${fila.key}`;
  const lleno = fotos.length >= MAX_FOTOS;
  const preparando = fila.progresoFotos !== null;
  const precio = leerNumero(v.precio);

  const recibir = (lista: FileList | null | undefined) => {
    const archivos = Array.from(lista ?? []);
    if (archivos.length && !bloqueada && !lleno) onAgregarFotos(archivos);
  };

  /** One inline cell: its label, the input and the row's error for it. */
  const celda = (campo: CampoImportar, control: (props: { id: string; "aria-label": string; "aria-invalid": boolean; disabled: boolean }) => React.ReactNode, className?: string) => {
    const id = `${campo}-${fila.key}`;
    return (
      <div className={cn("min-w-0 space-y-1", className)}>
        <label htmlFor={id} className="block text-[11px] font-medium text-muted-foreground">
          {COLUMNA[campo].etiqueta}
          {COLUMNA[campo].requerido && <span className="text-red-500"> *</span>}
        </label>
        {control({ id, "aria-label": `${COLUMNA[campo].etiqueta} de la fila ${numero}`, "aria-invalid": !!errores[campo], disabled: bloqueada })}
        {errores[campo] && <p className="text-[11px] leading-snug font-medium text-red-600 dark:text-red-400">{errores[campo]}</p>}
      </div>
    );
  };
  const texto = (campo: CampoImportar, extra?: React.InputHTMLAttributes<HTMLInputElement>) =>
    celda(campo, (p) => <input {...p} {...extra} className={CELDA} value={v[campo]} onChange={(e) => onCambiar(campo, e.target.value)} />);

  const condicion = leerCondicion(v.condicion);
  const empresa = v.empresa.trim() ? buscarEmpresa(v.empresa, empresas) : null;

  return (
    <li
      aria-label={`Fila ${numero}`}
      onDragOver={(e) => {
        if (bloqueada) return;
        e.preventDefault();
        setEncima(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setEncima(false);
        recibir(e.dataTransfer?.files);
      }}
      className={cn(
        "overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow",
        nErrores > 0 && "border-red-200 dark:border-red-900/70",
        fila.estado === "fallida" && "border-red-300 dark:border-red-900",
        publicada && "border-emerald-200 dark:border-emerald-900/70",
        encima && "ring-2 ring-[#04B1AF]",
      )}
    >
      <input
        id={idFotos}
        type="file"
        multiple
        accept="image/*"
        aria-label={`Agregar fotos a la fila ${numero}`}
        className="sr-only"
        disabled={bloqueada || lleno}
        onChange={(e) => {
          recibir(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap items-center gap-3 p-3">
        <label
          htmlFor={idFotos}
          title={publicada ? undefined : "Agregar fotos"}
          className={cn(
            "relative flex size-16 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl transition-colors",
            fotos[0] || publicada ? "border bg-muted" : "flex-col gap-0.5 border-2 border-dashed border-[#04B1AF]/45 bg-[#04B1AF]/[0.05] hover:border-[#04B1AF]",
            bloqueada && "pointer-events-none",
            fotos[0] || publicada ? "" : TEXTO_TEAL,
          )}
        >
          {publicada && !fotos[0] ? (
            <Package className="size-6 text-muted-foreground/60" aria-hidden />
          ) : fotos[0] ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview (blob:) */}
              <img src={fotos[0].url} alt={`Portada de la fila ${numero}`} className="h-full w-full object-cover" />
              {fotos.length > 1 && (
                <span className="absolute right-1 bottom-1 rounded-full bg-[#12264a]/85 px-1.5 text-[10px] font-semibold text-white tabular-nums">{fotos.length}</span>
              )}
            </>
          ) : (
            <>
              <Camera className="size-5" aria-hidden />
              <span className="text-[10px] font-semibold">Fotos</span>
            </>
          )}
          {preparando && (
            <span className="absolute inset-0 flex items-center justify-center bg-background/70" aria-hidden>
              <Loader2 className={cn("size-5 animate-spin", TEXTO_TEAL)} />
            </span>
          )}
        </label>

        <div className="min-w-0 flex-1 basis-44">
          <p className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground tabular-nums">Fila {numero}</span>
            <span className={cn("truncate font-semibold", !v.titulo.trim() && "text-muted-foreground italic")}>{v.titulo.trim() || "Sin título"}</span>
          </p>
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground sm:truncate">{resumen(v, articulo) || "Completa los datos del artículo"}</p>
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <ChipEstado fila={fila} errores={nErrores} />
          {!publicada && (
            <>
              <button
                type="button"
                onClick={onAbrir}
                aria-expanded={fila.abierta}
                aria-controls={idEditor}
                aria-label={fila.abierta ? `Cerrar la edición de la fila ${numero}` : `Editar la fila ${numero}`}
                className={cn("inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground", FOCO)}
              >
                <span className="max-sm:sr-only">{fila.abierta ? "Cerrar" : "Editar"}</span>
                <ChevronDown className={cn("size-4 transition-transform", fila.abierta && "rotate-180")} aria-hidden />
              </button>
              <button
                type="button"
                onClick={onQuitar}
                disabled={ocupado}
                aria-label={`Quitar la fila ${numero}`}
                title="Quitar de la importación"
                className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-red-50 hover:text-red-700 disabled:opacity-40 dark:hover:bg-red-950/40", FOCO)}
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </>
          )}
        </div>
      </div>

      {fila.estado === "fallida" && fila.error && (
        <p className="flex items-start gap-1.5 border-t bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
          No se publicó: {fila.error}
        </p>
      )}
      {publicada && !!fila.fallosFotos?.length && (
        <div className="border-t bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="font-medium">Algunas fotos no se pudieron subir (agrégalas desde Solicitudes › Editar):</p>
          <ul className="list-disc pl-5">
            {fila.fallosFotos.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {fila.avisosFotos.length > 0 && !publicada && (
        <ul className="border-t bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {fila.avisosFotos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}

      {fila.abierta && !publicada && (
        <div id={idEditor} className="grid gap-3 border-t bg-muted/25 p-3 sm:grid-cols-2 lg:grid-cols-4">
          {texto("titulo", { maxLength: 200 })}
          {texto("categoria")}
          {celda("condicion", (p) => (
            <select {...p} className={CELDA} value={condicion ? CONDICIONES[condicion].label : ""} onChange={(e) => onCambiar("condicion", e.target.value)}>
              <option value="">Elige…</option>
              {(Object.keys(CONDICIONES) as Condicion[]).map((c) => (
                <option key={c} value={CONDICIONES[c].label}>
                  {CONDICIONES[c].label}
                </option>
              ))}
            </select>
          ))}
          {celda("cierre", (p) => <input {...p} type="date" className={CELDA} value={leerFecha(v.cierre) ?? ""} onChange={(e) => onCambiar("cierre", e.target.value)} />)}
          {texto("precio", { inputMode: "decimal", placeholder: "RD$" })}
          {texto("cuotas", { inputMode: "numeric", placeholder: precio && precio > 0 ? `Sugeridas: ${cuotasSugeridas(precio)}` : `1 a ${CUOTAS_MAX_LIMITE}` })}
          {texto("anio", { inputMode: "numeric", placeholder: "Opcional" })}
          {celda("empresa", (p) => (
            <select
              {...p}
              className={CELDA}
              value={empresa ? empresa.id : v.empresa.trim() ? "__desconocida" : ""}
              onChange={(e) => onCambiar("empresa", empresas.find((x) => x.id === e.target.value)?.nombre ?? "")}
            >
              <option value="">Sin especificar</option>
              {!empresa && v.empresa.trim() && (
                <option value="__desconocida" disabled>
                  {v.empresa.trim()} (no existe)
                </option>
              )}
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          ))}
          {texto("ubicacion", { placeholder: "Opcional" })}
          {celda(
            "descripcion",
            (p) => <textarea {...p} rows={2} className={cn(CELDA, "h-auto min-h-9 resize-y py-1.5")} value={v.descripcion} onChange={(e) => onCambiar("descripcion", e.target.value)} />,
            "sm:col-span-2 lg:col-span-3",
          )}
          <div className="space-y-1 sm:col-span-2 lg:col-span-4">
            <p className="text-[11px] font-medium text-muted-foreground">
              Fotos <span className="tabular-nums">({fotos.length}/{MAX_FOTOS})</span> · la primera es la portada; también puedes soltarlas sobre la fila
            </p>
            <ul aria-label={`Fotos de la fila ${numero}`} className="flex flex-wrap gap-2">
              {fotos.map((foto, i) => (
                <li key={foto.key} className="relative size-16 overflow-hidden rounded-lg border bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local preview (blob:) */}
                  <img src={foto.url} alt={`Foto ${i + 1} de la fila ${numero}`} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label={`Quitar foto ${i + 1} de la fila ${numero}`}
                    onClick={() => onQuitarFoto(foto)}
                    disabled={bloqueada}
                    className={cn("absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-full bg-black/60 text-white hover:bg-red-600", FOCO)}
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
              {!lleno && (
                <li>
                  <label
                    htmlFor={idFotos}
                    className={cn(
                      "flex size-16 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-dashed border-[#04B1AF]/45 text-[10px] font-semibold hover:border-[#04B1AF] hover:bg-[#04B1AF]/[0.06]",
                      TEXTO_TEAL,
                      bloqueada && "pointer-events-none opacity-50",
                    )}
                  >
                    <Plus className="size-4" aria-hidden />
                    Agregar
                  </label>
                </li>
              )}
            </ul>
          </div>
        </div>
      )}
    </li>
  );
}
