import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Activo, Contacto } from "@/lib/inventario/tipos";
import { EntregarDialog } from "./EntregarDialog";
import { entregarEquipos } from "./actions";
import { asignarLinea, cargarLineas, instalarLinea } from "./lineas/actions";
import type { Linea } from "./lineas/modelo";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({ entregarEquipos: vi.fn(async () => ({ actaId: "acta-1" })) }));
vi.mock("./lineas/actions", () => ({
  cargarLineas: vi.fn(),
  asignarLinea: vi.fn(async () => ({})),
  instalarLinea: vi.fn(async () => ({})),
  lineasDeActivo: vi.fn(async () => []),
}));

const ana: Contacto = {
  id: "c1",
  nombre: "Ana Pérez",
  email: "ana@empresa.com",
  puesto: "Analista",
  extension: "136",
  departamento: "Ventas",
  empresaId: "e1",
  empresa: "Sánchez Business & Corp",
  activo: true,
  inactivoDesde: null,
};

function activo(o: Partial<Activo>): Activo {
  return {
    id: "a1",
    etiqueta: "GSB-01021",
    nombre: "Laptop Ventas 01",
    modeloId: null,
    modelo: null,
    fabricante: null,
    categoriaId: null,
    categoria: "Laptops",
    icono: "laptop",
    vidaUtilMeses: 36,
    serie: null,
    mac: null,
    imei: null,
    imei2: null,
    empresaId: "e1",
    empresa: null,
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
    fechaCompra: null,
    costo: null,
    garantiaMeses: null,
    ordenCompra: null,
    proveedor: null,
    notas: null,
    ...o,
  };
}

function linea(o: Partial<Linea>): Linea {
  return {
    id: "l1",
    numero: "809-555-0001",
    iccid: null,
    operador: "Claro",
    planId: null,
    plan: null,
    estado: "disponible",
    contactoId: null,
    persona: null,
    puesto: null,
    empresaId: null,
    activo: null,
    notas: null,
    actualizadaAt: "2026-12-01T00:00:00Z",
    ...o,
  };
}

const laptop = activo({});
const celular = activo({ id: "a2", etiqueta: "GSB-01028", nombre: "Celular Ventas 01", categoria: "Celulares", icono: "celular" });
const ubicaciones = [{ id: "u1", nombre: "Oficina principal", esAlmacen: false }];

const lineas = [
  linea({}),
  linea({ id: "l2", numero: "809-555-0002", estado: "activa", contactoId: "c1", persona: "Ana Pérez" }),
  linea({ id: "l3", numero: "809-555-0003", estado: "activa", contactoId: "c9", persona: "Otra Persona" }),
  linea({ id: "l4", numero: "809-555-0004", estado: "cancelada" }),
];

function abrir(activoIds: string[]) {
  return render(
    <EntregarDialog activos={[laptop, celular]} contactos={[ana]} ubicaciones={ubicaciones} inicial={{ contactoId: "c1", activoIds }} onCerrar={vi.fn()} />,
  );
}

describe("EntregarDialog · SIM al entregar un celular", () => {
  beforeEach(() => {
    vi.mocked(cargarLineas).mockReset().mockResolvedValue({ lineas, planes: [], tasaUsd: 63.5 });
    vi.mocked(asignarLinea).mockClear();
    vi.mocked(instalarLinea).mockClear();
    vi.mocked(entregarEquipos).mockClear();
    push.mockClear();
  });

  it("doesn't ask for a SIM (nor load lines) for a laptop", () => {
    abrir(["a1"]);
    expect(screen.queryByText("SIM a instalar")).not.toBeInTheDocument();
    expect(cargarLineas).not.toHaveBeenCalled();
  });

  it("offers free lines and the person's own, defaulting to no SIM", async () => {
    abrir(["a2"]);
    const sim = screen.getByLabelText("SIM a instalar en GSB-01028") as HTMLSelectElement;
    await waitFor(() => expect(sim).not.toBeDisabled());
    expect(cargarLineas).toHaveBeenCalledTimes(1);
    expect(sim.value).toBe("");
    const opciones = within(sim).getAllByRole("option").map((o) => o.textContent);
    expect(opciones).toEqual(["— Sin SIM", "809-555-0001 · Claro", "809-555-0002 · Claro · de Ana Pérez"]);
  });

  it("assigns and installs the chosen line after the delivery", async () => {
    abrir(["a2"]);
    const sim = screen.getByLabelText("SIM a instalar en GSB-01028");
    await waitFor(() => expect(sim).not.toBeDisabled());
    fireEvent.change(sim, { target: { value: "l1" } });
    fireEvent.click(screen.getByRole("button", { name: "Entregar" }));

    await waitFor(() => expect(instalarLinea).toHaveBeenCalledWith("l1", "a2"));
    expect(entregarEquipos).toHaveBeenCalledTimes(1);
    expect(asignarLinea).toHaveBeenCalledWith("l1", { tipo: "persona", contactoId: "c1" });
    expect(push).toHaveBeenCalledWith("/acuses/acta-1");
  });

  it("reports a line that couldn't be installed without failing the delivery", async () => {
    vi.mocked(asignarLinea).mockResolvedValueOnce({ error: "La línea está cancelada. Reactívala antes de asignarla." });
    const alerta = vi.spyOn(window, "alert").mockImplementation(() => undefined);
    abrir(["a2"]);
    const sim = screen.getByLabelText("SIM a instalar en GSB-01028");
    await waitFor(() => expect(sim).not.toBeDisabled());
    fireEvent.change(sim, { target: { value: "l1" } });
    fireEvent.click(screen.getByRole("button", { name: "Entregar" }));

    await waitFor(() => expect(alerta).toHaveBeenCalled());
    expect(alerta.mock.calls[0][0]).toContain("Línea 809-555-0001 (GSB-01028): La línea está cancelada");
    expect(instalarLinea).not.toHaveBeenCalled();
    // The delivery itself went through and the act still opens to be signed.
    expect(push).toHaveBeenCalledWith("/acuses/acta-1");
    alerta.mockRestore();
  });

  it("gives the line to the seat when delivering to a place", async () => {
    render(
      <EntregarDialog activos={[laptop, celular]} contactos={[ana]} ubicaciones={ubicaciones} inicial={{ activoIds: ["a2"] }} onCerrar={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Puesto / ubicación" }));
    fireEvent.change(screen.getByLabelText("Extensión"), { target: { value: "250" } });
    const sim = screen.getByLabelText("SIM a instalar en GSB-01028");
    await waitFor(() => expect(sim).not.toBeDisabled());
    fireEvent.change(sim, { target: { value: "l1" } });
    fireEvent.click(screen.getByRole("button", { name: "Entregar" }));

    await waitFor(() => expect(instalarLinea).toHaveBeenCalledWith("l1", "a2"));
    expect(asignarLinea).toHaveBeenCalledWith("l1", { tipo: "puesto", puesto: "Puesto · Ext. 250" });
  });
});
