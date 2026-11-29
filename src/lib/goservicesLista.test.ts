import { describe, expect, it } from "vitest";
import {
  FILTRO_INICIAL,
  TODAS,
  contarPorEstado,
  edadTicket,
  esperaDemasiado,
  fechaHoraTicket,
  filtrarSolicitudes,
  iniciales,
  type SolicitudFiltrable,
} from "./goservicesLista";

const ticket = (over: Partial<SolicitudFiltrable>): SolicitudFiltrable => ({
  requestNumber: 1000,
  requesterName: "Laura Santos",
  departmentName: "Contabilidad",
  detalle: "Fuga en el lavamanos",
  typeLabel: "Plomería",
  status: "recibido",
  requestType: "mantenimiento",
  assignedAppUserId: null,
  assignedName: null,
  ...over,
});

const filas = [
  ticket({ requestNumber: 1048 }),
  ticket({
    requestNumber: 1047,
    requesterName: "Carlos Méndez",
    departmentName: "Legal",
    detalle: "Llevar contrato a Piantini",
    typeLabel: "Envío",
    requestType: "mensajeria",
  }),
  ticket({ requestNumber: 1046, status: "en_proceso", assignedAppUserId: "u1", assignedName: "Rafael Díaz" }),
  ticket({ requestNumber: 2210, status: "completado", requestType: "mensajeria", assignedAppUserId: "u2" }),
];

const numeros = (rows: SolicitudFiltrable[]) => rows.map((r) => r.requestNumber);

describe("filtrarSolicitudes", () => {
  it("lets everything through with the initial filter", () => {
    expect(numeros(filtrarSolicitudes(filas, FILTRO_INICIAL))).toEqual([1048, 1047, 1046, 2210]);
  });

  it("combines status, type and Sin asignar", () => {
    expect(numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, estado: "recibido" }))).toEqual([1048, 1047]);
    expect(numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, tipo: "mensajeria" }))).toEqual([1047, 2210]);
    expect(numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, sinAsignar: true }))).toEqual([1048, 1047]);
    expect(
      numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, estado: "recibido", tipo: "mantenimiento" })),
    ).toEqual([1048]);
  });

  it("can ignore the status or Sin asignar (for the chip counts and the board)", () => {
    const filtro = { ...FILTRO_INICIAL, estado: "completado", sinAsignar: true };
    expect(numeros(filtrarSolicitudes(filas, filtro, ["estado"]))).toEqual([1048, 1047]);
    expect(numeros(filtrarSolicitudes(filas, filtro, ["sinAsignar"]))).toEqual([2210]);
  });

  it("searches by ticket number, with or without #", () => {
    expect(numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, texto: "#104" }))).toEqual([1048, 1047, 1046]);
    expect(numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, texto: "2210" }))).toEqual([2210]);
  });

  it("searches people, department, detail, category and assignee, ignoring accents and case", () => {
    expect(numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, texto: "mendez" }))).toEqual([1047]);
    expect(numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, texto: "legal piantini" }))).toEqual([1047]);
    expect(numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, texto: "RAFAEL" }))).toEqual([1046]);
    expect(numeros(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, texto: "envio" }))).toEqual([1047]);
    expect(filtrarSolicitudes(filas, { ...FILTRO_INICIAL, texto: "inexistente" })).toEqual([]);
  });
});

describe("contarPorEstado", () => {
  it("counts every status, zero included, plus the total", () => {
    expect(contarPorEstado(filas, ["recibido", "en_proceso", "en_espera", "completado"])).toEqual({
      [TODAS]: 4,
      recibido: 2,
      en_proceso: 1,
      en_espera: 0,
      completado: 1,
    });
  });
});

describe("edadTicket", () => {
  const ahora = new Date("2026-11-29T15:00:00Z").getTime();
  it("reads like a person would say it", () => {
    expect(edadTicket("2026-11-29T14:59:30Z", ahora)).toBe("ahora");
    expect(edadTicket("2026-11-29T14:35:00Z", ahora)).toBe("hace 25 min");
    expect(edadTicket("2026-11-29T12:00:00Z", ahora)).toBe("hace 3 h");
    expect(edadTicket("2026-11-28T10:00:00Z", ahora)).toBe("ayer");
    expect(edadTicket("2026-11-25T10:00:00Z", ahora)).toBe("hace 4 d");
    expect(edadTicket("2026-09-20T10:00:00Z", ahora)).toBe("hace 2 meses");
    expect(edadTicket("2025-10-01T10:00:00Z", ahora)).toBe("hace 1 año");
  });
});

describe("esperaDemasiado", () => {
  const ahora = new Date("2026-11-29T15:00:00Z").getTime();
  it("flags only tickets still in Recibido after a day", () => {
    expect(esperaDemasiado({ status: "recibido", createdAtIso: "2026-11-28T13:00:00Z" }, ahora)).toBe(true);
    expect(esperaDemasiado({ status: "recibido", createdAtIso: "2026-11-29T09:00:00Z" }, ahora)).toBe(false);
    expect(esperaDemasiado({ status: "en_proceso", createdAtIso: "2026-11-20T09:00:00Z" }, ahora)).toBe(false);
  });
});

describe("iniciales", () => {
  it("takes the first and last name", () => {
    expect(iniciales("Laura Santos")).toBe("LS");
    expect(iniciales("Ana María Pérez")).toBe("AP");
    expect(iniciales("Laura")).toBe("LA");
    expect(iniciales("  ")).toBe("?");
  });
});

describe("fechaHoraTicket", () => {
  it("shows the Dominican day and time", () => {
    expect(fechaHoraTicket("2026-11-29T13:12:00Z")).toBe("Dom 29 nov, 9:12 a. m.");
  });
});
