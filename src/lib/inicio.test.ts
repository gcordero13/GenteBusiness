import { describe, expect, it } from "vitest";
import {
  fechaCumpleCorta,
  fechaLarga,
  felicitarPorCorreo,
  felicitarPorWhatsapp,
  primerNombre,
  saludoSegunHora,
  semanaAsistencia,
  tareasPendientes,
} from "./inicio";

describe("saludoSegunHora", () => {
  it("follows Dominican time (UTC-4)", () => {
    expect(saludoSegunHora(new Date("2026-11-28T12:00:00Z"))).toBe("Buenos días"); // 8:00 a. m.
    expect(saludoSegunHora(new Date("2026-11-28T17:30:00Z"))).toBe("Buenas tardes"); // 1:30 p. m.
    expect(saludoSegunHora(new Date("2026-11-29T00:30:00Z"))).toBe("Buenas noches"); // 8:30 p. m.
  });
});

describe("fechaLarga", () => {
  it("reads like the mockup", () => {
    expect(fechaLarga(new Date("2026-11-28T00:00:00Z"))).toBe("Sábado 28 de noviembre");
    expect(fechaLarga(new Date("2026-11-27T00:00:00Z"))).toBe("Viernes 27 de noviembre");
  });
});

describe("fechaCumpleCorta", () => {
  it("names the weekday of the next birthday, also across the new year", () => {
    const hoy = new Date("2026-11-28T00:00:00Z");
    expect(fechaCumpleCorta("1990-12-01", hoy)).toBe("Mar 1 dic");
    expect(fechaCumpleCorta("1985-11-28", hoy)).toBe("Sáb 28 nov");
    expect(fechaCumpleCorta("1992-01-02", new Date("2026-12-30T00:00:00Z"))).toBe("Sáb 2 ene");
  });
});

describe("primerNombre", () => {
  it("is the first word", () => {
    expect(primerNombre("Laura Santos")).toBe("Laura");
    expect(primerNombre("  Ana María Pérez ")).toBe("Ana");
  });
});

describe("semanaAsistencia", () => {
  const viernes = new Date("2026-11-27T00:00:00Z");
  const lunesAViernes = [1, 2, 3, 4, 5];
  const llegada = (dateIso: string, arrivalMinutes: number, minutesEarly: number | null) => ({ dateIso, arrivalMinutes, minutesEarly });

  it("lists Monday to today, on time, late (past the tolerance) or without a punch", () => {
    const dias = semanaAsistencia(
      [
        llegada("2026-11-23", 7 * 60 + 48, 12),
        llegada("2026-11-25", 8 * 60 + 6, -6),
        llegada("2026-11-26", 8 * 60 + 4, -4),
        llegada("2026-11-27", 7 * 60 + 42, 18),
      ],
      viernes,
      lunesAViernes,
      5,
    );
    expect(dias.map((d) => [d.etiqueta, d.hora, d.estado, d.minutosTarde])).toEqual([
      ["Lun", "7:48", "a_tiempo", null],
      ["Mar", null, "sin_registro", null],
      ["Mié", "8:06", "tarde", 6],
      ["Jue", "8:04", "a_tiempo", null],
      ["Hoy", "7:42", "a_tiempo", null],
    ]);
  });

  it("skips the days the schedule doesn't cover and starts on Monday", () => {
    const lunes = new Date("2026-11-23T00:00:00Z");
    expect(semanaAsistencia([], lunes, lunesAViernes, 5).map((d) => d.etiqueta)).toEqual(["Hoy"]);
    const domingo = new Date("2026-11-29T00:00:00Z");
    expect(semanaAsistencia([], domingo, lunesAViernes, 5)).toHaveLength(5);
  });
});

describe("felicitar", () => {
  it("opens WhatsApp with the country code and a ready message", () => {
    const url = felicitarPorWhatsapp("809-555-1234", "Laura Santos");
    expect(url.startsWith("https://wa.me/18095551234?text=")).toBe(true);
    expect(decodeURIComponent(url.split("text=")[1])).toBe("¡Feliz cumpleaños, Laura! Que tengas un excelente día.");
    expect(felicitarPorWhatsapp("+1 (829) 555-0000", "Ana")).toMatch(/^https:\/\/wa\.me\/18295550000\?/);
  });

  it("writes an email with the subject", () => {
    const url = felicitarPorCorreo("laura@example.com", "Laura Santos");
    expect(url.startsWith("mailto:laura@example.com?subject=")).toBe(true);
    expect(decodeURIComponent(url)).toContain("¡Feliz cumpleaños, Laura!");
  });
});

describe("tareasPendientes", () => {
  it("counts open tasks and the overdue ones", () => {
    expect(
      tareasPendientes(
        [
          { due_date: "2026-11-20", percent_complete: 10, estado_kind: "en_progreso" },
          { due_date: "2026-12-05", percent_complete: 0, estado_kind: null },
          { due_date: null, percent_complete: 50, estado_kind: "pendiente" },
          { due_date: "2026-11-01", percent_complete: 100, estado_kind: "en_progreso" },
          { due_date: "2026-11-01", percent_complete: 0, estado_kind: "cancelado" },
          { due_date: "2026-11-01", percent_complete: 0, estado_kind: "completado" },
        ],
        "2026-11-28",
      ),
    ).toEqual({ abiertas: 3, vencidas: 1 });
  });
});
