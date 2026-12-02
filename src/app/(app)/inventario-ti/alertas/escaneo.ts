// What a scan of an asset gives back, turned into its tag. Pure, so the
// camera, a USB scanner and the typed text all go through the same rules.
import type { Activo } from "@/lib/inventario/tipos";

/**
 * The tag in a scanned or typed text: the asset QR's URL
 * (".../inventario-ti?activo=GSB-01021"), a printed barcode ("GSB-01021") or
 * just what was typed. GSB tags are normalized ("gsb01021" -> "GSB-01021")
 * because USB scanners on a Spanish keyboard layout often send the dash as
 * another symbol ("GSB'01021"). Null when there's nothing to look for.
 */
export function extraerEtiqueta(texto: string): string | null {
  let t = (texto ?? "").trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t) || t.includes("?activo=") || t.includes("&activo=")) {
    try {
      const url = new URL(t, "https://x.invalid");
      const activo = url.searchParams.get("activo");
      if (activo?.trim()) t = activo.trim();
      else return null;
    } catch {
      return null;
    }
  }
  const gsb = /^GSB[^0-9A-Z]?(\d{3,})$/i.exec(t);
  if (gsb) return `GSB-${gsb[1]}`;
  return t;
}

/** The asset a scan points to: by tag (any case) or, from an old link, by id. */
export function buscarActivo(activos: Pick<Activo, "id" | "etiqueta">[], texto: string): string | null {
  const etiqueta = extraerEtiqueta(texto);
  if (!etiqueta) return null;
  const e = etiqueta.toLowerCase();
  return activos.find((a) => a.etiqueta.toLowerCase() === e || a.id === etiqueta)?.id ?? null;
}
