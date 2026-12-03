import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PermisosInventario } from "@/lib/inventario/tipos";
import { datosPrueba, impresorasPrueba, inactivasPrueba } from "./datosPrueba";

const acciones = vi.hoisted(() => ({
  cargarImpresoras: vi.fn(),
  crearImpresora: vi.fn(),
  editarImpresora: vi.fn(),
  monitorearActivo: vi.fn(),
  quitarMonitoreo: vi.fn(),
  reactivarMonitoreo: vi.fn(),
  impresorasParaStock: vi.fn(),
  asignarProveedor: vi.fn(),
  crearProveedor: vi.fn(),
  editarProveedor: vi.fn(),
  desactivarProveedor: vi.fn(),
  crearCotizacion: vi.fn(),
  cambiarEstadoCotizacion: vi.fn(),
  vincularStock: vi.fn(),
  crearTonerAlmacen: vi.fn(),
  registrarEntradaFaltante: vi.fn(),
  guardarZonaImpresoras: vi.fn(),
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

describe("ImpresorasTab · toner in the warehouse", () => {
  async function abrirPanel(nombre = "RICOH IM C300") {
    const tarjeta = await screen.findByRole("article", { name: nombre });
    fireEvent.click(within(tarjeta).getByRole("button", { name: nombre }));
    return screen.findByRole("dialog", { name: nombre });
  }

  it("shows the linked toner of each cartridge with its units and links another item", async () => {
    acciones.vincularStock.mockResolvedValue({});
    pintar();
    const panel = await abrirPanel();
    expect(within(panel).getAllByText("Tóner negro RICOH IM C300")[0]).toBeInTheDocument();
    expect(within(panel).getByText("3 disponibles")).toBeInTheDocument();
    expect(within(panel).getByText("Sin existencia")).toBeInTheDocument();
    // The waste bottle is never linked.
    expect(within(panel).queryByRole("combobox", { name: "Tóner en almacén de Waste Toner Bottle" })).toBeNull();

    const select = within(panel).getByRole("combobox", { name: "Tóner en almacén de Magenta Toner" });
    // Compatible with the printer's model first.
    expect(within(select).getByRole("group", { name: "Compatibles con RICOH IM C300" })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: "stk-1" } });
    await waitFor(() => expect(acciones.vincularStock).toHaveBeenCalledWith("imp-1", 3, "stk-1"));
    await waitFor(() => expect(acciones.cargarImpresoras).toHaveBeenCalledTimes(2));
  });

  it("registers a toner in the warehouse for the printer's model, color and type", async () => {
    acciones.crearTonerAlmacen.mockResolvedValue({ id: "stk-9", origen: "modelo" });
    pintar();
    const panel = await abrirPanel();
    fireEvent.click(within(panel).getAllByRole("button", { name: "Registrar tóner en almacén" })[3]);
    const dialogo = await screen.findByRole("dialog", { name: "Registrar tóner en almacén" });
    expect(within(dialogo).getByDisplayValue("Yellow Toner")).toBeInTheDocument();
    // The models of the monitored printers, this one's checked; color and type from the supply.
    const modelos = within(dialogo).getByRole("group", { name: "Modelos de impresora compatibles" });
    expect(within(modelos).getAllByRole("checkbox").map((c) => c.closest("label")?.textContent)).toEqual([
      "EPSON WF-C8190 Series1 impresora",
      "RICOH IM 4302 impresoras",
      "RICOH IM C3001 impresora",
      "Samsung M2020 Series1 impresora",
    ]);
    expect(within(modelos).getByRole("checkbox", { name: /RICOH IM C300/ })).toBeChecked();
    expect(within(dialogo).getByRole("combobox", { name: "Color" })).toHaveValue("amarillo");
    expect(within(dialogo).getByRole("combobox", { name: "Tipo" })).toHaveValue("toner");
    fireEvent.change(within(dialogo).getByPlaceholderText("Ej. CF226A"), { target: { value: "842382" } });
    fireEvent.change(within(dialogo).getByRole("spinbutton", { name: "Unidades en almacén" }), { target: { value: "2" } });
    fireEvent.change(within(dialogo).getByPlaceholderText("Opcional"), { target: { value: "5,200" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Registrar" }));
    await waitFor(() =>
      expect(acciones.crearTonerAlmacen).toHaveBeenCalledWith("imp-1", 4, {
        nombre: "Yellow Toner",
        modelo: "842382",
        compatibleCon: "RICOH IM C300",
        total: 2,
        minimo: 1,
        costoUnitario: 5200,
        moneda: "DOP",
        modelosImpresora: ["RICOH IM C300"],
        colorToner: "amarillo",
        tipoSuministro: "toner",
      }),
    );
  });

  it("says where each cartridge's toner comes from: the model, an exception, or none", async () => {
    acciones.vincularStock.mockResolvedValue({});
    const { unmount } = pintar();
    const panel = await abrirPanel();
    const negro = within(panel).getByRole("combobox", { name: "Tóner en almacén de Black Toner" }).closest("div.border-dashed") as HTMLElement;
    expect(within(negro).getByText("Tóner negro RICOH IM C300")).toBeInTheDocument();
    expect(within(negro).getByText("por modelo RICOH IM C300")).toBeInTheDocument();
    expect(within(negro).getByText("3 disponibles")).toBeInTheDocument();
    expect(within(negro).queryByRole("button", { name: "Usar el del modelo" })).toBeNull();
    const amarillo = within(panel).getByRole("combobox", { name: "Tóner en almacén de Yellow Toner" }).closest("div.border-dashed") as HTMLElement;
    expect(within(amarillo).getByText("Ningún consumible es para RICOH IM C300 · Amarillo.")).toBeInTheDocument();

    // RRHH's IM 430 has its own link: "Usar el del modelo" removes it.
    unmount();
    pintar();
    const rrhh = await abrirPanel("RICOH IM 430 RRHH");
    expect(within(rrhh).getByText("asignado a esta impresora")).toBeInTheDocument();
    fireEvent.click(within(rrhh).getByRole("button", { name: "Usar el del modelo" }));
    await waitFor(() => expect(acciones.vincularStock).toHaveBeenCalledWith("imp-2", 1, null));
  });

  it("names the consumables that collide for the same model and color", async () => {
    const d = datosPrueba();
    d.stock.push({ id: "stk-gen", nombre: "Tóner negro genérico C300", modelo: null, compatibleCon: null, total: 6, minimo: 1, activo: true, modelosImpresora: ["RICOH IM C300"], colorToner: "negro", tipoSuministro: "toner" });
    acciones.cargarImpresoras.mockResolvedValue(d);
    pintar();
    const panel = await abrirPanel();
    expect(within(panel).getByText("varios coinciden")).toBeInTheDocument();
    expect(within(panel).getByText(/Tóner negro genérico C300 y Tóner negro RICOH IM C300 son para RICOH IM C300 · Negro: no se descuenta de ninguno/)).toBeInTheDocument();
  });

  it("lists the printer's cartridge changes with pages yielded and the warehouse exit", async () => {
    acciones.registrarEntradaFaltante.mockResolvedValue({});
    pintar();
    const panel = await abrirPanel();
    const historial = within(panel).getByRole("region", { name: "Cambios de tóner" });
    const filas = within(historial).getAllByRole("listitem");
    expect(filas).toHaveLength(4);
    expect(within(filas[1]).getByText(/8,420 págs\. con el anterior/)).toBeInTheDocument();
    expect(within(filas[1]).getByText("Salida del almacén")).toBeInTheDocument();
    expect(within(filas[2]).getByText("Entrada registrada")).toBeInTheDocument();

    // The pending one: register the entry that was missing.
    fireEvent.click(within(filas[0]).getByRole("button", { name: "Registrar entrada" }));
    expect(within(filas[0]).getByText(/La existencia no cambia/)).toBeInTheDocument();
    fireEvent.click(within(filas[0]).getByRole("button", { name: "Confirmar entrada" }));
    await waitFor(() => expect(acciones.registrarEntradaFaltante).toHaveBeenCalledWith("cam-1", null));
  });

  it("shows the exits without stock in the tab; an unlinked one asks for the item first", async () => {
    acciones.registrarEntradaFaltante.mockResolvedValue({});
    pintar();
    const seccion = await screen.findByRole("region", { name: "Salidas sin existencia" });
    expect(within(seccion).getByText("2 salidas sin existencia")).toBeInTheDocument();
    const epson = within(seccion).getAllByRole("listitem")[1];
    expect(within(epson).getByText(/Sin tóner vinculado/)).toBeInTheDocument();
    fireEvent.click(within(epson).getByRole("button", { name: "Registrar entrada" }));
    expect(within(epson).getByRole("button", { name: "Confirmar entrada" })).toBeDisabled();
    fireEvent.change(within(epson).getByRole("combobox", { name: "Tóner del almacén para Cyan Ink T05A2" }), { target: { value: "stk-5" } });
    fireEvent.click(within(epson).getByRole("button", { name: "Confirmar entrada" }));
    await waitFor(() => expect(acciones.registrarEntradaFaltante).toHaveBeenCalledWith("cam-2", "stk-5"));
  });

  it("shows no warehouse writes without Editar", async () => {
    pintar(SOLO_VER);
    const seccion = await screen.findByRole("region", { name: "Salidas sin existencia" });
    expect(within(seccion).queryByRole("button", { name: "Registrar entrada" })).toBeNull();
    const panel = await abrirPanel();
    expect(within(panel).getAllByText("Tóner negro RICOH IM C300")[0]).toBeInTheDocument();
    expect(within(panel).queryByRole("combobox")).toBeNull();
    expect(within(panel).queryByRole("button", { name: /Registrar/ })).toBeNull();
  });
});

describe("ImpresorasTab · zones", () => {
  it("lists every zone with its printers and the ones with a responsible person", async () => {
    pintar();
    await screen.findByRole("article", { name: "RICOH IM C300" });
    fireEvent.click(screen.getByRole("tab", { name: /Zonas/ }));
    const rrhh = screen.getByRole("listitem", { name: "Recursos Humanos" });
    expect(within(rrhh).getByText("RICOH IM 430 RRHH")).toBeInTheDocument();
    expect(within(rrhh).getByText("Piso 2")).toBeInTheDocument();
    expect(within(screen.getByRole("listitem", { name: "Contabilidad" })).getByText("Sin impresoras en esta zona.")).toBeInTheDocument();
    const sinZona = screen.getByRole("listitem", { name: "Sin zona" });
    expect(within(sinZona).getByText("KEXFORD RICOH IM 430")).toBeInTheDocument();
    expect(within(sinZona).getByText("1 con responsable")).toBeInTheDocument();
  });

  it("creates and edits zones from the Zonas view", async () => {
    acciones.guardarZonaImpresoras.mockResolvedValue({ id: "zona-9" });
    pintar();
    await screen.findByRole("article", { name: "RICOH IM C300" });
    fireEvent.click(screen.getByRole("tab", { name: /Zonas/ }));
    fireEvent.click(screen.getByRole("button", { name: "Nueva zona" }));
    let dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByPlaceholderText("Ej. Contabilidad"), { target: { value: "Ferretería" } });
    fireEvent.change(within(dialogo).getByPlaceholderText("Ej. Piso 2, junto a RRHH"), { target: { value: "Almacén de la ferretería" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Crear zona" }));
    await waitFor(() => expect(acciones.guardarZonaImpresoras).toHaveBeenCalledWith({ id: undefined, nombre: "Ferretería", descripcion: "Almacén de la ferretería" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Editar Tecnología" }));
    dialogo = await screen.findByRole("dialog");
    fireEvent.change(within(dialogo).getByDisplayValue("Tecnología"), { target: { value: "TI" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(acciones.guardarZonaImpresoras).toHaveBeenLastCalledWith({ id: "z-tec", nombre: "TI", descripcion: "" }));
  });

  it("creates a zone inline from the printer dialog and picks it", async () => {
    acciones.guardarZonaImpresoras.mockResolvedValue({ id: "zona-9" });
    pintar();
    await screen.findByRole("article", { name: "RICOH IM C300" });
    fireEvent.click(screen.getByRole("button", { name: "Nueva impresora" }));
    const dialogo = await screen.findByRole("dialog", { name: "Nueva impresora" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Nueva zona" }));
    const zona = await screen.findByRole("dialog", { name: "Nueva zona" });
    fireEvent.change(within(zona).getByPlaceholderText("Ej. Contabilidad"), { target: { value: "Ferretería" } });
    fireEvent.click(within(zona).getByRole("button", { name: "Crear zona" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Nueva zona" })).toBeNull());
    const select = screen.getByRole("dialog", { name: "Nueva impresora" }).querySelector("select") as HTMLSelectElement;
    expect(select.value).toBe("zona-9");
    expect(within(select).getByRole("option", { name: "Ferretería" })).toBeInTheDocument();
  });

  it("filters the grid by zone and groups it by zone", async () => {
    pintar();
    await screen.findByRole("article", { name: "RICOH IM C300" });
    fireEvent.change(screen.getByRole("combobox", { name: "Filtrar por zona" }), { target: { value: "z-rrhh" } });
    expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual(["RICOH IM 430 RRHH"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Filtrar por zona" }), { target: { value: "" } });

    fireEvent.click(screen.getByRole("button", { name: "Agrupar por zona" }));
    expect(screen.getByRole("button", { name: "Agrupar por zona" })).toHaveAttribute("aria-pressed", "true");
    const grupos = screen.getAllByRole("region").filter((r) => r.querySelector("h3 svg"));
    expect(grupos.map((g) => g.getAttribute("aria-label"))).toEqual(["Almacén TI", "Oficina principal", "Recursos Humanos", "Tecnología", "Sin zona"]);
    expect(within(screen.getByRole("region", { name: "Sin zona" })).getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual(["KEXFORD RICOH IM 430"]);
  });

  describe("No monitoreadas", () => {
    const conInactivas = () => datosPrueba({ impresoras: [...impresorasPrueba(), ...inactivasPrueba()] });

    it("keeps them out of the KPIs and alerts, collapsed under the grid", async () => {
      acciones.cargarImpresoras.mockResolvedValue(conInactivas());
      pintar();
      await screen.findByRole("article", { name: "RICOH IM C300" });
      // The Brother's 12 % toner isn't a low-toner alert: it isn't monitored.
      expect(screen.getByText("Tóner bajo · 3 sin cotizar")).toBeInTheDocument();
      expect(screen.getByText("3 suministros bajos sin cotizar")).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /Impresoras/ })).toHaveTextContent("Impresoras5");
      expect(screen.getAllByRole("article")).toHaveLength(5);

      const seccion = screen.getByRole("region", { name: "No monitoreadas" });
      const toggle = within(seccion).getByRole("button", { name: /No monitoreadas \(2\)/ });
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      const hp = within(seccion).getByRole("article", { name: "HP LaserJet M404 Contabilidad" });
      expect(within(hp).getByText("192.168.30.88")).toBeInTheDocument();
      expect(within(hp).getByText("Contabilidad")).toBeInTheDocument();
      expect(within(hp).getByText(/^Desde el 28 nov/)).toHaveAttribute("title", expect.stringMatching(/^Sin monitorear desde el 28 nov/));
      const brother = within(seccion).getByRole("article", { name: "Brother HL-L2350 Recepción" });
      expect(within(brother).getByText("Sin monitorear")).toBeInTheDocument();
      expect(within(brother).getByText("Juan Rodríguez")).toBeInTheDocument();
    });

    it("monitors one again from its card and reloads", async () => {
      acciones.cargarImpresoras.mockResolvedValue(conInactivas());
      acciones.reactivarMonitoreo.mockResolvedValue({});
      pintar();
      fireEvent.click(await screen.findByRole("button", { name: /No monitoreadas/ }));
      fireEvent.click(screen.getByRole("button", { name: "Volver a monitorear HP LaserJet M404 Contabilidad" }));
      await waitFor(() => expect(acciones.reactivarMonitoreo).toHaveBeenCalledWith("imp-9"));
      await waitFor(() => expect(acciones.cargarImpresoras).toHaveBeenCalledTimes(2));
    });

    it("shows why it can't be monitored again", async () => {
      acciones.cargarImpresoras.mockResolvedValue(conInactivas());
      acciones.reactivarMonitoreo.mockResolvedValue({ error: "La IP 192.168.30.88 ya la usa RICOH IM C300, que sí se monitorea. Cámbiale la IP a una de las dos (Editar) y vuelve a intentarlo." });
      pintar();
      fireEvent.click(await screen.findByRole("button", { name: /No monitoreadas/ }));
      const hp = screen.getByRole("article", { name: "HP LaserJet M404 Contabilidad" });
      fireEvent.click(within(hp).getByRole("button", { name: /Volver a monitorear/ }));
      expect(await within(hp).findByRole("alert")).toHaveTextContent("La IP 192.168.30.88 ya la usa RICOH IM C300");
      expect(acciones.cargarImpresoras).toHaveBeenCalledTimes(1);
    });

    it("monitors one again from its panel, which shows it as not monitored", async () => {
      acciones.cargarImpresoras.mockResolvedValue(conInactivas());
      acciones.reactivarMonitoreo.mockResolvedValue({});
      pintar();
      fireEvent.click(await screen.findByRole("button", { name: /No monitoreadas/ }));
      fireEvent.click(screen.getByRole("button", { name: "Brother HL-L2350 Recepción" }));
      const panel = await screen.findByRole("dialog");
      expect(within(panel).getByText("No monitoreada")).toBeInTheDocument();
      expect(within(panel).queryByRole("button", { name: "Dejar de monitorear" })).toBeNull();
      // Its stale 12 % isn't offered to quote.
      expect(within(panel).queryByRole("button", { name: /Enviar a cotizar/ })).toBeNull();
      fireEvent.click(within(panel).getByRole("button", { name: "Volver a monitorear" }));
      await waitFor(() => expect(acciones.reactivarMonitoreo).toHaveBeenCalledWith("imp-10"));
    });

    it("has no 'Volver a monitorear' without Editar", async () => {
      acciones.cargarImpresoras.mockResolvedValue({ ...conInactivas(), permisos: { ver: true, editar: false } });
      pintar(SOLO_VER);
      fireEvent.click(await screen.findByRole("button", { name: /No monitoreadas/ }));
      expect(screen.getByRole("article", { name: "HP LaserJet M404 Contabilidad" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Volver a monitorear/ })).toBeNull();
    });

    it("doesn't show the section when every printer is monitored", async () => {
      pintar();
      await screen.findByRole("article", { name: "RICOH IM C300" });
      expect(screen.queryByRole("region", { name: "No monitoreadas" })).toBeNull();
    });
  });
});
