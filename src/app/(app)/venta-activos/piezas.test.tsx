import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { EstadoVenta } from "@/lib/venta/tipos";
import { PasosVenta, pasosVenta, textoCierre } from "./piezas";

describe("pasosVenta", () => {
  it("walks the five steps as the sale advances", () => {
    const estados = (e: EstadoVenta) => pasosVenta(e).map((p) => p.estado);
    expect(estados("por_aprobar")).toEqual(["hecho", "actual", "pendiente", "pendiente", "pendiente"]);
    expect(estados("aprobada")).toEqual(["hecho", "hecho", "actual", "pendiente", "pendiente"]);
    expect(estados("entregada")).toEqual(["hecho", "hecho", "hecho", "hecho", "actual"]);
    expect(estados("en_descuento")).toEqual(["hecho", "hecho", "hecho", "hecho", "hecho"]);
  });

  it("stops a rejected sale at the approval step", () => {
    const pasos = pasosVenta("rechazada");
    expect(pasos[1]).toEqual({ estado: "rechazado", label: "Rechazada" });
    expect(pasos.slice(2).every((p) => p.estado === "pendiente")).toBe(true);
  });
});

describe("PasosVenta", () => {
  it("marks the current step for assistive technology", () => {
    render(<PasosVenta estado="aprobada" />);
    const pasos = within(screen.getByRole("list", { name: "Progreso de la venta" })).getAllByRole("listitem");
    expect(pasos).toHaveLength(5);
    expect(pasos[2]).toHaveAttribute("aria-current", "step");
    expect(pasos[2]).toHaveTextContent("Preparando (en curso)");
    expect(pasos[0]).toHaveTextContent("Adjudicada (completado)");
    expect(pasos[4]).not.toHaveAttribute("aria-current");
  });

  it("puts the finished sale's last step as current, and the compact bar keeps the labels", () => {
    render(<PasosVenta estado="en_descuento" compacto />);
    const pasos = screen.getAllByRole("listitem");
    expect(pasos[4]).toHaveAttribute("aria-current", "step");
    expect(pasos[4]).toHaveTextContent("En descuento (completado)");
  });

  it("shows where a rejected sale ended", () => {
    render(<PasosVenta estado="rechazada" />);
    const pasos = screen.getAllByRole("listitem");
    expect(pasos[1]).toHaveAttribute("aria-current", "step");
    expect(pasos[1]).toHaveTextContent("Rechazada");
  });
});

describe("textoCierre", () => {
  it("speaks in days left", () => {
    expect(textoCierre("2026-12-10", "2026-12-01")).toBe("Quedan 9 días");
    expect(textoCierre("2026-12-02", "2026-12-01")).toBe("Queda 1 día");
    expect(textoCierre("2026-12-01", "2026-12-01")).toBe("Último día");
    expect(textoCierre("2026-11-30", "2026-12-01")).toBe("Cerrada");
  });
});
