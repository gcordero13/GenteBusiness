"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { mostrarGuardado } from "@/components/Guardado";
import { deleteSeal, uploadSeal } from "./actions";
import type { SealWithUrl } from "./page";

interface Company {
  id: string;
  name: string;
}

// The company seals (managers only): upload a PNG for a company, or delete
// one. Who may use each seal is set in "Asignar a personas".
export function SealsManager({
  companies,
  seals,
}: {
  companies: Company[];
  seals: SealWithUrl[];
}) {
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? "");
  const [name, setName] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const porEmpresa = useMemo(() => {
    const grupos = new Map<string, SealWithUrl[]>();
    for (const s of seals) grupos.set(s.companyName || "Sin empresa", [...(grupos.get(s.companyName || "Sin empresa") ?? []), s]);
    return Array.from(grupos.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [seals]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setFileName(file?.name ?? null);
    if (file) setName(file.name.replace(/\.[^/.]+$/, ""));
  }

  function submit() {
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      setError("Selecciona un archivo PNG");
      return;
    }

    const formData = new FormData();
    formData.set("companyId", companyId);
    formData.set("name", name.trim());
    formData.set("file", file);

    startTransition(async () => {
      const result = await uploadSeal(formData);
      setError(result.error ?? null);
      if (!result.error) {
        setName("");
        setFileName(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        mostrarGuardado("Sello subido");
      }
    });
  }

  function remove(seal: SealWithUrl) {
    if (!confirm(`¿Eliminar el sello "${seal.name}"? Las personas que lo tienen asignado dejarán de verlo.`)) return;
    startTransition(async () => {
      const result = await deleteSeal(seal.id, seal.storagePath);
      if (result.error) setError(result.error);
      else mostrarGuardado("Sello eliminado");
    });
  }

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
      <section aria-label="Subir sello" className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm lg:w-[320px] lg:shrink-0">
        <h2 className="text-base font-bold">Subir un sello</h2>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="space-y-1">
          <span className="block text-xs font-semibold text-muted-foreground">Empresa</span>
          <Select value={companyId} onValueChange={(v) => setCompanyId(v ?? "")}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Empresa">
                {(value: string) => companies.find((c) => c.id === value)?.name ?? "Empresa"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {companies.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <input ref={fileInputRef} type="file" accept="image/png" onChange={handleFileChange} className="hidden" />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/30 px-3 py-5 text-sm font-medium text-foreground/80 hover:bg-muted/60"
        >
          <Upload className="size-4" />
          <span className="truncate">{fileName ?? "Elegir imagen PNG (fondo transparente)"}</span>
        </button>
        <label className="block space-y-1">
          <span className="block text-xs font-semibold text-muted-foreground">Nombre del sello</span>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <Button
          className="w-full bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
          onClick={submit}
          disabled={isPending || !companyId || !name.trim()}
        >
          Subir sello
        </Button>
      </section>

      <section aria-label="Sellos" className="min-w-0 flex-1 space-y-4 rounded-2xl border bg-card p-4 shadow-sm">
        <h2 className="text-base font-bold">
          Sellos de las empresas <span className="text-sm font-medium text-muted-foreground">· {seals.length}</span>
        </h2>
        {seals.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay sellos todavía.</p>
        ) : (
          porEmpresa.map(([empresa, lista]) => (
            <div key={empresa} className="space-y-2">
              <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">{empresa}</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
                {lista.map((seal) => (
                  <div key={seal.id} className="group relative space-y-1.5 rounded-xl border p-2.5 text-center">
                    {/* eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL, not a static asset */}
                    <img src={seal.url} alt={seal.name} className="mx-auto h-20 w-full object-contain" />
                    <p className="truncate text-xs font-medium">{seal.name}</p>
                    <button
                      type="button"
                      onClick={() => remove(seal)}
                      disabled={isPending}
                      aria-label={`Eliminar ${seal.name}`}
                      className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-lg bg-background/90 text-red-600 shadow-sm hover:bg-red-50"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
