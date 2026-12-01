"use client";

import {
  Battery,
  Cpu,
  Laptop,
  MapPin,
  Monitor,
  Package,
  Phone,
  Printer,
  Router,
  Smartphone,
  Tablet,
  type LucideIcon,
} from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ESTADOS, TONO_CLASES } from "@/lib/inventario/estados";
import type { EstadoActa, EstadoActivo } from "@/lib/inventario/tipos";

// Small shared pieces of the IT inventory screens.

const ICONOS: Record<string, LucideIcon> = {
  laptop: Laptop,
  desktop: Cpu,
  monitor: Monitor,
  telefono: Phone,
  celular: Smartphone,
  tablet: Tablet,
  impresora: Printer,
  red: Router,
  energia: Battery,
  gps: MapPin,
  otro: Package,
};

export function IconoActivo({ icono, className }: { icono: string; className?: string }) {
  const Icono = ICONOS[icono] ?? Package;
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#04B1AF]/12 text-[#036E6C] dark:text-[#5fd6c6]", className)}>
      <Icono className="size-4" aria-hidden />
    </span>
  );
}

export function Insignia({ tono, children }: { tono: keyof typeof TONO_CLASES; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONO_CLASES[tono])}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </span>
  );
}

export function InsigniaEstado({ estado }: { estado: EstadoActivo }) {
  const e = ESTADOS[estado];
  return <Insignia tono={e.tono}>{e.label}</Insignia>;
}

export function InsigniaAcuse({ acuse }: { acuse: EstadoActa | null }) {
  if (acuse === "firmado") return <Insignia tono="ok">Firmado</Insignia>;
  if (acuse === "pendiente") return <Insignia tono="warn">Pendiente</Insignia>;
  return <span className="text-muted-foreground">—</span>;
}

export function iniciales(nombre: string) {
  const partes = nombre.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "?";
}

const COLORES_AVATAR = ["bg-[#036E6C]", "bg-sky-700", "bg-violet-700", "bg-amber-700", "bg-rose-700", "bg-emerald-700", "bg-indigo-700", "bg-teal-700"];

export function Avatar({ nombre, className }: { nombre: string; className?: string }) {
  const color = COLORES_AVATAR[[...nombre].reduce((s, c) => s + c.charCodeAt(0), 0) % COLORES_AVATAR.length];
  return (
    <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold text-white", color, className)}>
      {iniciales(nombre)}
    </span>
  );
}

const FECHA = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santo_Domingo" });
const FECHA_UTC = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Timestamps (ISO with time) in Dominican time. */
export const fecha = (iso: string | null) => (iso ? FECHA.format(new Date(iso)) : "—");
/** Plain dates (YYYY-MM-DD) as written. */
export const fechaDia = (dia: string | null) => (dia ? FECHA_UTC.format(new Date(`${dia}T00:00:00Z`)) : "—");

/** Whole days since an ISO date (0 when null or in the future). */
export function diasDesde(iso: string | null): number {
  return iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)) : 0;
}

/** A side panel (drawer) built on the dialog. */
export function Panel({
  abierto,
  onCerrar,
  children,
  etiqueta,
}: {
  abierto: boolean;
  onCerrar: () => void;
  children: React.ReactNode;
  etiqueta: string;
}) {
  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent
        aria-label={etiqueta}
        className="top-0 right-0 left-auto flex h-dvh max-h-dvh w-full max-w-full translate-x-0 flex-col gap-0 overflow-y-auto rounded-none p-0 sm:max-w-[460px] data-open:slide-in-from-right data-open:zoom-in-100"
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}
