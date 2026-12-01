"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { MapPin, Plus, Save, Tags, Trash2, Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { mostrarGuardado } from "@/components/Guardado";
import type { Categoria, Ubicacion } from "@/lib/inventario/tipos";
import { IconoActivo } from "../piezas";
import { borrarCategoria, borrarUbicacion, guardarCategoria, guardarUbicacion } from "./actions";

// Ajustes of the IT inventory (can_manage): categories with their useful
// life and icon, and locations with the one IT storeroom. Each row saves on
// its own so a typo in one doesn't hold back the others.

export const ICONOS_CATEGORIA: { valor: string; label: string }[] = [
  { valor: "laptop", label: "Laptop" },
  { valor: "desktop", label: "Desktop" },
  { valor: "monitor", label: "Monitor" },
  { valor: "telefono", label: "Teléfono IP" },
  { valor: "celular", label: "Celular" },
  { valor: "tablet", label: "Tablet" },
  { valor: "impresora", label: "Impresora" },
  { valor: "red", label: "Red" },
  { valor: "energia", label: "Energía" },
  { valor: "gps", label: "GPS" },
  { valor: "otro", label: "Otro" },
];

type Resultado = { error?: string };

/** Runs a server action, shows its error in the card and the "Guardado" pill on success. */
function useAccion() {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function correr(accion: () => Promise<Resultado>, alTerminar?: () => void, aviso = "Guardado") {
    setError(null);
    iniciar(async () => {
      const r = await accion();
      if (r.error) {
        setError(r.error);
        return;
      }
      mostrarGuardado(aviso);
      alTerminar?.();
    });
  }
  return { pendiente, error, setError, correr };
}

const SELECT_CLASES =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

function Tarjeta({ icono, titulo, descripcion, error, children }: { icono: React.ReactNode; titulo: string; descripcion: string; error: string | null; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]">{icono}</span>
        <div className="min-w-0">
          <h2 className="font-semibold">{titulo}</h2>
          <p className="text-sm text-muted-foreground">{descripcion}</p>
        </div>
      </div>
      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
      {children}
    </section>
  );
}

const enUso = (n: number) => (n === 1 ? "1 equipo" : `${n} equipos`);

// ── Categorías ───────────────────────────────────────────────────────────

/** Months as typed, or an error when it isn't a whole number 0-240 (the server checks again). */
function leerVidaUtil(texto: string): number | string {
  const n = Number(texto);
  if (texto.trim() === "" || !Number.isInteger(n) || n < 0 || n > 240) return "La vida útil debe ser un número entero de meses entre 0 y 240.";
  return n;
}

function FilaCategoria({
  categoria,
  uso,
  pendiente,
  onGuardar,
  onBorrar,
  onError,
}: {
  categoria: Categoria;
  uso: number;
  pendiente: boolean;
  onGuardar: (c: { id: string; nombre: string; vidaUtilMeses: number; icono: string }) => void;
  onBorrar: (c: Categoria) => void;
  onError: (e: string) => void;
}) {
  const [nombre, setNombre] = useState(categoria.nombre);
  const [vida, setVida] = useState(String(categoria.vidaUtilMeses));
  const [icono, setIcono] = useState(categoria.icono);
  const cambiado = nombre !== categoria.nombre || vida !== String(categoria.vidaUtilMeses) || icono !== categoria.icono;

  function guardar() {
    const meses = leerVidaUtil(vida);
    if (typeof meses === "string") return onError(meses);
    onGuardar({ id: categoria.id, nombre, vidaUtilMeses: meses, icono });
  }

  return (
    <li className="grid grid-cols-[auto_1fr] items-center gap-2 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_6.5rem_9rem_auto]">
      <IconoActivo icono={icono} />
      <div className="min-w-0">
        <Input aria-label="Nombre de la categoría" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <p className="mt-0.5 text-xs text-muted-foreground">{uso ? enUso(uso) : "Sin equipos"}</p>
      </div>
      <label className="col-span-2 flex items-center gap-2 text-xs text-muted-foreground sm:col-span-1 sm:block">
        <span className="sm:sr-only">Vida útil (meses)</span>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={240}
          step={1}
          aria-label={`Vida útil (meses) de ${categoria.nombre}`}
          value={vida}
          onChange={(e) => setVida(e.target.value)}
        />
      </label>
      <select aria-label={`Icono de ${categoria.nombre}`} className={`${SELECT_CLASES} col-span-2 sm:col-span-1`} value={icono} onChange={(e) => setIcono(e.target.value)}>
        {ICONOS_CATEGORIA.map((i) => (
          <option key={i.valor} value={i.valor}>
            {i.label}
          </option>
        ))}
      </select>
      <div className="col-span-2 flex justify-end gap-1 sm:col-span-1">
        <Button type="button" size="sm" disabled={!cambiado || pendiente} onClick={guardar} className="bg-[#04B1AF] text-white hover:bg-[#036E6C]">
          <Save aria-hidden />
          Guardar
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={pendiente || uso > 0}
          title={uso > 0 ? "Hay equipos en esta categoría" : "Borrar categoría"}
          aria-label={`Borrar ${categoria.nombre}`}
          onClick={() => onBorrar(categoria)}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function Categorias({ categorias, uso }: { categorias: Categoria[]; uso: Record<string, number> }) {
  const { pendiente, error, setError, correr } = useAccion();
  const [nombre, setNombre] = useState("");
  const [vida, setVida] = useState("36");
  const [icono, setIcono] = useState("otro");

  function agregar() {
    if (!nombre.trim()) return setError("Escribe el nombre de la categoría.");
    const meses = leerVidaUtil(vida);
    if (typeof meses === "string") return setError(meses);
    correr(
      () => guardarCategoria({ nombre, vidaUtilMeses: meses, icono }),
      () => {
        setNombre("");
        setVida("36");
        setIcono("otro");
      },
    );
  }

  return (
    <Tarjeta
      icono={<Tags className="size-4" aria-hidden />}
      titulo="Categorías"
      descripcion="La vida útil se usa para el valor en libros (depreciación lineal). Con 0 meses se usan 36."
      error={error}
    >
      <div className="hidden grid-cols-[auto_minmax(0,1fr)_6.5rem_9rem_auto] gap-2 border-b pb-1.5 text-xs font-medium text-muted-foreground sm:grid">
        <span className="w-8" />
        <span>Nombre</span>
        <span>Vida útil (meses)</span>
        <span>Icono</span>
        <span className="w-[7.5rem]" />
      </div>
      <ul className="divide-y">
        {categorias.map((c) => (
          // Keyed by the saved values: after a save the row starts over from what the server has.
          <FilaCategoria
            key={`${c.id}:${c.nombre}:${c.vidaUtilMeses}:${c.icono}`}
            categoria={c}
            uso={uso[c.id] ?? 0}
            pendiente={pendiente}
            onError={setError}
            onGuardar={(datos) => correr(() => guardarCategoria(datos))}
            onBorrar={(cat) => {
              if (confirm(`¿Borrar la categoría "${cat.nombre}"?`)) correr(() => borrarCategoria(cat.id), undefined, "Borrada");
            }}
          />
        ))}
      </ul>
      <div className="mt-3 grid grid-cols-[1fr_6.5rem] gap-2 rounded-xl border border-dashed p-3 sm:grid-cols-[minmax(0,1fr)_6.5rem_9rem_auto]">
        <Input aria-label="Nueva categoría" placeholder="Nueva categoría" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <Input type="number" inputMode="numeric" min={0} max={240} step={1} aria-label="Vida útil (meses) de la nueva categoría" value={vida} onChange={(e) => setVida(e.target.value)} />
        <select aria-label="Icono de la nueva categoría" className={SELECT_CLASES} value={icono} onChange={(e) => setIcono(e.target.value)}>
          {ICONOS_CATEGORIA.map((i) => (
            <option key={i.valor} value={i.valor}>
              {i.label}
            </option>
          ))}
        </select>
        <Button type="button" size="sm" variant="outline" disabled={pendiente} onClick={agregar} className="h-8">
          <Plus aria-hidden />
          Agregar
        </Button>
      </div>
    </Tarjeta>
  );
}

// ── Ubicaciones ──────────────────────────────────────────────────────────

function FilaUbicacion({
  ubicacion,
  uso,
  esAlmacen,
  pendiente,
  onGuardar,
  onMarcarAlmacen,
  onBorrar,
}: {
  ubicacion: Ubicacion;
  uso: number;
  esAlmacen: boolean;
  pendiente: boolean;
  onGuardar: (nombre: string) => void;
  onMarcarAlmacen: () => void;
  onBorrar: () => void;
}) {
  const [nombre, setNombre] = useState(ubicacion.nombre);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
      <div className="min-w-0">
        <Input aria-label="Nombre de la ubicación" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <p className="mt-0.5 text-xs text-muted-foreground">{uso ? enUso(uso) : "Sin equipos"}</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="radio"
          name="almacen-ti"
          className="size-4 accent-[#04B1AF]"
          aria-label={`Almacén de TI: ${ubicacion.nombre}`}
          checked={esAlmacen}
          disabled={pendiente}
          onChange={onMarcarAlmacen}
        />
        <span className="hidden sm:inline">Almacén de TI</span>
      </label>
      <div className="col-span-2 flex justify-end gap-1 sm:col-span-1">
        <Button
          type="button"
          size="sm"
          disabled={nombre === ubicacion.nombre || pendiente}
          onClick={() => onGuardar(nombre)}
          className="bg-[#04B1AF] text-white hover:bg-[#036E6C]"
        >
          <Save aria-hidden />
          Guardar
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={pendiente || uso > 0}
          title={uso > 0 ? "Hay equipos en esta ubicación" : "Borrar ubicación"}
          aria-label={`Borrar ${ubicacion.nombre}`}
          onClick={onBorrar}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function Ubicaciones({ ubicaciones, uso }: { ubicaciones: Ubicacion[]; uso: Record<string, number> }) {
  const { pendiente, error, setError, correr } = useAccion();
  const [nombre, setNombre] = useState("");
  // The radio moves right away while the save runs, then follows the
  // server's storeroom again (the old one if the save failed).
  const [almacenElegido, setAlmacenElegido] = useState<string | null>(null);
  const almacenServidor = ubicaciones.find((u) => u.esAlmacen)?.id ?? null;
  const almacen = almacenElegido ?? almacenServidor;

  function marcarAlmacen(u: Ubicacion) {
    setAlmacenElegido(u.id);
    setError(null);
    correr(async () => {
      const r = await guardarUbicacion({ id: u.id, nombre: u.nombre, esAlmacen: true });
      // On success the revalidated props already carry the new storeroom.
      setAlmacenElegido(null);
      return r;
    });
  }

  function agregar() {
    if (!nombre.trim()) return setError("Escribe el nombre de la ubicación.");
    correr(() => guardarUbicacion({ nombre, esAlmacen: false }), () => setNombre(""));
  }

  return (
    <Tarjeta
      icono={<MapPin className="size-4" aria-hidden />}
      titulo="Ubicaciones"
      descripcion="Dónde están los equipos. Los equipos devueltos a TI van al Almacén de TI."
      error={error}
    >
      <div className="hidden grid-cols-[minmax(0,1fr)_9rem_auto] gap-2 border-b pb-1.5 text-xs font-medium text-muted-foreground sm:grid">
        <span>Nombre</span>
        <span className="inline-flex items-center gap-1">
          <Warehouse className="size-3.5" aria-hidden />
          Almacén de TI
        </span>
        <span className="w-[7.5rem]" />
      </div>
      <ul className="divide-y">
        {ubicaciones.map((u) => (
          <FilaUbicacion
            key={`${u.id}:${u.nombre}`}
            ubicacion={u}
            uso={uso[u.id] ?? 0}
            esAlmacen={almacen === u.id}
            pendiente={pendiente}
            onGuardar={(n) => correr(() => guardarUbicacion({ id: u.id, nombre: n, esAlmacen: almacen === u.id }))}
            onMarcarAlmacen={() => marcarAlmacen(u)}
            onBorrar={() => {
              if (confirm(`¿Borrar la ubicación "${u.nombre}"?`)) correr(() => borrarUbicacion(u.id), undefined, "Borrada");
            }}
          />
        ))}
      </ul>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-xl border border-dashed p-3">
        <Input aria-label="Nueva ubicación" placeholder="Nueva ubicación" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <Button type="button" size="sm" variant="outline" disabled={pendiente} onClick={agregar} className="h-8">
          <Plus aria-hidden />
          Agregar
        </Button>
      </div>
    </Tarjeta>
  );
}

export function AjustesInventario({
  categorias,
  ubicaciones,
  usoCategorias,
  usoUbicaciones,
}: {
  categorias: Categoria[];
  ubicaciones: Ubicacion[];
  usoCategorias: Record<string, number>;
  usoUbicaciones: Record<string, number>;
}) {
  return (
    <div className="space-y-5">
      <div>
        <Link href="/inventario-ti" className="text-sm font-medium text-[#036E6C] hover:underline dark:text-[#5fd6c6]">
          ← Inventario de TI
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Ajustes del inventario</h1>
      </div>
      <Categorias categorias={categorias} uso={usoCategorias} />
      <Ubicaciones ubicaciones={ubicaciones} uso={usoUbicaciones} />
    </div>
  );
}
