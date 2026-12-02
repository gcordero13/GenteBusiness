import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { acciones, refresh, mostrarGuardado, comprimirImagen, plantilla } = vi.hoisted(() => ({
  acciones: {
    publicarArticulo: vi.fn<(input: unknown) => Promise<{ id?: string; numero?: string; error?: string }>>(),
    subirFotoPublicacion: vi.fn<(id: string, archivo: File) => Promise<{ foto?: { id: string; url: string }; error?: string }>>(async () => ({
      foto: { id: "f", url: "https://x/f.jpg" },
    })),
  },
  refresh: vi.fn(),
  mostrarGuardado: vi.fn(),
  comprimirImagen: vi.fn(async (f: File) => new File(["jpg"], `${f.name.replace(/\.[^.]+$/, "")}.jpg`, { type: "image/jpeg" })),
  plantilla: { resultado: null as Promise<ArrayBuffer> | null },
}));

vi.mock("./articulosActions", () => acciones);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado }));
vi.mock("@/lib/comprimirImagen", () => ({ comprimirImagen }));
// The real template builder (and exceljs) runs; the spy keeps what it produced so the test can open it.
vi.mock("@/lib/venta/importarArticulos", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/venta/importarArticulos")>();
  return {
    ...real,
    construirPlantillaXlsx: vi.fn((args: Parameters<typeof real.construirPlantillaXlsx>[0]) => (plantilla.resultado = real.construirPlantillaXlsx(args))),
  };
});

import { construirPlantillaXlsx } from "@/lib/venta/importarArticulos";
import { ImportarArticulos } from "./ImportarArticulos";
import { hoyRD, sumarDias } from "./piezas";

const EMPRESAS = [
  { id: "e1", nombre: "Gente Sánchez Business" },
  { id: "e2", nombre: "Kexford Dominicana" },
];

const originales = { crear: URL.createObjectURL, liberar: URL.revokeObjectURL, click: HTMLAnchorElement.prototype.click };
beforeAll(() => {
  URL.createObjectURL = vi.fn((f: Blob) => `blob:${(f as File).name ?? "archivo"}`);
  URL.revokeObjectURL = vi.fn();
  // jsdom can't navigate to a download.
  HTMLAnchorElement.prototype.click = vi.fn();
});
afterAll(() => {
  URL.createObjectURL = originales.crear;
  URL.revokeObjectURL = originales.liberar;
  HTMLAnchorElement.prototype.click = originales.click;
});
beforeEach(() => {
  vi.clearAllMocks();
  let n = 0;
  acciones.publicarArticulo.mockImplementation(async () => {
    n++;
    return { id: `pub-${n}`, numero: `PUB-2026-00${10 + n}` };
  });
});

const dia = (iso: string) => iso.split("-").reverse().join("/");
const CIERRE = sumarDias(hoyRD(), 5);
const ENCABEZADO = "Título*,Categoría*,Descripción,Condición*,Año,Empresa,Ubicación / retiro,Precio (RD$)*,Cuotas máximas (1-12),Cierre (fecha)*";

function csv(...filas: string[]) {
  return new File([[ENCABEZADO, ...filas].join("\n")], "articulos.csv", { type: "text/csv" });
}

const ARCHIVO = () =>
  csv(
    `Escritorio ejecutivo,Mobiliario,"Madera, 1.60 m",muy bueno,2019,gente sanchez business,Almacén,"RD$ 7,400",,${dia(CIERRE)}`,
    `Silla ergonómica,Mobiliario,,BUENO,,,,,4,${dia(CIERRE)}`,
    `Camioneta,Vehículos,Diésel,Con detalles,2015,Kexford Dominicana,Parqueo,650000,12,${CIERRE}`,
  );

async function subir(archivo: File) {
  render(<ImportarArticulos empresas={EMPRESAS} />);
  fireEvent.change(screen.getByLabelText("Subir archivo de artículos"), { target: { files: [archivo] } });
  return screen.findByRole("list", { name: "Artículos a importar" });
}

const fila = (n: number) => screen.getByRole("listitem", { name: `Fila ${n}` });

describe("ImportarArticulos", () => {
  it("downloads the Excel template built with exceljs, with the companies in its lists", async () => {
    render(<ImportarArticulos empresas={EMPRESAS} />);
    fireEvent.click(screen.getByRole("button", { name: "Descargar plantilla" }));
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled(), { timeout: 20000 });
    expect(construirPlantillaXlsx).toHaveBeenCalledWith({ empresas: ["Gente Sánchez Business", "Kexford Dominicana"], hoy: hoyRD() });
    const anchor = vi.mocked(HTMLAnchorElement.prototype.click).mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe("plantilla-articulos-venta.xlsx");

    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await plantilla.resultado)!);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Artículos", "Instrucciones"]);
    expect(wb.getWorksheet("Instrucciones")!.getCell("F3").value).toBe("Kexford Dominicana");
  }, 30000);

  it("previews a CSV with every row's status and its errors in Spanish", async () => {
    await subir(ARCHIVO());
    expect(screen.getByText("articulos.csv")).toBeInTheDocument();
    expect(screen.getByText("2 listos")).toBeInTheDocument();
    expect(screen.getByText("1 por corregir")).toBeInTheDocument();

    expect(within(fila(2)).getByText("Lista")).toBeInTheDocument();
    expect(within(fila(2)).getByText(/Mobiliario · Muy bueno · RD\$ 7,400 · hasta 6 cuotas/)).toBeInTheDocument();
    // The row with errors opens its editor, with the message next to the cell.
    expect(within(fila(3)).getByText("1 error")).toBeInTheDocument();
    expect(within(fila(3)).getByText("Falta el precio")).toBeInTheDocument();
    expect(within(fila(3)).getByLabelText("Precio de la fila 3")).toHaveAttribute("aria-invalid", "true");
    expect(within(fila(4)).getByText("Lista")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publicar 2 artículos" })).toBeEnabled();
  });

  it("clears a row's error when the cell is fixed", async () => {
    await subir(ARCHIVO());
    fireEvent.change(within(fila(3)).getByLabelText("Precio de la fila 3"), { target: { value: "2500" } });
    expect(within(fila(3)).queryByText("Falta el precio")).not.toBeInTheDocument();
    expect(within(fila(3)).getByText("Lista")).toBeInTheDocument();
    expect(screen.getByText("3 listos")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publicar 3 artículos" })).toBeInTheDocument();

    // A valid row opens on demand, and a past date is caught as it's typed.
    fireEvent.click(within(fila(2)).getByRole("button", { name: "Editar la fila 2" }));
    fireEvent.change(within(fila(2)).getByLabelText("Cierre de la fila 2"), { target: { value: sumarDias(hoyRD(), -1) } });
    expect(within(fila(2)).getByText("La fecha de cierre ya pasó")).toBeInTheDocument();
    fireEvent.change(within(fila(2)).getByLabelText("Cierre de la fila 2"), { target: { value: CIERRE } });
    expect(within(fila(2)).getByText("Lista")).toBeInTheDocument();
  });

  it("publishes each valid row, then uploads its photos, and shows the result per row", async () => {
    acciones.publicarArticulo.mockImplementation(async (input) =>
      (input as { titulo: string }).titulo === "Camioneta" ? { error: "Esa empresa ya no existe. Recarga la página." } : { id: "pub-1", numero: "PUB-2026-0011" },
    );
    await subir(ARCHIVO());
    fireEvent.change(screen.getByLabelText("Agregar fotos a la fila 2"), {
      target: { files: [new File(["x"], "frente.png", { type: "image/png" }), new File(["x"], "lado.png", { type: "image/png" })] },
    });
    await screen.findByRole("img", { name: "Portada de la fila 2" });
    fireEvent.click(within(fila(2)).getByRole("button", { name: "Editar la fila 2" }));
    expect(within(fila(2)).getAllByRole("img", { name: /^Foto \d de la fila 2$/ }).map((i) => i.getAttribute("alt"))).toEqual(["Foto 1 de la fila 2", "Foto 2 de la fila 2"]);

    fireEvent.click(screen.getByRole("button", { name: "Publicar 2 artículos" }));
    await waitFor(() => expect(within(fila(2)).getByText("Publicado · PUB-2026-0011")).toBeInTheDocument());
    await waitFor(() => expect(within(fila(4)).getByText("No se publicó: Esa empresa ya no existe. Recarga la página.")).toBeInTheDocument());

    // Only the valid rows, in file order, with exactly publicarArticulo's input.
    expect(acciones.publicarArticulo.mock.calls.map(([i]) => i)).toEqual([
      {
        titulo: "Escritorio ejecutivo",
        categoria: "Mobiliario",
        descripcion: "Madera, 1.60 m",
        condicion: "muy_bueno",
        anio: 2019,
        companyId: "e1",
        ubicacion: "Almacén",
        precio: 7400,
        cuotasMax: 6,
        cierraEl: CIERRE,
      },
      {
        titulo: "Camioneta",
        categoria: "Vehículos",
        descripcion: "Diésel",
        condicion: "con_detalles",
        anio: 2015,
        companyId: "e2",
        ubicacion: "Parqueo",
        precio: 650000,
        cuotasMax: 12,
        cierraEl: CIERRE,
      },
    ]);
    // The photos went up after their publication, one request each, in order.
    expect(acciones.subirFotoPublicacion.mock.calls.map(([id, f]) => [id, f.name])).toEqual([
      ["pub-1", "frente.jpg"],
      ["pub-1", "lado.jpg"],
    ]);
    expect(acciones.publicarArticulo.mock.invocationCallOrder[0]).toBeLessThan(acciones.subirFotoPublicacion.mock.invocationCallOrder[0]);
    expect(acciones.subirFotoPublicacion.mock.invocationCallOrder[1]).toBeLessThan(acciones.publicarArticulo.mock.invocationCallOrder[1]);
    expect(refresh).toHaveBeenCalled();
    expect(mostrarGuardado).toHaveBeenCalledWith("1 artículo publicado · 1 con error");

    // The failed row can be retried on its own; the published one isn't sent again.
    acciones.publicarArticulo.mockResolvedValueOnce({ id: "pub-2", numero: "PUB-2026-0012" });
    fireEvent.click(screen.getByRole("button", { name: "Reintentar 1 artículo" }));
    await waitFor(() => expect(within(fila(4)).getByText("Publicado · PUB-2026-0012")).toBeInTheDocument());
    expect(acciones.publicarArticulo).toHaveBeenCalledTimes(3);
    expect(within(fila(3)).getByText("1 error")).toBeInTheDocument();
  });

  it("removes rows and announces when everything was published", async () => {
    const verCatalogo = vi.fn();
    render(<ImportarArticulos empresas={EMPRESAS} onVerCatalogo={verCatalogo} />);
    fireEvent.change(screen.getByLabelText("Subir archivo de artículos"), { target: { files: [ARCHIVO()] } });
    await screen.findByRole("list", { name: "Artículos a importar" });
    fireEvent.click(screen.getByRole("button", { name: "Quitar la fila 3" }));
    expect(screen.queryByRole("listitem", { name: "Fila 3" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Publicar 2 artículos" }));
    const listo = await screen.findByRole("region", { name: "¡Listo! 2 artículos publicados" });
    expect(mostrarGuardado).toHaveBeenCalledWith("2 artículos publicados en el catálogo");
    fireEvent.click(within(listo).getByRole("button", { name: "Ver en el catálogo" }));
    expect(verCatalogo).toHaveBeenCalled();
    fireEvent.click(within(listo).getByRole("button", { name: "Importar otro archivo" }));
    expect(screen.getByRole("button", { name: "Descargar plantilla" })).toBeInTheDocument();
  });

  it("skips the template's sample row and says which required columns are missing", async () => {
    await subir(
      new File([["Título,Precio", "Ejemplo: Escritorio ejecutivo en L,7400", "Mesa,900"].join("\n")], "mio.csv", { type: "text/csv" }),
    );
    expect(screen.getByText("Omitimos la fila de ejemplo de la plantilla.")).toBeInTheDocument();
    expect(screen.getByText(/no tiene las columnas Categoría, Condición, Cierre/)).toBeInTheDocument();
    expect(screen.getAllByRole("listitem", { name: /^Fila / })).toHaveLength(1);
  });

  it("refuses files it can't read", async () => {
    render(<ImportarArticulos empresas={EMPRESAS} />);
    fireEvent.change(screen.getByLabelText("Subir archivo de artículos"), { target: { files: [new File(["x"], "viejo.xls")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Ese es el formato antiguo de Excel: guárdalo como .xlsx o .csv.");
    fireEvent.change(screen.getByLabelText("Subir archivo de artículos"), { target: { files: [new File(["a,b\n1,2"], "otro.csv")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("No encontramos los encabezados de la plantilla");
    expect(acciones.publicarArticulo).not.toHaveBeenCalled();
  });
});
