"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, ImagePlus, Trash2 } from "lucide-react";
import { comprimirImagen } from "@/lib/comprimirImagen";
import { cn } from "@/lib/utils";
import { MAX_FOTO_BYTES, MAX_FOTOS, TIPOS_FOTO } from "@/lib/venta/reglas";
import { FOCO, TEXTO_TEAL } from "./piezas";

// Venta de activos, Fase C (user, 2026-12-01): the photos of what is being
// sold. Used by the article form (photos still on this device, uploaded after
// publishing) and by the edit dialog (photos already stored).

/** One photo on screen: a local file waiting to upload, or a stored one (`id`). */
export interface FotoEditable {
  key: string;
  url: string;
  nombre: string;
  archivo?: File;
  id?: string;
}

/**
 * Shrinks the chosen photos in the browser (1600 px JPEG, like the inventory
 * photos) and keeps the ones that fit: right type, at most 2 MB after
 * compression, and no more than `disponibles`. Returns why the others were left out.
 */
export async function prepararFotos(archivos: File[], disponibles: number): Promise<{ listas: File[]; errores: string[] }> {
  const listas: File[] = [];
  const errores: string[] = [];
  for (const original of archivos) {
    if (!TIPOS_FOTO.includes(original.type)) {
      errores.push(`${original.name}: solo fotos JPG, PNG o WebP`);
      continue;
    }
    if (listas.length >= disponibles) {
      errores.push(`${original.name}: máximo ${MAX_FOTOS} fotos por publicación`);
      continue;
    }
    const archivo = await comprimirImagen(original, 1600, 0.82);
    if (archivo.size > MAX_FOTO_BYTES) {
      errores.push(`${original.name}: pesa más de 2 MB aun reducida`);
      continue;
    }
    listas.push(archivo);
  }
  return { listas, errores };
}

/** A preview URL for a local file; jsdom (tests) has no createObjectURL. */
export function urlLocal(archivo: File): string {
  return typeof URL.createObjectURL === "function" ? URL.createObjectURL(archivo) : "";
}

export function liberarUrl(url: string) {
  if (url.startsWith("blob:") && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
}

/**
 * Drop zone + picker and the thumbnails, reorderable with buttons (works from
 * the keyboard and on a phone, unlike drag-to-reorder). The first photo is the
 * catalog's cover.
 */
export function FotosEditor({
  fotos,
  onAgregar,
  onQuitar,
  onMover,
  ocupado = false,
  id = "fotos-venta",
}: {
  fotos: FotoEditable[];
  onAgregar: (archivos: File[]) => void;
  onQuitar: (foto: FotoEditable) => void;
  onMover: (desde: number, hasta: number) => void;
  ocupado?: boolean;
  id?: string;
}) {
  const [encima, setEncima] = useState(false);
  const lleno = fotos.length >= MAX_FOTOS;

  function recibir(lista: FileList | null | undefined) {
    const archivos = Array.from(lista ?? []);
    if (archivos.length) onAgregar(archivos);
  }

  return (
    <div className="space-y-3">
      {!lleno && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setEncima(true);
          }}
          onDragLeave={() => setEncima(false)}
          onDrop={(e) => {
            e.preventDefault();
            setEncima(false);
            if (!ocupado) recibir(e.dataTransfer?.files);
          }}
          className={cn(
            "flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors",
            encima ? "border-[#04B1AF] bg-[#04B1AF]/8" : "border-border bg-muted/20",
          )}
        >
          <span className="flex size-11 items-center justify-center rounded-2xl bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]" aria-hidden>
            <ImagePlus className="size-5" />
          </span>
          <p className="text-sm font-medium">Arrastra las fotos aquí</p>
          <p className="text-xs text-muted-foreground">
            o{" "}
            <label htmlFor={id} className={cn("cursor-pointer rounded font-semibold underline-offset-2 hover:underline focus-within:underline", TEXTO_TEAL)}>
              elígelas en tu dispositivo
            </label>{" "}
            · JPG, PNG o WebP · hasta {MAX_FOTOS} fotos
          </p>
          <input
            id={id}
            type="file"
            multiple
            accept={TIPOS_FOTO.join(",")}
            aria-label="Agregar fotos"
            className="sr-only"
            disabled={ocupado}
            onChange={(e) => {
              recibir(e.target.files);
              // Cleared so picking the same photo again (after removing it) still fires a change.
              e.target.value = "";
            }}
          />
        </div>
      )}

      {fotos.length > 0 && (
        <ol aria-label="Fotos" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {fotos.map((f, i) => (
            <li key={f.key} className="group relative overflow-hidden rounded-xl border bg-card shadow-sm">
              <div className="aspect-[4/3] bg-muted">
                {f.url && (
                  // eslint-disable-next-line @next/next/no-img-element -- a local preview (blob:) or a short-lived signed URL
                  <img src={f.url} alt={`Foto ${i + 1}: ${f.nombre}`} className="h-full w-full object-cover" />
                )}
              </div>
              {i === 0 && (
                <span className="absolute top-1.5 left-1.5 rounded-full bg-[#036E6C] px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm">Portada</span>
              )}
              <div className="flex items-center justify-between gap-1 border-t px-1.5 py-1">
                <span className="flex gap-0.5">
                  <BotonIcono etiqueta={`Mover foto ${i + 1} antes`} disabled={ocupado || i === 0} onClick={() => onMover(i, i - 1)}>
                    <ChevronLeft className="size-4" aria-hidden />
                  </BotonIcono>
                  <BotonIcono etiqueta={`Mover foto ${i + 1} después`} disabled={ocupado || i === fotos.length - 1} onClick={() => onMover(i, i + 1)}>
                    <ChevronRight className="size-4" aria-hidden />
                  </BotonIcono>
                </span>
                <BotonIcono etiqueta={`Quitar foto ${i + 1}`} disabled={ocupado} onClick={() => onQuitar(f)} peligro>
                  <Trash2 className="size-3.5" aria-hidden />
                </BotonIcono>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="text-xs text-muted-foreground">
        {fotos.length ? `${fotos.length} de ${MAX_FOTOS} fotos · la primera es la portada del catálogo.` : "Las fotos reales venden más: muestra el artículo de frente, de lado y sus detalles."}
      </p>
    </div>
  );
}

function BotonIcono({
  etiqueta,
  onClick,
  disabled,
  peligro = false,
  children,
}: {
  etiqueta: string;
  onClick: () => void;
  disabled?: boolean;
  peligro?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors disabled:opacity-30",
        peligro ? "hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40" : "hover:bg-muted hover:text-foreground",
        FOCO,
      )}
    >
      {children}
    </button>
  );
}

/** Moves one item of a list (for reordering photos). */
export function mover<T>(lista: T[], desde: number, hasta: number): T[] {
  if (hasta < 0 || hasta >= lista.length || desde === hasta) return lista;
  const copia = [...lista];
  const [item] = copia.splice(desde, 1);
  copia.splice(hasta, 0, item);
  return copia;
}
