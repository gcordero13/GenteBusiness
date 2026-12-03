import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PermisosInventario } from "@/lib/inventario/tipos";
import { datosPrueba } from "./datosPrueba";

const acciones = vi.hoisted(() => ({
  cargarImpresoras: vi.fn(),
  crearImpresora: vi.fn(),
  editarImpresora: vi.fn(),
  monitorearActivo: vi.fn(),
  quitarMonitoreo: vi.fn(),
  asignarProveedor: vi.fn(),
  crearProveedor: vi.fn(),
  editarProveedor: vi.fn(),
  desactivarProveedor: vi.fn(),
  crearCotizacion: vi.fn(),
  cambiarEstadoCotizacion: vi.fn(),
}));

vi.mock("./actions", () => acciones);
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));

const { ImpresorasTab } = await import("./ImpresorasTab");

const TODO: PermisosInventario = { ver: true, crear: true, editar: true, borrar: false, administrar: false, autorizar: false };
const SOLO_VER: PermisosInventario = { ver: true, crear: false, editar: false, borrar: false, administrar: false, autorizar: false };
const abrir = vi.fn();

beforeEach(() => {
  for (const f of Object.values(acciones)) f.mockReset();
  acciones.cargarImpresoras.mockResolvedValue(datosPrueba());
  acciones.crearCotizacion.mockResolvedValue({ id: "cot-9" });
  acciones.crearImpresora.mockResolvedValue({ id: "imp-9" });
  vi.stubGlobal("open", abrir);
  abrir.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const pintar = (permisos = TODO, extra: { cotizarInicial?: string[] } = {}) =>
  render(<ImpresorasTab permisos={permisos} contactos={[]} activos={[]} empresas={[]} {...extra} />);

describe("ImpresorasTab", () => {
  it("shows the KPIs, the low supplies to quote and a card per printer", async () => {
    pintar();
    expect(await screen.findByRole("article", { name: "RICOH IM C300" })).toBeInTheDocument();
    expect(screen.getByText("Impresoras monitoreadas")).toBeInTheDocument();
    expect(screen.getByText("Tóner bajo · 3 sin cotizar")).toBeInTheDocument();
    expect(screen.getByText("3 suministros bajos sin cotizar")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(5);

    const ricoh = screen.getByRole("article", { name: "RICOH IM C300" });
    expect(within(ricoh).getByText("En cotización")).toBeInTheDocument();
    expect(within(ricoh).getByText("Nivel desconocido")).toBeInTheDocument();
    expect(within(ricoh).getByText("Poco tóner")).toBeInTheDocument();
    expect(within(ricoh).getByRole("meter", { name: "Cyan Toner: 9 %" })).toBeInTheDocument();

    const samsung = screen.getByRole("article", { name: "Samsung M2020" });
    expect(within(samsung).getByText(/Sin lectura correcta desde hace 3 días/)).toBeInTheDocument();
    expect(within(samsung).getByText("Sin proveedor")).toBeInTheDocument();
  });

  it("filters the cards to the ones with low toner from the KPI", async () => {
    pintar();
    await screen.findByRole("article", { name: "RICOH IM C300" });
    fireEvent.click(screen.getByRole("button", { name: /Tóner bajo · 3 sin cotizar/ }));
    expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual(["RICOH IM C300", "RICOH IM 430 RRHH", "EPSON EM-C8100"]);
  });

  it("sends the checked low supplies to quote by WhatsApp, grouped by supplier", async () => {
    pintar();
    await screen.findByRole("article", { name: "RICOH IM C300" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Print Cartridge Black IM 430 de RICOH IM 430 RRHH" }));
    fireEvent.click(screen.getByRole("button", { name: "Enviar a cotizar (1)" }));

    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Suplidora de Tóner del Caribe")).toBeInTheDocument();
    fireEvent.change(within(dialogo).getByRole("spinbutton", { name: /Cantidad de Print Cartridge Black IM 430/ }), { target: { value: "3" } });
    const mensaje = within(dialogo).getByRole("textbox") as HTMLTextAreaElement;
    expect(mensaje.value).toContain("1. Print Cartridge Black IM 430 — cantidad: 3");
    expect(mensaje.value).toContain("Solicitado por: Gerónimo Cordero");

    fireEvent.click(within(dialogo).getByRole("button", { name: /WhatsApp/ }));
    await waitFor(() => expect(acciones.crearCotizacion).toHaveBeenCalled());
    expect(acciones.crearCotizacion).toHaveBeenCalledWith({
      proveedor_id: "prov-1",
      canal: "whatsapp",
      items: [{ activo_id: "imp-2", suministro_indice: 1, cantidad: 3 }],
      mensaje: mensaje.value,
    });
    await waitFor(() => expect(abrir).toHaveBeenCalled());
    expect(abrir.mock.calls[0][0]).toMatch(/^https:\/\/wa\.me\/18095551234\?text=Hola%2C%20Carlos/);
    expect(abrir.mock.calls[0].slice(1)).toEqual(["_blank", "noopener"]);
    expect(await within(dialogo).findByText("Registrada · WhatsApp")).toBeInTheDocument();
  });

  it("disables WhatsApp for a supplier without it and sends by email", async () => {
    pintar(TODO, { cotizarInicial: ["imp-4:2"] });
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Tintas y Más SRL")).toBeInTheDocument();
    expect(within(dialogo).getByRole("button", { name: /WhatsApp/ })).toBeDisabled();
    expect(within(dialogo).getByText("Sin WhatsApp registrado.")).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Correo/ }));
    await waitFor(() => expect(acciones.crearCotizacion).toHaveBeenCalledWith(expect.objectContaining({ proveedor_id: "prov-2", canal: "correo" })));
    expect(abrir).not.toHaveBeenCalled();
  });

  it("asks to assign a supplier to supplies without one", async () => {
    acciones.asignarProveedor.mockResolvedValue({});
    pintar(TODO, { cotizarInicial: ["imp-5:1"] });
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Sin proveedor")).toBeInTheDocument();
    fireEvent.change(within(dialogo).getByRole("combobox", { name: "Proveedor para estas impresoras" }), { target: { value: "prov-3" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Asignar proveedor" }));
    await waitFor(() => expect(acciones.asignarProveedor).toHaveBeenCalledWith("imp-5", "prov-3"));
    expect(await within(dialogo).findByText("Office Supply RD")).toBeInTheDocument();
    expect(within(dialogo).getByRole("button", { name: /Correo/ })).toBeDisabled();
  });

  it("creates a printer from the dialog", async () => {
    pintar();
    await screen.findByRole("article", { name: "RICOH IM C300" });
    fireEvent.click(screen.getByRole("button", { name: "Nueva impresora" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByPlaceholderText("Ej. RICOH IM 430 RRHH"), { target: { value: "HP Contabilidad" } });
    fireEvent.change(within(dialogo).getByPlaceholderText("192.168.30.136"), { target: { value: "192.168.30.300" } });
    expect(within(dialogo).getByRole("button", { name: "Agregar impresora" })).toBeDisabled();
    fireEvent.change(within(dialogo).getByPlaceholderText("192.168.30.136"), { target: { value: "192.168.30.140" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Agregar impresora" }));
    await waitFor(() => expect(acciones.crearImpresora).toHaveBeenCalled());
    expect(acciones.crearImpresora.mock.calls[0][0]).toMatchObject({ nombre: "HP Contabilidad", ip: "192.168.30.140", umbral: 15, comunidad: "public", proveedorId: null });
  });

  it("hides every write action without Editar", async () => {
    pintar(SOLO_VER);
    await screen.findByRole("article", { name: "RICOH IM C300" });
    expect(screen.queryByRole("button", { name: "Nueva impresora" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Enviar a cotizar/ })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Cotizaciones/ }));
    expect(screen.queryByRole("button", { name: "Cambiar estado" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Proveedores/ }));
    expect(screen.queryByRole("button", { name: "Nuevo proveedor" })).toBeNull();
  });

  it("changes a quote's state with amount and currency", async () => {
    acciones.cambiarEstadoCotizacion.mockResolvedValue({});
    pintar();
    await screen.findByRole("article", { name: "RICOH IM C300" });
    fireEvent.click(screen.getByRole("tab", { name: /Cotizaciones/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cambiar estado" }));
    const dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByPlaceholderText("0.00"), { target: { value: "4,850.50" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(acciones.cambiarEstadoCotizacion).toHaveBeenCalledWith("cot-1", "cotizada", 4850.5, "DOP", ""));
  });
});
