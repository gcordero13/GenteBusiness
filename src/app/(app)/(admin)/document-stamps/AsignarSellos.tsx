"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search, ShieldCheck, Stamp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { getInitials } from "@/lib/contacts";
import { mostrarGuardado } from "@/components/Guardado";
import { setSealAssignments, type SealHolder } from "./asignaciones";
import type { SealWithUrl } from "./page";

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Who can use which seal (asked by the user 2026-11-29): the people whose
// role has Sellos y Firmas, each with the existing seals assigned to them.
export function AsignarSellos({ holders, seals }: { holders: SealHolder[]; seals: SealWithUrl[] }) {
  const [busqueda, setBusqueda] = useState("");
  const [editando, setEditando] = useState<SealHolder | null>(null);
  const sealById = useMemo(() => new Map(seals.map((s) => [s.id, s])), [seals]);

  const visibles = useMemo(() => {
    const q = normalizar(busqueda.trim());
    if (!q) return holders;
    return holders.filter((h) => normalizar(`${h.name} ${h.email} ${h.roleName ?? ""}`).includes(q));
  }, [holders, busqueda]);

  if (holders.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border bg-card p-10 text-center shadow-sm">
        <ShieldCheck className="size-8 text-muted-foreground/50" />
        <p className="max-w-md text-sm text-muted-foreground">
          Nadie tiene todavía el permiso de Sellos y Firmas. Dalo en Perfiles de rol y las personas aparecerán aquí para
          asignarles sus sellos.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Cada persona solo ve y usa los sellos que le asignes. Quien gestiona Sellos y Firmas los ve todos.
        </p>
        <label className="flex h-9 min-w-0 flex-[0_1_280px] items-center gap-2 rounded-lg border bg-background px-3 text-muted-foreground">
          <Search className="size-4 shrink-0" />
          <span className="sr-only">Buscar persona</span>
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar persona"
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
          />
        </label>
      </div>

      <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
        {visibles.map((h) => {
          const asignados = h.sealIds.map((id) => sealById.get(id)).filter((s): s is SealWithUrl => Boolean(s));
          return (
            <article key={h.appUserId} className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#04B1AF]/15 text-sm font-bold text-[#036E6C]">
                  {getInitials(h.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{h.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{h.email}</p>
                  {h.roleName && <p className="truncate text-xs text-muted-foreground">Perfil: {h.roleName}</p>}
                </div>
              </div>

              {h.manages ? (
                <p className="rounded-lg bg-[#04B1AF]/[0.07] px-3 py-2 text-xs text-[#036E6C]">
                  Gestiona Sellos y Firmas: ve todos los sellos.
                </p>
              ) : asignados.length === 0 ? (
                <p className="rounded-lg bg-orange-50 px-3 py-2 text-xs font-medium text-orange-800">
                  Sin sellos asignados: no puede sellar todavía.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {asignados.map((s) => (
                    <span key={s.id} className="inline-flex items-center gap-1.5 rounded-lg border bg-background py-1 pr-2 pl-1 text-xs">
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL */}
                      <img src={s.url} alt="" className="size-6 rounded object-contain" />
                      <span className="max-w-36 truncate font-medium">{s.name}</span>
                    </span>
                  ))}
                </div>
              )}

              {!h.manages && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-auto gap-1.5 self-start text-[#036E6C]"
                  onClick={() => setEditando(h)}
                  disabled={seals.length === 0}
                >
                  <Stamp className="size-3.5" />
                  {asignados.length === 0 ? "Asignar sellos" : "Cambiar sellos"}
                </Button>
              )}
            </article>
          );
        })}
      </div>

      <Dialog open={Boolean(editando)} onOpenChange={(o) => !o && setEditando(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {editando && <Seleccion key={editando.appUserId} holder={editando} seals={seals} onClose={() => setEditando(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Seleccion({ holder, seals, onClose }: { holder: SealHolder; seals: SealWithUrl[]; onClose: () => void }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [elegidos, setElegidos] = useState<Set<string>>(() => new Set(holder.sealIds));
  const [error, setError] = useState<string | null>(null);

  const porEmpresa = useMemo(() => {
    const grupos = new Map<string, SealWithUrl[]>();
    for (const s of seals) grupos.set(s.companyName || "Sin empresa", [...(grupos.get(s.companyName || "Sin empresa") ?? []), s]);
    return Array.from(grupos.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [seals]);

  function alternar(id: string) {
    setElegidos((prev) => {
      const nuevo = new Set(prev);
      if (nuevo.has(id)) nuevo.delete(id);
      else nuevo.add(id);
      return nuevo;
    });
  }

  function guardar() {
    setError(null);
    startTransition(async () => {
      const result = await setSealAssignments(holder.appUserId, Array.from(elegidos));
      if (result.error) {
        setError(result.error);
        return;
      }
      mostrarGuardado("Sellos asignados");
      onClose();
      router.refresh();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Sellos de {holder.name}</DialogTitle>
        <p className="text-sm text-muted-foreground">Marca los sellos que podrá usar.</p>
      </DialogHeader>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="space-y-4">
        {porEmpresa.map(([empresa, lista]) => (
          <div key={empresa} className="space-y-2">
            <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">{empresa}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {lista.map((s) => {
                const marcado = elegidos.has(s.id);
                return (
                  <label
                    key={s.id}
                    className={cn(
                      "relative flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition-colors",
                      marcado ? "border-[#036E6C] bg-[#04B1AF]/[0.08] ring-1 ring-[#036E6C]" : "hover:bg-muted/60",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={marcado}
                      onChange={() => alternar(s.id)}
                      className="absolute top-2 left-2 size-4 accent-[#036E6C]"
                    />
                    {/* eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL */}
                    <img src={s.url} alt="" className="h-16 w-full object-contain" />
                    <span className="line-clamp-2 text-xs font-medium">{s.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <DialogFooter>
        <span className="mr-auto self-center text-xs text-muted-foreground">
          {elegidos.size} {elegidos.size === 1 ? "sello elegido" : "sellos elegidos"}
        </span>
        <Button variant="outline" onClick={onClose} disabled={isPending}>
          Cancelar
        </Button>
        <Button onClick={guardar} disabled={isPending} className="bg-[#036E6C] text-white hover:bg-[#036E6C]/90">
          {isPending ? "Guardando…" : "Guardar"}
        </Button>
      </DialogFooter>
    </>
  );
}
