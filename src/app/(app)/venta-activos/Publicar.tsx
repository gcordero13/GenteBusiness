"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, PackagePlus, Settings2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { ESTADOS } from "@/lib/inventario/estados";
import type { EstadoActivo } from "@/lib/inventario/tipos";
import { CONDICIONES, CUOTAS_MAX_LIMITE, cuotasSugeridas, montosCuotas, type Condicion } from "@/lib/venta/reglas";
import type { Elegible } from "@/lib/venta/tipos";
import { Insignia } from "../inventario-ti/piezas";
import { guardarAjustesVenta, publicarActivos } from "./actions";
import { BOTON_PRIMARIO, CAMPO, FotoVenta, TEXTO_TEAL, Vacio, hoyRD, sumarDias } from "./piezas";

const ETIQUETA = "block text-xs font-medium text-muted-foreground";

/** TI publishes eligible inventory assets, one row at a time, with a shared closing date. */
export function Publicar({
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
  const condicionVista = CONDICIONES[condicion];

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
      <aside aria-label={`Vista previa de ${e.etiqueta}`} className="hidden rounded-xl border border-dashed bg-muted/20 p-2.5 sm:block">
        <p className="mb-2 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
          <Eye className="size-3.5" aria-hidden />
          Así se verá en el catálogo
        </p>
        <div className="flex overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="relative w-24 shrink-0">
            <FotoVenta url={e.fotoUrl} icono={e.icono} nombre={titulo} tamano="sm" className="h-full min-h-24" />
            <span className="absolute top-1.5 left-1.5 origin-top-left scale-75">
              <Insignia tono={condicionVista.tono}>{condicionVista.label}</Insignia>
            </span>
          </div>
          <div className="min-w-0 space-y-0.5 p-2.5">
            <p className={cn("text-[10px] font-semibold tracking-wide uppercase", TEXTO_TEAL)}>{e.categoria ?? "Equipo"}</p>
            <p className="truncate text-sm leading-tight font-bold text-[#12264a] dark:text-white">{titulo}</p>
            {nota.trim() && <p className="line-clamp-2 text-[11px] text-muted-foreground">{nota.trim()}</p>}
            <p className="pt-1 text-lg leading-none font-extrabold tabular-nums">{precioVista != null ? formatoRD(precioVista) : "RD$ —"}</p>
            <p className={cn("text-[11px] font-semibold", TEXTO_TEAL)}>
              {precioVista == null ? "Indica un precio" : cuotas > 1 ? `desde ${formatoRD(montosCuotas(precioVista, cuotas)[0])}/cuota` : "En un solo descuento por nómina"}
            </p>
          </div>
        </div>
      </aside>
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
