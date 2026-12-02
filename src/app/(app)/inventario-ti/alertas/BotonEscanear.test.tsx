import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Activo } from "@/lib/inventario/tipos";
import { BotonEscanear } from "./BotonEscanear";
import { buscarActivo, extraerEtiqueta } from "./escaneo";

const activos = [
  { id: "a1", etiqueta: "GSB-01021" },
  { id: "a2", etiqueta: "GSB-01028" },
  { id: "a3", etiqueta: "SNIPE-77" },
] as Activo[];

describe("extraerEtiqueta", () => {
  it("reads the tag from the asset QR's URL", () => {
    expect(extraerEtiqueta("https://gente.example.com/inventario-ti?activo=GSB-01021")).toBe("GSB-01021");
    expect(extraerEtiqueta("https://gente.example.com/inventario-ti?tab=activos&activo=GSB-01028")).toBe("GSB-01028");
    expect(extraerEtiqueta("/inventario-ti?activo=GSB%2D01021")).toBe("GSB-01021");
  });

  it("normalizes printed and USB-scanned GSB tags", () => {
    expect(extraerEtiqueta("  GSB-01021\n")).toBe("GSB-01021");
    expect(extraerEtiqueta("gsb01021")).toBe("GSB-01021");
    // A US scanner on a Spanish keyboard layout sends the dash as an apostrophe.
    expect(extraerEtiqueta("GSB'01021")).toBe("GSB-01021");
  });

  it("keeps any other printed tag as is and ignores empty text", () => {
    expect(extraerEtiqueta("SNIPE-77")).toBe("SNIPE-77");
    expect(extraerEtiqueta("   ")).toBeNull();
    expect(extraerEtiqueta("https://gente.example.com/inventario-ti")).toBeNull();
  });

  it("finds the asset by tag in any case", () => {
    expect(buscarActivo(activos, "https://x.com/inventario-ti?activo=gsb-01028")).toBe("a2");
    expect(buscarActivo(activos, "snipe-77")).toBe("a3");
    expect(buscarActivo(activos, "GSB-99999")).toBeNull();
  });
});

describe("BotonEscanear", () => {
  // jsdom has no camera nor BarcodeDetector: the same path as Safari on iPhone.
  it("falls back to typing (or a USB scanner) when the browser can't read codes", () => {
    const onAbrir = vi.fn();
    render(<BotonEscanear activos={activos} onAbrir={onAbrir} />);
    fireEvent.click(screen.getByRole("button", { name: "Escanear" }));

    expect(screen.getByText(/Este navegador no puede leer códigos con la cámara/)).toBeInTheDocument();
    const campo = screen.getByPlaceholderText("Escribe o escanea la etiqueta (GSB-…)");

    fireEvent.change(campo, { target: { value: "GSB-55555" } });
    fireEvent.submit(campo.closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent("No se encontró ningún activo con la etiqueta GSB-55555.");
    expect(onAbrir).not.toHaveBeenCalled();

    // What a USB scanner does: types the QR's text and presses Enter.
    fireEvent.change(campo, { target: { value: "https://gente.example.com/inventario-ti?activo=GSB-01021" } });
    fireEvent.submit(campo.closest("form")!);
    expect(onAbrir).toHaveBeenCalledWith("a1");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("uses the camera with BarcodeDetector when available and stops it on close", async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }));
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
    const detect = vi.fn(async () => [] as { rawValue: string }[]);
    class FakeDetector {
      static getSupportedFormats = async () => ["qr_code", "code_128"];
      constructor(public opciones: { formats: string[] }) {}
      detect = detect;
    }
    vi.stubGlobal("BarcodeDetector", FakeDetector);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);

    try {
      render(<BotonEscanear activos={activos} onAbrir={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Escanear" }));
      expect(screen.getByLabelText("Vista de la cámara")).toBeInTheDocument();
      await vi.waitFor(() => expect(detect).toHaveBeenCalled());
      expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ video: expect.anything() }));

      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(stop).toHaveBeenCalled();
    } finally {
      play.mockRestore();
      vi.unstubAllGlobals();
      Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    }
  });
});
