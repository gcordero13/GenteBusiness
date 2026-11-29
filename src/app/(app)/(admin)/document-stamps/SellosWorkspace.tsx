"use client";

import { useState } from "react";
import { FileSignature, Stamp, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { PdfStamperToolClient } from "./PdfStamperToolClient";
import { SealsManager } from "./SealsManager";
import { AsignarSellos } from "./AsignarSellos";
import type { SealHolder } from "./asignaciones";
import type { SealWithUrl, SignatureWithUrl } from "./page";

type Pestana = "sellar" | "sellos" | "personas";

// Sellos y Firmas: stamping a PDF for everyone with the permission; for
// whoever manages the module, the company seals and who may use each one.
export function SellosWorkspace({
  manages,
  companies,
  seals,
  signatures,
  holders,
}: {
  manages: boolean;
  companies: { id: string; name: string }[];
  seals: SealWithUrl[];
  signatures: SignatureWithUrl[];
  holders: SealHolder[];
}) {
  const [pestana, setPestana] = useState<Pestana>("sellar");
  const sinSellos = holders.filter((h) => !h.manages && h.sealIds.length === 0).length;

  const pestanas: { key: Pestana; label: string; icon: typeof Stamp; aviso?: number }[] = [
    { key: "sellar", label: "Sellar un PDF", icon: FileSignature },
    ...(manages
      ? [
          { key: "sellos" as const, label: "Sellos", icon: Stamp },
          { key: "personas" as const, label: "Asignar a personas", icon: Users, aviso: sinSellos },
        ]
      : []),
  ];

  return (
    <div className="space-y-3">
      {pestanas.length > 1 && (
        <div role="tablist" aria-label="Secciones" className="flex w-fit flex-wrap gap-0.5 rounded-xl bg-muted p-1">
          {pestanas.map((p) => (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={pestana === p.key}
              onClick={() => setPestana(p.key)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm transition-colors",
                pestana === p.key
                  ? "bg-background font-semibold text-foreground shadow-sm"
                  : "font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              <p.icon className="size-4" />
              {p.label}
              {p.aviso ? (
                <span
                  title="Personas sin sellos asignados"
                  className="min-w-5 rounded-full bg-orange-600 px-1.5 py-0.5 text-center text-[11px] leading-none font-bold text-white"
                >
                  {p.aviso}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      )}

      {pestana === "sellar" && (
        <div className="space-y-3">
          {!manages && (
            <section aria-label="Tus sellos" className="rounded-2xl border bg-card p-4 shadow-sm">
              <h2 className="text-sm font-bold">Tus sellos</h2>
              {seals.length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Todavía no tienes sellos asignados. Pídele a quien gestiona Sellos y Firmas que te los asigne; mientras,
                  puedes firmar y agregar texto.
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {seals.map((s) => (
                    <span key={s.id} className="inline-flex items-center gap-2 rounded-lg border py-1 pr-2.5 pl-1 text-xs">
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL */}
                      <img src={s.url} alt="" className="size-8 rounded object-contain" />
                      <span>
                        <span className="block font-semibold">{s.name}</span>
                        <span className="block text-muted-foreground">{s.companyName}</span>
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}
          <PdfStamperToolClient seals={seals} signatures={signatures} />
        </div>
      )}
      {pestana === "sellos" && manages && <SealsManager companies={companies} seals={seals} />}
      {pestana === "personas" && manages && <AsignarSellos holders={holders} seals={seals} />}
    </div>
  );
}
