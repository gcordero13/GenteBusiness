import { cn } from "@/lib/utils";
import { IconoActivo } from "./piezas";

/**
 * A catalog model's photo (user, 2026-12-01), or its category's icon while
 * it has none, so a list of models or assets keeps its rhythm either way.
 */
export function FotoModelo({ url, icono, nombre, className = "size-12" }: { url: string | null; icono: string; nombre: string; className?: string }) {
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase URL, not worth the image optimizer
      <img src={url} alt={`Foto de ${nombre}`} className={cn("shrink-0 rounded-lg border bg-white object-contain", className)} />
    );
  }
  return <IconoActivo icono={icono} className={className} />;
}
