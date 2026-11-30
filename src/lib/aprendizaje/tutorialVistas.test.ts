import { describe, expect, it } from "vitest";
import { departamentosDeVistas, filtrarPersonas, vistasPorTutorial } from "./tutorialVistas";

const personas = new Map([
  ["u1", { nombre: "Ana Pérez", email: "ana@empresa.com", departamento: "Contabilidad" }],
  ["u2", { nombre: "Luis Gómez", email: "luis@empresa.com", departamento: "Tecnología" }],
  ["u3", { nombre: null, email: "rosa@empresa.com", departamento: null }],
  ["u4", { nombre: "Beto Díaz", email: "beto@empresa.com", departamento: "Contabilidad" }],
]);

const vistas = vistasPorTutorial({
  tutoriales: [
    { id: "goservices", moduleKey: "goservices" },
    { id: "perfil", moduleKey: null },
  ],
  usuariosActivos: [
    { id: "u1", roleProfileId: "p-conta" },
    { id: "u2", roleProfileId: "p-ti" },
    { id: "u3", roleProfileId: null },
    { id: "u4", roleProfileId: "p-conta" },
  ],
  perfilesPorModulo: new Map([["goservices", new Set(["p-conta"])]]),
  reproducciones: [
    { app_user_id: "u1", tutorial_id: "goservices", primera_vez: "2026-11-27T10:00:00Z", ultima_vez: "2026-11-28T10:00:00Z", veces: 2, terminado_at: "2026-11-28T10:05:00Z" },
    // u2 lost the module after watching it: still counts as watched.
    { app_user_id: "u2", tutorial_id: "goservices", primera_vez: "2026-11-29T10:00:00Z", ultima_vez: "2026-11-29T10:00:00Z", veces: 1, terminado_at: null },
    { app_user_id: "u3", tutorial_id: "perfil", primera_vez: "2026-11-29T10:00:00Z", ultima_vez: "2026-11-29T10:00:00Z", veces: 1, terminado_at: null },
  ],
  personas,
});

describe("vistasPorTutorial", () => {
  it("lists who watched it, latest first, and whether they finished the video", () => {
    expect(vistas.goservices.vieron.map((v) => [v.nombre, v.veces, v.terminado])).toEqual([
      ["Luis Gómez", 1, false],
      ["Ana Pérez", 2, true],
    ]);
  });

  it("lists who still should see it: only people whose profile has the module", () => {
    expect(vistas.goservices.faltan.map((p) => p.nombre)).toEqual(["Beto Díaz"]);
  });

  it("treats a Mi perfil tutorial as for everyone, using the email when there's no name", () => {
    expect(vistas.perfil.vieron.map((v) => v.nombre)).toEqual(["rosa@empresa.com"]);
    expect(vistas.perfil.faltan.map((p) => p.nombre)).toEqual(["Ana Pérez", "Beto Díaz", "Luis Gómez"]);
  });

  it("filters by name and department and lists the departments", () => {
    expect(filtrarPersonas(vistas.perfil.faltan, "perez", "").map((p) => p.appUserId)).toEqual(["u1"]);
    expect(filtrarPersonas(vistas.perfil.faltan, "", "Contabilidad").map((p) => p.appUserId)).toEqual(["u1", "u4"]);
    expect(departamentosDeVistas(vistas.perfil)).toEqual(["Contabilidad", "Tecnología"]);
  });
});
