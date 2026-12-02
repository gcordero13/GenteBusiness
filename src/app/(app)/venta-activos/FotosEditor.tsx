"use client";

import { useState } from "react";
import { Camera, ChevronLeft, ChevronRight, GripVertical, ImagePlus, Plus, Star, Trash2 } from "lucide-react";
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

/** How far the browser got shrinking a batch of photos. */
export interface ProgresoFotos {
  hecho: number;
  total: number;
}

/**
 * Shrinks the chosen photos in the browser (1600 px JPEG, like the inventory
 * photos) and keeps the ones that fit: right type, at most 2 MB after
 * compression, and no more than `disponibles`. Returns why the others were
 * left out. `onProgreso` reports each photo done, since a phone takes a
 * moment per photo and a silent wait looks broken.
 */
export async function prepararFotos(
  archivos: File[],
  disponibles: number,
  onProgreso?: (p: ProgresoFotos) => void,
): Promise<{ listas: File[]; errores: string[] }> {
  const listas: File[] = [];
  const errores: string[] = [];
  const total = archivos.length;
  for (const [i, original] of archivos.entries()) {
    onProgreso?.({ hecho: i, total });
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
  onProgreso?.({ hecho: total, total });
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
 * The photo manager: a big drop zone while there are none, then a grid where
 * the cover is the large tile. Photos reorder by dragging (desktop) or with
 * the arrow and star buttons (keyboard, phones and screen readers, where
 * drag-and-drop doesn't work). Files can be dropped anywhere on it.
 * `accept="image/*"` lets a phone offer its camera next to the gallery.
 */
export function FotosEditor({
  fotos,
  onAgregar,
  onQuitar,
  onMover,
  ocupado = false,
  progreso = null,
  id = "fotos-venta",
}: {
  fotos: FotoEditable[];
  onAgregar: (archivos: File[]) => void;
  onQuitar: (foto: FotoEditable) => void;
  onMover: (desde: number, hasta: number) => void;
  ocupado?: boolean;
  /** While photos are being compressed. */
  progreso?: ProgresoFotos | null;
  id?: string;
}) {
  const [encima, setEncima] = useState(false);
  const [arrastrada, setArrastrada] = useState<number | null>(null);
  const [destino, setDestino] = useState<number | null>(null);
  const lleno = fotos.length >= MAX_FOTOS;
  const pendientes = progreso ? Math.max(0, Math.min(progreso.total - progreso.hecho, MAX_FOTOS - fotos.length)) : 0;

  function recibir(lista: FileList | null | undefined) {
    const archivos = Array.from(lista ?? []);
    if (archivos.length) onAgregar(archivos);
  }

  function terminarArrastre() {
    setArrastrada(null);
    setDestino(null);
  }

  // Files dropped from the computer; a photo being reordered is handled by its tile.
  const zonaArchivos = {
    onDragOver: (e: React.DragEvent) => {
      if (arrastrada !== null) return;
      e.preventDefault();
      setEncima(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (arrastrada !== null) return;
      e.preventDefault();
      setEncima(false);
      if (!ocupado && !lleno) recibir(e.dataTransfer?.files);
    },
  };

  const entrada = (
    <input
      id={id}
      type="file"
      multiple
      accept="image/*"
      aria-label="Agregar fotos"
      className="sr-only"
      disabled={ocupado || lleno}
      onChange={(e) => {
        recibir(e.target.files);
        // Cleared so picking the same photo again (after removing it) still fires a change.
        e.target.value = "";
      }}
    />
  );

  return (
    <div {...zonaArchivos} className="space-y-3">
      {entrada}
      {fotos.length === 0 && pendientes === 0 ? (
        <label
          htmlFor={id}
          className={cn(
            "group flex min-h-52 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors",
            encima ? "border-[#04B1AF] bg-[#04B1AF]/10" : "border-[#04B1AF]/35 bg-gradient-to-b from-[#04B1AF]/[0.07] to-transparent hover:border-[#04B1AF]/70 hover:bg-[#04B1AF]/[0.06]",
            ocupado && "pointer-events-none opacity-60",
          )}
        >
          <span
            className="flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#04B1AF] to-[#036E6C] text-white shadow-md shadow-[#036E6C]/25 transition-transform group-hover:scale-105"
            aria-hidden
          >
            <ImagePlus className="size-6" />
          </span>
          <span className="space-y-1">
            <span className="block text-[15px] font-semibold text-[#12264a] dark:text-white">{encima ? "Suelta las fotos aquí" : "Arrastra tus fotos aquí"}</span>
            <span className="block text-sm text-muted-foreground">
              o <span className={cn("font-semibold underline-offset-2 group-hover:underline", TEXTO_TEAL)}>elígelas en tu dispositivo</span>
              <span className="sm:hidden"> o tómalas con la cámara</span>
            </span>
          </span>
          <span className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="rounded-full bg-muted px-2 py-0.5">JPG, PNG o WebP</span>
            <span className="rounded-full bg-muted px-2 py-0.5">Hasta {MAX_FOTOS} fotos</span>
            <span className="rounded-full bg-muted px-2 py-0.5">Las reducimos automáticamente</span>
          </span>
        </label>
      ) : (
        <ol
          aria-label="Fotos"
          className={cn("grid grid-cols-2 gap-2.5 rounded-2xl transition-colors sm:grid-cols-5 xl:grid-cols-6", encima && "bg-[#04B1AF]/8 ring-2 ring-[#04B1AF] ring-offset-4 ring-offset-card")}
        >
          {fotos.map((f, i) => (
            <li
              key={f.key}
              draggable={!ocupado}
              onDragStart={(e) => {
                setArrastrada(i);
                if (e.dataTransfer) {
                  e.dataTransfer.effectAllowed = "move";
                  // Firefox only starts a drag that carries some data.
                  e.dataTransfer.setData("text/plain", String(i));
                }
              }}
              onDragOver={(e) => {
                if (arrastrada === null) return;
                e.preventDefault();
                setDestino(i);
              }}
              onDrop={(e) => {
                if (arrastrada === null) return;
                e.preventDefault();
                e.stopPropagation();
                if (arrastrada !== i) onMover(arrastrada, i);
                terminarArrastre();
              }}
              onDragEnd={terminarArrastre}
              className={cn(
                "group relative aspect-square overflow-hidden rounded-xl border bg-muted shadow-sm transition",
                i === 0 && "col-span-2 row-span-2",
                !ocupado && "cursor-grab active:cursor-grabbing",
                arrastrada === i && "opacity-40",
                destino === i && arrastrada !== i && "ring-2 ring-[#04B1AF] ring-offset-2 ring-offset-card",
              )}
            >
              {f.url && (
                // eslint-disable-next-line @next/next/no-img-element -- a local preview (blob:) or a short-lived signed URL
                <img src={f.url} alt={`Foto ${i + 1}: ${f.nombre}`} draggable={false} className="h-full w-full object-cover" />
              )}
              {i === 0 ? (
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-[#036E6C] px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                  <Star className="size-3 fill-current" aria-hidden />
                  Portada
                </span>
              ) : (
                <span className="absolute top-1.5 left-1.5 flex size-5 items-center justify-center rounded-full bg-black/55 text-[10px] font-semibold text-white tabular-nums" aria-hidden>
                  {i + 1}
                </span>
              )}
              <GripVertical className="absolute top-2 right-2 hidden size-4 text-white drop-shadow sm:block" aria-hidden />
              {/* Always visible (no hover on phones); the gradient keeps them readable over any photo. */}
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-0.5 bg-gradient-to-t from-black/70 via-black/35 to-transparent px-1 pt-5 pb-1">
                <span className="flex gap-0.5">
                  <BotonFoto etiqueta={`Mover foto ${i + 1} antes`} disabled={ocupado || i === 0} onClick={() => onMover(i, i - 1)}>
                    <ChevronLeft className="size-4" aria-hidden />
                  </BotonFoto>
                  <BotonFoto etiqueta={`Mover foto ${i + 1} después`} disabled={ocupado || i === fotos.length - 1} onClick={() => onMover(i, i + 1)}>
                    <ChevronRight className="size-4" aria-hidden />
                  </BotonFoto>
                  {i > 0 && (
                    <BotonFoto etiqueta={`Usar foto ${i + 1} como portada`} disabled={ocupado} onClick={() => onMover(i, 0)}>
                      <Star className="size-3.5" aria-hidden />
                    </BotonFoto>
                  )}
                </span>
                <BotonFoto etiqueta={`Quitar foto ${i + 1}`} disabled={ocupado} onClick={() => onQuitar(f)} peligro>
                  <Trash2 className="size-3.5" aria-hidden />
                </BotonFoto>
              </div>
            </li>
          ))}
          {Array.from({ length: pendientes }, (_, n) => (
            <li key={`pendiente-${n}`} aria-hidden className={cn("aspect-square animate-pulse rounded-xl bg-muted", fotos.length === 0 && n === 0 && "col-span-2 row-span-2")} />
          ))}
          {!lleno && (
            <li className="aspect-square">
              <label
                htmlFor={id}
                className={cn(
                  "flex h-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#04B1AF]/40 text-center text-xs font-medium transition-colors hover:border-[#04B1AF] hover:bg-[#04B1AF]/[0.06]",
                  TEXTO_TEAL,
                  ocupado && "pointer-events-none opacity-50",
                )}
              >
                <span className="flex size-8 items-center justify-center rounded-full bg-[#04B1AF]/12" aria-hidden>
                  <Plus className="size-4" />
                </span>
                Agregar
                <Camera className="size-3.5 opacity-60 sm:hidden" aria-hidden />
              </label>
            </li>
          )}
        </ol>
      )}

      {progreso && progreso.hecho < progreso.total && (
        <div role="status" className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            Preparando fotos… {Math.min(progreso.hecho + 1, progreso.total)} de {progreso.total}
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-[#04B1AF] transition-[width] duration-300" style={{ width: `${(progreso.hecho / progreso.total) * 100}%` }} />
          </div>
        </div>
      )}
      {fotos.length > 0 && (
        <p className="text-xs text-muted-foreground">
          <span className="font-semibold text-foreground tabular-nums">
            {fotos.length} de {MAX_FOTOS}
          </span>{" "}
          · arrastra para ordenar o usa las flechas; la primera es la portada del catálogo.
        </p>
      )}
    </div>
  );
}

function BotonFoto({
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
        "flex size-7 items-center justify-center rounded-full text-white transition-colors disabled:opacity-30",
        peligro ? "hover:bg-red-600" : "hover:bg-white/25",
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
