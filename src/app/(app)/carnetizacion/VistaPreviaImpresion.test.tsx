import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { datosAgenda, datosCarnet, type ContactoCarnet, type EstadoCarnet } from "@/lib/carnet/datos";
import type { EmpresaCarnetizacion, PersonaCarnetizacion } from "./actions";
import { VistaPreviaImpresion } from "./VistaPreviaImpresion";

function persona(id: string, nombres: string, apellidos: string, estado: EstadoCarnet, extra: Partial<ContactoCarnet> = {}): PersonaCarnetizacion {
  const contacto: ContactoCarnet & { departamentoId: string | null } = {
    id,
    nombres,
    apellidos,
    puesto: "Analista de Compras",
    departamento: "Compras",
    departamentoId: "d1",
    empresaId: "e1",
    empresa: "Sánchez Business & Corp",
    fotoUrl: "https://cdn.example.com/fotos/persona.jpg",
    ...extra,
  };
  return {
    id,
    contacto,
    ajuste: null,
    agenda: datosAgenda(contacto),
    datos: datosCarnet(contacto, null),
    estado,
    marca: "sbc",
    opcion: 1,
    ultimaEmision: null,
    totalEmitidos: 0,
  };
}

const EMPRESAS: EmpresaCarnetizacion[] = [{ id: "e1", nombre: "Sánchez Business & Corp", marca: "sbc", opcion: 1, logo: null, avisoLogo: null }];

// c1: no photo (flagged, still printable) · c2: ready · c3: no department.
const PERSONAS = [
  persona("c1", "José", "Núñez", "sin_carnet", { fotoUrl: null }),
  persona("c2", "Ana", "Díaz", "sin_carnet"),
  persona("c3", "María", "Pérez", "sin_carnet", { departamento: "" }),
];

function abrir(over: Partial<Parameters<typeof VistaPreviaImpresion>[0]> = {}) {
  const props = { personas: PERSONAS, empresas: EMPRESAS, puedeEditar: true, onCerrar: vi.fn(), onImpreso: vi.fn(), onAbrirPersona: vi.fn(), ...over };
  render(<VistaPreviaImpresion {...props} />);
  return { ...props, dialogo: screen.getByRole("dialog") };
}

const anchoDe = (id: string) => (document.querySelector(`[data-carnet="${id}"]`)?.parentElement as HTMLElement).style.width;
const capas = (capa: string) => document.querySelectorAll(`[data-capa="${capa}"]`).length;

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe("VistaPreviaImpresion", () => {
  it("renders every card at real size (CSS mm), and the zoom changes it", () => {
    const { dialogo } = abrir();
    expect(within(dialogo).getByRole("heading", { name: "Vista previa de impresión" })).toBeInTheDocument();
    expect(within(dialogo).getAllByRole("img", { name: /^Carnet de / })).toHaveLength(3);
    // Desktop default: 150 %.
    expect(anchoDe("c1")).toBe("80.97mm");
    fireEvent.click(within(dialogo).getByRole("button", { name: "100 %" }));
    expect(anchoDe("c2")).toBe("53.98mm");
    fireEvent.click(within(dialogo).getByRole("button", { name: "200 %" }));
    expect(anchoDe("c3")).toBe("107.96mm");
    expect(within(dialogo).getByRole("button", { name: "200 %" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Ajustar" }));
    expect(anchoDe("c3")).toBe("100%");
  });

  it("toggles the cut line, safe zone and lanyard slot guides", () => {
    const { dialogo } = abrir();
    expect(capas("corte")).toBe(3);
    expect(capas("segura")).toBe(0);
    expect(capas("ranura")).toBe(0);
    fireEvent.click(within(dialogo).getByLabelText("Zona segura (3 mm)"));
    fireEvent.click(within(dialogo).getByLabelText("Ranura del cordón"));
    expect(capas("segura")).toBe(3);
    expect(capas("ranura")).toBe(3);
    // Same geometry as the layout: the 13 × 3 mm slot, 4 mm from the top, centered.
    const ranura = document.querySelector('[data-capa="ranura"]')!;
    expect([ranura.getAttribute("x"), ranura.getAttribute("y"), ranura.getAttribute("width"), ranura.getAttribute("height")]).toEqual(["20.49", "4", "13", "3"]);
    fireEvent.click(within(dialogo).getByLabelText("Línea de corte"));
    expect(capas("corte")).toBe(0);
  });

  it("shows one card at a time with buttons and the arrow keys", () => {
    const { dialogo } = abrir();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Uno por uno" }));
    expect(within(dialogo).getByText("1 de 3")).toBeInTheDocument();
    expect(within(dialogo).getAllByRole("img", { name: /^Carnet de / })).toHaveLength(1);
    expect(within(dialogo).getByRole("button", { name: "Carnet anterior" })).toBeDisabled();
    fireEvent.keyDown(dialogo, { key: "ArrowRight" });
    expect(within(dialogo).getByText("2 de 3")).toBeInTheDocument();
    expect(within(dialogo).getByRole("img", { name: "Carnet de Ana Díaz" })).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Carnet siguiente" }));
    expect(within(dialogo).getByText("3 de 3")).toBeInTheDocument();
    expect(within(dialogo).getByRole("button", { name: "Carnet siguiente" })).toBeDisabled();
    fireEvent.keyDown(dialogo, { key: "ArrowLeft" });
    expect(within(dialogo).getByText("2 de 3")).toBeInTheDocument();
    // Typing in the notes never flips cards.
    fireEvent.keyDown(within(dialogo).getByLabelText("Notas (opcional)"), { key: "ArrowLeft" });
    expect(within(dialogo).getByText("2 de 3")).toBeInTheDocument();
  });

  it("summarizes the review and links each warning to the person's panel", () => {
    const { dialogo, onAbrirPersona } = abrir();
    expect(within(dialogo).getByText(/1 listo/)).toBeInTheDocument();
    expect(within(dialogo).getByText(/2 con avisos/)).toBeInTheDocument();
    expect(within(dialogo).getByText("(1 sin foto)")).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Sin departamento.*María Pérez/ }));
    expect(onAbrirPersona).toHaveBeenCalledWith("c3");
    // The filter leaves only the cards with something to fix.
    fireEvent.click(within(dialogo).getByLabelText("Solo con avisos"));
    expect(within(dialogo).getAllByRole("img", { name: /^Carnet de / }).map((i) => i.getAttribute("aria-label"))).toEqual(["Carnet de José Núñez", "Carnet de María Pérez"]);
  });

  it("shows the exact PDF (not registered) in the «Como PDF» tab", () => {
    const { dialogo } = abrir();
    fireEvent.click(within(dialogo).getByRole("tab", { name: "Como PDF" }));
    expect(within(dialogo).getByTitle("PDF de los carnets")).toHaveAttribute("src", "/api/carnetizacion/pdf?ids=c1%2Cc2%2Cc3");
    expect(within(dialogo).getByText(/sin ajustar a la página/)).toBeInTheDocument();
  });

  it("«Imprimir prueba» opens the PDF without registering", () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const { dialogo, onImpreso } = abrir();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Imprimir prueba" }));
    expect(open).toHaveBeenCalledWith("/api/carnetizacion/pdf?ids=c1%2Cc2%2Cc3", "_blank", "noopener");
    expect(open.mock.calls[0][0]).not.toContain("registrar");
    expect(onImpreso).not.toHaveBeenCalled();
  });

  it("«Imprimir y registrar» asks for the reason, then posts it and logs the emission", async () => {
    const ventana = { document: { title: "", body: { style: {}, textContent: "" } }, location: { href: "" }, close: vi.fn() };
    const open = vi.fn(() => ventana);
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<{ ok: boolean; blob: () => Promise<Blob> }>>(async () => ({ ok: true, blob: async () => new Blob(["%PDF"]) }));
    vi.stubGlobal("open", open);
    vi.stubGlobal("fetch", fetchMock);
    URL.createObjectURL = vi.fn(() => "blob:carnets");
    const { dialogo, onImpreso } = abrir({ personas: [PERSONAS[1], { ...PERSONAS[2], estado: "emitido" }] });

    fireEvent.click(within(dialogo).getByRole("button", { name: "Imprimir y registrar" }));
    expect(within(dialogo).getByRole("alert")).toHaveTextContent("Elige el motivo");
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(within(dialogo).getByLabelText("Motivo"), { target: { value: "reposicion_dano" } });
    fireEvent.change(within(dialogo).getByLabelText("Notas (opcional)"), { target: { value: "Se partió" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Imprimir y registrar" }));
    await waitFor(() => expect(onImpreso).toHaveBeenCalledWith(2));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/carnetizacion/pdf");
    expect(init.method).toBe("POST");
    const cuerpo = init.body as FormData;
    expect([cuerpo.get("ids"), cuerpo.get("motivo"), cuerpo.get("notas"), cuerpo.get("registrar")]).toEqual(["c2,c3", "reposicion_dano", "Se partió", "1"]);
    expect(ventana.location.href).toBe("blob:carnets");
    expect(within(dialogo).getByRole("link", { name: "Descargar PDF" })).toHaveAttribute("href", "blob:carnets");
  });

  it("shows the server's error and closes the waiting tab", async () => {
    const ventana = { document: { title: "", body: { style: {}, textContent: "" } }, location: { href: "" }, close: vi.fn() };
    vi.stubGlobal("open", vi.fn(() => ventana));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ error: "Máximo 200 carnets por lote." }) })));
    const { dialogo, onImpreso } = abrir({ personas: [PERSONAS[1]] });
    // A single new person: «Nuevo ingreso» is preselected.
    expect(within(dialogo).getByLabelText("Motivo")).toHaveValue("nuevo");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Imprimir y registrar" }));
    expect(await within(dialogo).findByRole("alert")).toHaveTextContent("Máximo 200 carnets por lote.");
    expect(ventana.close).toHaveBeenCalled();
    expect(onImpreso).not.toHaveBeenCalled();
  });

  it("without Editar only offers the test print", () => {
    const { dialogo } = abrir({ puedeEditar: false });
    expect(within(dialogo).queryByLabelText("Motivo")).not.toBeInTheDocument();
    expect(within(dialogo).queryByRole("button", { name: "Imprimir y registrar" })).not.toBeInTheDocument();
    expect(within(dialogo).getByRole("button", { name: "Imprimir prueba" })).toBeInTheDocument();
  });
});
