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
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado }));
vi.mock("@/lib/comprimirImagen", () => ({ comprimirImagen }));

import { PublicarArticulo } from "./PublicarArticulo";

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

function abrir() {
  render(<PublicarArticulo ajustes={{ diasCierre: 10 }} categorias={["Mobiliario", "Vehículos"]} empresas={[{ id: "e1", nombre: "Gente Sánchez Business" }]} />);
}

async function agregarFotos(...archivos: File[]) {
  fireEvent.change(screen.getByLabelText("Agregar fotos"), { target: { files: archivos } });
  await waitFor(() => expect(screen.queryByText("Preparando fotos…")).not.toBeInTheDocument());
}

function llenar() {
  fireEvent.change(screen.getByLabelText("Nombre del artículo"), { target: { value: "Escritorio ejecutivo en L" } });
  fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "Mobiliario" } });
  fireEvent.change(screen.getByLabelText("Descripción"), { target: { value: "Madera, 1.60 m" } });
  fireEvent.change(screen.getByLabelText("Año (opcional)"), { target: { value: "2019" } });
  fireEvent.change(screen.getByLabelText("Ubicación o lugar de retiro"), { target: { value: "Almacén central" } });
  fireEvent.change(screen.getByLabelText("Precio de venta"), { target: { value: "4500" } });
}

describe("PublicarArticulo", () => {
  it("shows a live preview of the catalog card as the form is filled", async () => {
    abrir();
    llenar();
    await agregarFotos(foto("frente.png"));
    const vista = screen.getByRole("complementary", { name: "Vista previa del artículo" });
    expect(within(vista).getByText("Escritorio ejecutivo en L")).toBeInTheDocument();
    expect(within(vista).getByText("Mobiliario")).toBeInTheDocument();
    expect(within(vista).getByText("Año 2019 · Se retira en Almacén central")).toBeInTheDocument();
    // 4,500 suggests 3 installments: 1,500 each.
    expect(within(vista).getByText("desde RD$ 1,500/cuota")).toBeInTheDocument();
    expect(within(vista).getByRole("img", { name: "Foto de Escritorio ejecutivo en L" })).toHaveAttribute("src", "blob:frente.jpg");
  });

  it("compresses the photos, keeps their order and uploads them one by one after publishing", async () => {
    abrir();
    llenar();
    await agregarFotos(foto("frente.png"), foto("lado.webp", "image/webp"));
    expect(comprimirImagen).toHaveBeenCalledWith(expect.objectContaining({ name: "frente.png" }), 1600, 0.82);
    expect(comprimirImagen).toHaveBeenCalledWith(expect.objectContaining({ name: "lado.webp" }), 1600, 0.82);
    const lista = screen.getByRole("list", { name: "Fotos" });
    expect(within(lista).getAllByRole("img").map((i) => i.getAttribute("alt"))).toEqual(["Foto 1: frente.jpg", "Foto 2: lado.jpg"]);

    // The side view becomes the cover.
    fireEvent.click(screen.getByRole("button", { name: "Mover foto 2 antes" }));
    expect(within(lista).getAllByRole("img").map((i) => i.getAttribute("alt"))).toEqual(["Foto 1: lado.jpg", "Foto 2: frente.jpg"]);
    expect(within(lista).getByText("Portada")).toBeInTheDocument();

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

  it("refuses to publish without a name or price, and leaves out what isn't a photo", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Publicar artículo" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Escribe el nombre del artículo");
    fireEvent.change(screen.getByLabelText("Nombre del artículo"), { target: { value: "Silla" } });
    fireEvent.change(screen.getByLabelText("Categoría"), { target: { value: "Mobiliario" } });
    fireEvent.click(screen.getByRole("button", { name: "Publicar artículo" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Indica un precio");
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
  });
});
