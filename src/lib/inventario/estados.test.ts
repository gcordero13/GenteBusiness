import { describe, expect, it } from "vitest";
import { DESTINOS_RETIRO, ESTADOS, TONO_CLASES } from "./estados";

describe("ESTADOS", () => {
  it("labels every state with its tone", () => {
    expect(ESTADOS).toEqual({
      disponible: { label: "Disponible", tono: "ok" },
      asignado: { label: "Asignado", tono: "info" },
      pendiente: { label: "Pendiente", tono: "warn" },
      en_reparacion: { label: "En reparación", tono: "bad" },
      danado: { label: "Dañado", tono: "bad" },
      robado: { label: "Robado / Perdido", tono: "bad" },
      archivado: { label: "Archivado", tono: "grey" },
      publicado: { label: "Publicado en venta", tono: "warn" },
      vendido: { label: "Vendido", tono: "grey" },
    });
  });

  it("has badge classes for every tone used", () => {
    for (const { tono } of Object.values(ESTADOS)) expect(TONO_CLASES[tono]).toMatch(/bg-.* text-.* dark:/);
  });
});

describe("DESTINOS_RETIRO", () => {
  it("offers the warehouse, repair and archive", () => {
    expect(DESTINOS_RETIRO).toEqual([
      { estado: "disponible", label: "Disponible · Almacén TI" },
      { estado: "en_reparacion", label: "En reparación" },
      { estado: "archivado", label: "Archivado" },
    ]);
  });
});
