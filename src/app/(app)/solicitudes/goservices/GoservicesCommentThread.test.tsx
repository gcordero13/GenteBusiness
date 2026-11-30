import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GoservicesCommentThread } from "./GoservicesCommentThread";
import { addGoservicesComment, listGoservicesComments } from "./actions";

vi.mock("./actions", () => ({
  listGoservicesComments: vi.fn(async () => []),
  addGoservicesComment: vi.fn(async () => ({})),
}));
vi.mock("@/components/Guardado", () => ({ mostrarGuardado: vi.fn() }));
vi.mock("@/lib/comprimirImagen", () => ({
  comprimirImagen: vi.fn(async (f: File) => new File(["x"], f.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" })),
}));

const foto = (nombre: string) => new File(["contenido"], nombre, { type: "image/png" });

describe("GoservicesCommentThread", () => {
  beforeEach(() => {
    vi.mocked(addGoservicesComment).mockClear();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn((f: File) => `blob:${f.name}`), revokeObjectURL: vi.fn() }));
  });

  it("sends photos, compressed, even without text", async () => {
    render(<GoservicesCommentThread requestId="t1" />);
    await screen.findByText("Sin comentarios todavía.");

    fireEvent.change(screen.getByLabelText("Adjuntar fotos"), { target: { files: [foto("puerta.png"), foto("llave.png")] } });
    expect(screen.getByAltText("puerta.png")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Quitar llave.png" }));
    fireEvent.click(screen.getByRole("button", { name: /Enviar/ }));

    await waitFor(() => expect(addGoservicesComment).toHaveBeenCalled());
    const [requestId, body, fotos] = vi.mocked(addGoservicesComment).mock.calls[0];
    expect([requestId, body]).toEqual(["t1", ""]);
    expect((fotos as File[]).map((f) => [f.name, f.type])).toEqual([["puerta.jpg", "image/jpeg"]]);
    await waitFor(() => expect(screen.queryByAltText("puerta.png")).not.toBeInTheDocument());
  });

  it("allows at most 5 photos per message", async () => {
    render(<GoservicesCommentThread requestId="t1" />);
    await screen.findByText("Sin comentarios todavía.");
    fireEvent.change(screen.getByLabelText("Adjuntar fotos"), {
      target: { files: ["a", "b", "c", "d", "e", "f"].map((n) => foto(`${n}.png`)) },
    });
    expect(screen.getAllByRole("button", { name: /^Quitar/ })).toHaveLength(5);
    expect(screen.getByText("Puedes adjuntar hasta 5 fotos por mensaje.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Foto/ })).toBeDisabled();
  });

  it("shows a message's photos and opens one larger", async () => {
    vi.mocked(listGoservicesComments).mockResolvedValueOnce([
      {
        id: "c1",
        authorEmail: "rafa@empresa.com",
        authorName: "Rafael Díaz",
        mine: false,
        body: "Listo, así quedó",
        fotos: [{ driveId: "d1", itemId: "i1" }],
        createdAtLabel: "30 nov 2026, 10:00",
      },
    ]);
    render(<GoservicesCommentThread requestId="t1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Ver foto 1 de Rafael Díaz" }));
    expect(await screen.findByAltText("Foto de la conversación")).toHaveAttribute("src", "/api/goservices/attachment/d1/i1");
  });
});
