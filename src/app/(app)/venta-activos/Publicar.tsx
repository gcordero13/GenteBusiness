"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Settings2 } from "lucide-react";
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
import { BOTON_PRIMARIO, CAMPO, FotoVenta, Vacio, hoyRD, sumarDias } from "./piezas";

// Column template shared by the header and the rows, so on wide screens the
// list reads as a table while on phones each asset becomes a card.
const COLUMNAS = "xl:grid-cols-[minmax(13rem,2.2fr)_7rem_7rem_8rem_6.5rem_8rem_minmax(9rem,1.5fr)_6rem]";
const ETIQUETA = "text-xs font-medium text-muted-foreground xl:sr-only";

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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Equipos disponibles, archivados o dañados y sin asignar en el inventario. Precio sugerido: valor en libros, o {ajustes.porcentajeMinimo} % del costo si ya está
          depreciado.
        </p>
        <label className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Cierre de solicitudes</span>
          <input type="date" className={cn(CAMPO, "w-44")} value={cierre} min={hoyRD()} onChange={(e) => setCierre(e.target.value)} />
        </label>
      </div>

      <AjustesPrecio ajustes={ajustes} />

      {elegibles.length === 0 ? (
        <Vacio>No hay equipos elegibles en el inventario.</Vacio>
      ) : (
        <div className="space-y-2 xl:space-y-0 xl:overflow-hidden xl:rounded-xl xl:border xl:bg-card">
          <div className={cn("hidden gap-3 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground xl:grid", COLUMNAS)} aria-hidden>
            <span>Equipo</span>
            <span>Estado en inventario</span>
            <span>Valor en libros</span>
            <span>Precio de venta</span>
            <span>Cuotas máx.</span>
            <span>Condición</span>
            <span>Nota para el colaborador</span>
            <span />
          </div>
          <ul className="space-y-2 xl:space-y-0 xl:divide-y" aria-label="Equipos elegibles">
            {elegibles.map((e) => (
              <FilaElegible key={e.activoId} e={e} cierre={cierre} resaltado={e.activoId === resaltado} />
            ))}
          </ul>
        </div>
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

  return (
    <li
      ref={ref}
      id={`elegible-${e.activoId}`}
      aria-label={`${e.nombre} · ${e.etiqueta}`}
      className={cn(
        "grid scroll-mt-4 grid-cols-2 gap-3 rounded-xl border bg-card p-3 sm:grid-cols-3 xl:items-center xl:rounded-none xl:border-0 xl:px-4 xl:py-2.5",
        COLUMNAS,
        resaltado && "border-[#04B1AF] bg-[#04B1AF]/8 ring-2 ring-[#04B1AF]/60 xl:border-0",
      )}
    >
      <div className="col-span-2 flex min-w-0 items-center gap-3 sm:col-span-3 xl:col-span-1">
        <FotoVenta url={e.fotoUrl} icono={e.icono} nombre={titulo} className="size-12 shrink-0 rounded-lg border" />
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">{e.nombre}</p>
          <p className="truncate text-xs text-muted-foreground">
            <span className="font-mono">{e.etiqueta}</span>
            {e.modelo && ` · ${e.modelo}`}
          </p>
        </div>
      </div>
      <div className="space-y-1">
        <span className={ETIQUETA}>Estado en inventario</span>
        <div>{estado ? <Insignia tono={estado.tono}>{estado.label}</Insignia> : e.estado}</div>
      </div>
      <div className="space-y-1">
        <span className={ETIQUETA}>Valor en libros</span>
        <p className="text-sm tabular-nums">{e.valorLibros != null ? formatoRD(e.valorLibros) : "—"}</p>
      </div>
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
      <label className="col-span-2 space-y-1 sm:col-span-2 xl:col-span-1">
        <span className={ETIQUETA}>Nota para el colaborador</span>
        <input aria-label={`Nota para el colaborador de ${e.etiqueta}`} className={CAMPO} value={nota} onChange={(ev) => setNota(ev.target.value)} placeholder="Ej.: incluye cargador" maxLength={200} />
      </label>
      <div className="col-span-2 flex flex-col justify-end gap-1 sm:col-span-1 xl:col-span-1">
        <Button type="button" size="sm" className={BOTON_PRIMARIO} disabled={pendiente} onClick={publicar} aria-label={`Publicar ${e.etiqueta}`}>
          {pendiente ? "Publicando…" : "Publicar"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="col-span-full text-xs text-red-600">
          {error}
        </p>
      )}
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
    <details className="rounded-xl border bg-card px-4 py-2.5 text-sm">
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
