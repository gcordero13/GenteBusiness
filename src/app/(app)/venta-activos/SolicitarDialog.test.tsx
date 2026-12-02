import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PublicacionCatalogo } from "@/lib/venta/tipos";
import { mostrarGuardado } from "@/components/Guardado";
import { SolicitarDialog } from "./SolicitarDialog";
import { solicitarCompra } from "./actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({ solicitarCompra: vi.fn(async () => ({})) }));

const publicacion: PublicacionCatalogo = {
  id: "pub-1",
  numero: "PUB-0001",
  origen: "inventario",
  activoId: "a1",
  etiqueta: "GSB-01021",
  nombre: "Laptop Tesorería 01",
  modelo: "ThinkPad E14",
  categoria: "Laptops",
  icono: "laptop",
  anioCompra: 2022,
  fotoUrl: null,
  fotos: [],
  fotosDelModelo: false,
  ubicacion: null,
  condicion: "bueno",
  nota: "Incluye cargador",
  precio: 6100,
  cuotasMax: 4,
  cierraEl: "2026-12-11",
  interesados: 2,
  miSolicitud: null,
};

describe("SolicitarDialog", () => {
  beforeEach(() => {
    vi.mocked(solicitarCompra).mockClear();
    vi.mocked(mostrarGuardado).mockClear();
  });

  it("only offers 1..cuotasMax installments, defaulting to 3", () => {
    render(<SolicitarDialog publicacion={publicacion} onCerrar={vi.fn()} />);
    expect(screen.getByRole("button", { name: "1 pago" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "4 cuotas" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "5 cuotas" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "3 cuotas" })).toHaveAttribute("aria-pressed", "true");
    // 6,100 / 3 = 2,033 + 2,033 + 2,034: the last absorbs the rounding.
    expect(screen.getByText("RD$ 2,033")).toBeInTheDocument();
    expect(screen.getByText("la última de RD$ 2,034")).toBeInTheDocument();
    expect(screen.getByText(/Ya hay 2 interesados/)).toBeInTheDocument();
  });

  it("can't be sent until the conditions are accepted, then sends the chosen installments", async () => {
    const onCerrar = vi.fn();
    render(<SolicitarDialog publicacion={publicacion} onCerrar={onCerrar} />);
    const enviar = screen.getByRole("button", { name: "Enviar solicitud" });
    expect(enviar).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "1 pago" }));
    expect(screen.getByText("Un solo descuento · total RD$ 6,100")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "2 cuotas" }));
    fireEvent.click(screen.getByRole("checkbox"));
    expect(enviar).toBeEnabled();
    fireEvent.click(enviar);

    await waitFor(() => expect(solicitarCompra).toHaveBeenCalledWith("pub-1", 2, true));
    await waitFor(() => expect(mostrarGuardado).toHaveBeenCalledWith("Solicitud enviada · te avisaremos al cierre"));
    expect(onCerrar).toHaveBeenCalled();
  });

  it("shows the server's refusal and stays open", async () => {
    vi.mocked(solicitarCompra).mockResolvedValueOnce({ error: "La publicación ya cerró" });
    const onCerrar = vi.fn();
    render(<SolicitarDialog publicacion={{ ...publicacion, cuotasMax: 1 }} onCerrar={onCerrar} />);
    expect(screen.getByRole("button", { name: "1 pago" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "2 cuotas" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Enviar solicitud" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("La publicación ya cerró");
    expect(solicitarCompra).toHaveBeenCalledWith("pub-1", 1, true);
    expect(onCerrar).not.toHaveBeenCalled();
  });
});
