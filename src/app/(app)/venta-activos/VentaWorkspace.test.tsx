import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { DatosVenta, Interesado, PublicacionAdmin, PublicacionCatalogo, VentaResumen } from "@/lib/venta/tipos";
import { mostrarGuardado } from "@/components/Guardado";
import { VentaWorkspace } from "./VentaWorkspace";
import { adjudicar, cambiarCuotasMax, publicarActivos, retirarPublicacion, sortear } from "./actions";
import { cargarVentaDetalle } from "./ventaActions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("./actions", () => ({
  solicitarCompra: vi.fn(async () => ({})),
  retirarSolicitud: vi.fn(async () => ({})),
  cambiarCuotasMax: vi.fn(async () => ({ ajustadas: 1 })),
  adjudicar: vi.fn(async () => ({ ventaId: "v1" })),
  sortear: vi.fn(async () => ({ ventaId: "v1", ganador: "Beto Díaz" })),
  retirarPublicacion: vi.fn(async () => ({})),
  publicarActivos: vi.fn(async () => ({ publicados: 1 })),
  guardarAjustesVenta: vi.fn(async () => ({})),
}));
// Fase C's article actions; the form's own behavior is covered in PublicarArticulo.test.tsx.
vi.mock("./articulosActions", () => ({
  publicarArticulo: vi.fn(async () => ({ id: "pub-9" })),
  subirFotoPublicacion: vi.fn(async () => ({})),
  quitarFotoPublicacion: vi.fn(async () => ({})),
  ordenarFotos: vi.fn(async () => ({})),
  editarPublicacion: vi.fn(async () => ({})),
}));
// The sale panel's server actions (Fase B); its own behavior is covered in VentaPanel.test.tsx.
vi.mock("./ventaActions", () => ({ cargarVentaDetalle: vi.fn(async () => null) }));

function catalogo(o: Partial<PublicacionCatalogo> = {}): PublicacionCatalogo {
  return {
    id: "pub-1",
    numero: "PUB-0001",
    origen: "inventario",
    activoId: "a1",
    etiqueta: "GSB-01021",
    nombre: "Laptop Tesorería 01",
    modelo: "ThinkPad E14",
    categoria: "Laptops",
    icono: "laptop",
    anioCompra: 2022,
    fotoUrl: null,
    fotos: [],
    fotosDelModelo: false,
    ubicacion: null,
    condicion: "muy_bueno",
    nota: "Incluye cargador",
    precio: 6100,
    cuotasMax: 6,
    cierraEl: "2099-12-11",
    interesados: 2,
    miSolicitud: null,
    ...o,
  };
}

function interesado(o: Partial<Interesado>): Interesado {
  return {
    solicitudId: "s1",
    contactoId: "c1",
    nombre: "Ana Pérez",
    departamento: "Tesorería",
    solicitadoAt: "2026-12-01T14:00:00Z",
    cuotas: 3,
    estado: "activa",
    ...o,
  };
}

function admin(o: Partial<PublicacionAdmin> = {}): PublicacionAdmin {
  const { miSolicitud, ...base } = catalogo();
  void miSolicitud;
  return {
    ...base,
    estado: "abierta",
    publicadoPor: "TI Admin",
    esMia: false,
    puedeGestionar: true,
    fotosGestion: [],
    costo: 52400,
    valorLibros: 6100,
    publicadoAt: "2026-12-01T13:00:00Z",
    solicitudes: [interesado({}), interesado({ solicitudId: "s2", contactoId: "c2", nombre: "Beto Díaz", cuotas: 6 })],
    venta: null,
    sorteo: null,
    ...o,
  };
}

const venta: VentaResumen = {
  id: "v1",
  numero: "VTA-0001",
  publicacionId: "pub-9",
  publicacionNumero: "PUB-0009",
  origen: "inventario",
  activoId: "a9",
  etiqueta: "GSB-00900",
  nombre: "Laptop Ventas 02",
  modelo: "Latitude 5420",
  contactoId: "c3",
  comprador: "Carla Gómez",
  departamento: "Ventas",
  precio: 3000,
  cuotas: 3,
  forma: "sorteo",
  estado: "por_aprobar",
  creadaAt: "2026-12-01T15:00:00Z",
  aprobadaAt: null,
  entregadaAt: null,
  fotos: [],
};

function datos(o: Partial<DatosVenta> = {}, conAdmin = true): DatosVenta {
  return {
    permisos: { ver: true, gestionar: conAdmin, aprobar: false, rrhh: false, publicar: false },
    esColaborador: true,
    catalogo: [catalogo()],
    misSolicitudes: [],
    misCompras: [],
    admin: conAdmin
      ? {
          publicaciones: [admin()],
          elegibles: [
            {
              activoId: "a5",
              etiqueta: "GSB-00500",
              nombre: "Laptop antigua",
              modelo: "ThinkPad T480",
              categoria: "Laptops",
              icono: "laptop",
              estado: "archivado",
              fotoUrl: null,
              fechaCompra: "2019-01-10",
              costo: 48000,
              valorLibros: 0,
              precioSugerido: 4800,
              cuotasSugeridas: 3,
            },
          ],
          ventas: [venta],
          kpis: { publicados: 1, solicitudes: 2, porAprobar: 1, vendidosAnio: 0, recuperadoAnio: 0 },
          ajustes: { porcentajeMinimo: 10, diasCierre: 10 },
          categorias: ["Laptops", "Mobiliario"],
          empresas: [{ id: "e1", nombre: "Gente Sánchez Business" }],
        }
      : null,
    ...o,
  };
}

beforeEach(() => vi.clearAllMocks());

describe("VentaWorkspace · colaborador", () => {
  it("shows a catalog card with its price per installment", () => {
    render(<VentaWorkspace datos={datos({}, false)} tabInicial={null} />);
    const tarjeta = screen.getByRole("listitem", { name: "ThinkPad E14" });
    // Store-style financing line: the per-installment amount at the most installments allowed.
    expect(tarjeta).toHaveTextContent("desde RD$ 1,017/cuota · hasta 6 cuotas por nómina");
    expect(within(tarjeta).getByText("RD$ 6,100")).toBeInTheDocument();
    expect(within(tarjeta).getByText("Muy bueno")).toBeInTheDocument();
    expect(within(tarjeta).getByText("Laptops")).toBeInTheDocument();
    expect(within(tarjeta).getByText("Comprado en 2022")).toBeInTheDocument();
    expect(within(tarjeta).getByText("2 interesados")).toBeInTheDocument();
    // No administration side without admin data.
    expect(screen.queryByRole("radio", { name: "Vista administración" })).not.toBeInTheDocument();
  });

  it("opens the request dialog from Me interesa", () => {
    render(<VentaWorkspace datos={datos({}, false)} tabInicial={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Me interesa" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Solicitar compra");
    expect(screen.getByRole("button", { name: "6 cuotas" })).toBeInTheDocument();
  });

  it("filters the catalog by category and condition, and sorts it, on the client", () => {
    const pubs = [
      catalogo(),
      catalogo({ id: "pub-2", numero: "PUB-0002", modelo: "Dell P2419H", categoria: "Monitores", icono: "monitor", condicion: "bueno", precio: 1500, cierraEl: "2099-12-20" }),
      catalogo({ id: "pub-3", numero: "PUB-0003", modelo: "Galaxy A52", categoria: "Celulares", icono: "celular", condicion: "con_detalles", precio: 1800, cierraEl: "2099-12-05" }),
    ];
    render(<VentaWorkspace datos={datos({ catalogo: pubs }, false)} tabInicial={null} />);
    const lista = screen.getByRole("list", { name: "Equipos publicados" });
    const nombres = () => within(lista).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"));

    // Newest publication first by default.
    expect(nombres()).toEqual(["Galaxy A52", "Dell P2419H", "ThinkPad E14"]);
    fireEvent.change(screen.getByLabelText("Ordenar equipos"), { target: { value: "precio" } });
    expect(nombres()).toEqual(["Dell P2419H", "Galaxy A52", "ThinkPad E14"]);
    fireEvent.change(screen.getByLabelText("Ordenar equipos"), { target: { value: "cierre" } });
    expect(nombres()).toEqual(["Galaxy A52", "ThinkPad E14", "Dell P2419H"]);

    const categorias = screen.getByRole("group", { name: "Filtrar por categoría" });
    fireEvent.click(within(categorias).getByRole("button", { name: /Monitores/ }));
    expect(within(categorias).getByRole("button", { name: /Monitores/ })).toHaveAttribute("aria-pressed", "true");
    expect(nombres()).toEqual(["Dell P2419H"]);

    // Category and condition combine; nothing left offers to clear the filters.
    fireEvent.click(within(screen.getByRole("group", { name: "Filtrar por condición" })).getByRole("button", { name: "Muy bueno" }));
    expect(screen.queryByRole("list", { name: "Equipos publicados" })).not.toBeInTheDocument();
    expect(screen.getByText("Ningún equipo coincide con los filtros.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Quitar filtros" }));
    expect(within(screen.getByRole("list", { name: "Equipos publicados" })).getAllByRole("listitem")).toHaveLength(3);
  });

  it("opens a product's detail and asks to buy from it", () => {
    render(<VentaWorkspace datos={datos({}, false)} tabInicial={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Ver detalle de ThinkPad E14" }));
    const detalle = screen.getByRole("dialog", { name: "ThinkPad E14" });
    expect(within(detalle).getByText("Descripción")).toBeInTheDocument();
    expect(within(detalle).getByText("Incluye cargador")).toBeInTheDocument();
    expect(within(detalle).getByText("Especificaciones")).toBeInTheDocument();
    expect(within(detalle).getByText("GSB-01021")).toBeInTheDocument();
    // One amount per allowed installment count: 6,100 / 4 = 1,525.
    expect(within(detalle).getByText("4 cuotas de").nextSibling).toHaveTextContent("RD$ 1,525");
    fireEvent.click(within(detalle).getByRole("button", { name: "Me interesa" }));
    expect(screen.getByRole("dialog", { name: "Solicitar compra" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "ThinkPad E14" })).not.toBeInTheDocument();
  });

  it("tells non-collaborators they can't ask", () => {
    render(<VentaWorkspace datos={datos({ esColaborador: false }, false)} tabInicial={null} />);
    expect(screen.queryByRole("button", { name: "Me interesa" })).not.toBeInTheDocument();
    expect(screen.getByText("Solo colaboradores activos pueden solicitar")).toBeInTheDocument();
  });

  it("shows the viewer's own request instead of the button", () => {
    render(<VentaWorkspace datos={datos({ catalogo: [catalogo({ miSolicitud: { id: "s9", cuotas: 2 } })] }, false)} tabInicial={null} />);
    expect(screen.getByText("Solicitud enviada · 2 cuotas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retirar mi solicitud" })).toBeInTheDocument();
  });

  it("lists open requests and purchases in Mis compras", () => {
    render(
      <VentaWorkspace
        datos={datos(
          {
            misSolicitudes: [
              { solicitudId: "s1", publicacionId: "pub-1", nombre: "Laptop Tesorería 01", modelo: "ThinkPad E14", precio: 6100, cuotas: 2, cierraEl: "2099-12-11", solicitadoAt: "2026-12-01T14:00:00Z" },
            ],
            misCompras: [
              { ventaId: "v1", numero: "VTA-0001", origen: "inventario", fotos: [], nombre: "Laptop", modelo: "Latitude 5420", precio: 3000, cuotas: 3, estado: "por_aprobar", fecha: "2026-12-01" },
            ],
          },
          false,
        )}
        tabInicial="mis-compras"
      />,
    );
    expect(screen.getByText("En espera")).toBeInTheDocument();
    expect(screen.getByText(/RD\$ 6,100 en 2 cuotas/)).toBeInTheDocument();
    expect(screen.getByText(/3 cuotas de RD\$ 1,000 por nómina/)).toBeInTheDocument();
    expect(screen.getByText("Pendiente de aprobación")).toBeInTheDocument();
  });
});

describe("VentaWorkspace · administración", () => {
  it("opens on the administration side for TI, with its KPIs", () => {
    render(<VentaWorkspace datos={datos()} tabInicial={null} />);
    expect(screen.getByRole("radio", { name: "Vista administración" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Publicados ahora")).toBeInTheDocument();
    expect(screen.getByText("2 solicitudes recibidas")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Vista colaborador" }));
    expect(screen.getByRole("tab", { name: /Catálogo/ })).toHaveAttribute("aria-selected", "true");
  });

  it("raffles only with two or more active requests, after confirming", async () => {
    const { unmount } = render(
      <VentaWorkspace datos={datos({ admin: { ...datos().admin!, publicaciones: [admin({ solicitudes: [interesado({})] })] } })} tabInicial="solicitudes" />,
    );
    expect(screen.queryByRole("button", { name: /Sortear entre/ })).not.toBeInTheDocument();
    unmount();

    render(<VentaWorkspace datos={datos()} tabInicial="solicitudes" />);
    fireEvent.click(screen.getByRole("button", { name: "Sortear entre 2" }));
    const dialogo = screen.getByRole("dialog");
    expect(dialogo).toHaveTextContent(/auditable/);
    fireEvent.click(within(dialogo).getByRole("button", { name: "Sortear" }));
    await waitFor(() => expect(sortear).toHaveBeenCalledWith("pub-1"));
    await waitFor(() => expect(mostrarGuardado).toHaveBeenCalledWith("Sorteo: ganó Beto Díaz"));
  });

  it("awards a publication to one request", async () => {
    render(<VentaWorkspace datos={datos()} tabInicial="solicitudes" />);
    const fila = screen.getByText("Beto Díaz").closest("li")!;
    fireEvent.click(within(fila).getByRole("button", { name: "Adjudicar" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Adjudicar" }));
    await waitFor(() => expect(adjudicar).toHaveBeenCalledWith("pub-1", "s2"));
  });

  it("withdraws a publication after confirming", async () => {
    render(<VentaWorkspace datos={datos()} tabInicial="solicitudes" />);
    fireEvent.click(screen.getByRole("button", { name: "Retirar publicación" }));
    const dialogo = screen.getByRole("dialog");
    expect(dialogo).toHaveTextContent("El equipo vuelve a Archivado y se avisa a los interesados.");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Retirar publicación" }));
    await waitFor(() => expect(retirarPublicacion).toHaveBeenCalledWith("pub-1"));
  });

  it("changes the maximum installments of an open publication", async () => {
    render(<VentaWorkspace datos={datos()} tabInicial="solicitudes" />);
    fireEvent.change(screen.getByLabelText("Cuotas máximas de PUB-0001"), { target: { value: "3" } });
    await waitFor(() => expect(cambiarCuotasMax).toHaveBeenCalledWith("pub-1", 3));
    await waitFor(() => expect(mostrarGuardado).toHaveBeenCalledWith("Hasta 3 cuotas · 1 solicitud ajustada"));
  });

  it("marks the winner of an awarded publication and shows the raffle audit", () => {
    const pub = admin({
      estado: "adjudicada",
      solicitudes: [interesado({ solicitudId: "s2", nombre: "Beto Díaz", estado: "ganadora" }), interesado({ estado: "no_adjudicada" })],
      venta: { id: "v1", numero: "VTA-0001", estado: "por_aprobar" },
      sorteo: {
        semilla: "abc123",
        algoritmo: "HMAC-SHA256",
        realizadoAt: "2026-12-01T16:00:00Z",
        realizadoPor: "TI Admin",
        participantes: [
          { solicitudId: "s1", nombre: "Ana Pérez", solicitadoAt: "2026-12-01T14:00:00Z" },
          { solicitudId: "s2", nombre: "Beto Díaz", solicitadoAt: "2026-12-01T14:00:00Z" },
        ],
        ganadorSolicitudId: "s2",
      },
    });
    render(<VentaWorkspace datos={datos({ admin: { ...datos().admin!, publicaciones: [pub] } })} tabInicial="solicitudes" />);
    expect(screen.queryByRole("button", { name: "Adjudicar" })).not.toBeInTheDocument();
    expect(screen.getByText("Ganador")).toBeInTheDocument();
    expect(screen.getByText("No adjudicada")).toBeInTheDocument();
    expect(screen.getByText("abc123")).toBeInTheDocument();
    expect(screen.getByText("Sorteo auditable")).toBeInTheDocument();
  });

  it("publishes a row with the edited price, refusing an empty one", async () => {
    render(<VentaWorkspace datos={datos()} tabInicial="publicar" />);
    const precio = screen.getByLabelText("Precio de venta de GSB-00500");
    expect(precio).toHaveValue(4800);
    fireEvent.change(precio, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Publicar GSB-00500" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Indica un precio");
    expect(publicarActivos).not.toHaveBeenCalled();

    fireEvent.change(precio, { target: { value: "5500" } });
    fireEvent.change(screen.getByLabelText("Condición de GSB-00500"), { target: { value: "con_detalles" } });
    fireEvent.change(screen.getByLabelText("Nota para el colaborador de GSB-00500"), { target: { value: "Sin cargador" } });
    fireEvent.click(screen.getByRole("button", { name: "Publicar GSB-00500" }));
    await waitFor(() => expect(publicarActivos).toHaveBeenCalled());
    const [items] = vi.mocked(publicarActivos).mock.calls[0];
    expect(items).toEqual([
      expect.objectContaining({ activoId: "a5", precio: 5500, cuotasMax: 6, condicion: "con_detalles", nota: "Sin cargador" }),
    ]);
    expect(items[0].cierraEl).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("highlights the asset the inventory linked to", () => {
    render(<VentaWorkspace datos={datos()} tabInicial="publicar" activoInicial="a5" />);
    expect(screen.getByRole("listitem", { name: "Laptop antigua · GSB-00500" }).className).toContain("ring-2");
  });

  it("lists sales with their installments", () => {
    render(<VentaWorkspace datos={datos()} tabInicial="ventas" />);
    const fila = screen.getByText("VTA-0001").closest("tr")!;
    expect(within(fila).getByText("3 × RD$ 1,000")).toBeInTheDocument();
    expect(within(fila).getByText("Sorteo")).toBeInTheDocument();
    expect(within(fila).getByText("Pendiente de aprobación")).toBeInTheDocument();
  });

  it("opens a sale's panel from its row and keeps it in the URL", async () => {
    render(<VentaWorkspace datos={datos()} tabInicial="ventas" />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir VTA-0001" }));
    await waitFor(() => expect(cargarVentaDetalle).toHaveBeenCalledWith("v1"));
    expect(new URL(window.location.href).searchParams.get("venta")).toBe("v1");
    expect(await screen.findByRole("dialog")).toHaveTextContent("No encontramos esta venta");
    window.history.replaceState(null, "", "/");
  });

  it("opens the sale from ?venta= on arrival", async () => {
    render(<VentaWorkspace datos={datos()} tabInicial="ventas" ventaInicial="v1" />);
    await waitFor(() => expect(cargarVentaDetalle).toHaveBeenCalledWith("v1"));
  });

  it("goes from the catalog preview to that publication's requests", () => {
    render(<VentaWorkspace datos={datos()} tabInicial="vista" />);
    expect(screen.queryByRole("button", { name: "Me interesa" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver solicitudes" }));
    expect(screen.getByRole("tab", { name: /Solicitudes/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("article", { name: "ThinkPad E14 · PUB-0001" }).className).toContain("ring-2");
  });
});

describe("VentaWorkspace · artículos (Fase C)", () => {
  const articulo = catalogo({
    id: "pub-7",
    numero: "PUB-0007",
    origen: "articulo",
    activoId: null,
    etiqueta: null,
    nombre: "Escritorio ejecutivo",
    modelo: null,
    categoria: "Mobiliario",
    icono: "otro",
    anioCompra: 2019,
    ubicacion: "Almacén central",
    nota: "Madera, 1.60 m",
    fotos: ["https://x/1.jpg", "https://x/2.jpg", "https://x/3.jpg"],
    fotoUrl: "https://x/1.jpg",
    fotosDelModelo: false,
  });

  it("shows an article's card with its cover photo, year and where it is picked up", () => {
    render(<VentaWorkspace datos={datos({ catalogo: [articulo] }, false)} tabInicial={null} />);
    const tarjeta = screen.getByRole("listitem", { name: "Escritorio ejecutivo" });
    expect(within(tarjeta).getByText("Mobiliario")).toBeInTheDocument();
    expect(within(tarjeta).getByText("Año 2019 · Se retira en Almacén central")).toBeInTheDocument();
    expect(within(tarjeta).getByText("3 fotos")).toBeInTheDocument();
    expect(within(tarjeta).getByRole("img", { name: "Foto de Escritorio ejecutivo" })).toHaveAttribute("src", "https://x/1.jpg");
  });

  it("browses the product gallery with arrows, thumbnails and the keyboard", () => {
    render(<VentaWorkspace datos={datos({ catalogo: [articulo] }, false)} tabInicial={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Ver detalle de Escritorio ejecutivo" }));
    const detalle = screen.getByRole("dialog", { name: "Escritorio ejecutivo" });
    const principal = () => within(detalle).getByRole("img", { name: /^Foto de Escritorio ejecutivo \(/ });

    expect(principal()).toHaveAccessibleName("Foto de Escritorio ejecutivo (1 de 3)");
    fireEvent.click(within(detalle).getByRole("button", { name: "Foto siguiente" }));
    expect(principal()).toHaveAttribute("src", "https://x/2.jpg");
    fireEvent.click(within(detalle).getByRole("button", { name: "Foto anterior" }));
    fireEvent.click(within(detalle).getByRole("button", { name: "Foto anterior" }));
    // It wraps around from the first to the last.
    expect(principal()).toHaveAccessibleName("Foto de Escritorio ejecutivo (3 de 3)");

    fireEvent.click(within(detalle).getByRole("button", { name: "Ver foto 1 de 3" }));
    expect(principal()).toHaveAttribute("src", "https://x/1.jpg");
    expect(within(detalle).getByRole("button", { name: "Ver foto 1 de 3" })).toHaveAttribute("aria-current", "true");

    const galeria = within(detalle).getByRole("group", { name: "Fotos de Escritorio ejecutivo" });
    fireEvent.keyDown(galeria, { key: "ArrowRight" });
    expect(principal()).toHaveAttribute("src", "https://x/2.jpg");
    fireEvent.keyDown(galeria, { key: "ArrowLeft" });
    expect(principal()).toHaveAttribute("src", "https://x/1.jpg");

    // An article's specifications and conditions, with no asset tag.
    expect(within(detalle).getByText("Se retira en")).toBeInTheDocument();
    expect(within(detalle).getByText("Almacén central")).toBeInTheDocument();
    expect(within(detalle).getByText("PUB-0007")).toBeInTheDocument();
    expect(within(detalle).getByText(/^El artículo se vende en el estado en que se encuentra/)).toBeInTheDocument();
  });

  it("shows inventory equipment without its own photos as before, with no gallery controls", () => {
    render(
      <VentaWorkspace
        datos={datos({ catalogo: [catalogo({ fotos: ["https://x/modelo.png"], fotoUrl: "https://x/modelo.png", fotosDelModelo: true })] }, false)}
        tabInicial={null}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ver detalle de ThinkPad E14" }));
    const detalle = screen.getByRole("dialog", { name: "ThinkPad E14" });
    expect(within(detalle).getByRole("img", { name: "Foto de ThinkPad E14" })).toHaveAttribute("src", "https://x/modelo.png");
    expect(within(detalle).queryByRole("button", { name: "Foto siguiente" })).not.toBeInTheDocument();
  });

  function datosPublicador(pubs: PublicacionAdmin[]) {
    const base = datos();
    return datos({
      permisos: { ver: true, gestionar: false, aprobar: false, rrhh: false, publicar: true },
      admin: { ...base.admin!, publicaciones: pubs, elegibles: [] },
    });
  }

  const miArticulo = admin({
    id: "pub-7",
    numero: "PUB-0007",
    origen: "articulo",
    activoId: null,
    etiqueta: null,
    nombre: "Escritorio ejecutivo",
    modelo: null,
    categoria: "Mobiliario",
    ubicacion: "Almacén central",
    esMia: true,
    publicadoPor: "Rosa Publicadora",
    valorLibros: null,
    costo: null,
  });

  it("gives a publisher the administration side, publishing only articles", () => {
    render(<VentaWorkspace datos={datosPublicador([miArticulo])} tabInicial={null} />);
    expect(screen.getByRole("radio", { name: "Vista administración" })).toHaveAttribute("aria-checked", "true");
    const tarjeta = screen.getByRole("article", { name: "Escritorio ejecutivo · PUB-0007" });
    expect(within(tarjeta).getByText("Artículo")).toBeInTheDocument();
    expect(within(tarjeta).getByText(/por ti/)).toBeInTheDocument();
    expect(within(tarjeta).getByText("Mobiliario · se retira en Almacén central")).toBeInTheDocument();
    expect(within(tarjeta).getByRole("button", { name: "Editar PUB-0007" })).toBeInTheDocument();
    expect(within(tarjeta).getAllByRole("button", { name: "Adjudicar" })).toHaveLength(2);

    fireEvent.click(screen.getByRole("tab", { name: /Publicar/ }));
    // No inventory to publish: straight to the article form, with the Excel import next to it.
    const modos = screen.getByRole("radiogroup", { name: "Qué publicar" });
    expect(within(modos).queryByRole("radio", { name: "Del inventario de TI" })).not.toBeInTheDocument();
    expect(within(modos).getByRole("radio", { name: "Artículo nuevo" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByLabelText("Nombre del artículo")).toBeInTheDocument();
    fireEvent.click(within(modos).getByRole("radio", { name: "Importar desde Excel" }));
    expect(screen.getByRole("button", { name: "Descargar plantilla" })).toBeInTheDocument();
  });

  it("lets TI switch between the inventory and a new article", () => {
    render(<VentaWorkspace datos={datos()} tabInicial="publicar" />);
    expect(screen.getByRole("radio", { name: "Del inventario de TI" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByLabelText("Precio de venta de GSB-00500")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Artículo nuevo" }));
    expect(screen.getByLabelText("Nombre del artículo")).toBeInTheDocument();
    expect(screen.queryByLabelText("Precio de venta de GSB-00500")).not.toBeInTheDocument();
  });

  it("shows no actions on a publication the viewer can't manage", () => {
    render(<VentaWorkspace datos={datosPublicador([admin({ puedeGestionar: false })])} tabInicial="solicitudes" />);
    expect(screen.queryByRole("button", { name: "Adjudicar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retirar publicación" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Editar/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("En espera")).toHaveLength(2);
  });

  it("lists an article's sale without an asset tag", () => {
    const v: VentaResumen = { ...venta, origen: "articulo", activoId: null, etiqueta: null, nombre: "Escritorio ejecutivo", modelo: null, fotos: ["https://x/1.jpg"] };
    render(<VentaWorkspace datos={datos({ admin: { ...datos().admin!, ventas: [v] } })} tabInicial="ventas" />);
    const fila = screen.getByText("VTA-0001").closest("tr")!;
    expect(within(fila).getByText("Escritorio ejecutivo")).toBeInTheDocument();
    expect(within(fila).getByText("Artículo")).toBeInTheDocument();
    expect(within(fila).queryByText("GSB-00900")).not.toBeInTheDocument();
  });
});
