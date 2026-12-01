import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Categoria, Modelo } from "@/lib/inventario/tipos";

const { guardarModelo, subirFotoModelo, quitarFotoModelo, borrarModelo, comprimirImagen } = vi.hoisted(() => ({
  guardarModelo: vi.fn(),
  subirFotoModelo: vi.fn(),
  quitarFotoModelo: vi.fn(),
  borrarModelo: vi.fn(),
  comprimirImagen: vi.fn(),
}));

vi.mock("./modelosActions", () => ({ guardarModelo, subirFotoModelo, quitarFotoModelo, borrarModelo }));
vi.mock("@/lib/comprimirImagen", () => ({ comprimirImagen }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));

const { ModelosCard } = await import("./ModelosCard");

const CATEGORIAS: Categoria[] = [{ id: "c1", nombre: "Laptops", vidaUtilMeses: 36, icono: "laptop" }];
const MODELOS: Modelo[] = [
  { id: "m1", nombre: "Latitude 5440", fabricante: "Dell", categoriaId: "c1", numeroModelo: "P137G", fotoUrl: null, notas: null, activos: 3 },
  { id: "m2", nombre: "ThinkPad E14", fabricante: "Lenovo", categoriaId: null, numeroModelo: null, fotoUrl: "https://x/foto.jpg", notas: null, activos: 0 },
];

describe("ModelosCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    guardarModelo.mockResolvedValue({ id: "nuevo" });
    subirFotoModelo.mockResolvedValue({});
    quitarFotoModelo.mockResolvedValue({});
    borrarModelo.mockResolvedValue({});
  });

  it("lists the models with their details and tells where the photo shows", () => {
    render(<ModelosCard modelos={MODELOS} categorias={CATEGORIAS} />);
    expect(screen.getByText("Dell · Laptops · N.º P137G")).toBeTruthy();
    expect(screen.getByText("3 equipos")).toBeTruthy();
    expect(screen.getByText("La foto del modelo aparece en el acuse de entrega.")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Foto de ThinkPad E14" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Subir foto/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Cambiar foto/ })).toBeTruthy();
  });

  it("creates a model", async () => {
    render(<ModelosCard modelos={MODELOS} categorias={CATEGORIAS} />);
    fireEvent.click(screen.getByRole("button", { name: /Nuevo modelo/ }));
    fireEvent.change(screen.getByLabelText("Nombre del modelo"), { target: { value: "EliteBook 840" } });
    fireEvent.change(screen.getByLabelText("Fabricante"), { target: { value: "HP" } });
    fireEvent.change(screen.getByLabelText("Categoría del modelo"), { target: { value: "c1" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar modelo/ }));
    await waitFor(() =>
      expect(guardarModelo).toHaveBeenCalledWith({ nombre: "EliteBook 840", fabricante: "HP", categoriaId: "c1", numeroModelo: "", notas: "" }),
    );
    await waitFor(() => expect(screen.queryByLabelText("Nombre del modelo")).toBeNull());
  });

  it("edits a model with its id and shows the server's duplicate error", async () => {
    guardarModelo.mockResolvedValue({ error: "Ya existe ese modelo" });
    render(<ModelosCard modelos={MODELOS} categorias={CATEGORIAS} />);
    fireEvent.click(screen.getByRole("button", { name: "Editar Latitude 5440" }));
    fireEvent.change(screen.getByLabelText("Nombre del modelo"), { target: { value: "ThinkPad E14" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar modelo/ }));
    expect(await screen.findByText("Ya existe ese modelo")).toBeTruthy();
    expect(guardarModelo).toHaveBeenCalledWith(expect.objectContaining({ id: "m1", nombre: "ThinkPad E14", fabricante: "Dell" }));
  });

  it("uploads the photo compressed to 800 px", async () => {
    const original = new File(["x".repeat(5000)], "foto.png", { type: "image/png" });
    const comprimida = new File(["y"], "foto.jpg", { type: "image/jpeg" });
    comprimirImagen.mockResolvedValue(comprimida);
    render(<ModelosCard modelos={MODELOS} categorias={CATEGORIAS} />);
    fireEvent.change(screen.getByLabelText("Foto de Latitude 5440"), { target: { files: [original] } });
    await waitFor(() => expect(subirFotoModelo).toHaveBeenCalledWith("m1", comprimida));
    expect(comprimirImagen).toHaveBeenCalledWith(original, 800, 0.85);
  });

  it("rejects files that aren't photos", () => {
    render(<ModelosCard modelos={MODELOS} categorias={CATEGORIAS} />);
    fireEvent.change(screen.getByLabelText("Foto de Latitude 5440"), { target: { files: [new File(["%PDF"], "a.pdf", { type: "application/pdf" })] } });
    expect(screen.getByRole("alert").textContent).toMatch(/JPG, PNG o WebP/);
    expect(subirFotoModelo).not.toHaveBeenCalled();
  });

  it("removes a photo", async () => {
    render(<ModelosCard modelos={MODELOS} categorias={CATEGORIAS} />);
    fireEvent.click(screen.getByRole("button", { name: "Quitar foto de ThinkPad E14" }));
    await waitFor(() => expect(quitarFotoModelo).toHaveBeenCalledWith("m2"));
  });

  it("blocks deleting a model in use and deletes an unused one", async () => {
    render(<ModelosCard modelos={MODELOS} categorias={CATEGORIAS} />);
    expect((screen.getByRole("button", { name: "Borrar Latitude 5440" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Borrar ThinkPad E14" }));
    await waitFor(() => expect(borrarModelo).toHaveBeenCalledWith("m2"));
  });
});
