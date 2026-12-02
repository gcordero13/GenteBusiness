"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { CATEGORIA_MAX, CONDICIONES, DESCRIPCION_MAX, MAX_FOTOS, TITULO_MAX, UBICACION_MAX, type Condicion } from "@/lib/venta/reglas";
import type { PublicacionAdmin } from "@/lib/venta/tipos";
import { editarPublicacion, ordenarFotos, quitarFotoPublicacion, subirFotoPublicacion, type CambiosPublicacion } from "./articulosActions";
import { FotosEditor, mover, prepararFotos, type FotoEditable } from "./FotosEditor";
import { BOTON_PRIMARIO, CAMPO, hoyRD } from "./piezas";

// Venta de activos, Fase C (user, 2026-12-01): edit an open publication.
// Photos are saved as they change (add, remove, reorder), each its own small
// request; the other fields are saved with the button. The price is frozen
// once someone asked for it (the server says so too).

const ETIQUETA = "block text-xs font-medium text-muted-foreground";

export function EditarPublicacionDialog({ p, categorias = [], onCerrar }: { p: PublicacionAdmin; categorias?: string[]; onCerrar: () => void }) {
  const router = useRouter();
  const articulo = p.origen === "articulo";
  const conInteresados = p.solicitudes.some((s) => s.estado === "activa");
  const [titulo, setTitulo] = useState(p.nombre);
  const [categoria, setCategoria] = useState(p.categoria ?? "");
  const [nota, setNota] = useState(p.nota ?? "");
  const [condicion, setCondicion] = useState<Condicion>(p.condicion);
  const [ubicacion, setUbicacion] = useState(p.ubicacion ?? "");
  const [precio, setPrecio] = useState(String(p.precio));
  const [cierre, setCierre] = useState(p.cierraEl);
  const [fotos, setFotos] = useState<FotoEditable[]>(() => p.fotosGestion.map((f, i) => ({ key: f.id, id: f.id, url: f.url, nombre: `Foto ${i + 1}` })));
  const [avisos, setAvisos] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function trabajar(tarea: () => Promise<void>) {
    setError(null);
    setOcupado(true);
    try {
      await tarea();
    } finally {
      setOcupado(false);
    }
  }

  function agregar(archivos: File[]) {
    void trabajar(async () => {
      const { listas, errores } = await prepararFotos(archivos, MAX_FOTOS - fotos.length);
      const fallos = [...errores];
      for (const archivo of listas) {
        try {
          const r = await subirFotoPublicacion(p.id, archivo);
          if (r.error || !r.foto) fallos.push(`${archivo.name}: ${r.error ?? "no se pudo subir"}`);
          else {
            const foto = r.foto;
            setFotos((prev) => [...prev, { key: foto.id, id: foto.id, url: foto.url, nombre: archivo.name }]);
          }
        } catch {
          fallos.push(`${archivo.name}: no se pudo subir`);
        }
      }
      setAvisos(fallos);
      router.refresh();
    });
  }

  function quitar(f: FotoEditable) {
    if (!f.id) return;
    const id = f.id;
    void trabajar(async () => {
      const r = await quitarFotoPublicacion(id);
      if (r.error) return setError(r.error);
      setFotos((prev) => prev.filter((x) => x.id !== id));
      router.refresh();
    });
  }

  function reordenar(desde: number, hasta: number) {
    const nuevas = mover(fotos, desde, hasta);
    if (nuevas === fotos) return;
    const antes = fotos;
    setFotos(nuevas);
    void trabajar(async () => {
      const r = await ordenarFotos(p.id, nuevas.flatMap((f) => (f.id ? [f.id] : [])));
      if (r.error) {
        setFotos(antes);
        return setError(r.error);
      }
      router.refresh();
    });
  }

  function guardar() {
    const n = Number(precio);
    if (!Number.isFinite(n) || n <= 0) return setError("Indica un precio");
    if (articulo && !titulo.trim()) return setError("Escribe el nombre del artículo");
    if (articulo && !categoria.trim()) return setError("Indica la categoría");
    // Only what changed, so an untouched price isn't refused when there are interested people.
    const cambios: CambiosPublicacion = {};
    if (articulo && titulo.trim() !== p.nombre) cambios.titulo = titulo.trim();
    if (articulo && categoria.trim() !== (p.categoria ?? "")) cambios.categoria = categoria.trim();
    if (articulo && ubicacion.trim() !== (p.ubicacion ?? "")) cambios.ubicacion = ubicacion.trim() || null;
    if (nota.trim() !== (p.nota ?? "")) cambios.nota = nota.trim() || null;
    if (condicion !== p.condicion) cambios.condicion = condicion;
    if (n !== p.precio) cambios.precio = n;
    if (cierre !== p.cierraEl) cambios.cierraEl = cierre;
    if (!Object.keys(cambios).length) return onCerrar();
    void trabajar(async () => {
      const r = await editarPublicacion(p.id, cambios);
      if (r.error) return setError(r.error);
      router.refresh();
      mostrarGuardado("Publicación actualizada");
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !ocupado && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 gap-4 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">Editar publicación</DialogTitle>
          <DialogDescription>
            {p.numero} · {p.modelo ?? p.nombre}
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-2" aria-label="Fotos de la publicación">
          <h3 className="text-sm font-semibold">Fotos</h3>
          <FotosEditor id={`fotos-${p.id}`} fotos={fotos} ocupado={ocupado} onAgregar={agregar} onQuitar={quitar} onMover={reordenar} />
          {!fotos.length && !articulo && <p className="text-xs text-muted-foreground">Sin fotos propias, el catálogo muestra la foto del modelo.</p>}
          {avisos.length > 0 && (
            <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-400">
              {avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </section>

        <div className="grid gap-3 sm:grid-cols-2">
          {articulo && (
            <>
              <label className="space-y-1 sm:col-span-2">
                <span className={ETIQUETA}>Nombre del artículo</span>
                <input className={CAMPO} value={titulo} maxLength={TITULO_MAX} onChange={(e) => setTitulo(e.target.value)} />
              </label>
              <label className="space-y-1">
                <span className={ETIQUETA}>Categoría</span>
                <input className={CAMPO} list={`categorias-${p.id}`} value={categoria} maxLength={CATEGORIA_MAX} onChange={(e) => setCategoria(e.target.value)} />
                <datalist id={`categorias-${p.id}`}>
                  {categorias.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
            </>
          )}
          <label className="space-y-1">
            <span className={ETIQUETA}>Condición</span>
            <select className={CAMPO} value={condicion} onChange={(e) => setCondicion(e.target.value as Condicion)}>
              {(Object.keys(CONDICIONES) as Condicion[]).map((c) => (
                <option key={c} value={c}>
                  {CONDICIONES[c].label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className={ETIQUETA}>{articulo ? "Descripción" : "Nota para el colaborador"}</span>
            <textarea
              rows={3}
              className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm"
              value={nota}
              maxLength={DESCRIPCION_MAX}
              onChange={(e) => setNota(e.target.value)}
            />
          </label>
          {articulo && (
            <label className="space-y-1 sm:col-span-2">
              <span className={ETIQUETA}>Ubicación o lugar de retiro</span>
              <input className={CAMPO} value={ubicacion} maxLength={UBICACION_MAX} onChange={(e) => setUbicacion(e.target.value)} />
            </label>
          )}
          <label className="space-y-1">
            <span className={ETIQUETA}>Precio de venta</span>
            <input
              type="number"
              min={1}
              step={100}
              inputMode="numeric"
              className={CAMPO}
              value={precio}
              disabled={conInteresados}
              aria-describedby={conInteresados ? `precio-fijo-${p.id}` : undefined}
              onChange={(e) => setPrecio(e.target.value)}
            />
            {conInteresados && (
              <span id={`precio-fijo-${p.id}`} className="block text-xs text-muted-foreground">
                Ya hay interesados; retira y vuelve a publicar para cambiar el precio.
              </span>
            )}
          </label>
          <label className="space-y-1">
            <span className={ETIQUETA}>Cierre de solicitudes</span>
            <input type="date" className={CAMPO} value={cierre} min={hoyRD()} onChange={(e) => setCierre(e.target.value)} />
          </label>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={ocupado} onClick={onCerrar}>
            Cerrar
          </Button>
          <Button type="button" className={BOTON_PRIMARIO} disabled={ocupado} onClick={guardar}>
            {ocupado ? "Guardando…" : "Guardar cambios"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
