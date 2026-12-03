import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { PermisosInventario } from "@/lib/inventario/tipos";
import { PanelAlertas } from "./PanelAlertas";
import { cargarAlertas } from "./actions";
import { detalleAcuse, detalleRetiro, textoVence, type Alerta } from "./modelo";

vi.mock("./actions", () => ({ cargarAlertas: vi.fn() }));

const ti: PermisosInventario = { ver: true, crear: true, editar: true, borrar: false, administrar: false, autorizar: false };

const alertas: Alerta[] = [
  {
    id: "retirar:c2",
    tipo: "retirar",
    titulo: "Retirar equipos de Beto Díaz",
    detalle: "Usuario inactivo hace 4 días · 2 equipos pendientes",
    destino: { tipo: "tab", tab: "personas" },
    urgente: true,
  },
  {
    id: "acuse:a1",
    tipo: "acuse",
    titulo: "Acuse pendiente · Ana Pérez",
    detalle: "1 equipo entregado sin firmar · ENT-0001",
    destino: { tipo: "url", href: "/acuses/a1" },
    urgente: false,
  },
  {
    id: "licencia:l1",
    tipo: "licencia",
    titulo: "Licencia por liberar · Beto Díaz",
    detalle: "Microsoft 365 Business · Usuario inactivo · RD$ 794/mes",
    destino: { tipo: "tab", tab: "licencias" },
    urgente: true,
  },
];

describe("PanelAlertas", () => {
  beforeEach(() => vi.mocked(cargarAlertas).mockReset());

  it("shows the count and lists every alert", async () => {
    vi.mocked(cargarAlertas).mockResolvedValue(alertas);
    render(<PanelAlertas permisos={ti} onCambiarTab={vi.fn()} />);
    const boton = await screen.findByRole("button", { name: "Alertas, 3 pendientes" });
    expect(boton).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(boton);
    expect(boton).toHaveAttribute("aria-expanded", "true");
    const panel = await screen.findByRole("dialog", { name: "Alertas (3)" });
    expect(within(panel).getAllByRole("listitem")).toHaveLength(3);
    expect(within(panel).getByText("Usuario inactivo hace 4 días · 2 equipos pendientes")).toBeInTheDocument();
    expect(within(panel).getByText(/se repiten cada día a las 8:00 a\.m\./)).toBeInTheDocument();
  });

  it("switches tabs or links to the page where each alert is solved", async () => {
    vi.mocked(cargarAlertas).mockResolvedValue(alertas);
    const onCambiarTab = vi.fn();
    render(<PanelAlertas permisos={ti} onCambiarTab={onCambiarTab} />);
    fireEvent.click(await screen.findByRole("button", { name: "Alertas, 3 pendientes" }));

    const panel = await screen.findByRole("dialog");
    expect(within(panel).getByRole("link", { name: /Acuse pendiente · Ana Pérez/ })).toHaveAttribute("href", "/acuses/a1");

    fireEvent.click(within(panel).getByRole("button", { name: /Licencia por liberar · Beto Díaz/ }));
    expect(onCambiarTab).toHaveBeenCalledWith("licencias");
    // Picking an alert closes the panel.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes with Escape", async () => {
    vi.mocked(cargarAlertas).mockResolvedValue(alertas);
    render(<PanelAlertas permisos={ti} onCambiarTab={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Alertas, 3 pendientes" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says everything is up to date when there's nothing", async () => {
    vi.mocked(cargarAlertas).mockResolvedValue([]);
    render(<PanelAlertas permisos={ti} onCambiarTab={vi.fn()} />);
    const boton = screen.getByRole("button", { name: "Alertas" });
    fireEvent.click(boton);
    expect(await screen.findByText("Todo al día.")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Alertas (0)" })).toBeInTheDocument();
  });

  it("lets TI check low toner and send it to quote", async () => {
    vi.mocked(cargarAlertas).mockResolvedValue([
      {
        id: "toner:imp-2:1",
        tipo: "toner",
        titulo: "Tóner bajo · RICOH IM 430 RRHH",
        detalle: "Black · 8 % · alerta al 15 %",
        destino: { tipo: "tab", tab: "impresoras" },
        urgente: false,
        cotizar: "imp-2:1",
      },
      {
        id: "toner:imp-1:2",
        tipo: "toner",
        titulo: "Tóner bajo · RICOH IM C300",
        detalle: "Cyan · 9 % · alerta al 15 % · En cotización",
        destino: { tipo: "tab", tab: "impresoras" },
        urgente: false,
      },
      { id: "impresora:imp-5", tipo: "impresora", titulo: "Sin respuesta · Samsung M2020", detalle: "Nunca ha respondido", destino: { tipo: "tab", tab: "impresoras" }, urgente: false },
    ]);
    const onCotizar = vi.fn();
    const onCambiarTab = vi.fn();
    render(<PanelAlertas permisos={ti} onCambiarTab={onCambiarTab} onCotizar={onCotizar} />);
    fireEvent.click(await screen.findByRole("button", { name: "Alertas, 3 pendientes" }));
    const panel = await screen.findByRole("dialog", { name: "Alertas (3)" });
    // Only the one not in an open quote can be checked.
    expect(within(panel).getAllByRole("checkbox")).toHaveLength(1);
    const enviar = within(panel).getByRole("button", { name: /Enviar a cotizar/ });
    expect(enviar).toBeDisabled();
    fireEvent.click(within(panel).getByRole("checkbox", { name: "Elegir Tóner bajo · RICOH IM 430 RRHH para cotizar" }));
    fireEvent.click(enviar);
    expect(onCotizar).toHaveBeenCalledWith(["imp-2:1"]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // Clicking an alert still goes to the Impresoras tab.
    fireEvent.click(screen.getByRole("button", { name: "Alertas, 3 pendientes" }));
    fireEvent.click(await screen.findByText("Sin respuesta · Samsung M2020"));
    expect(onCambiarTab).toHaveBeenCalledWith("impresoras");
  });

  it("shows an exit without stock with its call to action and goes to Impresoras", async () => {
    vi.mocked(cargarAlertas).mockResolvedValue([
      {
        id: "sin_existencia:cam-1",
        tipo: "sin_existencia",
        titulo: "Salida sin existencia · RICOH IM C300",
        detalle: "Cyan Toner · cambio del 3 dic · no había unidades en el almacén",
        destino: { tipo: "tab", tab: "impresoras" },
        urgente: false,
        accion: "Registrar entrada",
      },
    ]);
    const onCambiarTab = vi.fn();
    render(<PanelAlertas permisos={ti} onCambiarTab={onCambiarTab} />);
    fireEvent.click(await screen.findByRole("button", { name: "Alertas, 1 pendientes" }));
    const panel = await screen.findByRole("dialog", { name: "Alertas (1)" });
    fireEvent.click(within(panel).getByRole("button", { name: /Salida sin existencia · RICOH IM C300.*Registrar entrada/ }));
    expect(onCambiarTab).toHaveBeenCalledWith("impresoras");
  });

  it("isn't shown to read-only users", () => {
    render(<PanelAlertas permisos={{ ...ti, editar: false }} onCambiarTab={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Alertas/ })).not.toBeInTheDocument();
    expect(cargarAlertas).not.toHaveBeenCalled();
  });
});

describe("alert texts", () => {
  it("words the inactive-user and act details", () => {
    expect(detalleRetiro(4, 2)).toBe("Usuario inactivo hace 4 días · 2 equipos pendientes");
    expect(detalleRetiro(1, 1)).toBe("Usuario inactivo hace 1 día · 1 equipo pendiente");
    expect(detalleRetiro(null, 3)).toBe("Usuario inactivo · 3 equipos pendientes");
    expect(detalleAcuse(1)).toBe("1 equipo entregado sin firmar");
    expect(detalleAcuse(3)).toBe("3 equipos entregados sin firmar");
  });

  it("words renewals", () => {
    expect(textoVence(5)).toBe("vence en 5 días");
    expect(textoVence(0)).toBe("vence hoy");
    expect(textoVence(-2)).toBe("vencida hace 2 días");
  });
});
