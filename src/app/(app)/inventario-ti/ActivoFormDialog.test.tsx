import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Activo, Categoria, Modelo } from "@/lib/inventario/tipos";

const { guardarActivo, borrarActivo } = vi.hoisted(() => ({ guardarActivo: vi.fn(), borrarActivo: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({ guardarActivo, borrarActivo }));

const { ActivoFormDialog } = await import("./ActivoFormDialog");

const CATEGORIAS: Categoria[] = [
  { id: "c1", nombre: "Laptops", vidaUtilMeses: 36, icono: "laptop" },
  { id: "c2", nombre: "Monitores", vidaUtilMeses: 48, icono: "monitor" },
];
const MODELOS: Modelo[] = [
  { id: "m1", nombre: "Latitude 5440", fabricante: "Dell", categoriaId: "c1", numeroModelo: null, fotoUrl: "https://x/lat.jpg", notas: null, activos: 2 },
  { id: "m2", nombre: "P2422H", fabricante: "Dell", categoriaId: "c2", numeroModelo: null, fotoUrl: null, notas: null, activos: 0 },
];

function renderizar(activo: Activo | null = null) {
  return render(
    <ActivoFormDialog
      activo={activo}
      modelos={MODELOS}
      categorias={CATEGORIAS}
      ubicaciones={[]}
      empresas={[]}
      puedeBorrar={false}
      onCerrar={vi.fn()}
      onBorrado={vi.fn()}
    />,
  );
}

const campo = (nombre: string | RegExp) => screen.getByLabelText(nombre) as HTMLInputElement | HTMLSelectElement;

describe("ActivoFormDialog · modelo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    guardarActivo.mockResolvedValue({ id: "a1" });
  });

  it("offers the catalog grouped by category, plus 'Otro (escribir)'", () => {
    renderizar();
    const select = campo("Modelo") as HTMLSelectElement;
    expect([...select.querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["Laptops", "Monitores"]);
    expect(screen.getByRole("option", { name: "Otro (escribir)" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Crear modelos en Ajustes" }).getAttribute("href")).toBe("/inventario-ti/ajustes");
  });

  it("choosing a model fills the empty manufacturer and category, shows its photo and saves its id", async () => {
    renderizar();
    fireEvent.change(campo("Nombre *"), { target: { value: "Laptop Ventas 03" } });
    fireEvent.change(campo("Modelo"), { target: { value: "m1" } });
    expect(campo("Fabricante").value).toBe("Dell");
    expect(campo(/^Categoría/).value).toBe("c1");
    expect(screen.getByRole("img", { name: "Foto de Latitude 5440" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() =>
      expect(guardarActivo).toHaveBeenCalledWith(
        expect.objectContaining({ modeloId: "m1", modelo: "Latitude 5440", fabricante: "Dell", categoriaId: "c1" }),
      ),
    );
  });

  it("doesn't overwrite a manufacturer or category already chosen", () => {
    renderizar();
    fireEvent.change(campo("Fabricante"), { target: { value: "HP" } });
    fireEvent.change(campo(/^Categoría/), { target: { value: "c2" } });
    fireEvent.change(campo("Modelo"), { target: { value: "m1" } });
    expect(campo("Fabricante").value).toBe("HP");
    expect(campo(/^Categoría/).value).toBe("c2");
  });

  it("keeps a free-text model through 'Otro (escribir)'", async () => {
    const activo = { id: "a9", etiqueta: "GSB-01009", nombre: "Router", modeloId: null, modelo: "RB4011", fabricante: "MikroTik", categoriaId: null } as Activo;
    renderizar(activo);
    expect(campo("Modelo").value).toBe("__otro");
    expect(campo("Modelo (escrito)").value).toBe("RB4011");
    fireEvent.change(campo("Modelo (escrito)"), { target: { value: "RB5009" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(guardarActivo).toHaveBeenCalledWith(expect.objectContaining({ id: "a9", modeloId: null, modelo: "RB5009" })));
  });
});
