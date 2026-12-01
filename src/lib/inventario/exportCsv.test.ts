import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/csv";
import { ENCABEZADOS_EXPORTACION, filasExportacion } from "./exportCsv";
import type { Activo, Contacto } from "./tipos";

const HOY = new Date("2026-12-01T12:00:00Z");

function activo(parcial: Partial<Activo>): Activo {
  return {
    id: "a1",
    etiqueta: "GSB-0001",
    nombre: "Laptop Dell Latitude",
    modeloId: null,
    modelo: "Latitude 5440",
    fabricante: "Dell",
    categoriaId: "c1",
    categoria: "Laptops",
    icono: "laptop",
    vidaUtilMeses: 36,
    serie: "ABC123",
    mac: "AA:BB:CC:DD:EE:FF",
    imei: null,
    imei2: null,
    empresaId: "e1",
    empresa: "Gente Sánchez",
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
    ...parcial,
  };
}

const ANA: Contacto = {
  id: "p1",
  nombre: "Ana Pérez",
  email: "ana@gente.do",
  puesto: "Contadora",
  extension: "128",
  departamento: "Finanzas",
  empresaId: "e1",
  empresa: "Gente Sánchez",
  activo: true,
  inactivoDesde: null,
};

const col = (nombre: string) => ENCABEZADOS_EXPORTACION.indexOf(nombre);

describe("filasExportacion", () => {
  it("starts with the Spanish header row", () => {
    const [encabezado] = filasExportacion([], [], HOY);
    expect(encabezado[0]).toBe("Etiqueta");
    expect(encabezado).toContain("Valor en libros");
    expect(encabezado.at(-1)).toBe("Notas");
    expect(encabezado).toHaveLength(26);
  });

  it("fills the holder's details from the Agenda contact", () => {
    const [, fila] = filasExportacion(
      [
        activo({
          estado: "asignado",
          contactoId: "p1",
          persona: "Ana Pérez",
          acuse: "firmado",
          asignadoAt: "2026-11-15T23:30:00Z",
          prestamoHasta: "2027-01-31",
        }),
      ],
      [ANA],
      HOY,
    );
    expect(fila[col("Estado")]).toBe("Asignado");
    expect(fila[col("Asignado a")]).toBe("Ana Pérez");
    expect(fila[col("Puesto")]).toBe("Contadora");
    expect(fila[col("Correo")]).toBe("ana@gente.do");
    expect(fila[col("Departamento")]).toBe("Finanzas");
    expect(fila[col("Acuse")]).toBe("Firmado");
    // 23:30 UTC is still the 15th in Santo Domingo (UTC-4).
    expect(fila[col("Asignado desde")]).toBe("2026-11-15");
    expect(fila[col("Préstamo hasta")]).toBe("2027-01-31");
  });

  it("shows the seat when nobody holds it and — when there is no act", () => {
    const [, fila] = filasExportacion([activo({ estado: "asignado", puesto: "Puesto · Ext. 128" })], [], HOY);
    expect(fila[col("Asignado a")]).toBe("Puesto · Ext. 128");
    expect(fila[col("Correo")]).toBe("");
    expect(fila[col("Acuse")]).toBe("—");
  });

  it("writes cost and book value as plain numbers", () => {
    const [, fila] = filasExportacion([activo({ costo: 72000, fechaCompra: "2025-12-01", vidaUtilMeses: 36, garantiaMeses: 24 })], [], HOY);
    expect(fila[col("Costo")]).toBe("72000");
    expect(fila[col("Valor en libros")]).toBe("48000");
    expect(fila[col("Garantía (meses)")]).toBe("24");
    expect(fila[col("Fecha de compra")]).toBe("2025-12-01");
  });

  it("leaves the book value empty without a cost or purchase date", () => {
    const [, fila] = filasExportacion([activo({ costo: 5000 })], [], HOY);
    expect(fila[col("Valor en libros")]).toBe("");
  });

  it("neutralizes text that Excel would run as a formula", () => {
    const [, fila] = filasExportacion([activo({ notas: "=HYPERLINK(\"http://x\")" })], [], HOY);
    expect(fila[col("Notas")]).toBe("'=HYPERLINK(\"http://x\")");
  });

  it("produces CSV that quotes commas and accents survive", () => {
    const csv = toCsv(filasExportacion([activo({ nombre: "Monitor 24\", Samsung" })], [], HOY));
    expect(csv.split("\r\n")[0]).toContain("Categoría");
    expect(csv).toContain('"Monitor 24"", Samsung"');
  });
});
