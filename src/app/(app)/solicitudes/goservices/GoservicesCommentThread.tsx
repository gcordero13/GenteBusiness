"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Camera, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { iniciales } from "@/lib/goservicesLista";
import { comprimirImagen } from "@/lib/comprimirImagen";
import { listGoservicesComments, addGoservicesComment, type GoservicesCommentFoto, type GoservicesCommentRow } from "./actions";
import { mostrarGuardado } from "@/components/Guardado";

const MAX_FOTOS = 5;
/** Server Actions take at most 4 MB per request (next.config.ts). */
const MAX_TOTAL_BYTES = 3.8 * 1024 * 1024;

function autor(c: GoservicesCommentRow): string {
  return c.authorName ?? c.authorEmail.split("@")[0];
}

const urlFoto = (f: GoservicesCommentFoto) => `/api/goservices/attachment/${f.driveId}/${f.itemId}`;

interface FotoElegida {
  file: File;
  preview: string;
}

// The ticket's conversation, as a chat. Everyone who sees the ticket can
// write in it: the requester too (user, 2026-11-29), not only the assignee
// and the gestores, and attach photos as evidence, shrunk in the browser
// before uploading (user, 2026-11-30). `fill` = it has its own column (the
// wide Lista view) and stretches to its height with the box to write pinned
// at the bottom; otherwise it sits under the detail with a bounded height.
export function GoservicesCommentThread({ requestId, fill = false }: { requestId: string; fill?: boolean }) {
  const [comments, setComments] = useState<GoservicesCommentRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [body, setBody] = useState("");
  const [fotos, setFotos] = useState<FotoElegida[]>([]);
  const [fotoAbierta, setFotoAbierta] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const inputFotos = useRef<HTMLInputElement>(null);
  const previews = useRef<string[]>([]);

  async function refetch() {
    const rows = await listGoservicesComments(requestId);
    setComments(rows);
  }

  // Every place that renders the thread keys it by ticket, so a new ticket
  // mounts a fresh one that starts out "loading".
  useEffect(() => {
    let cancelled = false;
    listGoservicesComments(requestId).then((rows) => {
      if (!cancelled) {
        setComments(rows);
        setIsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [requestId]);

  // Previews are object URLs: free them when the thread goes away.
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  function elegirFotos(lista: FileList | null) {
    if (!lista) return;
    const nuevas = Array.from(lista).filter((f) => f.type.startsWith("image/"));
    const caben = nuevas.slice(0, MAX_FOTOS - fotos.length);
    setError(caben.length < nuevas.length ? `Puedes adjuntar hasta ${MAX_FOTOS} fotos por mensaje.` : null);
    const elegidas = caben.map((file) => ({ file, preview: URL.createObjectURL(file) }));
    previews.current.push(...elegidas.map((f) => f.preview));
    setFotos((prev) => [...prev, ...elegidas]);
  }

  function quitarFoto(i: number) {
    setFotos((prev) => {
      URL.revokeObjectURL(prev[i].preview);
      return prev.filter((_, j) => j !== i);
    });
  }

  function onSubmit() {
    setError(null);
    startTransition(async () => {
      const comprimidas = await Promise.all(fotos.map((f) => comprimirImagen(f.file)));
      if (comprimidas.reduce((total, f) => total + f.size, 0) > MAX_TOTAL_BYTES) {
        setError("Las fotos pesan demasiado juntas: envíalas en dos mensajes.");
        return;
      }
      const result = await addGoservicesComment(requestId, body, comprimidas);
      if (result.error) {
        setError(result.error);
        return;
      }
      fotos.forEach((f) => URL.revokeObjectURL(f.preview));
      setFotos([]);
      setBody("");
      mostrarGuardado("Comentario enviado");
      await refetch();
    });
  }

  return (
    <div className={cn("flex min-h-0 flex-col bg-card", fill && "h-full")}>
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <h2 className="text-[15px] font-bold">Conversación</h2>
        {!isLoading && (
          <span className="min-w-5 rounded-full bg-muted px-1.5 py-0.5 text-center text-xs font-semibold text-muted-foreground">
            {comments.length}
          </span>
        )}
      </div>

      <div className={cn("space-y-3.5 overflow-y-auto p-3.5", fill ? "min-h-0 flex-1" : "max-h-80")}>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Cargando comentarios…</p>
        ) : comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin comentarios todavía.</p>
        ) : (
          comments.map((c) => (
            <div key={c.id} className={cn("flex items-start gap-2", c.mine && "flex-row-reverse")}>
              <span
                title={c.authorEmail}
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                  c.mine ? "bg-[#036E6C] text-white" : "bg-[#04B1AF]/15 text-[#036E6C]",
                )}
              >
                {iniciales(autor(c).replace(/[._-]+/g, " "))}
              </span>
              <div className={cn("flex min-w-0 max-w-[85%] flex-col gap-1", c.mine && "items-end")}>
                <span className="text-xs text-muted-foreground">
                  {c.mine ? "Tú" : <strong className="font-semibold text-foreground">{autor(c)}</strong>} · {c.createdAtLabel}
                </span>
                {c.body && (
                  <p
                    className={cn(
                      "rounded-xl px-3 py-2 text-sm leading-snug break-words whitespace-pre-wrap",
                      c.mine ? "rounded-tr-sm bg-[#04B1AF]/12" : "rounded-tl-sm bg-muted",
                    )}
                  >
                    {c.body}
                  </p>
                )}
                {c.fotos.length > 0 && (
                  <div className={cn("flex flex-wrap gap-1.5", c.mine && "justify-end")}>
                    {c.fotos.map((f, i) => (
                      <button
                        key={f.itemId}
                        type="button"
                        onClick={() => setFotoAbierta(urlFoto(f))}
                        aria-label={`Ver foto ${i + 1} de ${autor(c)}`}
                        className="overflow-hidden rounded-lg border border-border transition-opacity hover:opacity-85"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- private SharePoint file behind our own route */}
                        <img src={urlFoto(f)} alt="" loading="lazy" className="size-20 object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="space-y-2 border-t border-border p-3">
        <label htmlFor={`comentario-${requestId}`} className="sr-only">
          Escribe un comentario
        </label>
        <textarea
          id={`comentario-${requestId}`}
          className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-[#04B1AF]"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Escribe un comentario…"
          rows={2}
          disabled={isPending}
        />
        {fotos.length > 0 && (
          <ul aria-label="Fotos por enviar" className="flex flex-wrap gap-1.5">
            {fotos.map((f, i) => (
              <li key={f.preview} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- local preview (object URL) */}
                <img src={f.preview} alt={f.file.name} className="size-14 rounded-lg border border-border object-cover" />
                <button
                  type="button"
                  onClick={() => quitarFoto(i)}
                  disabled={isPending}
                  aria-label={`Quitar ${f.file.name}`}
                  className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-foreground text-background shadow"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center justify-end gap-2">
          <input
            ref={inputFotos}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label="Adjuntar fotos"
            onChange={(e) => {
              elegirFotos(e.target.files);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isPending || fotos.length >= MAX_FOTOS}
            onClick={() => inputFotos.current?.click()}
            className="mr-auto gap-1.5"
          >
            <Camera className="size-3.5" />
            Foto
          </Button>
          {error && <p className="text-xs text-red-600">{error}</p>}
          <Button
            type="button"
            size="sm"
            disabled={isPending || (!body.trim() && fotos.length === 0)}
            className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
            onClick={onSubmit}
          >
            <Send className="size-3.5" />
            {isPending && fotos.length > 0 ? "Enviando…" : "Enviar"}
          </Button>
        </div>
      </div>

      <Dialog open={fotoAbierta !== null} onOpenChange={(open) => !open && setFotoAbierta(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Foto de la conversación</DialogTitle>
          </DialogHeader>
          {fotoAbierta && (
            // eslint-disable-next-line @next/next/no-img-element -- private SharePoint file behind our own route
            <img src={fotoAbierta} alt="Foto de la conversación" className="max-h-[75vh] w-full object-contain" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
