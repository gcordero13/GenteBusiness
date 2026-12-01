import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Categoria, Contacto, Empresa, Ubicacion } from "@/lib/inventario/tipos";

const importarActivos = vi.fn();
const push = vi.fn();
const mostrarGuardado = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("./actions", () => ({ importarActivos: (...a: unknown[]) => importarActivos(...a) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: (...a: unknown[]) => mostrarGuardado(...a) }));

const { ImportarSnipeIt } = await import("./ImportarSnipeIt");

const CONTACTOS: Contacto[] = [
  {
    id: "c-ana",
    nombre: "Ana Pérez",
    email: "ana@gente.do",
    puesto: null,
    extension: null,
    departamento: "TI",
    empresaId: null,
    empresa: null,
    activo: true,
    inactivoDesde: null,
  },
];
const CATEGORIAS: Categoria[] = [
  { id: "cat-lap", nombre: "Laptops", vidaUtilMeses: 36, icono: "laptop" },
  { id: "cat-mon", nombre: "Monitores", vidaUtilMeses: 48, icono: "monitor" },
];
const UBICACIONES: Ubicacion[] = [{ id: "u-of", nombre: "Oficina principal", esAlmacen: false }];
const EMPRESAS: Empresa[] = [];

// Row 1 updates an existing tag and goes to a known person; row 2 is new with
// an unknown person and a new location; row 3 is new with a new category;
// row 4 has neither tag nor name and is omitted.
const CSV = [
  "Asset Tag,Name,Category,Status,Checked Out To,Location",
  "GSB-00001,Laptop Ana,Laptops,Deployed,Ana Perez,Oficina principal",
  "GSB-00002,Monitor Dell,Monitores,Ready to Deploy,Juan Nadie,Bodega Norte",
  "X-3,Impresora HP,Printers,Ready to Deploy,,",
  ",,Laptops,Ready to Deploy,,",
].join("\n");

function renderizar() {
  return render(
    <ImportarSnipeIt
      contactos={CONTACTOS}
      categorias={CATEGORIAS}
      ubicaciones={UBICACIONES}
      empresas={EMPRESAS}
      existentes={[{ id: "a1", etiqueta: "GSB-00001" }]}
    />,
  );
}

async function subir(csv = CSV) {
  const input = screen.getByLabelText("Archivo CSV de Snipe-IT");
  fireEvent.change(input, { target: { files: [new File([csv], "a.csv", { type: "text/csv" })] } });
  await screen.findByText("Columnas del archivo");
}

const resumen = (label: string) => within(screen.getByTestId(`resumen-${label}`)).getByText(/^\d+$/).textContent;

describe("ImportarSnipeIt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    importarActivos.mockResolvedValue({ creados: 2, actualizados: 1 });
  });

  it("shows the hint and recognizes the Snipe-IT columns", async () => {
    renderizar();
    expect(screen.getByText(/En Snipe-IT: Activos → Exportar \(CSV\)/)).toBeInTheDocument();
    await subir();

    expect(screen.getByText("a.csv")).toBeInTheDocument();
    expect(screen.getByLabelText("Campo para «Asset Tag»")).toHaveValue("etiqueta");
    expect(screen.getByLabelText("Campo para «Name»")).toHaveValue("nombre");
    expect(screen.getByLabelText("Campo para «Checked Out To»")).toHaveValue("asignadoA");
    expect(screen.getByLabelText("Campo para «Location»")).toHaveValue("ubicacion");
    expect(screen.queryByText(/Ninguna columna está asignada a Etiqueta ni a Nombre/)).not.toBeInTheDocument();
  });

  it("warns when no column feeds the tag or the name", async () => {
    renderizar();
    await subir();
    fireEvent.change(screen.getByLabelText("Campo para «Asset Tag»"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Campo para «Name»"), { target: { value: "" } });

    expect(screen.getByText(/Ninguna columna está asignada a Etiqueta ni a Nombre/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ver vista previa/ })).toBeDisabled();
  });

  it("moves a field to the new column instead of feeding it from two", async () => {
    renderizar();
    await subir();
    fireEvent.change(screen.getByLabelText("Campo para «Location»"), { target: { value: "nombre" } });

    expect(screen.getByLabelText("Campo para «Location»")).toHaveValue("nombre");
    expect(screen.getByLabelText("Campo para «Name»")).toHaveValue("");
  });

  it("previews the plan with counts, new catalog entries and the unknown person", async () => {
    renderizar();
    await subir();
    fireEvent.click(screen.getByRole("button", { name: /Ver vista previa/ }));

    expect(resumen("Nuevas")).toBe("2");
    expect(resumen("Se actualizan")).toBe("1");
    expect(resumen("Omitidas")).toBe("1");
    expect(resumen("Con avisos")).toBe("1");
    expect(screen.getByText("Printers", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("Bodega Norte")).toBeInTheDocument();

    // The matched holder shows the Agenda name; the unknown one stays as typed.
    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("Juan Nadie")).toHaveClass("text-amber-700");
    expect(screen.getByText(/No se encontró a «Juan Nadie» en la Agenda/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Omitidas" }));
    expect(screen.getByText("Fila sin etiqueta ni nombre")).toBeInTheDocument();
    expect(screen.queryByText("Laptop Ana")).not.toBeInTheDocument();
  });

  it("re-plans when a column mapping changes", async () => {
    renderizar();
    await subir();
    fireEvent.change(screen.getByLabelText("Campo para «Checked Out To»"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Ver vista previa/ }));

    expect(resumen("Con avisos")).toBe("0");
    expect(screen.queryByText("Juan Nadie")).not.toBeInTheDocument();
  });

  it("imports the planned rows and goes back to the inventory", async () => {
    renderizar();
    await subir();
    fireEvent.click(screen.getByRole("button", { name: /Ver vista previa/ }));
    fireEvent.click(screen.getByRole("button", { name: "Importar 3 activos" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/inventario-ti"));
    expect(importarActivos).toHaveBeenCalledTimes(1);
    const [filas, nuevas] = importarActivos.mock.calls[0];
    expect(filas).toHaveLength(3);
    expect(filas.map((f: { etiqueta: string; accion: string }) => [f.etiqueta, f.accion])).toEqual([
      ["GSB-00001", "actualizar"],
      ["GSB-00002", "nueva"],
      ["X-3", "nueva"],
    ]);
    expect(filas[0]).toMatchObject({ activoId: "a1", contactoId: "c-ana", estado: "asignado" });
    expect(filas[1]).toMatchObject({ contactoId: null, estado: "disponible" });
    expect(nuevas).toEqual({ categorias: ["Printers"], ubicaciones: ["Bodega Norte"] });
    expect(mostrarGuardado).toHaveBeenCalledWith("Importados 2 · actualizados 1");
  });

  it("shows the server error and stays on the page", async () => {
    importarActivos.mockResolvedValue({ error: "No tienes permiso para importar." });
    renderizar();
    await subir();
    fireEvent.click(screen.getByRole("button", { name: /Ver vista previa/ }));
    fireEvent.click(screen.getByRole("button", { name: "Importar 3 activos" }));

    expect(await screen.findByText("No tienes permiso para importar.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
