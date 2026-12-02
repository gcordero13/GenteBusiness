import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Activo, Contacto } from "@/lib/inventario/tipos";
import type { DatosInventario } from "./actions";
import { InventarioWorkspace } from "./InventarioWorkspace";
import { EntregarDialog } from "./EntregarDialog";
import { RetirarDialog } from "./RetirarDialog";
import { entregarEquipos, retirarEquipos } from "./actions";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({
  entregarEquipos: vi.fn(async () => ({ actaId: "acta-1" })),
  retirarEquipos: vi.fn(async () => ({ alPuesto: 0 })),
  historialActivo: vi.fn(async () => ({ asignaciones: [], eventos: [] })),
  guardarActivo: vi.fn(async () => ({})),
  borrarActivo: vi.fn(async () => ({})),
}));
// The header's alerts panel loads on mount; these tests are about the rest.
vi.mock("./alertas/actions", () => ({ cargarAlertas: vi.fn(async () => []) }));

function contacto(o: Partial<Contacto>): Contacto {
  return {
    id: "c1",
    nombre: "Ana Pérez",
    email: "ana@empresa.com",
    puesto: "Analista",
    extension: "136",
    departamento: "Tesorería",
    empresaId: "e1",
    empresa: "Sánchez Business & Corp",
    activo: true,
    inactivoDesde: null,
    ...o,
  };
}

function activo(o: Partial<Activo>): Activo {
  return {
    id: "a1",
    etiqueta: "GSB-01021",
    nombre: "Laptop Tesorería 01",
    modeloId: null,
    modelo: "ThinkPad E14",
    fabricante: "Lenovo",
    categoriaId: "cat-lap",
    categoria: "Laptops",
    icono: "laptop",
    vidaUtilMeses: 36,
    serie: "PF1",
    mac: null,
    imei: null,
    imei2: null,
    empresaId: "e1",
    empresa: "Sánchez Business & Corp",
    ubicacionId: "u1",
    ubicacion: "Oficina principal",
    estado: "disponible",
    contactoId: null,
    persona: null,
    puesto: null,
    asignadoAt: null,
    prestamoHasta: null,
    actaEntregaId: null,
    acuse: null,
    fechaCompra: "2025-01-10",
    costo: 52400,
    garantiaMeses: 36,
    ordenCompra: null,
    proveedor: null,
    notas: null,
    ...o,
  };
}

const ana = contacto({});
const beto = contacto({ id: "c2", nombre: "Beto Díaz", email: "beto@empresa.com", extension: "128", activo: false, inactivoDesde: "2026-11-27T10:00:00Z" });

const activos = [
  activo({}),
  activo({ id: "a2", etiqueta: "GSB-01028", nombre: "Celular Ventas 01", categoria: "Celulares", icono: "celular", imei: "352671118904563", estado: "asignado", contactoId: "c2", persona: "Beto Díaz", acuse: "pendiente", actaEntregaId: "x" }),
  activo({ id: "a3", etiqueta: "GSB-01035", nombre: "Teléfono IP ext. 128", categoria: "Teléfonos IP", icono: "telefono", estado: "asignado", contactoId: "c2", persona: "Beto Díaz", acuse: "firmado" }),
  activo({ id: "a4", etiqueta: "GSB-01042", nombre: "Laptop antigua", estado: "archivado" }),
];

const datos: DatosInventario = {
  permisos: { ver: true, crear: true, editar: true, borrar: true, administrar: true, autorizar: false },
  activos,
  contactos: [ana, beto],
  actas: [],
  categorias: [{ id: "cat-lap", nombre: "Laptops", vidaUtilMeses: 36, icono: "laptop" }],
  ubicaciones: [
    { id: "u1", nombre: "Oficina principal", esAlmacen: false },
    { id: "u2", nombre: "Almacén TI", esAlmacen: true },
  ],
  empresas: [{ id: "e1", nombre: "Sánchez Business & Corp", logoUrl: null }],
  modelos: [],
};

describe("InventarioWorkspace", () => {
  it("warns about inactive people who still hold equipment", () => {
    render(<InventarioWorkspace datos={datos} tabInicial="activos" activoInicial={null} personaInicial={null} />);
    expect(screen.getByText(/El usuario de Beto Díaz se inactivó/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retirar equipos" })).toBeInTheDocument();
  });

  it("filters by a KPI card and searches by IMEI", () => {
    render(<InventarioWorkspace datos={datos} tabInicial="activos" activoInicial={null} personaInicial={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Disponibles/ }));
    expect(screen.getByText("Laptop Tesorería 01")).toBeInTheDocument();
    expect(screen.queryByText("Celular Ventas 01")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Disponibles/ }));
    fireEvent.change(screen.getByLabelText("Buscar activos"), { target: { value: "8904563" } });
    expect(screen.getByText("Celular Ventas 01")).toBeInTheDocument();
    expect(screen.queryByText("Laptop Tesorería 01")).not.toBeInTheDocument();
  });

  it("lists people with their state on the Personas tab", () => {
    render(<InventarioWorkspace datos={datos} tabInicial="personas" activoInicial={null} personaInicial={null} />);
    const fila = screen.getByText("Beto Díaz").closest("tr")!;
    expect(within(fila).getByText(/Inactivo hace/)).toBeInTheDocument();
    expect(within(fila).getByRole("button", { name: "Retirar" })).toBeInTheDocument();
  });
});

describe("EntregarDialog", () => {
  beforeEach(() => vi.mocked(entregarEquipos).mockClear());

  it("delivers to a person and opens the act to sign", async () => {
    render(<EntregarDialog activos={activos} contactos={[ana, beto]} ubicaciones={datos.ubicaciones} inicial={{}} onCerrar={vi.fn()} />);
    const entregar = screen.getByRole("button", { name: "Entregar" });
    expect(entregar).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Buscar colaborador"), { target: { value: "ana" } });
    fireEvent.click(screen.getByRole("button", { name: /Ana Pérez/ }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(entregar);

    await waitFor(() => expect(entregarEquipos).toHaveBeenCalled());
    expect(vi.mocked(entregarEquipos).mock.calls[0][0]).toMatchObject({
      destino: { tipo: "persona", contactoId: "c1" },
      activoIds: ["a1"],
      prestamoHasta: null,
      firma: "pantalla",
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/acuses/acta-1"));
  });

  it("doesn't offer inactive people", () => {
    render(<EntregarDialog activos={activos} contactos={[ana, beto]} ubicaciones={datos.ubicaciones} inicial={{}} onCerrar={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Buscar colaborador"), { target: { value: "beto" } });
    expect(screen.getByText("Sin resultados. Los usuarios inactivos no aparecen.")).toBeInTheDocument();
  });
});

describe("RetirarDialog", () => {
  it("retires everything but the IP phone by default", async () => {
    render(<RetirarDialog contacto={beto} equipos={activos.filter((a) => a.contactoId === "c2")} onCerrar={vi.fn()} />);
    expect(screen.getByText(/se queda en el puesto \(ext. 128\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retirar 1 equipo" }));
    await waitFor(() =>
      expect(retirarEquipos).toHaveBeenCalledWith({ contactoId: "c2", activoIds: ["a2"], destino: "disponible", generarActa: true }),
    );
  });
});
