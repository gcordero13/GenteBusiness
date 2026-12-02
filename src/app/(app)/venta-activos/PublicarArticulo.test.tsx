import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { acciones, refresh, mostrarGuardado, comprimirImagen } = vi.hoisted(() => ({
  acciones: {
    publicarArticulo: vi.fn(async () => ({ id: "pub-9", numero: "PUB-2026-0009" }) as { id?: string; numero?: string; error?: string }),
    subirFotoPublicacion: vi.fn<(id: string, archivo: File) => Promise<{ foto?: { id: string; url: string }; error?: string }>>(async () => ({
      foto: { id: "f", url: "https://x/f.jpg" },
    })),
  },
  refresh: vi.fn(),
  mostrarGuardado: vi.fn(),
  // Stands in for the canvas compression: a smaller JPEG named after the original.
  comprimirImagen: vi.fn(async (f: File) => new File(["jpg"], `${f.name.replace(/\.[^.]+$/, "")}.jpg`, { type: "image/jpeg" })),
}));

vi.mock("./articulosActions", () => acciones);
// The preview is the catalog's real card, whose module also imports the catalog actions.
vi.mock("./actions", () => ({ retirarSolicitud: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado }));
vi.mock("@/lib/comprimirImagen", () => ({ comprimirImagen }));

import { PublicarArticulo, conMiles, limpiarPrecio } from "./PublicarArticulo";
import { hoyRD, sumarDias } from "./piezas";

// jsdom has no object URLs: give each local photo a recognizable one.
const originales = { crear: URL.createObjectURL, liberar: URL.revokeObjectURL };
beforeAll(() => {
  URL.createObjectURL = vi.fn((f: Blob) => `blob:${(f as File).name}`);
  URL.revokeObjectURL = vi.fn();
});
afterAll(() => {
  URL.createObjectURL = originales.crear;
  URL.revokeObjectURL = originales.liberar;
});
beforeEach(() => vi.clearAllMocks());

const foto = (nombre: string, tipo = "image/png") => new File(["x".repeat(10)], nombre, { type: tipo });

function abrir(onVerCatalogo?: () => void) {
  render(
    <PublicarArticulo
      ajustes={{ diasCierre: 10 }}
      categorias={["Mobiliario", "Vehículos"]}
      empresas={[{ id: "e1", nombre: "Gente Sánchez Business" }]}
      onVerCatalogo={onVerCatalogo}
    />,
  );
}

async function agregarFotos(...archivos: File[]) {
  fireEvent.change(screen.getByLabelText("Agregar fotos"), { target: { files: archivos } });
  await waitFor(() => expect(screen.queryByText(/Preparando fotos/)).not.toBeInTheDocument());
}

function llenar() {
  fireEvent.change(screen.getByLabelText("Nombre del artículo"), { target: { value: "Escritorio ejecutivo en L" } });
  fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "Mobiliario" } });
  fireEvent.change(screen.getByLabelText("Descripción (opcional)"), { target: { value: "Madera, 1.60 m" } });
  fireEvent.change(screen.getByLabelText("Año (opcional)"), { target: { value: "2019" } });
  fireEvent.change(screen.getByLabelText("Ubicación o lugar de retiro (opcional)"), { target: { value: "Almacén central" } });
  fireEvent.change(screen.getByLabelText("Precio de venta"), { target: { value: "4500" } });
}

/** Text split across elements ("desde <span>RD$ 1,500</span>/cuota"): the innermost element that reads exactly `texto`. */
const texto = (t: string) => (_: string, el: Element | null) => el?.textContent === t && ![...el.children].some((c) => c.textContent === t);

const altFotos = () => within(screen.getByRole("list", { name: "Fotos" })).getAllByRole("img").map((i) => i.getAttribute("alt"));
const checklist = () => within(screen.getByRole("list", { name: "Lista para publicar" })).getAllByRole("listitem").map((li) => li.textContent);

describe("PublicarArticulo", () => {
  it("lays the form out in four numbered steps", () => {
    abrir();
    const pasos = ["Fotos", "Información", "Precio y pago", "Retiro y cierre"].map((n) => screen.getByRole("region", { name: n }));
    // Photos first, in this order.
    for (let i = 1; i < pasos.length; i++) expect(pasos[i - 1].compareDocumentPosition(pasos[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(pasos[1]).getByLabelText("Nombre del artículo")).toBeInTheDocument();
    expect(within(pasos[2]).getByLabelText("Precio de venta")).toBeInTheDocument();
    expect(within(pasos[3]).getByLabelText("Cierre de solicitudes")).toBeInTheDocument();
    // Condition as three cards, "Bueno" by default.
    expect(screen.getByRole("radio", { name: /^Bueno/ })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /^Con detalles/ }));
    expect(screen.getByRole("radio", { name: /^Con detalles/ })).toBeChecked();
  });

  it("shows the real catalog card as the form is filled", async () => {
    abrir();
    llenar();
    await agregarFotos(foto("frente.png"));
    const vista = screen.getByRole("region", { name: "Vista previa del artículo" });
    expect(within(vista).getByText("Escritorio ejecutivo en L")).toBeInTheDocument();
    expect(within(vista).getByText("Mobiliario")).toBeInTheDocument();
    expect(within(vista).getByText("Año 2019 · Se retira en Almacén central")).toBeInTheDocument();
    expect(within(vista).getByText("RD$ 4,500")).toBeInTheDocument();
    // 4,500 suggests 3 installments: 1,500 each.
    expect(within(vista).getByText(texto("desde RD$ 1,500/cuota"))).toBeInTheDocument();
    expect(within(vista).getByText("Quedan 10 días")).toBeInTheDocument();
    expect(within(vista).getByRole("img", { name: "Foto de Escritorio ejecutivo en L" })).toHaveAttribute("src", "blob:frente.jpg");
  });

  it("formats the price with thousands and shows the per-installment amount live", () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Precio de venta"), { target: { value: "RD$ 12,000" } });
    expect(screen.getByLabelText("Precio de venta")).toHaveValue("12,000");
    // 12,000 suggests 6 installments.
    expect(screen.getByRole("radio", { name: "6 cuotas" })).toBeChecked();
    expect(screen.getByText(texto("6 cuotas de RD$ 2,000"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "4 cuotas" }));
    expect(screen.getByText(texto("4 cuotas de RD$ 3,000"))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Usar sugerencia (6)" }));
    expect(screen.getByRole("radio", { name: "6 cuotas" })).toBeChecked();
    expect(conMiles("1234567.5")).toBe("1,234,567.5");
    expect(limpiarPrecio("RD$ 007,400.555")).toBe("7400.55");
  });

  it("ticks the checklist as each part is ready (a photo is only recommended)", async () => {
    abrir();
    expect(checklist()).toEqual(["Falta: Título", "Falta: Categoría", "Falta: Al menos 1 fotoRecomendado", "Falta: Precio", "Listo: Fecha de cierre"]);
    expect(screen.getByText("Recomendado")).toBeInTheDocument();
    llenar();
    expect(checklist()).toEqual(["Listo: Título", "Listo: Categoría", "Falta: Al menos 1 fotoRecomendado", "Listo: Precio", "Listo: Fecha de cierre"]);
    await agregarFotos(foto("frente.png"));
    expect(checklist()).toEqual(["Listo: Título", "Listo: Categoría", "Listo: Al menos 1 foto", "Listo: Precio", "Listo: Fecha de cierre"]);
  });

  it("sets the closing date with the quick chips", () => {
    abrir();
    const cierre = screen.getByLabelText("Cierre de solicitudes");
    expect(cierre).toHaveValue(sumarDias(hoyRD(), 10));
    expect(screen.getByRole("button", { name: "10 días" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "15 días" }));
    expect(cierre).toHaveValue(sumarDias(hoyRD(), 15));
    expect(screen.getByRole("button", { name: "15 días" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "7 días" }));
    expect(cierre).toHaveValue(sumarDias(hoyRD(), 7));
  });

  it("offers the categories in use as chips", () => {
    abrir();
    fireEvent.click(within(screen.getByRole("group", { name: "Categorías sugeridas" })).getByRole("button", { name: "Vehículos" }));
    expect(screen.getByLabelText("Categoría")).toHaveValue("Vehículos");
    expect(within(screen.getByRole("group", { name: "Categorías sugeridas" })).getByRole("button", { name: "Vehículos" })).toHaveAttribute("aria-pressed", "true");
  });

  it("reorders photos by dragging, with the arrows or by making one the cover", async () => {
    abrir();
    await agregarFotos(foto("frente.png"), foto("lado.png"), foto("detalle.png"));
    expect(altFotos()).toEqual(["Foto 1: frente.jpg", "Foto 2: lado.jpg", "Foto 3: detalle.jpg"]);
    const items = within(screen.getByRole("list", { name: "Fotos" })).getAllByRole("listitem");
    // Drag the third onto the first.
    fireEvent.dragStart(items[2]);
    fireEvent.dragOver(items[0]);
    fireEvent.drop(items[0]);
    expect(altFotos()).toEqual(["Foto 1: detalle.jpg", "Foto 2: frente.jpg", "Foto 3: lado.jpg"]);
    fireEvent.click(screen.getByRole("button", { name: "Usar foto 3 como portada" }));
    expect(altFotos()).toEqual(["Foto 1: lado.jpg", "Foto 2: detalle.jpg", "Foto 3: frente.jpg"]);
    fireEvent.click(screen.getByRole("button", { name: "Mover foto 1 después" }));
    expect(altFotos()).toEqual(["Foto 1: detalle.jpg", "Foto 2: lado.jpg", "Foto 3: frente.jpg"]);
    fireEvent.click(screen.getByRole("button", { name: "Quitar foto 3" }));
    expect(altFotos()).toEqual(["Foto 1: detalle.jpg", "Foto 2: lado.jpg"]);
    expect(screen.getByText("2 de 8")).toBeInTheDocument();
  });

  it("compresses the photos, keeps their order and uploads them one by one after publishing", async () => {
    const verCatalogo = vi.fn();
    abrir(verCatalogo);
    llenar();
    await agregarFotos(foto("frente.png"), foto("lado.webp", "image/webp"));
    expect(comprimirImagen).toHaveBeenCalledWith(expect.objectContaining({ name: "frente.png" }), 1600, 0.82);
    expect(comprimirImagen).toHaveBeenCalledWith(expect.objectContaining({ name: "lado.webp" }), 1600, 0.82);
    expect(altFotos()).toEqual(["Foto 1: frente.jpg", "Foto 2: lado.jpg"]);

    // The side view becomes the cover.
    fireEvent.click(screen.getByRole("button", { name: "Mover foto 2 antes" }));
    expect(altFotos()).toEqual(["Foto 1: lado.jpg", "Foto 2: frente.jpg"]);
    expect(within(screen.getByRole("list", { name: "Fotos" })).getByText("Portada")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Publicar artículo" }));
    await waitFor(() => expect(acciones.subirFotoPublicacion).toHaveBeenCalledTimes(2));
    expect(acciones.publicarArticulo).toHaveBeenCalledWith({
      titulo: "Escritorio ejecutivo en L",
      categoria: "Mobiliario",
      descripcion: "Madera, 1.60 m",
      condicion: "bueno",
      anio: 2019,
      companyId: "e1",
      ubicacion: "Almacén central",
      precio: 4500,
      cuotasMax: 3,
      cierraEl: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    // Published first, then each photo with the new id, in the order shown.
    expect(acciones.publicarArticulo.mock.invocationCallOrder[0]).toBeLessThan(acciones.subirFotoPublicacion.mock.invocationCallOrder[0]);
    expect(acciones.subirFotoPublicacion.mock.calls.map(([id, f]) => [id, f.name])).toEqual([
      ["pub-9", "lado.jpg"],
      ["pub-9", "frente.jpg"],
    ]);
    await waitFor(() => expect(mostrarGuardado).toHaveBeenCalledWith("Escritorio ejecutivo en L publicado en el catálogo"));
    expect(refresh).toHaveBeenCalled();

    // The success state shows the card that went out, and where to go next.
    const exito = screen.getByRole("region", { name: "¡Publicado en el catálogo!" });
    expect(within(exito).getByText(/PUB-2026-0009/)).toBeInTheDocument();
    expect(within(exito).getByRole("img", { name: "Foto de Escritorio ejecutivo en L" })).toHaveAttribute("src", "blob:lado.jpg");
    fireEvent.click(within(exito).getByRole("button", { name: "Ver en el catálogo" }));
    expect(verCatalogo).toHaveBeenCalled();
    fireEvent.click(within(exito).getByRole("button", { name: "Publicar otro" }));
    // The form starts over.
    expect(screen.getByLabelText("Nombre del artículo")).toHaveValue("");
    expect(screen.queryByRole("list", { name: "Fotos" })).not.toBeInTheDocument();
  });

  it("keeps the publication and lists the photos that failed", async () => {
    acciones.subirFotoPublicacion
      .mockResolvedValueOnce({ foto: { id: "f1", url: "u" } })
      .mockResolvedValueOnce({ error: "La foto no puede pasar de 2 MB." });
    abrir();
    llenar();
    await agregarFotos(foto("frente.png"), foto("lado.png"));
    fireEvent.click(screen.getByRole("button", { name: "Publicar artículo" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("PUB-2026-0009 se publicó, pero algunas fotos no se pudieron subir:");
    expect(alerta).toHaveTextContent("lado.jpg: La foto no puede pasar de 2 MB.");
    expect(mostrarGuardado).toHaveBeenCalledWith("PUB-2026-0009 publicado · faltan 1 foto(s)");
  });

  it("refuses to publish without a name or price, marks the fields and leaves out what isn't a photo", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Publicar artículo" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Escribe el nombre del artículo · y 2 más por revisar");
    // Inline, next to each field, and the first one gets the focus.
    expect(screen.getByLabelText("Nombre del artículo")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Nombre del artículo")).toHaveFocus();
    expect(screen.getByText("Indica la categoría")).toBeInTheDocument();
    expect(screen.getByLabelText("Precio de venta")).toHaveAccessibleDescription("Indica un precio");

    fireEvent.change(screen.getByLabelText("Nombre del artículo"), { target: { value: "Silla" } });
    fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "Mobiliario" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/^Indica un precio$/);
    expect(screen.getByLabelText("Nombre del artículo")).toHaveAttribute("aria-invalid", "false");
    fireEvent.click(screen.getByRole("button", { name: "Publicar artículo" }));
    expect(acciones.publicarArticulo).not.toHaveBeenCalled();

    await agregarFotos(foto("animada.gif", "image/gif"));
    expect(screen.getByText("animada.gif: solo fotos JPG, PNG o WebP")).toBeInTheDocument();
    expect(comprimirImagen).not.toHaveBeenCalled();
  });

  it("shows the server's error and uploads nothing when publishing fails", async () => {
    acciones.publicarArticulo.mockResolvedValueOnce({ error: "No tienes permiso para hacer esto en Venta de activos." });
    abrir();
    llenar();
    await agregarFotos(foto("frente.png"));
    fireEvent.click(screen.getByRole("button", { name: "Publicar artículo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No tienes permiso");
    expect(acciones.subirFotoPublicacion).not.toHaveBeenCalled();
    // Nothing was lost: the form is still filled.
    expect(screen.getByLabelText("Nombre del artículo")).toHaveValue("Escritorio ejecutivo en L");
  });
});
