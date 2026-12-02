import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { VentaDetalle } from "@/lib/venta/tipos";
import { AcuseVentaVista } from "./AcuseVentaVista";

function venta(extra: Partial<VentaDetalle> = {}): VentaDetalle {
  return {
    id: "venta-1",
    numero: "VTA-2026-0003",
    publicacionId: "p1",
    publicacionNumero: "PUB-2026-0007",
    origen: "inventario",
    activoId: "a1",
    etiqueta: "GSB-0042",
    nombre: "Laptop Dell Latitude",
    modelo: "Latitude 5440",
    contactoId: "c1",
    comprador: "José Peña",
    departamento: "Finanzas",
    precio: 6100,
    cuotas: 6,
    forma: "adjudicacion",
    estado: "aprobada",
    creadaAt: "2026-11-28T15:00:00Z",
    aprobadaAt: "2026-11-30T15:00:00Z",
    entregadaAt: null,
    condicion: "con_detalles",
    nota: null,
    categoria: "Computadoras portátiles",
    identificacion: "SN-ABC123",
    fotoUrl: null,
    fotos: [],
    ubicacion: null,
    empresa: "Gente Sánchez Business",
    puesto: "Analista",
    checklist: {},
    certificado: null,
    aprobadaPor: "Gerencia",
    motivoRechazo: null,
    tecnicoNombre: "Ana Técnica",
    firmaUrl: null,
    rrhhNombre: null,
    rrhhRegistradoAt: null,
    sorteo: null,
    eventos: [],
    puede: { aprobar: false, preparar: true, entregar: false, registrarDescuento: false },
    ...extra,
  };
}

describe("AcuseVentaVista", () => {
  it("renders the acuse with its title, number, buyer, stamp and the PDF link", () => {
    render(<AcuseVentaVista venta={venta()} />);
    expect(screen.getByRole("heading", { level: 1, name: "Acuse de venta de equipo a colaborador" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Acuse de venta de equipo a colaborador VTA-2026-0003" })).toBeInTheDocument();
    expect(screen.queryByText(/Acta/)).not.toBeInTheDocument();
    expect(screen.getAllByText("José Peña").length).toBeGreaterThan(0);
    expect(screen.getByText("APROBADA")).toBeInTheDocument();
    expect(screen.getByText("30 de noviembre de 2026")).toBeInTheDocument();
    expect(screen.getByText("Descuento por nómina · 6 cuotas")).toBeInTheDocument();
    expect(screen.getByText("Condición: Con detalles")).toBeInTheDocument();
    const pdf = screen.getByRole("link", { name: /Descargar PDF/ });
    expect(pdf).toHaveAttribute("href", "/api/venta-activos/venta-1/pdf");
    expect(pdf).toHaveAttribute("download");
    expect(screen.getByRole("button", { name: /Imprimir/ })).toBeInTheDocument();
  });

  it("prints the conditions and the installment with the right amounts", () => {
    render(<AcuseVentaVista venta={venta()} />);
    expect(screen.getByText("Condiciones de la venta")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Autorizo el descuento por nómina de RD$ 6,100 en 6 cuotas de RD$ 1,017 (la última de RD$ 1,015), conforme a la legislación laboral vigente.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/sin garantía ni soporte técnico posterior por parte de Gente Sánchez Business\./)).toBeInTheDocument();
    expect(screen.getAllByText("5 × RD$ 1,017 + 1 × RD$ 1,015").length).toBeGreaterThan(0);
    expect(screen.getAllByText("RD$ 6,100").length).toBeGreaterThan(0);
  });

  it("shows the three signature blocks, and the buyer's signature once delivered", () => {
    const { rerender } = render(<AcuseVentaVista venta={venta()} />);
    expect(screen.getByText("Autorizado por · Recursos Humanos")).toBeInTheDocument();
    expect(screen.getByText("Entregado por · Tecnología")).toBeInTheDocument();
    expect(screen.getAllByText("Colaborador comprador")).toHaveLength(2); // party box and signature
    expect(screen.queryByText(/Firmado el/)).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Firma de/ })).not.toBeInTheDocument();

    rerender(
      <AcuseVentaVista
        venta={venta({ estado: "en_descuento", entregadaAt: "2026-12-01T16:00:00Z", firmaUrl: "https://x/firma.png", rrhhNombre: "Laura RRHH" })}
      />,
    );
    expect(screen.getByRole("img", { name: "Firma de José Peña" })).toHaveAttribute("src", "https://x/firma.png");
    expect(screen.getByText("Firmado el 01/12/2026")).toBeInTheDocument();
    expect(screen.getByText("Laura RRHH")).toBeInTheDocument();
    // No stamp while the deduction runs.
    expect(screen.queryByText("APROBADA")).not.toBeInTheDocument();
    expect(screen.queryByText("ENTREGADA")).not.toBeInTheDocument();
  });

  it("shows the model photo when it has one, a placeholder and the logo otherwise", () => {
    const { rerender } = render(<AcuseVentaVista venta={venta()} />);
    expect(screen.queryByRole("img", { name: /Foto de/ })).not.toBeInTheDocument();
    expect(screen.queryAllByText("Serial no registrado")).toHaveLength(0);

    rerender(<AcuseVentaVista venta={venta({ fotoUrl: "https://x/foto.jpg", identificacion: null })} logoUrl="https://x/logo.png" />);
    expect(screen.getByRole("img", { name: "Foto de Latitude 5440" })).toHaveAttribute("src", "https://x/foto.jpg");
    expect(screen.getByRole("img", { name: "Gente Sánchez Business" })).toHaveAttribute("src", "https://x/logo.png");
    expect(screen.getAllByText("Serial no registrado").length).toBeGreaterThan(0);
  });

  it("describes a free article by its title and category, with its first photo and no identification", () => {
    render(
      <AcuseVentaVista
        venta={venta({
          origen: "articulo",
          activoId: null,
          etiqueta: null,
          nombre: "Escritorio ejecutivo en L",
          modelo: null,
          categoria: "Mobiliario",
          identificacion: null,
          fotoUrl: "https://x/escritorio-1.jpg",
          fotos: ["https://x/escritorio-1.jpg", "https://x/escritorio-2.jpg"],
          ubicacion: "Almacén central",
        })}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Acuse de venta de equipo a colaborador" })).toBeInTheDocument();
    expect(screen.getByText("Artículo vendido")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Artículo" })).toBeInTheDocument();
    expect(screen.getByText("Escritorio ejecutivo en L")).toBeInTheDocument();
    expect(screen.getByText("Mobiliario")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Foto de Escritorio ejecutivo en L" })).toHaveAttribute("src", "https://x/escritorio-1.jpg");
    expect(screen.queryByText("Serial no registrado")).not.toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    // Nothing to erase on a desk: no secure-erasure clause, and the wording says "artículo".
    expect(screen.queryByText(/borrado seguro/)).not.toBeInTheDocument();
    expect(screen.getByText(/^El artículo se vende en el estado en que se encuentra/)).toBeInTheDocument();
    expect(screen.queryByText(/Acta/)).not.toBeInTheDocument();
  });
});
