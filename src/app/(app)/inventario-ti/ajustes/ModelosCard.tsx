"use client";

import { useRef, useState } from "react";
import { Boxes, Camera, ImageOff, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { comprimirImagen } from "@/lib/comprimirImagen";
import type { Categoria, Modelo } from "@/lib/inventario/tipos";
import { FotoModelo } from "../FotoModelo";
import { SELECT_CLASES, Tarjeta, enUso, useAccion } from "./comun";
import { borrarModelo, guardarModelo, quitarFotoModelo, subirFotoModelo } from "./modelosActions";

// The catalog of models (user, 2026-12-01): "Quiero que los modelos se
// puedan crear para estandarizar y que se pueda colocar una foto al modelo
// para que se pueda ver en el acuse". Assets pick a model from here, and the
// model's photo is printed next to the equipment on the acuse de entrega.

/** Same cap as the server: photos are compressed first, so this is only a backstop. */
const MAX_FOTO_BYTES = 2 * 1024 * 1024;
const TIPOS_FOTO = /^image\/(jpeg|png|webp)$/;

interface Borrador {
  nombre: string;
  fabricante: string;
  categoriaId: string;
  numeroModelo: string;
  notas: string;
}

const VACIO: Borrador = { nombre: "", fabricante: "", categoriaId: "", numeroModelo: "", notas: "" };

function FormModelo({
  inicial,
  categorias,
  pendiente,
  onGuardar,
  onCancelar,
}: {
  inicial: Borrador;
  categorias: Categoria[];
  pendiente: boolean;
  onGuardar: (b: Borrador) => void;
  onCancelar: () => void;
}) {
  const [b, setB] = useState(inicial);
  const poner = (k: keyof Borrador) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setB((v) => ({ ...v, [k]: e.target.value }));
  return (
    <div className="grid gap-2 rounded-xl border border-dashed p-3 sm:grid-cols-2">
      <Input aria-label="Nombre del modelo" placeholder="Nombre del modelo *" value={b.nombre} onChange={poner("nombre")} />
      <Input aria-label="Fabricante" placeholder="Fabricante" value={b.fabricante} onChange={poner("fabricante")} />
      <select aria-label="Categoría del modelo" className={SELECT_CLASES} value={b.categoriaId} onChange={poner("categoriaId")}>
        <option value="">Sin categoría</option>
        {categorias.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
          </option>
        ))}
      </select>
      <Input aria-label="Número de modelo" placeholder="N.º de modelo" value={b.numeroModelo} onChange={poner("numeroModelo")} />
      <textarea
        aria-label="Notas del modelo"
        placeholder="Notas"
        className="min-h-14 w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm sm:col-span-2 dark:bg-input/30"
        value={b.notas}
        onChange={poner("notas")}
      />
      <div className="flex justify-end gap-1 sm:col-span-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancelar} disabled={pendiente}>
          <X aria-hidden />
          Cancelar
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={pendiente || !b.nombre.trim()}
          onClick={() => onGuardar(b)}
          className="bg-[#04B1AF] text-white hover:bg-[#036E6C]"
        >
          <Save aria-hidden />
          Guardar modelo
        </Button>
      </div>
    </div>
  );
}

function FilaModelo({
  modelo,
  categoria,
  pendiente,
  onEditar,
  onBorrar,
  onFoto,
  onQuitarFoto,
}: {
  modelo: Modelo;
  categoria: Categoria | undefined;
  pendiente: boolean;
  onEditar: () => void;
  onBorrar: () => void;
  onFoto: (f: File) => void;
  onQuitarFoto: () => void;
}) {
  const archivo = useRef<HTMLInputElement>(null);
  const detalle = [modelo.fabricante, categoria?.nombre, modelo.numeroModelo && `N.º ${modelo.numeroModelo}`].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5 sm:flex-nowrap">
      <FotoModelo url={modelo.fotoUrl} icono={categoria?.icono ?? "otro"} nombre={modelo.nombre} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{modelo.nombre}</p>
        {detalle && <p className="truncate text-xs text-muted-foreground">{detalle}</p>}
        <p className="text-xs text-muted-foreground">{modelo.activos ? enUso(modelo.activos) : "Sin equipos"}</p>
      </div>
      <div className="flex w-full flex-wrap justify-end gap-1 sm:w-auto sm:flex-nowrap">
        <input
          ref={archivo}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          aria-label={`Foto de ${modelo.nombre}`}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onFoto(f);
          }}
        />
        <Button type="button" size="sm" variant="outline" disabled={pendiente} onClick={() => archivo.current?.click()}>
          <Camera aria-hidden />
          {modelo.fotoUrl ? "Cambiar foto" : "Subir foto"}
        </Button>
        {modelo.fotoUrl && (
          <Button type="button" size="sm" variant="ghost" disabled={pendiente} onClick={onQuitarFoto} aria-label={`Quitar foto de ${modelo.nombre}`}>
            <ImageOff aria-hidden />
            Quitar foto
          </Button>
        )}
        <Button type="button" size="icon-sm" variant="ghost" disabled={pendiente} aria-label={`Editar ${modelo.nombre}`} title="Editar modelo" onClick={onEditar}>
          <Pencil aria-hidden />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          disabled={pendiente || modelo.activos > 0}
          title={modelo.activos > 0 ? "Hay equipos con este modelo" : "Borrar modelo"}
          aria-label={`Borrar ${modelo.nombre}`}
          onClick={onBorrar}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
    </li>
  );
}

export function ModelosCard({ modelos, categorias }: { modelos: Modelo[]; categorias: Categoria[] }) {
  const { pendiente, error, setError, correr } = useAccion();
  /** The model being edited, "nuevo" for the add form, or null. */
  const [editando, setEditando] = useState<string | null>(null);
  const categoriaDe = (id: string | null) => categorias.find((c) => c.id === id);

  function guardar(b: Borrador, id?: string) {
    if (!b.nombre.trim()) return setError("Escribe el nombre del modelo.");
    const datos = { nombre: b.nombre, fabricante: b.fabricante, categoriaId: b.categoriaId || null, numeroModelo: b.numeroModelo, notas: b.notas };
    correr(() => guardarModelo(id ? { id, ...datos } : datos), () => setEditando(null));
  }

  function subirFoto(m: Modelo, file: File) {
    if (!TIPOS_FOTO.test(file.type)) return setError("La foto debe ser JPG, PNG o WebP.");
    correr(
      async () => {
        // Phone photos are several MB; Server Actions take 4 MB at most and
        // the act only needs a thumbnail, so it goes up as an ~800 px JPEG.
        const comprimida = await comprimirImagen(file, 800, 0.85);
        if (comprimida.size > MAX_FOTO_BYTES) return { error: "La foto pesa más de 2 MB incluso comprimida. Prueba con otra." };
        return subirFotoModelo(m.id, comprimida);
      },
      undefined,
      "Foto guardada",
    );
  }

  return (
    <Tarjeta
      icono={<Boxes className="size-4" aria-hidden />}
      titulo="Modelos"
      descripcion="Crea los modelos una vez y elígelos en cada equipo, así todos se llaman igual."
      error={error}
    >
      <p className="-mt-2 mb-3 inline-flex items-center gap-1.5 text-xs text-[#036E6C] dark:text-[#5fd6c6]">
        <Camera className="size-3.5" aria-hidden />
        La foto del modelo aparece en el acuse de entrega.
      </p>
      {modelos.length === 0 && editando !== "nuevo" && <p className="py-2 text-sm text-muted-foreground">Todavía no hay modelos.</p>}
      <ul className="divide-y">
        {modelos.map((m) =>
          editando === m.id ? (
            <li key={m.id} className="py-2.5">
              <FormModelo
                inicial={{
                  nombre: m.nombre,
                  fabricante: m.fabricante ?? "",
                  categoriaId: m.categoriaId ?? "",
                  numeroModelo: m.numeroModelo ?? "",
                  notas: m.notas ?? "",
                }}
                categorias={categorias}
                pendiente={pendiente}
                onGuardar={(b) => guardar(b, m.id)}
                onCancelar={() => setEditando(null)}
              />
            </li>
          ) : (
            <FilaModelo
              key={m.id}
              modelo={m}
              categoria={categoriaDe(m.categoriaId)}
              pendiente={pendiente}
              onEditar={() => {
                setError(null);
                setEditando(m.id);
              }}
              onBorrar={() => {
                if (confirm(`¿Borrar el modelo "${m.nombre}"?`)) correr(() => borrarModelo(m.id), undefined, "Borrado");
              }}
              onFoto={(f) => subirFoto(m, f)}
              onQuitarFoto={() => correr(() => quitarFotoModelo(m.id), undefined, "Foto quitada")}
            />
          ),
        )}
      </ul>
      {editando === "nuevo" ? (
        <div className="mt-3">
          <FormModelo inicial={VACIO} categorias={categorias} pendiente={pendiente} onGuardar={(b) => guardar(b)} onCancelar={() => setEditando(null)} />
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-3"
          disabled={pendiente}
          onClick={() => {
            setError(null);
            setEditando("nuevo");
          }}
        >
          <Plus aria-hidden />
          Nuevo modelo
        </Button>
      )}
    </Tarjeta>
  );
}
