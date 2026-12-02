import { describe, expect, it } from "vitest";
import {
  descripcionPlan,
  diasParaVencer,
  estadoTarea,
  kindEstadoPlan,
  leerPasos,
  motivoNoMarcar,
  pasosHechos,
  porcentajeTarea,
  rutaConAnio,
  sumarDias,
  tareaVencida,
  textoPaso,
  tituloTarea,
  type PasosTarea,
} from "./offboarding";

const hecho = { hechoAt: "2026-12-01T13:00:00Z", por: "u1" };

describe("offboarding: estado y progreso", () => {
  it("ningún paso = Pendiente, alguno = En progreso, los cinco = Completada", () => {
    expect(estadoTarea({})).toBe("pendiente");
    expect(estadoTarea({ 1: hecho, 3: hecho })).toBe("en_progreso");
    expect(estadoTarea({ 1: hecho, 2: hecho, 3: hecho, 4: hecho, 5: hecho })).toBe("completada");
  });

  it("cada paso vale 20 %", () => {
    expect(porcentajeTarea({})).toBe(0);
    expect(porcentajeTarea({ 2: hecho })).toBe(20);
    expect(porcentajeTarea({ 1: hecho, 2: hecho, 3: hecho, 4: hecho, 5: hecho })).toBe(100);
  });

  it("el estado en Proyectos sigue a los pasos y a la asignación", () => {
    expect(kindEstadoPlan({}, false)).toBe("en_espera");
    expect(kindEstadoPlan({}, true)).toBe("asignado");
    expect(kindEstadoPlan({ 1: hecho }, true)).toBe("en_proceso");
    const todos: PasosTarea = { 1: hecho, 2: hecho, 3: hecho, 4: hecho, 5: hecho };
    expect(kindEstadoPlan(todos, true)).toBe("completado");
  });
});

describe("offboarding: quién puede marcar", () => {
  it("hace falta Editar y un técnico asignado", () => {
    expect(motivoNoMarcar({ puedeEditar: false, asignado: "u1" })).toMatch(/permiso/);
    expect(motivoNoMarcar({ puedeEditar: true, asignado: null })).toBe("Asigna la tarea para poder marcar los pasos.");
    expect(motivoNoMarcar({ puedeEditar: true, asignado: "u1" })).toBeNull();
  });
});

describe("offboarding: lectura de pasos", () => {
  it("lee el jsonb guardado e ignora lo malformado", () => {
    const pasos = leerPasos({ "1": { hecho_at: "2026-12-01T10:00:00Z", por: "u9" }, "2": { hecho_at: 5 }, "7": { hecho_at: "x" }, "5": null });
    expect(pasos).toEqual({ 1: { hechoAt: "2026-12-01T10:00:00Z", por: "u9" } });
    expect(pasosHechos(pasos)).toBe(1);
    expect(leerPasos(null)).toEqual({});
  });
});

describe("offboarding: fechas y textos", () => {
  it("vence a los 3 días y solo está vencida si no se completó", () => {
    expect(sumarDias("2026-12-30", 3)).toBe("2027-01-02");
    expect(diasParaVencer("2026-12-04", "2026-12-01")).toBe(3);
    expect(tareaVencida("2026-11-30", "2026-12-01", {})).toBe(true);
    expect(tareaVencida("2026-12-01", "2026-12-01", {})).toBe(false);
    expect(tareaVencida("2026-11-30", "2026-12-01", { 1: hecho, 2: hecho, 3: hecho, 4: hecho, 5: hecho })).toBe(false);
  });

  it("arma la ruta con el año y los textos de la tarea", () => {
    expect(rutaConAnio("\\\\srv-archivos\\Respaldos\\PST\\", 2026)).toBe("\\\\srv-archivos\\Respaldos\\PST\\2026");
    expect(textoPaso(3, "\\\\srv\\PST\\2026")).toBe("Guardar en \\\\srv\\PST\\2026");
    expect(tituloTarea("Ana Pérez")).toBe("Respaldo PST · Ana Pérez");
    const d = descripcionPlan({ nombre: "Ana Pérez", email: "ana@empresa.com", rutaRespaldo: "\\\\srv\\PST\\2026", pasos: { 1: hecho } });
    expect(d).toContain("Ana Pérez (ana@empresa.com)");
    expect(d).toContain("☑ 1. Exportar el buzón a archivo PST");
    expect(d).toContain("☐ 5. Liberar licencia de Microsoft 365");
  });
});
