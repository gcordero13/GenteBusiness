import { describe, expect, it } from "vitest";
import {
  condicionesEntrega,
  declaracion,
  etiquetasFirmas,
  fechaCortaActa,
  fechaLargaActa,
  observacionesDevolucion,
  pieActa,
  tituloActa,
} from "./actaTexto";
import type { ActaDocumento } from "./tipos";

const ACTA: ActaDocumento = {
  id: "a1",
  numero: "ENT-2026-0001",
  tipo: "entrega",
  fecha: "2026-12-01T14:00:00Z",
  estado: "pendiente",
  firmadoAt: null,
  notas: null,
  persona: { nombre: "José Peña", puesto: null, departamento: null, extension: null },
  empresa: "Gente Sánchez Business",
  tecnicoNombre: "Ana Técnica",
  items: [],
};

describe("tituloActa", () => {
  it("names each kind of act", () => {
    expect(tituloActa("entrega")).toBe("Acuse de entrega de equipos");
    expect(tituloActa("devolucion")).toBe("Acuse de devolución de equipos");
  });
});

describe("condicionesEntrega", () => {
  it("returns the five approved conditions with the company filled in", () => {
    expect(condicionesEntrega("Acme SRL")).toEqual([
      "Los equipos descritos son propiedad de Acme SRL y se entregan para uso exclusivo en funciones laborales.",
      "Me comprometo a cuidarlos, a no prestarlos, venderlos ni modificarlos sin autorización del Departamento de Tecnología, y a proteger la información confidencial que contengan.",
      "Reportaré cualquier falla, daño, robo o pérdida al Departamento de Tecnología en un plazo máximo de 24 horas. En caso de robo, presentaré la denuncia correspondiente ante las autoridades.",
      "Devolveré los equipos en buen estado, salvo el desgaste normal por uso, al finalizar mi relación laboral o cuando me sean requeridos.",
      "Entiendo que el daño por mal uso o negligencia, la pérdida o el robo de los equipos puede generar un cobro equivalente a su valor en libros o al monto estimado por el Departamento de Tecnología, que Recursos Humanos aplicará conforme a la legislación laboral vigente.",
    ]);
  });
});

describe("observacionesDevolucion", () => {
  it("returns the three observations with the company filled in", () => {
    expect(observacionesDevolucion("Acme SRL")).toEqual([
      "El Departamento de Tecnología recibió los equipos detallados y verificó su estado físico y funcional.",
      "Los equipos quedan registrados nuevamente en el inventario de Acme SRL y se desvinculan del colaborador.",
      "Cualquier daño o faltante identificado se documenta por separado mediante un reporte de incidente.",
    ]);
  });
});

describe("declaracion", () => {
  it("uses the person's name and the kind of act", () => {
    expect(declaracion(ACTA)).toBe(
      "Yo, José Peña, declaro haber recibido los equipos descritos y acepto las condiciones anteriores.",
    );
    expect(declaracion({ ...ACTA, tipo: "devolucion" })).toBe(
      "Yo, José Peña, hago entrega de los equipos descritos al Departamento de Tecnología.",
    );
  });
});

describe("etiquetasFirmas", () => {
  it("puts IT left and the person right on a delivery, the reverse on a return", () => {
    expect(etiquetasFirmas("entrega")).toEqual([
      { rol: "Entregado por", detalle: "Departamento de Tecnología" },
      { rol: "Recibido por", detalle: "Colaborador" },
    ]);
    expect(etiquetasFirmas("devolucion")).toEqual([
      { rol: "Devuelto por", detalle: "Colaborador" },
      { rol: "Recibido por", detalle: "Departamento de Tecnología" },
    ]);
  });
});

describe("fechas", () => {
  it("formats in Santo Domingo time", () => {
    expect(fechaLargaActa("2026-12-01T14:00:00Z")).toBe("1 de diciembre de 2026");
    expect(fechaCortaActa("2026-12-01T14:00:00Z")).toBe("01/12/2026");
    // 02:00 UTC on Dec 2 is still Dec 1 at 22:00 in Santo Domingo (UTC-4).
    expect(fechaCortaActa("2026-12-02T02:00:00Z")).toBe("01/12/2026");
  });

  it("takes a bare date as that same day", () => {
    expect(fechaLargaActa("2026-12-01")).toBe("1 de diciembre de 2026");
    expect(fechaCortaActa("2026-01-09")).toBe("09/01/2026");
  });

  it("returns unparseable input unchanged instead of throwing", () => {
    expect(fechaCortaActa("no es fecha")).toBe("no es fecha");
  });
});

describe("pieActa", () => {
  it("names the company and the source", () => {
    expect(pieActa(ACTA)).toBe(
      "Gente Sánchez Business · Departamento de Tecnología · Documento generado desde Inventario TI",
    );
  });
});
