import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const getDocument = vi.fn(() => ({ promise: new Promise(() => {}) }));
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: (...a: unknown[]) => getDocument(...(a as [])),
}));
vi.mock("pdf-lib", () => ({ PDFDocument: {} }));
vi.mock("./StampPickerDialog", () => ({ StampPickerDialog: () => null }));
vi.mock("./SignatureDialog", () => ({ SignatureDialog: () => null }));

import { PdfStamperTool } from "./PdfStamperTool";

function soltar(destino: Element, archivos: File[]) {
  const dataTransfer = { types: ["Files"], files: archivos, dropEffect: "none" };
  fireEvent.dragOver(destino, { dataTransfer });
  fireEvent.drop(destino, { dataTransfer });
}

describe("PdfStamperTool drag and drop", () => {
  it("opens a PDF dropped on the tool", async () => {
    render(<PdfStamperTool seals={[]} signatures={[]} />);
    const zona = screen.getByRole("button", { name: /Arrastra el PDF aquí/ });
    soltar(zona, [new File(["%PDF-1.4"], "contrato.pdf", { type: "application/pdf" })]);
    await waitFor(() => expect(screen.getByText("Cargando PDF...")).toBeInTheDocument());
    await waitFor(() => expect(getDocument).toHaveBeenCalledTimes(1));
  });

  it("ignores a PDF dropped outside the document box", () => {
    getDocument.mockClear();
    render(<PdfStamperTool seals={[]} signatures={[]} />);
    soltar(screen.getByRole("button", { name: "Abrir PDF" }), [
      new File(["%PDF-1.4"], "contrato.pdf", { type: "application/pdf" }),
    ]);
    expect(getDocument).not.toHaveBeenCalled();
    expect(screen.queryByText("Cargando PDF...")).not.toBeInTheDocument();
  });

  it("says only PDFs can be opened when another file is dropped", () => {
    getDocument.mockClear();
    render(<PdfStamperTool seals={[]} signatures={[]} />);
    soltar(screen.getByRole("button", { name: /Arrastra el PDF aquí/ }), [
      new File(["x"], "foto.png", { type: "image/png" }),
    ]);
    expect(screen.getByText("Solo se pueden abrir archivos PDF.")).toBeInTheDocument();
    expect(getDocument).not.toHaveBeenCalled();
  });
});
