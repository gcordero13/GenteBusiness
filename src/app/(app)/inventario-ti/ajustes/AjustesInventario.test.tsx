import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Categoria, Ubicacion } from "@/lib/inventario/tipos";

const guardarCategoria = vi.fn();
const borrarCategoria = vi.fn();
const guardarUbicacion = vi.fn();
const borrarUbicacion = vi.fn();

vi.mock("./actions", () => ({
  guardarCategoria: (...a: unknown[]) => guardarCategoria(...a),
  borrarCategoria: (...a: unknown[]) => borrarCategoria(...a),
  guardarUbicacion: (...a: unknown[]) => guardarUbicacion(...a),
  borrarUbicacion: (...a: unknown[]) => borrarUbicacion(...a),
}));

const { AjustesInventario } = await import("./AjustesInventario");

const CATEGORIAS: Categoria[] = [
  { id: "c1", nombre: "Laptops", vidaUtilMeses: 36, icono: "laptop" },
  { id: "c2", nombre: "Tablets", vidaUtilMeses: 36, icono: "tablet" },
];
const UBICACIONES: Ubicacion[] = [
  { id: "u1", nombre: "Almacén TI", esAlmacen: true },
  { id: "u2", nombre: "Oficina principal", esAlmacen: false },
];

function renderizar() {
  return render(
    <AjustesInventario categorias={CATEGORIAS} ubicaciones={UBICACIONES} usoCategorias={{ c1: 4 }} usoUbicaciones={{ u2: 9 }} />,
  );
}

describe("AjustesInventario", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    guardarCategoria.mockResolvedValue({});
    borrarCategoria.mockResolvedValue({});
    guardarUbicacion.mockResolvedValue({});
    borrarUbicacion.mockResolvedValue({});
  });

  it("saves the edited useful life as a number", async () => {
    renderizar();
    fireEvent.change(screen.getByLabelText("Vida útil (meses) de Laptops"), { target: { value: "48" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Guardar/ })[0]);
    await waitFor(() =>
      expect(guardarCategoria).toHaveBeenCalledWith({ id: "c1", nombre: "Laptops", vidaUtilMeses: 48, icono: "laptop" }),
    );
  });

  it("doesn't save a useful life outside 0-240", () => {
    renderizar();
    fireEvent.change(screen.getByLabelText("Vida útil (meses) de Laptops"), { target: { value: "300" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Guardar/ })[0]);
    expect(guardarCategoria).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/entre 0 y 240/);
  });

  it("deletes an unused category and blocks one with equipment", async () => {
    renderizar();
    expect((screen.getByRole("button", { name: "Borrar Laptops" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Borrar Tablets" }));
    await waitFor(() => expect(borrarCategoria).toHaveBeenCalledWith("c2"));
  });

  it("shows the server's error", async () => {
    guardarCategoria.mockResolvedValue({ error: "Ya existe una categoría con ese nombre" });
    renderizar();
    fireEvent.change(screen.getByLabelText("Nueva categoría"), { target: { value: "Laptops" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Agregar/ })[0]);
    expect(await screen.findByText("Ya existe una categoría con ese nombre")).toBeTruthy();
    expect(guardarCategoria).toHaveBeenCalledWith({ nombre: "Laptops", vidaUtilMeses: 36, icono: "otro" });
  });

  it("marks a location as the IT storeroom", async () => {
    renderizar();
    fireEvent.click(screen.getByLabelText("Almacén de TI: Oficina principal"));
    await waitFor(() => expect(guardarUbicacion).toHaveBeenCalledWith({ id: "u2", nombre: "Oficina principal", esAlmacen: true }));
  });

  it("deletes an unused location", async () => {
    renderizar();
    fireEvent.click(screen.getByRole("button", { name: "Borrar Almacén TI" }));
    await waitFor(() => expect(borrarUbicacion).toHaveBeenCalledWith("u1"));
  });
});
