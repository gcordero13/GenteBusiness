import { forwardRef, useImperativeHandle } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { VentaDetalle } from "@/lib/venta/tipos";

const { acciones, refresh, mostrarGuardado, comprimirImagen } = vi.hoisted(() => ({
  acciones: {
    cargarVentaDetalle: vi.fn(),
    aprobarVenta: vi.fn(async () => ({})),
    rechazarVenta: vi.fn(async () => ({})),
    subirCertificado: vi.fn(async () => ({})),
    urlCertificado: vi.fn(async () => ({ url: "https://x/cert.pdf" })),
    marcarPaso: vi.fn(async () => ({})),
    entregarVenta: vi.fn(async () => ({})),
    registrarDescuento: vi.fn(async () => ({})),
  },
  refresh: vi.fn(),
  mostrarGuardado: vi.fn(),
  comprimirImagen: vi.fn(async (f: File) => f),
}));

vi.mock("./ventaActions", () => acciones);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado }));
vi.mock("@/lib/comprimirImagen", () => ({ comprimirImagen }));

const FIRMA_PNG = "data:image/png;base64,iVBORw0KGgo=";

// jsdom has no canvas: a fake pad lets the test "draw" with a button and hands back a fixed PNG.
vi.mock("../acuses/[id]/FirmaPad", () => ({
  FirmaPad: forwardRef<{ aPng: () => string | null; limpiar: () => void }, { onCambio?: (t: boolean) => void }>(function FirmaPadFalso(
    { onCambio },
    ref,
  ) {
    useImperativeHandle(ref, () => ({ aPng: () => FIRMA_PNG, limpiar: () => onCambio?.(false) }));
    return (
      <button type="button" onClick={() => onCambio?.(true)}>
        simular firma
      </button>
    );
  }),
}));

import { VentaPanel } from "./VentaPanel";

function detalle(o: Partial<VentaDetalle> = {}): VentaDetalle {
  return {
    id: "v1",
    numero: "VTA-0001",
    publicacionId: "pub-9",
    publicacionNumero: "PUB-0009",
    origen: "inventario",
    activoId: "a9",
    etiqueta: "GSB-00900",
    nombre: "Laptop Ventas 02",
    modelo: "Latitude 5420",
    contactoId: "c3",
    comprador: "Carla Gómez",
    departamento: "Ventas",
    precio: 3000,
    cuotas: 3,
    forma: "adjudicacion",
    estado: "por_aprobar",
    creadaAt: "2026-12-01T15:00:00Z",
    aprobadaAt: null,
    entregadaAt: null,
    condicion: "bueno",
    nota: null,
    categoria: "Laptops",
    identificacion: null,
    fotoUrl: null,
    fotos: [],
    ubicacion: null,
    empresa: "GSB",
    puesto: null,
    checklist: {},
    certificado: null,
    aprobadaPor: null,
    motivoRechazo: null,
    tecnicoNombre: null,
    firmaUrl: null,
    rrhhNombre: null,
    rrhhRegistradoAt: null,
    sorteo: null,
    eventos: [{ id: "e1", tipo: "adjudicada", detalle: "Adjudicada a Carla Gómez", quien: "TI Admin", fecha: "2026-12-01T15:00:00Z" }],
    puede: { aprobar: false, preparar: false, entregar: false, registrarDescuento: false },
    ...o,
  };
}

async function abrir(d: VentaDetalle) {
  acciones.cargarVentaDetalle.mockResolvedValue(d);
  render(<VentaPanel ventaId={d.id} onCerrar={vi.fn()} />);
  // Generous wait: the first render of the file pulls in the dialog code cold.
  return screen.findByRole("heading", { name: /VTA-0001 · Carla Gómez/ }, { timeout: 10000 });
}

beforeEach(() => vi.clearAllMocks());

describe("VentaPanel · carga", () => {
  it("shows the header, total and history", async () => {
    await abrir(detalle());
    expect(acciones.cargarVentaDetalle).toHaveBeenCalledWith("v1");
    expect(screen.getByText(/adjudicado de PUB-0009/)).toBeInTheDocument();
    expect(screen.getByText("RD$ 3,000")).toBeInTheDocument();
    expect(screen.getByText("Descuento por nómina · 3 cuotas de RD$ 1,000")).toBeInTheDocument();
    expect(screen.getByText("Adjudicada a Carla Gómez")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver acuse de venta" })).toHaveAttribute("href", "/venta-activos/acuse/v1");
  });

  it("says so when the sale can't be loaded", async () => {
    acciones.cargarVentaDetalle.mockResolvedValue(null);
    render(<VentaPanel ventaId="v1" onCerrar={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("No encontramos esta venta");
  });

  it("shows the raffle audit of a sale won by raffle", async () => {
    await abrir(
      detalle({
        forma: "sorteo",
        sorteo: {
          semilla: "abc123",
          algoritmo: "HMAC-SHA256",
          realizadoAt: "2026-12-01T16:00:00Z",
          realizadoPor: "TI Admin",
          participantes: [{ solicitudId: "s1", nombre: "Carla Gómez", solicitadoAt: "2026-12-01T14:00:00Z" }],
          ganadorSolicitudId: "s1",
        },
      }),
    );
    expect(screen.getByText(/por sorteo de PUB-0009/)).toBeInTheDocument();
    expect(screen.getByText("abc123")).toBeInTheDocument();
  });
});

describe("VentaPanel · aprobación", () => {
  it("approves a pending sale", async () => {
    await abrir(detalle({ puede: { aprobar: true, preparar: false, entregar: false, registrarDescuento: false } }));
    fireEvent.click(screen.getByRole("button", { name: "Aprobar venta" }));
    await waitFor(() => expect(acciones.aprobarVenta).toHaveBeenCalledWith("v1"));
    await waitFor(() => expect(mostrarGuardado).toHaveBeenCalledWith("Venta aprobada"));
    expect(refresh).toHaveBeenCalled();
    await waitFor(() => expect(acciones.cargarVentaDetalle).toHaveBeenCalledTimes(2));
  });

  it("requires a reason to reject", async () => {
    await abrir(detalle({ puede: { aprobar: true, preparar: false, entregar: false, registrarDescuento: false } }));
    fireEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar rechazo" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Escribe el motivo del rechazo.");
    expect(acciones.rechazarVenta).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Motivo del rechazo"), { target: { value: "  Equipo reservado para un proyecto  " } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar rechazo" }));
    await waitFor(() => expect(acciones.rechazarVenta).toHaveBeenCalledWith("v1", "Equipo reservado para un proyecto"));
  });

  it("tells non-superusers who approves", async () => {
    await abrir(detalle());
    expect(screen.queryByRole("button", { name: "Aprobar venta" })).not.toBeInTheDocument();
    expect(screen.getByText("Solo un superusuario puede aprobar ventas.")).toBeInTheDocument();
  });
});

describe("VentaPanel · preparación y entrega", () => {
  const ti = { aprobar: false, preparar: true, entregar: false, registrarDescuento: false };

  it("keeps the erasure step locked until a certificate is attached", async () => {
    await abrir(detalle({ estado: "aprobada", puede: ti }));
    const borrado = screen.getByRole("checkbox", { name: /Borrado seguro de datos/ });
    expect(borrado).toBeDisabled();
    expect(borrado).toHaveAccessibleDescription("Adjunta el certificado para marcar este paso.");
    expect(screen.getByRole("checkbox", { name: /Retirar del dominio/ })).toBeEnabled();
  });

  it("uploads the certificate (compressing photos first)", async () => {
    await abrir(detalle({ estado: "aprobada", puede: ti }));
    const archivo = new File(["x"], "cert.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Adjuntar certificado"), { target: { files: [archivo] } });
    await waitFor(() => expect(acciones.subirCertificado).toHaveBeenCalledWith("v1", archivo));
    expect(comprimirImagen).toHaveBeenCalledWith(archivo);
    await waitFor(() => expect(mostrarGuardado).toHaveBeenCalledWith("Certificado adjuntado"));
  });

  it("refuses a certificate that isn't a PDF or image", async () => {
    await abrir(detalle({ estado: "aprobada", puede: ti }));
    fireEvent.change(screen.getByLabelText("Adjuntar certificado"), { target: { files: [new File(["x"], "c.docx", { type: "application/msword" })] } });
    expect(screen.getByRole("alert")).toHaveTextContent("PDF o una imagen");
    expect(acciones.subirCertificado).not.toHaveBeenCalled();
  });

  it("ticks a step, and the erasure once the certificate exists", async () => {
    await abrir(detalle({ estado: "aprobada", puede: ti, certificado: { nombre: "cert.pdf" } }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Retirar del dominio/ }));
    await waitFor(() => expect(acciones.marcarPaso).toHaveBeenCalledWith("v1", "dominio", true));
    const borrado = screen.getByRole("checkbox", { name: /Borrado seguro de datos/ });
    await waitFor(() => expect(borrado).toBeEnabled());
    fireEvent.click(borrado);
    await waitFor(() => expect(acciones.marcarPaso).toHaveBeenCalledWith("v1", "borrado", true));
  });

  it("opens the certificate in a tab opened during the click", async () => {
    const ventana = { location: { href: "" }, close: vi.fn() };
    const abrirVentana = vi.spyOn(window, "open").mockReturnValue(ventana as unknown as Window);
    await abrir(detalle({ estado: "aprobada", puede: ti, certificado: { nombre: "cert.pdf" } }));
    fireEvent.click(screen.getByRole("button", { name: /Ver certificado/ }));
    expect(abrirVentana).toHaveBeenCalledWith("", "_blank");
    await waitFor(() => expect(ventana.location.href).toBe("https://x/cert.pdf"));
    abrirVentana.mockRestore();
  });

  it("shows a step's error", async () => {
    acciones.marcarPaso.mockResolvedValueOnce({ error: "Sin permiso" } as never);
    await abrir(detalle({ estado: "aprobada", puede: ti }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Quitar cuentas/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin permiso");
  });

  it("disables delivery until the preparation is complete", async () => {
    await abrir(detalle({ estado: "aprobada", puede: ti }));
    expect(screen.getByRole("button", { name: /Entregar y enviar descuento a RRHH/ })).toBeDisabled();
    expect(screen.getByText("Completa la preparación")).toBeInTheDocument();
  });

  it("delivers with the buyer's signature", async () => {
    const hecho = { hechoAt: "2026-12-01T17:00:00Z", por: "TI Admin" };
    await abrir(
      detalle({
        estado: "aprobada",
        certificado: { nombre: "cert.pdf" },
        checklist: { borrado: hecho, dominio: hecho, cuentas: hecho, sim: hecho, etiqueta: hecho },
        puede: { ...ti, entregar: true },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Entregar y enviar descuento a RRHH/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Entregar equipo" });
    expect(dialogo).toHaveTextContent("Al firmar, Carla Gómez recibe el equipo y autoriza el descuento por nómina.");
    const confirmar = within(dialogo).getByRole("button", { name: "Confirmar entrega" });
    expect(confirmar).toBeDisabled();
    fireEvent.click(within(dialogo).getByRole("button", { name: "simular firma" }));
    expect(confirmar).toBeEnabled();
    fireEvent.click(confirmar);
    await waitFor(() => expect(acciones.entregarVenta).toHaveBeenCalledWith("v1", FIRMA_PNG));
    await waitFor(() => expect(mostrarGuardado).toHaveBeenCalledWith("Venta entregada · descuento enviado a RRHH"));
  });

  it("locks the checklist once delivered", async () => {
    const hecho = { hechoAt: "2026-12-01T17:00:00Z", por: "TI Admin" };
    await abrir(
      detalle({
        estado: "entregada",
        entregadaAt: "2026-12-01T18:00:00Z",
        certificado: { nombre: "cert.pdf" },
        checklist: { borrado: hecho, dominio: hecho, cuentas: hecho, sim: hecho, etiqueta: hecho },
        puede: ti,
      }),
    );
    for (const c of screen.getAllByRole("checkbox")) expect(c).toBeDisabled();
    expect(screen.queryByLabelText("Reemplazar certificado")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Entregar y enviar/ })).not.toBeInTheDocument();
  });
});

describe("VentaPanel · RRHH", () => {
  it("registers the payroll deduction after confirming", async () => {
    await abrir(detalle({ estado: "entregada", entregadaAt: "2026-12-01T18:00:00Z", puede: { aprobar: false, preparar: false, entregar: false, registrarDescuento: true } }));
    fireEvent.click(screen.getByRole("button", { name: "Descuento registrado" }));
    const dialogo = await screen.findByRole("dialog", { name: "Registrar el descuento" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Descuento registrado" }));
    await waitFor(() => expect(acciones.registrarDescuento).toHaveBeenCalledWith("v1"));
    await waitFor(() => expect(mostrarGuardado).toHaveBeenCalledWith("Descuento registrado"));
  });
});

describe("VentaPanel · artículo (Fase C)", () => {
  const articulo = (o: Partial<VentaDetalle> = {}) =>
    detalle({
      origen: "articulo",
      activoId: null,
      etiqueta: null,
      nombre: "Escritorio ejecutivo",
      modelo: null,
      categoria: "Mobiliario",
      ubicacion: "Almacén central",
      estado: "aprobada",
      puede: { aprobar: false, preparar: true, entregar: false, registrarDescuento: false },
      ...o,
    });

  it("asks for a single review step, without certificate or IT steps", async () => {
    await abrir(articulo());
    expect(screen.getByText("Mobiliario · se retira en Almacén central")).toBeInTheDocument();
    expect(screen.getByText("Artículo")).toBeInTheDocument();
    expect(screen.queryByText("GSB-00900")).not.toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.queryByRole("checkbox", { name: /Borrado seguro/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Adjuntar certificado/)).not.toBeInTheDocument();
    expect(screen.getByText("0/1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Artículo revisado y listo para entregar/ }));
    await waitFor(() => expect(acciones.marcarPaso).toHaveBeenCalledWith("v1", "revisado", true));
  });

  it("can be delivered once reviewed", async () => {
    await abrir(
      articulo({
        checklist: { revisado: { hechoAt: "2026-12-01T16:00:00Z", por: "Rosa Publicadora" } },
        puede: { aprobar: false, preparar: true, entregar: true, registrarDescuento: false },
      }),
    );
    expect(screen.getByText("1/1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Entregar y enviar descuento a RRHH/ })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /Entregar y enviar descuento a RRHH/ }));
    expect(await screen.findByRole("dialog", { name: "Entregar artículo" })).toBeInTheDocument();
  });
});
