import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Servicio } from "@/lib/inventario/servicios";
import type { Contacto, Empresa, PermisosInventario } from "@/lib/inventario/tipos";

const { cargarServicios, guardarServicio, borrarServicio, guardarAjustesCostos } = vi.hoisted(() => ({
  cargarServicios: vi.fn(),
  guardarServicio: vi.fn(),
  borrarServicio: vi.fn(),
  guardarAjustesCostos: vi.fn(),
}));

vi.mock("./actions", () => ({ cargarServicios, guardarServicio, borrarServicio }));
vi.mock("../costos/actions", () => ({ guardarAjustesCostos }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));

const { ServiciosTab } = await import("./ServiciosTab");

const TODO: PermisosInventario = { ver: true, crear: true, editar: true, borrar: true, administrar: true, autorizar: false };
const SOLO_VER: PermisosInventario = { ver: true, crear: false, editar: false, borrar: false, administrar: false, autorizar: false };

const EMPRESAS: Empresa[] = [
  { id: "e1", nombre: "GSB", logoUrl: null },
  { id: "e2", nombre: "Sánchez Corp", logoUrl: null },
];

function contacto(id: string, nombre: string, activo = true): Contacto {
  return { id, nombre, email: null, puesto: null, extension: null, departamento: null, empresaId: null, empresa: null, activo, inactivoDesde: null };
}
const CONTACTOS = [contacto("c1", "Ana Pérez"), contacto("c2", "Luis Gómez", false)];

function servicio(cambios: Partial<Servicio> & Pick<Servicio, "id" | "nombre">): Servicio {
  return {
    tipo: "otro",
    proveedor: null,
    empresaId: null,
    departamentoId: null,
    responsableId: null,
    costo: 0,
    moneda: "DOP",
    frecuencia: "mensual",
    renovacion: null,
    renovacionAutomatica: false,
    referencia: null,
    notas: null,
    activo: true,
    ...cambios,
  };
}

const SERVICIOS: Servicio[] = [
  servicio({ id: "s1", nombre: "Dominio", tipo: "dominio", proveedor: "GoDaddy", referencia: "gentesb.com", costo: 20, moneda: "USD", frecuencia: "anual", renovacion: "2026-12-10", renovacionAutomatica: true, empresaId: "e1", responsableId: "c1" }),
  servicio({ id: "s2", nombre: "Internet fibra", tipo: "internet", proveedor: "Claro", costo: 5000, renovacion: "2027-03-01", empresaId: "e2", departamentoId: "d1" }),
  servicio({ id: "s3", nombre: "Hosting web", tipo: "hosting", costo: 1000, renovacion: "2026-11-20", empresaId: "e1" }),
  servicio({ id: "s4", nombre: "Soporte antiguo", tipo: "soporte", costo: 3000, activo: false }),
];

function datos(permisos = TODO) {
  return {
    permisos,
    servicios: SERVICIOS,
    departamentos: [{ id: "d1", nombre: "Tecnología", empresaId: "e2" }],
    ajustes: { tasaUsd: 60, ajustePct: 5 },
    hoy: "2026-12-01",
  };
}

function montar(permisos = TODO) {
  return render(<ServiciosTab permisos={permisos} contactos={CONTACTOS} activos={[]} empresas={EMPRESAS} />);
}

function kpi(titulo: string) {
  return screen.getByText(titulo).parentElement as HTMLElement;
}

describe("ServiciosTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cargarServicios.mockResolvedValue(datos());
    guardarServicio.mockResolvedValue({ id: "nuevo" });
    guardarAjustesCostos.mockResolvedValue({});
  });

  it("shows the KPIs in RD$ with the dollar rate, counting renewals within 15 days and overdue ones", async () => {
    montar();
    await screen.findByText("Internet fibra");
    expect(within(kpi("Servicios activos")).getByText("3")).toBeTruthy();
    // US$ 20 a year at 60 = RD$ 100 / mes, + 5,000 + 1,000.
    expect(within(kpi("Costo mensual")).getByText("RD$ 6,100")).toBeTruthy();
    expect(within(kpi("Costo anual")).getByText("RD$ 73,200")).toBeTruthy();
    expect(within(kpi("Por renovar (15 días)")).getByText("2")).toBeTruthy();
  });

  it("lists active services with cost, its RD$ equivalent, renewal and owner; inactive ones only on request", async () => {
    montar();
    await screen.findByText("Internet fibra");
    expect(screen.getByText("US$ 20 / año")).toBeTruthy();
    expect(screen.getByText("≈ RD$ 100 / mes")).toBeTruthy();
    expect(screen.getByText("en 9 días")).toBeTruthy();
    expect(screen.getByText("venció hace 11 días")).toBeTruthy();
    expect(screen.getByText("Automática")).toBeTruthy();
    expect(screen.getByText("Ana Pérez")).toBeTruthy();
    expect(screen.getByText("Tecnología")).toBeTruthy();
    expect(screen.queryByText("Soporte antiguo")).toBeNull();
    fireEvent.click(screen.getByLabelText("Incluir inactivos"));
    expect(screen.getByText("Soporte antiguo")).toBeTruthy();
  });

  it("filters by type, company and search", async () => {
    montar();
    await screen.findByText("Internet fibra");
    fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "dominio" } });
    expect(screen.queryByText("Internet fibra")).toBeNull();
    expect(screen.getByText("Dominio", { selector: "p" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "e2" } });
    expect(screen.getByText("Internet fibra")).toBeTruthy();
    expect(screen.queryByText("Hosting web")).toBeNull();
    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Buscar servicios"), { target: { value: "gentesb" } });
    expect(screen.queryByText("Hosting web")).toBeNull();
    expect(screen.getByText("Dominio", { selector: "p" })).toBeTruthy();
  });

  it("creates a service and reloads the list", async () => {
    montar();
    await screen.findByText("Internet fibra");
    fireEvent.click(screen.getByRole("button", { name: /Nuevo servicio/ }));
    fireEvent.change(screen.getByLabelText("Nombre *"), { target: { value: "Microsoft Azure" } });
    fireEvent.change(screen.getByLabelText("Tipo", { selector: "select:not([aria-label])" }), { target: { value: "nube" } });
    fireEvent.change(screen.getByLabelText("Costo"), { target: { value: "150" } });
    fireEvent.change(screen.getByLabelText("Moneda"), { target: { value: "USD" } });
    fireEvent.change(screen.getByLabelText("Responsable"), { target: { value: "c1" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar servicio" }));
    await waitFor(() =>
      expect(guardarServicio).toHaveBeenCalledWith(expect.objectContaining({ id: undefined, nombre: "Microsoft Azure", tipo: "nube", costo: 150, moneda: "USD", responsableId: "c1", activo: true })),
    );
    await waitFor(() => expect(cargarServicios).toHaveBeenCalledTimes(2));
  });

  it("offers only active people as owner", async () => {
    montar();
    await screen.findByText("Internet fibra");
    fireEvent.click(screen.getByRole("button", { name: /Nuevo servicio/ }));
    const opciones = within(screen.getByLabelText("Responsable")).getAllByRole("option").map((o) => o.textContent);
    expect(opciones).toEqual(["Sin responsable", "Ana Pérez"]);
  });

  it("edits a service with its id and lets an administrator delete it", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    borrarServicio.mockResolvedValue({});
    montar();
    await screen.findByText("Internet fibra");
    fireEvent.click(screen.getByRole("button", { name: "Editar Internet fibra" }));
    fireEvent.change(screen.getByLabelText("Costo"), { target: { value: "5500" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar servicio" }));
    await waitFor(() => expect(guardarServicio).toHaveBeenCalledWith(expect.objectContaining({ id: "s2", costo: 5500, departamentoId: "d1" })));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Guardar servicio" })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Editar Internet fibra" }));
    fireEvent.click(screen.getByRole("button", { name: "Borrar" }));
    await waitFor(() => expect(borrarServicio).toHaveBeenCalledWith("s2"));
  });

  it("saves the rate and adjustment from Tasa y ajuste", async () => {
    montar();
    await screen.findByText("Internet fibra");
    fireEvent.click(screen.getByRole("button", { name: /Tasa y ajuste/ }));
    fireEvent.change(screen.getByLabelText("Tasa US$ (RD$ por dólar)"), { target: { value: "61.25" } });
    fireEvent.change(screen.getByLabelText("Ajuste próximo año (%)"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(guardarAjustesCostos).toHaveBeenCalledWith({ tasaUsd: 61.25, ajustePct: 8 }));
  });

  it("is read-only without Editar", async () => {
    cargarServicios.mockResolvedValue(datos(SOLO_VER));
    montar(SOLO_VER);
    await screen.findByText("Internet fibra");
    expect(screen.queryByRole("button", { name: /Nuevo servicio/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Tasa y ajuste/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Editar Internet fibra" })).toBeNull();
  });
});
