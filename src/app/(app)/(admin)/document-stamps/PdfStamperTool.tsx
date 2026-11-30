"use client";

import { useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { PDFDocument } from "pdf-lib";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StampPickerDialog } from "./StampPickerDialog";
import { PanelTexto } from "./PanelTexto";
import {
  ALTO_LINEA,
  ESTILO_INICIAL,
  RELLENO,
  fuenteCss,
  medirTexto,
  tamanoAlRedimensionar,
  textoAImagen,
  type EstiloTexto,
} from "./textoPdf";
import { SignatureDialog } from "./SignatureDialog";
import {
  clampPosition,
  computeInitialSignatureSize,
  computeInitialStampSize,
  computePdfDrawRect,
  pdfArrastrado,
  resizeKeepingAspect,
} from "@/lib/pdfStamping";
import type { SealWithUrl, SignatureWithUrl } from "./page";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://unpkg.com/pdfjs-dist@6.1.200/build/pdf.worker.min.mjs";

const DEFAULT_SCALE = 1.2;
const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
const ZOOM_STEP = 0.2;

interface PageItem {
  id: string;
  /** Seal or signature image. */
  dataUrl?: string;
  /** Live text: its words and style (drawn as an image only on download). */
  texto?: EstiloTexto;
  x: number;
  y: number;
  w: number;
  h: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function PdfStamperTool({
  seals,
  signatures,
}: {
  seals: SealWithUrl[];
  signatures: SignatureWithUrl[];
}) {
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [overlaySize, setOverlaySize] = useState({ width: 0, height: 0 });
  const [scale, setScale] = useState(DEFAULT_SCALE);
  const [items, setItems] = useState<Record<number, PageItem[]>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState("Arrastra un PDF o ábrelo con el botón");
  const [nextId, setNextId] = useState(1);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const resizeRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origW: number;
    origH: number;
    origTamano?: number;
  } | null>(null);
  // The text being typed right on the page (double click).
  const [editingId, setEditingId] = useState<string | null>(null);
  // A file is being dragged over the tool.
  const [arrastrando, setArrastrando] = useState(false);

  async function renderPage(
    doc: pdfjsLib.PDFDocumentProxy,
    pageNum: number,
    scaleOverride?: number,
  ): Promise<boolean> {
    try {
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale: scaleOverride ?? scale });
      const canvas = canvasRef.current;
      if (!canvas) return false;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      setOverlaySize({ width: viewport.width, height: viewport.height });
      await page.render({ canvasContext: canvas.getContext("2d")!, canvas, viewport }).promise;
      return true;
    } catch (err) {
      console.error(err);
      setStatus("No se pudo mostrar la página.");
      return false;
    }
  }

  async function loadFile(file: File) {
    setStatus("Cargando PDF...");
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      // pdfjs transfers (detaches) the buffer of the array it's handed off to its
      // worker, so it must get its own copy — otherwise `bytes` goes empty and
      // pdf-lib fails later with "No PDF header found" when downloading.
      const doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      setPdfBytes(bytes);
      setPdfDoc(doc);
      setTotalPages(doc.numPages);
      setCurrentPage(1);
      setItems({});
      setSelectedId(null);
      setScale(DEFAULT_SCALE);
      const renderedOk = await renderPage(doc, 1, DEFAULT_SCALE);
      if (renderedOk) {
        setStatus(`PDF cargado: ${file.name}`);
      }
    } catch (err) {
      console.error(err);
      setPdfBytes(null);
      setPdfDoc(null);
      setTotalPages(0);
      setStatus("No se pudo cargar el PDF. Verifica que el archivo no esté dañado.");
    }
  }

  // Drag and drop a PDF onto the document box only (user, 2026-11-29).
  // Elsewhere on the tool the drop is refused, so the browser doesn't open
  // the file in its own tab either.
  function llevaArchivos(e: React.DragEvent) {
    return Array.from(e.dataTransfer.types).includes("Files");
  }

  function rechazarFuera(e: React.DragEvent) {
    if (!llevaArchivos(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "none";
  }

  function onDragOver(e: React.DragEvent) {
    if (!llevaArchivos(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    if (!arrastrando) setArrastrando(true);
  }

  function onDragLeave(e: React.DragEvent) {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastrando(false);
  }

  function onDrop(e: React.DragEvent) {
    if (!llevaArchivos(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setArrastrando(false);
    const archivos = e.dataTransfer.files;
    const i = pdfArrastrado(archivos);
    if (i < 0) {
      setStatus("Solo se pueden abrir archivos PDF.");
      return;
    }
    loadFile(archivos[i]);
  }

  async function goToPage(pageNum: number) {
    if (!pdfDoc || pageNum < 1 || pageNum > totalPages) return;
    setCurrentPage(pageNum);
    await renderPage(pdfDoc, pageNum);
  }

  async function changeZoom(delta: number) {
    if (!pdfDoc) return;
    const nextScale = Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale + delta)) * 100) / 100;
    if (nextScale === scale) return;

    const ratio = nextScale / scale;
    setItems((prev) => {
      const next: Record<number, PageItem[]> = {};
      for (const [pageNumStr, pageItems] of Object.entries(prev)) {
        next[Number(pageNumStr)] = pageItems.map((i) =>
          i.texto
            ? { ...i, x: i.x * ratio, y: i.y * ratio, ...medirTexto(i.texto, nextScale) }
            : { ...i, x: i.x * ratio, y: i.y * ratio, w: i.w * ratio, h: i.h * ratio },
        );
      }
      return next;
    });
    setScale(nextScale);
    await renderPage(pdfDoc, currentPage, nextScale);
  }

  function addItem(item: PageItem) {
    setItems((prev) => ({
      ...prev,
      [currentPage]: [...(prev[currentPage] ?? []), item],
    }));
    setSelectedId(item.id);
  }

  async function handlePickStamp(seal: SealWithUrl) {
    const img = await loadImage(seal.url);
    const { w, h } = computeInitialStampSize(img.naturalWidth, img.naturalHeight, overlaySize.width);
    addItem({
      id: `item_${nextId}`,
      dataUrl: seal.url,
      x: (overlaySize.width - w) / 2,
      y: (overlaySize.height - h) / 2,
      w,
      h,
    });
    setNextId((n) => n + 1);
    setStatus("Sello añadido. Arrástralo a la posición deseada.");
  }

  async function handlePickSignature(dataUrl: string) {
    const img = await loadImage(dataUrl);
    const { w, h } = computeInitialSignatureSize(
      img.naturalWidth,
      img.naturalHeight,
      overlaySize.width,
      overlaySize.height,
    );
    addItem({
      id: `item_${nextId}`,
      dataUrl,
      x: (overlaySize.width - w) / 2,
      y: (overlaySize.height - h) / 2,
      w,
      h,
    });
    setNextId((n) => n + 1);
    setStatus("Firma añadida. Arrástrala a la posición deseada.");
  }

  // "Texto": a new live text in the page, ready to type on it.
  function agregarTexto() {
    const texto = { ...ESTILO_INICIAL };
    const { w, h } = medirTexto(texto, scale);
    const id = `item_${nextId}`;
    addItem({ id, texto, x: (overlaySize.width - w) / 2, y: (overlaySize.height - h) / 3, w, h });
    setNextId((n) => n + 1);
    setEditingId(id);
    setStatus("Escribe el texto. Cambia su forma en el panel de la derecha.");
  }

  function actualizarTexto(id: string, cambio: Partial<EstiloTexto>) {
    setItems((prev) => ({
      ...prev,
      [currentPage]: (prev[currentPage] ?? []).map((i) => {
        if (i.id !== id || !i.texto) return i;
        const texto = { ...i.texto, ...cambio };
        const { w, h } = medirTexto(texto, scale);
        const { x, y } = clampPosition(i.x, i.y, w, h, overlaySize.width, overlaySize.height);
        return { ...i, texto, w, h, x, y };
      }),
    }));
  }

  function deleteSelected() {
    if (!selectedId) return;
    setEditingId(null);
    setItems((prev) => ({
      ...prev,
      [currentPage]: (prev[currentPage] ?? []).filter((i) => i.id !== selectedId),
    }));
    setSelectedId(null);
  }

  function onItemMouseDown(e: React.MouseEvent, item: PageItem) {
    if (editingId === item.id) return; // typing: let the caret move
    e.preventDefault();
    setSelectedId(item.id);
    if (editingId) setEditingId(null);
    dragRef.current = { id: item.id, startX: e.clientX, startY: e.clientY, origX: item.x, origY: item.y };
  }

  function onResizeMouseDown(e: React.MouseEvent, item: PageItem) {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = {
      id: item.id,
      startX: e.clientX,
      startY: e.clientY,
      origW: item.w,
      origH: item.h,
      origTamano: item.texto?.tamano,
    };
  }

  function onOverlayMouseMove(e: React.MouseEvent) {
    if (dragRef.current) {
      const { id, startX, startY, origX, origY } = dragRef.current;
      const pageItems = items[currentPage] ?? [];
      const item = pageItems.find((i) => i.id === id);
      if (!item) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const { x, y } = clampPosition(
        origX + dx,
        origY + dy,
        item.w,
        item.h,
        overlaySize.width,
        overlaySize.height,
      );
      setItems((prev) => ({
        ...prev,
        [currentPage]: (prev[currentPage] ?? []).map((i) => (i.id === id ? { ...i, x, y } : i)),
      }));
    }
    if (resizeRef.current) {
      const { id, startX, startY, origW, origH, origTamano } = resizeRef.current;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      // Keeps the proportion: a seal can't be stretched more on one side.
      const { w, h } = resizeKeepingAspect(origW, origH, dx, dy);
      if (origTamano !== undefined) {
        // A text grows or shrinks its font instead.
        actualizarTexto(id, { tamano: tamanoAlRedimensionar(origTamano, origW, w) });
        return;
      }
      setItems((prev) => ({
        ...prev,
        [currentPage]: (prev[currentPage] ?? []).map((i) => (i.id === id ? { ...i, w, h } : i)),
      }));
    }
  }

  function onOverlayMouseUp() {
    dragRef.current = null;
    resizeRef.current = null;
  }

  async function downloadPdf() {
    if (!pdfBytes) return;
    const hasItems = Object.values(items).some((pageItems) =>
      pageItems.some((i) => !i.texto || i.texto.contenido.trim() !== ""),
    );
    if (!hasItems) {
      setStatus("No hay elementos para guardar");
      return;
    }

    setStatus("Generando PDF...");
    try {
      const doc = await PDFDocument.load(pdfBytes);

      for (const [pageNumStr, pageItems] of Object.entries(items)) {
        if (pageItems.length === 0) continue;
        const pageNum = parseInt(pageNumStr, 10);
        const page = doc.getPage(pageNum - 1);
        const pageSize = page.getSize();

        for (const item of pageItems) {
          if (item.texto && item.texto.contenido.trim() === "") continue;
          const src = item.texto ? textoAImagen(item.texto, scale).dataUrl : item.dataUrl!;
          const response = await fetch(src);
          const bytes = new Uint8Array(await response.arrayBuffer());
          const embedded = await doc.embedPng(bytes);
          const rect = computePdfDrawRect(
            item,
            overlaySize.width,
            overlaySize.height,
            pageSize.width,
            pageSize.height,
          );
          page.drawImage(embedded, rect);
        }
      }

      const savedBytes = await doc.save();
      const blob = new Blob([new Uint8Array(savedBytes)], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "documento_sellado.pdf";
      a.click();
      URL.revokeObjectURL(url);
      setStatus("PDF descargado.");
    } catch (err) {
      console.error(err);
      setStatus(`Error al generar el PDF: ${err instanceof Error ? err.message : "intenta de nuevo"}`);
    }
  }

  const currentItems = items[currentPage] ?? [];

  return (
    <div
      className="space-y-3 rounded-lg border p-4"
      onDragOver={rechazarFuera}
      onDrop={rechazarFuera}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) loadFile(file);
          }}
        />
        <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
          Abrir PDF
        </Button>
        <StampPickerDialog seals={seals} onPick={handlePickStamp} />
        <Button variant="outline" onClick={agregarTexto} disabled={!pdfDoc}>
          Texto
        </Button>
        <SignatureDialog signatures={signatures} onPick={handlePickSignature} />
        <Button variant="outline" onClick={deleteSelected} disabled={!selectedId}>
          Eliminar elemento
        </Button>
        <Button onClick={downloadPdf} disabled={!pdfDoc}>
          Descargar
        </Button>
      </div>

      {pdfDoc && (
        <div className="flex items-center gap-2 text-sm">
          <Button variant="outline" size="sm" onClick={() => goToPage(currentPage - 1)} disabled={currentPage <= 1}>
            Anterior
          </Button>
          <span>
            Página {currentPage} de {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => goToPage(currentPage + 1)}
            disabled={currentPage >= totalPages}
          >
            Siguiente
          </Button>
          <span className="mx-1 h-4 w-px bg-border" />
          <Button
            variant="outline"
            size="sm"
            onClick={() => changeZoom(-ZOOM_STEP)}
            disabled={scale <= MIN_SCALE}
            title="Alejar"
          >
            −
          </Button>
          <span className="w-12 text-center">{Math.round(scale * 100)}%</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => changeZoom(ZOOM_STEP)}
            disabled={scale >= MAX_SCALE}
            title="Acercar"
          >
            +
          </Button>
        </div>
      )}

      <p className="text-sm text-muted-foreground">{status}</p>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 overflow-auto">
          <div
            className={pdfDoc ? "relative inline-block" : "relative block"}
            onMouseMove={onOverlayMouseMove}
            onMouseUp={onOverlayMouseUp}
            onMouseLeave={onOverlayMouseUp}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
          >
            {arrastrando && (
              <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[#04B1AF] bg-[#04B1AF]/10 text-[#036E6C]">
                <FileUp className="size-8" />
                <p className="text-sm font-semibold">Suelta el PDF aquí</p>
              </div>
            )}
            {!pdfDoc && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-64 w-full min-w-72 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center text-muted-foreground transition-colors hover:border-[#04B1AF] hover:bg-muted/40"
              >
                <FileUp className="size-8 text-[#036E6C]" />
                <span className="text-sm font-semibold text-foreground">Arrastra el PDF aquí</span>
                <span className="text-xs">o toca para elegirlo de tu equipo</span>
              </button>
            )}
            <canvas
              ref={canvasRef}
              className={pdfDoc ? "border" : "hidden"}
              onMouseDown={() => {
                setSelectedId(null);
                setEditingId(null);
              }}
            />
            {currentItems.map((item) => {
              const t = item.texto;
              const px = t ? t.tamano * scale : 0;
              const estiloTexto: React.CSSProperties | undefined = t
                ? {
                    font: fuenteCss(t, px),
                    lineHeight: ALTO_LINEA,
                    padding: px * RELLENO,
                    color: t.color,
                    textAlign: t.alineacion,
                    textDecoration: t.subrayado ? "underline" : "none",
                    whiteSpace: "pre",
                  }
                : undefined;
              return (
                <div
                  key={item.id}
                  className={`absolute border ${item.id === selectedId ? "border-2 border-[#04B1AF]" : t ? "border-dashed border-[#04B1AF]/40" : "border-transparent"} ${t && editingId !== item.id ? "cursor-move" : ""}`}
                  style={{ left: item.x, top: item.y, width: item.w, height: item.h }}
                  onMouseDown={(e) => onItemMouseDown(e, item)}
                  onDoubleClick={() => {
                    if (t) {
                      setSelectedId(item.id);
                      setEditingId(item.id);
                    }
                  }}
                >
                  {t ? (
                    editingId === item.id ? (
                      <textarea
                        autoFocus
                        value={t.contenido}
                        placeholder="Escribe aquí"
                        wrap="off"
                        aria-label="Texto en el documento"
                        onChange={(e) => actualizarTexto(item.id, { contenido: e.target.value })}
                        onMouseDown={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="absolute inset-0 m-0 box-border h-full w-full resize-none overflow-hidden border-0 bg-transparent outline-none placeholder:text-muted-foreground"
                        style={estiloTexto}
                      />
                    ) : (
                      <div className="h-full w-full select-none overflow-visible" style={estiloTexto}>
                        {t.contenido || <span className="text-muted-foreground italic">Escribe aquí</span>}
                      </div>
                    )
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- data URL / signed URL overlay item, not a static asset
                    <img src={item.dataUrl} alt="" className="h-full w-full object-contain" draggable={false} />
                  )}
                  <div
                    className="absolute -right-1 -bottom-1 h-3 w-3 cursor-se-resize bg-[#04B1AF]"
                    onMouseDown={(e) => onResizeMouseDown(e, item)}
                  />
                </div>
              );
            })}
          </div>
        </div>
        {pdfDoc && (
          <aside className="w-full lg:sticky lg:top-4 lg:w-72 lg:shrink-0">
            <PanelTexto
              estilo={currentItems.find((i) => i.id === selectedId)?.texto ?? null}
              onChange={(cambio) => selectedId && actualizarTexto(selectedId, cambio)}
              onEliminar={deleteSelected}
            />
          </aside>
        )}
      </div>
    </div>
  );
}
