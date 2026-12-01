import { forwardRef, useImperativeHandle } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VistaActa } from "../../inventario-ti/actions";
import type { ActaDocumento } from "@/lib/inventario/tipos";

const { firmarActa, reenviarActa, refresh, mostrarGuardado } = vi.hoisted(() => ({
  firmarActa: vi.fn(),
  reenviarActa: vi.fn(),
  refresh: vi.fn(),
  mostrarGuardado: vi.fn(),
}));

vi.mock("../../inventario-ti/actions", () => ({ firmarActa, reenviarActa }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado }));

const FIRMA_PNG = "data:image/png;base64,iVBORw0KGgo=";

// jsdom has no canvas: a fake pad lets the test "draw" with a button and hands back a fixed PNG.
vi.mock("./FirmaPad", () => ({
  FirmaPad: forwardRef<
    { aPng: () => string | null; limpiar: () => void },
    { onCambio?: (t: boolean) => void }
  >(function FirmaPadFalso({ onCambio }, ref) {
    useImperativeHandle(ref, () => ({ aPng: () => FIRMA_PNG, limpiar: () => onCambio?.(false) }));
    return (
      <button type="button" onClick={() => onCambio?.(true)}>
        simular firma
      </button>
    );
  }),
}));

import { ActaDocumentoVista } from "./ActaDocumentoVista";

function acta(extra: Partial<ActaDocumento> = {}): ActaDocumento {
  return {
    id: "acta-1",
    numero: "ACT-E-2026-0007",
    tipo: "entrega",
    fecha: "2026-12-01",
    estado: "pendiente",
    firmadoAt: null,
    notas: null,
    persona: { nombre: "Ana Pérez", puesto: "Analista", departamento: "Finanzas", extension: "128" },
    empresa: "Sánchez Business & Corp",
    tecnicoNombre: "Luis Técnico",
    items: [
      { etiqueta: "TI-0001", nombre: "Laptop Dell", modelo: "Latitude 5440", categoria: "Laptop", identificacion: "SN-ABC123", asignadoAt: "2026-12-01" },
      { etiqueta: "TI-0002", nombre: "Monitor LG", modelo: null, categoria: "Monitor", identificacion: null, asignadoAt: null },
    ],
    ...extra,
  };
}

function vista(extra: Partial<VistaActa> = {}, actaExtra: Partial<ActaDocumento> = {}): VistaActa {
  return {
    acta: acta(actaExtra),
    esLaPersona: false,
    esTi: false,
    puedeReenviar: false,
    firmaPersonaUrl: null,
    logoUrl: null,
    ...extra,
  };
}

describe("ActaDocumentoVista", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the delivery act with its 5 conditions and every item", () => {
    render(<ActaDocumentoVista vista={vista({ esLaPersona: true })} />);

    expect(screen.getByRole("heading", { name: "Acuse de entrega de equipos" })).toBeInTheDocument();
    expect(screen.getAllByText("ACT-E-2026-0007").length).toBeGreaterThan(0);
    expect(screen.getByText("1 de diciembre de 2026")).toBeInTheDocument();
    expect(screen.getByText("Asignado a")).toBeInTheDocument();
    expect(screen.getByText("2 activos")).toBeInTheDocument();
    // The signature block and every unsigned line of the act say it.
    expect(screen.getAllByText("Pendiente de firma").length).toBeGreaterThan(1);

    const condiciones = screen.getByRole("heading", { name: "Condiciones de uso y responsabilidad" }).nextElementSibling!;
    expect(condiciones.querySelectorAll("li")).toHaveLength(5);
    expect(condiciones).toHaveTextContent("Los equipos descritos son propiedad de Sánchez Business & Corp");

    expect(screen.getByText("Laptop Dell")).toBeInTheDocument();
    expect(screen.getByText("Latitude 5440")).toBeInTheDocument();
    expect(screen.getByText("SN-ABC123")).toBeInTheDocument();
    expect(screen.getByText("Monitor LG")).toBeInTheDocument();
    expect(screen.getByText("Serial no registrado")).toBeInTheDocument();
    expect(screen.getByText("Yo, Ana Pérez, declaro haber recibido los equipos descritos y acepto las condiciones anteriores.")).toBeInTheDocument();
    // The technician signs as "Entregado por"; no download while pending.
    expect(screen.getByText("Luis Técnico")).toBeInTheDocument();
    expect(screen.queryByText("Descargar PDF")).not.toBeInTheDocument();
  });

  it("shows each line's model photo, or a box with the category's initial", () => {
    render(
      <ActaDocumentoVista
        vista={vista({}, {
          items: [
            { etiqueta: "TI-0001", nombre: "Laptop Dell", modelo: "Latitude 5440", categoria: "Laptop", identificacion: null, asignadoAt: null, fotoUrl: "https://x/lat.jpg" },
            { etiqueta: "TI-0002", nombre: "Monitor LG", modelo: null, categoria: "Monitor", identificacion: null, asignadoAt: null, fotoUrl: null },
          ],
        })}
      />,
    );
    expect(screen.getByRole("img", { name: "Foto de Latitude 5440" })).toHaveAttribute("src", "https://x/lat.jpg");
    expect(screen.getByText("M")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Foto" })).toBeInTheDocument();
  });

  it("lets the person sign: Confirmar recibo stays disabled until there is a stroke", async () => {
    firmarActa.mockResolvedValue({});
    render(<ActaDocumentoVista vista={vista({ esLaPersona: true })} />);

    const confirmar = screen.getByRole("button", { name: /Confirmar recibo/ });
    expect(confirmar).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Reenviar por correo/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "simular firma" }));
    expect(confirmar).toBeEnabled();

    fireEvent.click(confirmar);
    await waitFor(() => expect(firmarActa).toHaveBeenCalledWith("acta-1", FIRMA_PNG));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(mostrarGuardado).toHaveBeenCalledWith("Acuse firmado");
  });

  it("shows the server's error when signing fails", async () => {
    firmarActa.mockResolvedValue({ error: "Este acuse ya está firmado." });
    render(<ActaDocumentoVista vista={vista({ esLaPersona: true })} />);

    fireEvent.click(screen.getByRole("button", { name: "simular firma" }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar recibo/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Este acuse ya está firmado.");
    expect(refresh).not.toHaveBeenCalled();
    expect(mostrarGuardado).not.toHaveBeenCalled();
  });

  it("TI (not the person) waits for the signature and may resend it, without a pad", async () => {
    reenviarActa.mockResolvedValue({});
    render(<ActaDocumentoVista vista={vista({ esTi: true, puedeReenviar: true })} />);

    expect(screen.queryByRole("button", { name: "simular firma" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Confirmar recibo/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Esperando la firma de/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Reenviar por correo/ }));
    await waitFor(() => expect(reenviarActa).toHaveBeenCalledWith("acta-1"));
    expect(mostrarGuardado).toHaveBeenCalledWith("Recordatorio enviado");
  });

  it("a signed act shows the signature, Descargar PDF and Imprimir", () => {
    render(
      <ActaDocumentoVista
        vista={vista(
          { esLaPersona: true, firmaPersonaUrl: "https://example.test/firma.png" },
          { estado: "firmado", firmadoAt: "2026-12-02T15:00:00Z" },
        )}
      />,
    );

    const pdf = screen.getByRole("link", { name: /Descargar PDF/ });
    expect(pdf).toHaveAttribute("href", "/api/inventario-ti/acta/acta-1/pdf");
    expect(pdf).toHaveAttribute("download");
    expect(screen.getByRole("button", { name: /Imprimir/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Firma de Ana Pérez" })).toHaveAttribute("src", "https://example.test/firma.png");
    expect(screen.getByText("Firmado el 02/12/2026")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "simular firma" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Confirmar recibo/ })).not.toBeInTheDocument();
  });

  it("a return act lists the 3 observations and puts the person on the left", () => {
    render(<ActaDocumentoVista vista={vista({ esTi: true }, { tipo: "devolucion", estado: "firmado", firmadoAt: "2026-12-01T12:00:00Z" })} />);

    expect(screen.getByRole("heading", { name: "Acuse de devolución de equipos" })).toBeInTheDocument();
    const obs = screen.getByRole("heading", { name: "Observaciones" }).nextElementSibling!;
    expect(obs.querySelectorAll("li")).toHaveLength(3);
    expect(screen.getAllByText("Devuelto por").length).toBeGreaterThan(0);
  });
});
