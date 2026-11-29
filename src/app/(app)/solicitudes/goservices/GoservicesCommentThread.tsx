"use client";

import { useEffect, useState, useTransition } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { iniciales } from "@/lib/goservicesLista";
import { listGoservicesComments, addGoservicesComment, type GoservicesCommentRow } from "./actions";
import { mostrarGuardado } from "@/components/Guardado";

function autor(c: GoservicesCommentRow): string {
  return c.authorName ?? c.authorEmail.split("@")[0];
}

// The ticket's conversation, as a chat. `fill` = it has its own column (the
// wide Lista view) and stretches to its height with the box to write pinned
// at the bottom; otherwise it sits under the detail with a bounded height.
export function GoservicesCommentThread({
  requestId,
  canComment,
  fill = false,
}: {
  requestId: string;
  canComment: boolean;
  fill?: boolean;
}) {
  const [comments, setComments] = useState<GoservicesCommentRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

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

  function onSubmit() {
    setError(null);
    startTransition(async () => {
      const result = await addGoservicesComment(requestId, body);
      if (result.error) {
        setError(result.error);
        return;
      }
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
                <p
                  className={cn(
                    "rounded-xl px-3 py-2 text-sm leading-snug break-words whitespace-pre-wrap",
                    c.mine ? "rounded-tr-sm bg-[#04B1AF]/12" : "rounded-tl-sm bg-muted",
                  )}
                >
                  {c.body}
                </p>
              </div>
            </div>
          ))
        )}
      </div>

      {canComment && (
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
          <div className="flex items-center justify-end gap-2">
            {error && <p className="text-xs text-red-600">{error}</p>}
            <Button
              type="button"
              size="sm"
              disabled={isPending || !body.trim()}
              className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
              onClick={onSubmit}
            >
              <Send className="size-3.5" />
              Enviar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
