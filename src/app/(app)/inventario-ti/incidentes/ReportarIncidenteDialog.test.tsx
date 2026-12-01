import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Activo } from "@/lib/inventario/tipos";
import { mostrarGuardado } from "@/components/Guardado";
import { ReportarIncidenteDialog } from "./ReportarIncidenteDialog";
import { reportarIncidente } from "./actions";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("@/lib/comprimirImagen", () => ({ comprimirImagen: vi.fn(async (f: File) => f) }));
vi.mock("./actions", () => ({ reportarIncidente: vi.fn(async () => ({ id: "inc-1" })) }));

function activo(o: Partial<Activo> = {}): Activo {
  return {
    id: "a1",
    etiqueta: "GSB-01021",
    nombre: "Laptop Tesorería 01",
    modeloId: null,
    modelo: "ThinkPad E14",
    fabricante: "Lenovo",
    categoriaId: "cat-lap",
    categoria: "Laptops",
    icono: "laptop",
    vidaUtilMeses: 36,
    serie: "PF1",
    mac: null,
    imei: null,
    imei2: null,
    empresaId: "e1",
    empresa: "Sánchez Business & Corp",
    ubicacionId: "u1",
    ubicacion: "Oficina principal",
    estado: "asignado",
    contactoId: "c1",
    persona: "Ana Pérez",
    puesto: null,
    asignadoAt: null,
    prestamoHasta: null,
    actaEntregaId: null,
    acuse: "firmado",
    // Recent enough to keep a real book value.
    fechaCompra: new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 10),
    costo: 52400,
    garantiaMeses: 36,
    ordenCompra: null,
    proveedor: null,
    notas: null,
    ...o,
  };
}

const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
const enviar = () => screen.getByRole("button", { name: "Enviar a Recursos Humanos" });
const describir = (texto = "Se cayó del escritorio y la pantalla se rompió.") =>
  fireEvent.change(screen.getByLabelText("Descripción del incidente"), { target: { value: texto } });

describe("ReportarIncidenteDialog", () => {
  beforeEach(() => {
    vi.mocked(reportarIncidente).mockClear();
    vi.mocked(mostrarGuardado).mockClear();
  });

  it("keeps sending disabled, with the reason, until there's a description", () => {
    render(<ReportarIncidenteDialog activo={activo()} responsable={{ nombre: "Ana Pérez" }} onCerrar={vi.fn()} />);
    expect(screen.getByText("GSB-01021 · ThinkPad E14 · Responsable: Ana Pérez")).toBeInTheDocument();
    expect(enviar()).toBeDisabled();
    expect(screen.getByText("Describe qué pasó")).toBeInTheDocument();
    describir();
    expect(enviar()).toBeEnabled();
    expect(screen.queryByText("Describe qué pasó")).not.toBeInTheDocument();
  });

  it("asks to mark the police report on a theft", async () => {
    render(<ReportarIncidenteDialog activo={activo()} responsable={{ nombre: "Ana Pérez" }} onCerrar={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Robo" }));
    describir("Me lo robaron en el carro.");
    expect(enviar()).toBeDisabled();
    expect(screen.getByText("Adjunta la denuncia policial")).toBeInTheDocument();

    const foto = new File(["foto"], "carro.jpg", { type: "image/jpeg" });
    const denuncia = new File(["pdf"], "denuncia.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Adjuntar evidencia"), { target: { files: [foto, denuncia] } });
    await screen.findByText("denuncia.pdf");
    expect(enviar()).toBeDisabled();

    fireEvent.click(screen.getByLabelText("Es la denuncia policial: denuncia.pdf"));
    expect(enviar()).toBeEnabled();
    fireEvent.click(enviar());

    await waitFor(() => expect(reportarIncidente).toHaveBeenCalled());
    const [input, archivos, denuncias] = vi.mocked(reportarIncidente).mock.calls[0];
    expect(input).toMatchObject({ tipo: "robo", enviar: true });
    expect(archivos).toEqual([foto, denuncia]);
    expect(denuncias).toEqual([1]);
  });

  it("makes TI estimate the amount of a depreciated asset", () => {
    render(<ReportarIncidenteDialog activo={activo({ fechaCompra: "2020-01-15" })} responsable={{ nombre: "Ana Pérez" }} onCerrar={vi.fn()} />);
    expect(screen.getByText(/Este equipo ya está depreciado \(0 % de su costo\)/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Monto estimado por TI" })).toHaveAttribute("aria-pressed", "true");

    describir();
    expect(screen.getByText("Indica el monto estimado")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Monto RD$"), { target: { value: "12000" } });
    expect(screen.getByText("Indica de dónde sale el monto estimado")).toBeInTheDocument();
    expect(enviar()).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Justificación del monto"), { target: { value: "Costo de reposición" } });
    expect(enviar()).toBeEnabled();
    expect(screen.getByText("RD$ 12,000")).toBeInTheDocument();
  });

  it("sends the incident with the proposed charge", async () => {
    const onCerrar = vi.fn();
    render(<ReportarIncidenteDialog activo={activo()} responsable={{ nombre: "Ana Pérez" }} onCerrar={onCerrar} />);
    describir("Pantalla rota.");
    fireEvent.click(screen.getByRole("button", { name: "50 %" }));
    fireEvent.click(screen.getByRole("button", { name: "3 cuotas" }));
    expect(screen.getByText(/^3 cuotas de RD\$/)).toBeInTheDocument();
    fireEvent.click(enviar());

    await waitFor(() => expect(reportarIncidente).toHaveBeenCalled());
    expect(reportarIncidente).toHaveBeenCalledWith(
      {
        activoId: "a1",
        tipo: "dano",
        fechaIncidente: hoy(),
        descripcion: "Pantalla rota.",
        base: "libros",
        montoEstimado: null,
        justificacion: null,
        porcentaje: 50,
        cuotas: 3,
        enviar: true,
      },
      [],
      [],
    );
    await waitFor(() => expect(onCerrar).toHaveBeenCalled());
    expect(mostrarGuardado).toHaveBeenCalledWith("Incidente enviado a Recursos Humanos");
    expect(refresh).toHaveBeenCalled();
  });

  it("saves a draft without everything HR needs", async () => {
    render(<ReportarIncidenteDialog activo={activo()} responsable={{ nombre: "Ana Pérez" }} onCerrar={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));
    await waitFor(() => expect(reportarIncidente).toHaveBeenCalled());
    expect(vi.mocked(reportarIncidente).mock.calls[0][0]).toMatchObject({ descripcion: "", enviar: false });
  });
});
