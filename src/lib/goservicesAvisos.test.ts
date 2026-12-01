import { describe, expect, it } from "vitest";
import {
  asuntoCorreoMensajes,
  correoPendiente,
  destinatariosMensaje,
  enlaceTicket,
  mensajesSinVer,
  resumenMensaje,
} from "./goservicesAvisos";

describe("destinatariosMensaje", () => {
  it("tells the requester, the assignee and their supervisor, never the author", () => {
    expect(
      destinatariosMensaje({ autorId: "eje", solicitanteId: "sol", asignadoId: "eje", comentaristas: ["eje"], supervisores: ["g1"] }),
    ).toEqual([
      { appUserId: "sol", rol: "solicitante" },
      { appUserId: "g1", rol: "gestor" },
    ]);
    expect(
      destinatariosMensaje({ autorId: "g1", solicitanteId: "sol", asignadoId: "eje", comentaristas: [], supervisores: ["g1", "g2"] }),
    ).toEqual([
      { appUserId: "sol", rol: "solicitante" },
      { appUserId: "eje", rol: "asignado" },
      { appUserId: "g2", rol: "gestor" },
    ]);
  });

  it("tells the supervisor when nobody is assigned too", () => {
    expect(
      destinatariosMensaje({ autorId: "sol", solicitanteId: "sol", asignadoId: null, comentaristas: [], supervisores: ["g1", "g2"] }),
    ).toEqual([
      { appUserId: "g1", rol: "gestor" },
      { appUserId: "g2", rol: "gestor" },
    ]);
  });

  it("keeps telling whoever already wrote in the ticket", () => {
    expect(
      destinatariosMensaje({ autorId: "sol", solicitanteId: "sol", asignadoId: "eje", comentaristas: ["g1", "sol", "otro"], supervisores: ["g1"] }),
    ).toEqual([
      { appUserId: "eje", rol: "asignado" },
      { appUserId: "g1", rol: "gestor" },
      { appUserId: "otro", rol: "asignado" },
    ]);
    // A gestor who is also the assignee gets the assignee's link.
    expect(
      destinatariosMensaje({ autorId: "sol", solicitanteId: "sol", asignadoId: "g1", comentaristas: [], supervisores: ["g1"] }),
    ).toEqual([{ appUserId: "g1", rol: "asignado" }]);
  });
});

describe("notice texts", () => {
  it("links each person to their own page", () => {
    expect(enlaceTicket("solicitante", "https://x", "t1")).toBe("https://x/solicitudes/goservices?ticket=t1");
    expect(enlaceTicket("asignado", "https://x", "t1")).toBe("https://x/solicitudes/goservices/asignadas?ticket=t1");
    expect(enlaceTicket("gestor", "https://x", "t1")).toBe("https://x/goservices?ticket=t1");
  });

  it("summarizes the text and the photos", () => {
    expect(resumenMensaje("  Ya  quedó\nlisto ", 0)).toBe("Ya quedó listo");
    expect(resumenMensaje("", 2)).toBe("📷 2 fotos");
    expect(resumenMensaje("Evidencia", 1)).toBe("Evidencia · 📷 1 foto");
    expect(resumenMensaje("abcdefghij", 0, 6)).toBe("abcde…");
  });

  it("has a distinctive subject", () => {
    expect(asuntoCorreoMensajes(123, 1)).toBe("GoServices · Nuevo comentario en el ticket #123");
    expect(asuntoCorreoMensajes(123, 3)).toBe("GoServices · 3 comentarios nuevos en el ticket #123");
  });
});

describe("the email 5 minutes later", () => {
  const escrito = "2026-11-30T10:00:00Z";

  it("is due when they haven't opened the conversation since", () => {
    expect(correoPendiente(escrito, undefined)).toBe(true);
    expect(correoPendiente(escrito, { visto_at: "2026-11-30T09:00:00Z", correo_at: null })).toBe(true);
  });

  it("isn't when they saw it or an email already covered it", () => {
    expect(correoPendiente(escrito, { visto_at: "2026-11-30T10:02:00Z", correo_at: null })).toBe(false);
    expect(correoPendiente(escrito, { visto_at: null, correo_at: "2026-11-30T10:04:30Z" })).toBe(false);
  });

  it("lists the others' messages since they last looked or were emailed", () => {
    const mensajes = [
      { id: "a", author_app_user_id: "eje", created_at: "2026-11-30T09:00:00Z" },
      { id: "b", author_app_user_id: "eje", created_at: "2026-11-30T10:00:00Z" },
      { id: "c", author_app_user_id: "sol", created_at: "2026-11-30T10:01:00Z" },
      { id: "d", author_app_user_id: "eje", created_at: "2026-11-30T10:02:00Z" },
    ];
    expect(mensajesSinVer(mensajes, "sol", { visto_at: "2026-11-30T09:30:00Z", correo_at: null }).map((m) => m.id)).toEqual(["b", "d"]);
    expect(mensajesSinVer(mensajes, "sol", undefined).map((m) => m.id)).toEqual(["a", "b", "d"]);
  });
});
