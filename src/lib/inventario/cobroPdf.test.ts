import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { generarCobroPdf, tituloCobro } from "./cobroPdf";
import type { EstadoIncidente, Incidente } from "./tipos";

// A valid 1x1 RGBA PNG, enough to exercise image embedding.
const PNG_1X1 = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

const INC: Incidente = {
  id: "i1",
  numero: "INC-2026-0001",
  tipo: "dano",
  estado: "borrador",
  fechaIncidente: "2026-11-28",
  descripcion: "La pantalla se rompió al caer de la mesa durante una reunión.",
  activoId: "a1",
  activo: {
    etiqueta: "GSB-0042",
    nombre: "Laptop Dell Latitude",
    modelo: "Latitude 5440",
    categoria: "Computadoras portátiles",
    identificacion: "SN-ABC123",
    costo: 58900,
    fechaCompra: "2025-06-15",
    vidaUtilMeses: 36,
  },
  contactoId: "c1",
  persona: { nombre: "José Peña", puesto: "Analista", departamento: "Finanzas", empresa: "Gente Sánchez Business" },
  empresa: "Gente Sánchez Business",
  base: "libros",
  valorLibros: 41200,
  montoEstimado: null,
  justificacion: null,
  porcentaje: 50,
  cuotas: 3,
  total: 20600,
  evidencias: [{ id: "e1", nombre: "foto.jpg", esDenuncia: false }],
  creadoPor: "Ana Técnica",
  creadoAt: "2026-11-30T15:00:00Z",
  enviadoAt: null,
  resueltoPor: null,
  resueltoAt: null,
  motivoRechazo: null,
  cobradoAt: null,
};

async function cargar(inc: Incidente, logo?: Uint8Array | null) {
  return PDFDocument.load(await generarCobroPdf(inc, { logo }));
}

describe("generarCobroPdf", () => {
  it("makes a one-page Letter request titled with its number and type", async () => {
    const doc = await cargar(INC);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(doc.getTitle()).toBe("INC-2026-0001 - Solicitud de cobro por daño de equipo");
  });

  it.each<EstadoIncidente>(["borrador", "rrhh", "aprobado", "rechazado", "cobrado"])("renders the %s state", async (estado) => {
    const doc = await cargar(
      {
        ...INC,
        estado,
        enviadoAt: estado === "borrador" ? null : "2026-12-01T13:00:00Z",
        resueltoPor: ["aprobado", "rechazado", "cobrado"].includes(estado) ? "María de RRHH" : null,
        resueltoAt: ["aprobado", "rechazado", "cobrado"].includes(estado) ? "2026-12-01T18:00:00Z" : null,
        motivoRechazo: estado === "rechazado" ? "El colaborador presentó evidencia de que fue un defecto de fábrica." : null,
        cobradoAt: estado === "cobrado" ? "2026-12-15T12:00:00Z" : null,
      },
      PNG_1X1,
    );
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("handles a theft with a police report, without a person", async () => {
    const inc: Incidente = {
      ...INC,
      tipo: "robo",
      persona: null,
      contactoId: null,
      porcentaje: 0,
      total: 0,
      evidencias: [
        { id: "e1", nombre: "denuncia.pdf", esDenuncia: true },
        { id: "e2", nombre: "foto.jpg", esDenuncia: false },
      ],
    };
    const doc = await cargar(inc);
    expect(doc.getTitle()).toBe(`INC-2026-0001 - ${tituloCobro(inc)}`);
    expect(tituloCobro(inc)).toBe("Solicitud de cobro por robo de equipo");
    expect(doc.getPageCount()).toBe(1);
  });

  it("shows TI's estimate with its justification when the asset is depreciated", async () => {
    const doc = await cargar({
      ...INC,
      tipo: "perdida",
      base: "estimado",
      valorLibros: 0,
      montoEstimado: 12500,
      justificacion: "Valor de mercado de un equipo similar usado",
      porcentaje: 100,
      cuotas: 6,
      total: 12500,
      activo: { ...INC.activo, costo: null, fechaCompra: null, vidaUtilMeses: null, identificacion: null, modelo: null },
    });
    expect(doc.getTitle()).toBe("INC-2026-0001 - Solicitud de cobro por pérdida de equipo");
    expect(doc.getPageCount()).toBe(1);
  });

  it("continues on more pages when the description is long", async () => {
    const descripcion = Array.from({ length: 120 }, (_, i) => `Línea ${i + 1} del relato de lo ocurrido con el equipo.`).join("\n");
    const doc = await cargar({ ...INC, descripcion });
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it("survives accents, characters outside WinAnsi, empty values and unreadable logos", async () => {
    const doc = await cargar(
      {
        ...INC,
        numero: "INC-2026-0002",
        descripcion: "Se dañó → ya no enciende 🔥 ✓ ñandú ÁÉÍÓÚ ü\n\nOtro párrafo con unaPalabraMuyLargaSinEspaciosQueNoCabeEnUnaSolaLineaDelDocumentoYDebeCortarse".repeat(3),
        persona: { nombre: "Ñoño Ürsula 😀 Pérez", puesto: null, departamento: null, empresa: null },
        empresa: "Empresa con un nombre extremadamente largo para comprobar que el pie de página se recorta bien ≥ 100",
        creadoPor: "",
        evidencias: [],
        activo: { ...INC.activo, nombre: "", categoria: null, etiqueta: "" },
      },
      new Uint8Array([1, 2, 3]),
    );
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });
});
