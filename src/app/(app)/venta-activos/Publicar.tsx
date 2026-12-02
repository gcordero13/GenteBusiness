"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Boxes, FileSpreadsheet, PackagePlus, Settings2, Sofa, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { ESTADOS } from "@/lib/inventario/estados";
import type { EstadoActivo } from "@/lib/inventario/tipos";
import { CONDICIONES, CUOTAS_MAX_LIMITE, cuotasSugeridas, type Condicion } from "@/lib/venta/reglas";
import type { Elegible } from "@/lib/venta/tipos";
import { Insignia } from "../inventario-ti/piezas";
import { guardarAjustesVenta, publicarActivos } from "./actions";
import { ImportarArticulos } from "./ImportarArticulos";
import { PublicarArticulo } from "./PublicarArticulo";
import { BOTON_PRIMARIO, CAMPO, FOCO, FotoVenta, Vacio, VistaPreviaTarjeta, hoyRD, sumarDias } from "./piezas";

const ETIQUETA = "block text-xs font-medium text-muted-foreground";

type ModoPublicar = "inventario" | "articulo" | "importar";

const MODOS: { clave: ModoPublicar; label: string; icono: typeof Boxes }[] = [
  { clave: "inventario", label: "Del inventario de TI", icono: Boxes },
  { clave: "articulo", label: "Artículo nuevo", icono: Sofa },
  { clave: "importar", label: "Importar desde Excel", icono: FileSpreadsheet },
];

/**
 * "Publicar": TI publishes eligible inventory assets ("Del inventario de
 * TI"), and since Fase C anyone with "Agregar" (TI too) publishes a free
 * company article ("Artículo nuevo") or many at once from a spreadsheet
 * ("Importar desde Excel"). Publishers who aren't TI get only the last two.
 */
export function Publicar({
  elegibles,
  ajustes,
  resaltado,
  puedeInventario = true,
  categorias = [],
  empresas = [],
  onVerCatalogo,
}: {
  elegibles: Elegible[];
  ajustes: { porcentajeMinimo: number; diasCierre: number };
  resaltado: string | null;
  /** TI (gestionar): may publish inventory assets. */
  puedeInventario?: boolean;
  categorias?: string[];
  empresas?: { id: string; nombre: string }[];
  /** "Ver en el catálogo" after publishing. */
  onVerCatalogo?: () => void;
}) {
  const [modo, setModo] = useState<ModoPublicar>(puedeInventario ? "inventario" : "articulo");
  const modos = MODOS.filter((m) => puedeInventario || m.clave !== "inventario");

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Qué publicar" className="flex w-fit max-w-full flex-wrap gap-1 rounded-2xl border bg-card p-1 shadow-sm">
        {modos.map(({ clave, label, icono: Icono }) => (
          <button
            key={clave}
            type="button"
            role="radio"
            aria-checked={modo === clave}
            onClick={() => setModo(clave)}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-sm whitespace-nowrap transition-colors",
              FOCO,
              modo === clave ? "bg-[#036E6C] font-semibold text-white shadow-sm" : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icono className="size-4" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      {modo === "importar" ? (
        <ImportarArticulos empresas={empresas} onVerCatalogo={onVerCatalogo} />
      ) : modo === "articulo" || !puedeInventario ? (
        <PublicarArticulo ajustes={ajustes} categorias={categorias} empresas={empresas} onVerCatalogo={onVerCatalogo} />
      ) : (
        <PublicarInventario elegibles={elegibles} ajustes={ajustes} resaltado={resaltado} />
      )}
    </div>
  );
}

/** TI publishes eligible inventory assets, one row at a time, with a shared closing date. */
function PublicarInventario({
  elegibles,
  ajustes,
  resaltado,
}: {
  elegibles: Elegible[];
  ajustes: { porcentajeMinimo: number; diasCierre: number };
  resaltado: string | null;
}) {
  const [cierre, setCierre] = useState(() => sumarDias(hoyRD(), ajustes.diasCierre));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-4 shadow-sm">
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]" aria-hidden>
            <PackagePlus className="size-4.5" />
          </span>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Equipos disponibles, archivados o dañados y sin asignar en el inventario. Precio sugerido: valor en libros, o {ajustes.porcentajeMinimo} % del costo si ya está
            depreciado.
          </p>
        </div>
        <label className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Cierre de solicitudes</span>
          <input type="date" className={cn(CAMPO, "w-44")} value={cierre} min={hoyRD()} onChange={(e) => setCierre(e.target.value)} />
        </label>
      </div>

      <AjustesPrecio ajustes={ajustes} />

      {elegibles.length === 0 ? (
        <Vacio icono={PackagePlus} pista="Aparecen aquí los equipos disponibles, archivados o dañados que no estén asignados.">
          No hay equipos elegibles en el inventario.
        </Vacio>
      ) : (
        <ul className="space-y-3" aria-label="Equipos elegibles">
          {elegibles.map((e) => (
            <FilaElegible key={e.activoId} e={e} cierre={cierre} resaltado={e.activoId === resaltado} />
          ))}
        </ul>
      )}
    </div>
  );
}

function FilaElegible({ e, cierre, resaltado }: { e: Elegible; cierre: string; resaltado: boolean }) {
  const router = useRouter();
  const ref = useRef<HTMLLIElement>(null);
  const [precio, setPrecio] = useState(e.precioSugerido != null ? String(e.precioSugerido) : "");
  const [cuotas, setCuotas] = useState(e.cuotasSugeridas);
  // Until TI picks the installments by hand they follow the price (cheap items get fewer).
  const [cuotasTocadas, setCuotasTocadas] = useState(false);
  const [condicion, setCondicion] = useState<Condicion>("bueno");
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  // The inventory drawer links here with ?activo=: bring that row into view.
  useEffect(() => {
    if (resaltado) ref.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [resaltado]);

  const estado = ESTADOS[e.estado as EstadoActivo];
  const titulo = e.modelo ?? e.nombre;

  function cambiarPrecio(v: string) {
    setPrecio(v);
    const n = Number(v);
    if (!cuotasTocadas && n > 0) setCuotas(cuotasSugeridas(n));
  }

  function publicar() {
    const n = Number(precio);
    if (!precio.trim() || !Number.isFinite(n) || n <= 0) return setError("Indica un precio");
    if (!cierre) return setError("Indica la fecha de cierre de solicitudes");
    setError(null);
    iniciar(async () => {
      const r = await publicarActivos([{ activoId: e.activoId, precio: n, cuotasMax: cuotas, condicion, nota: nota.trim() || null, cierraEl: cierre }]);
      if (r.error) return setError(r.error);
      router.refresh();
      mostrarGuardado(`${e.etiqueta} publicado en el catálogo`);
    });
  }

  const precioVista = Number(precio) > 0 ? Number(precio) : null;

  return (
    <li
      ref={ref}
      id={`elegible-${e.activoId}`}
      aria-label={`${e.nombre} · ${e.etiqueta}`}
      className={cn(
        "grid scroll-mt-4 gap-4 rounded-2xl border bg-card p-4 shadow-sm lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start",
        resaltado && "border-[#04B1AF] bg-[#04B1AF]/5 ring-2 ring-[#04B1AF]/60",
      )}
    >
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <FotoVenta url={e.fotoUrl} icono={e.icono} nombre={titulo} tamano="sm" className="size-14 shrink-0 rounded-xl border" />
          <div className="min-w-0 flex-1 basis-48 text-sm">
            <p className="truncate font-semibold">{e.nombre}</p>
            <p className="truncate text-xs text-muted-foreground">
              <span className="font-mono">{e.etiqueta}</span>
              {e.modelo && ` · ${e.modelo}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="space-y-0.5">
              <span className="block text-muted-foreground">Estado en inventario</span>
              {estado ? <Insignia tono={estado.tono}>{estado.label}</Insignia> : e.estado}
            </span>
            <span className="space-y-0.5">
              <span className="block text-muted-foreground">Valor en libros</span>
              <span className="block text-sm font-semibold tabular-nums">{e.valorLibros != null ? formatoRD(e.valorLibros) : "—"}</span>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-[8rem_5.5rem_8.5rem_minmax(0,1fr)_auto]">
          <label className="space-y-1">
            <span className={ETIQUETA}>Precio de venta</span>
            <input
              type="number"
              min={1}
              step={100}
              inputMode="numeric"
              aria-label={`Precio de venta de ${e.etiqueta}`}
              aria-invalid={error === "Indica un precio"}
              className={CAMPO}
              value={precio}
              onChange={(ev) => cambiarPrecio(ev.target.value)}
              placeholder="RD$"
            />
          </label>
          <label className="space-y-1">
            <span className={ETIQUETA}>Cuotas máx.</span>
            <select
              aria-label={`Cuotas máximas de ${e.etiqueta}`}
              className={CAMPO}
              value={cuotas}
              onChange={(ev) => {
                setCuotas(Number(ev.target.value));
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
          <label className="space-y-1">
            <span className={ETIQUETA}>Condición</span>
            <select aria-label={`Condición de ${e.etiqueta}`} className={CAMPO} value={condicion} onChange={(ev) => setCondicion(ev.target.value as Condicion)}>
              {(Object.keys(CONDICIONES) as Condicion[]).map((c) => (
                <option key={c} value={c}>
                  {CONDICIONES[c].label}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-full space-y-1 xl:col-span-1">
            <span className={ETIQUETA}>Nota para el colaborador</span>
            <input
              aria-label={`Nota para el colaborador de ${e.etiqueta}`}
              className={CAMPO}
              value={nota}
              onChange={(ev) => setNota(ev.target.value)}
              placeholder="Ej.: incluye cargador"
              maxLength={200}
            />
          </label>
          <div className="col-span-full flex items-end justify-end xl:col-span-1">
            <Button type="button" className={cn("h-9 gap-1.5 px-4 max-sm:w-full", BOTON_PRIMARIO)} disabled={pendiente} onClick={publicar} aria-label={`Publicar ${e.etiqueta}`}>
              <Upload className="size-4" aria-hidden />
              {pendiente ? "Publicando…" : "Publicar"}
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
      </div>

      {/* Live preview of the catalog card, so TI sees what employees will see before publishing. */}
      <VistaPreviaTarjeta
        etiqueta={`Vista previa de ${e.etiqueta}`}
        className="hidden sm:block"
        fotoUrl={e.fotoUrl}
        icono={e.icono}
        titulo={titulo}
        categoria={e.categoria ?? "Equipo"}
        condicion={condicion}
        nota={nota}
        precio={precioVista}
        cuotas={cuotas}
      />
    </li>
  );
}

/** The price floor and closing window rarely change, so they hide behind a disclosure. */
function AjustesPrecio({ ajustes }: { ajustes: { porcentajeMinimo: number; diasCierre: number } }) {
  const router = useRouter();
  const [porcentaje, setPorcentaje] = useState(String(ajustes.porcentajeMinimo));
  const [dias, setDias] = useState(String(ajustes.diasCierre));
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function guardar() {
    const p = Number(porcentaje);
    const d = Number(dias);
    if (!Number.isFinite(p) || p < 0 || p > 100) return setError("El porcentaje debe estar entre 0 y 100");
    if (!Number.isInteger(d) || d < 1 || d > 90) return setError("Los días de cierre deben estar entre 1 y 90");
    setError(null);
    iniciar(async () => {
      const r = await guardarAjustesVenta({ porcentajeMinimo: p, diasCierre: d });
      if (r.error) return setError(r.error);
      router.refresh();
      mostrarGuardado("Ajustes guardados");
    });
  }

  return (
    <details className="rounded-2xl border bg-card px-4 py-2.5 text-sm shadow-sm">
      <summary className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
        <Settings2 className="size-4" aria-hidden />
        Ajustes de precio
      </summary>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Porcentaje mínimo del costo (%)</span>
          <input type="number" min={0} max={100} className={cn(CAMPO, "w-32")} value={porcentaje} onChange={(e) => setPorcentaje(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Días de cierre</span>
          <input type="number" min={1} max={90} className={cn(CAMPO, "w-32")} value={dias} onChange={(e) => setDias(e.target.value)} />
        </label>
        <Button type="button" size="sm" variant="outline" disabled={pendiente} onClick={guardar}>
          {pendiente ? "Guardando…" : "Guardar ajustes"}
        </Button>
        <p className="w-full text-xs text-muted-foreground">
          Se aplican a las próximas publicaciones: el precio sugerido nunca baja de este porcentaje del costo, y la fecha de cierre se propone a tantos días de hoy.
        </p>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-600">
          {error}
        </p>
      )}
    </details>
  );
}
