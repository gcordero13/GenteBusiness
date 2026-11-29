"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ImageOff, Minus, Plus, Search, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { mostrarGuardado } from "@/components/Guardado";
import type { SupplyArticleRow } from "./articulos/actions";
import { createSupplyRequest, type ApproverOption } from "./actions";

interface CartItem {
  articleId: string;
  name: string;
  unit: string;
  imageUrl: string | null;
  qty: number;
}

const ALL_CATEGORY = "__todas__";

function Stepper({
  qty,
  onChange,
  name,
  size = "md",
}: {
  qty: number;
  onChange: (qty: number) => void;
  name: string;
  size?: "sm" | "md";
}) {
  const boton = size === "md" ? "size-9" : "size-8";
  return (
    <div className="flex items-center overflow-hidden rounded-lg border border-[#036E6C]/60 bg-background">
      <button
        type="button"
        aria-label={qty <= 1 ? `Quitar ${name}` : `Uno menos de ${name}`}
        onClick={() => onChange(qty - 1)}
        className={cn("flex items-center justify-center text-[#036E6C] hover:bg-[#04B1AF]/10", boton)}
      >
        {qty <= 1 ? <Trash2 className="size-3.5" /> : <Minus className="size-4" />}
      </button>
      <span className="min-w-7 text-center text-sm font-bold tabular-nums text-[#036E6C]">{qty}</span>
      <button
        type="button"
        aria-label={`Uno más de ${name}`}
        onClick={() => onChange(qty + 1)}
        className={cn("flex items-center justify-center text-[#036E6C] hover:bg-[#04B1AF]/10", boton)}
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

// Catalog + "Mi solicitud" (redesign approved by the user 2026-11-29):
// "Agregar" turns into a − / + on the card, quantities are adjusted right
// in the request, and on phones a bar at the bottom jumps to it.
export function SupplyRequestForm({
  articles,
  approvers,
}: {
  articles: SupplyArticleRow[];
  approvers: ApproverOption[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(ALL_CATEGORY);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [approverId, setApproverId] = useState(approvers[0]?.id ?? "");
  const [notes, setNotes] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of articles) if (a.category) counts.set(a.category, (counts.get(a.category) ?? 0) + 1);
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((a) => {
      const matchesQuery = !q || a.name.toLowerCase().includes(q) || a.code.toLowerCase().includes(q);
      const matchesCategory = category === ALL_CATEGORY || a.category === category;
      return matchesQuery && matchesCategory;
    });
  }, [articles, query, category]);

  const qtyById = useMemo(() => new Map(cart.map((c) => [c.articleId, c.qty])), [cart]);
  const totalUnidades = cart.reduce((t, c) => t + c.qty, 0);

  function setQty(article: { id: string; name: string; unit: string; imageUrl: string | null }, qty: number) {
    setCart((prev) => {
      if (qty <= 0) return prev.filter((c) => c.articleId !== article.id);
      if (prev.some((c) => c.articleId === article.id)) {
        return prev.map((c) => (c.articleId === article.id ? { ...c, qty } : c));
      }
      return [...prev, { articleId: article.id, name: article.name, unit: article.unit, imageUrl: article.imageUrl, qty }];
    });
  }

  const selectedApprover = approvers.find((a) => a.id === approverId) ?? null;

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await createSupplyRequest({
        items: cart.map((c) => ({ articleId: c.articleId, qty: c.qty })),
        approverAppUserId: approverId,
        notes,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      setCart([]);
      setNotes("");
      setReviewOpen(false);
      mostrarGuardado("Solicitud enviada");
      router.refresh();
    });
  }

  function chip(key: string, label: string, n: number) {
    const activo = category === key;
    return (
      <button
        key={key}
        type="button"
        aria-pressed={activo}
        onClick={() => setCategory(key)}
        className={cn(
          "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] whitespace-nowrap transition-colors",
          activo
            ? "border-[#036E6C] bg-[#036E6C] font-semibold text-white"
            : "border-border bg-background font-medium text-foreground/85 hover:bg-muted",
        )}
      >
        {label}
        <span className={cn("text-[11px] font-bold tabular-nums", activo ? "text-white/85" : "text-muted-foreground")}>{n}</span>
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-3 pb-20 lg:flex-row lg:items-start lg:pb-0">
      {/* CATALOG */}
      <section aria-label="Catálogo" className="min-w-0 flex-1 space-y-3 rounded-2xl border bg-card p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-10 min-w-0 flex-[1_1_240px] items-center gap-2 rounded-lg border bg-background px-3 text-muted-foreground focus-within:border-[#04B1AF] sm:max-w-sm">
            <Search className="size-4 shrink-0" />
            <span className="sr-only">Buscar artículos</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar artículo o código"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
            />
          </label>
          <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            {chip(ALL_CATEGORY, "Todas", articles.length)}
            {categories.map(([c, n]) => chip(c, c, n))}
          </div>
        </div>

        {filteredArticles.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">No hay artículos que coincidan.</p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filteredArticles.map((a) => {
              const qty = qtyById.get(a.id) ?? 0;
              return (
                <div
                  key={a.id}
                  className={cn(
                    "flex gap-3 rounded-xl border p-2.5 transition-colors sm:flex-col",
                    qty > 0 ? "border-[#04B1AF]/50 bg-[#04B1AF]/[0.05]" : "bg-card",
                  )}
                >
                  <div className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted sm:h-28 sm:w-full">
                    {a.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.imageUrl} alt="" className="size-full object-contain p-1.5" />
                    ) : (
                      <ImageOff className="size-5 text-muted-foreground" />
                    )}
                    {qty > 0 && (
                      <span className="absolute top-1.5 right-1.5 hidden items-center gap-1 rounded-full bg-[#036E6C] px-2 py-0.5 text-xs font-semibold text-white sm:inline-flex">
                        <Check className="size-3" strokeWidth={3} />
                        {qty}
                      </span>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-2 sm:flex-col sm:items-stretch">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{a.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {a.unit} · {a.code}
                      </p>
                    </div>
                    {qty > 0 ? (
                      <Stepper qty={qty} onChange={(n) => setQty(a, n)} name={a.name} />
                    ) : (
                      <Button
                        onClick={() => setQty(a, 1)}
                        className="h-9 shrink-0 gap-1 bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
                        aria-label={`Agregar ${a.name}`}
                      >
                        <Plus className="size-4" />
                        <span className="hidden sm:inline">Agregar</span>
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* MI SOLICITUD */}
      <aside
        id="mi-solicitud"
        aria-label="Mi solicitud"
        className="flex w-full scroll-mt-4 flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm lg:sticky lg:top-4 lg:w-[350px] lg:shrink-0"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">Mi solicitud</h2>
          <span className="text-[13px] text-muted-foreground">
            {cart.length} {cart.length === 1 ? "artículo" : "artículos"}
          </span>
        </div>

        {cart.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Agrega artículos del catálogo para empezar.</p>
        ) : (
          <div className="max-h-[22rem] divide-y overflow-y-auto">
            {cart.map((item) => (
              <div key={item.articleId} className="flex items-center gap-2.5 py-2">
                <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.imageUrl} alt="" className="size-full object-contain p-1" />
                  ) : (
                    <ImageOff className="size-3.5 text-muted-foreground" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{item.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.unit}</span>
                </span>
                <Stepper
                  size="sm"
                  qty={item.qty}
                  name={item.name}
                  onChange={(n) => setQty({ id: item.articleId, name: item.name, unit: item.unit, imageUrl: item.imageUrl }, n)}
                />
              </div>
            ))}
          </div>
        )}

        {approvers.length === 0 ? (
          <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
            No tienes un supervisor en la Agenda de contactos. Pide que te asignen uno antes de enviar.
          </p>
        ) : (
          <label className="flex items-center gap-2.5 rounded-xl border border-[#04B1AF]/25 bg-[#04B1AF]/[0.05] px-3 py-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#036E6C] text-xs font-bold text-white">
              {(selectedApprover?.name ?? "?")
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((p) => p[0])
                .join("")
                .toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-foreground/70">La aprueba</span>
              {approvers.length === 1 ? (
                <span className="block truncate text-sm font-semibold">{selectedApprover?.name}</span>
              ) : (
                <select
                  value={approverId}
                  onChange={(e) => setApproverId(e.target.value)}
                  className="w-full truncate bg-transparent text-sm font-semibold outline-none"
                  aria-label="Quién aprueba"
                >
                  {approvers.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
            </span>
          </label>
        )}

        <label className="space-y-1">
          <span className="block text-xs font-semibold text-muted-foreground">Observaciones (opcional)</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full resize-none rounded-lg border border-input bg-background p-2 text-sm"
          />
        </label>

        <Button
          onClick={() => cart.length > 0 && setReviewOpen(true)}
          disabled={cart.length === 0 || approvers.length === 0}
          className="h-11 w-full gap-2 bg-[#036E6C] text-[15px] text-white hover:bg-[#036E6C]/90"
        >
          <Send className="size-4" />
          Revisar y enviar
        </Button>
        {selectedApprover && (
          <p className="text-center text-xs text-muted-foreground">
            Va a {selectedApprover.name} y, cuando la apruebe, pasa a despacho.
          </p>
        )}
      </aside>

      {/* Phones: jump to "Mi solicitud" */}
      {cart.length > 0 && (
        <a
          href="#mi-solicitud"
          className="fixed inset-x-4 bottom-4 z-30 flex h-14 items-center justify-between rounded-2xl bg-[#036E6C] px-4 text-white shadow-lg shadow-[#036E6C]/30 lg:hidden"
        >
          <span className="flex items-center gap-2.5">
            <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-white/20 px-2 text-sm font-bold tabular-nums">
              {totalUnidades}
            </span>
            <span className="text-[15px] font-semibold">Ver mi solicitud</span>
          </span>
          <span aria-hidden="true" className="text-xl">
            ›
          </span>
        </a>
      )}

      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Revisa tu solicitud</DialogTitle>
          </DialogHeader>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <p className="text-xs text-muted-foreground">
            Verifica los artículos y cantidades antes de enviarla. No podrás agregar más hasta el próximo mes, salvo una
            excepción autorizada.
          </p>
          <div className="space-y-2.5 rounded-xl border p-3">
            {cart.map((item) => (
              <div key={item.articleId} className="flex items-center justify-between text-sm">
                <div>
                  <p className="font-medium text-foreground">{item.name}</p>
                  <p className="text-xs text-muted-foreground">{item.unit}</p>
                </div>
                <span className="font-semibold text-[#036E6C]">×{item.qty}</span>
              </div>
            ))}
          </div>
          <div className="space-y-1.5 rounded-xl bg-muted/50 p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">La aprueba</span>
              <span className="font-medium text-foreground">{selectedApprover?.name ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-muted-foreground">Observaciones</span>
              <span className="text-right font-medium text-foreground">{notes.trim() || "—"}</span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewOpen(false)} disabled={isPending} className="flex-1">
              Volver a editar
            </Button>
            <Button onClick={submit} disabled={isPending} className="flex-1 bg-[#036E6C] text-white hover:bg-[#036E6C]/90">
              {isPending ? "Enviando…" : "Confirmar y enviar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
