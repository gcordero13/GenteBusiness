"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { AlertTriangle, Info, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { impresorasParaConsumible, usoDelSuministro, type ImpresoraParaStock } from "@/lib/inventario/impresorasStock";
import type { TonerStock } from "@/lib/inventario/impresoras";
import type { ItemStock } from "@/lib/inventario/stock";
import { textoImpresoras, type ChoqueConsumible, type UsoConsumible } from "@/lib/inventario/tonerModelo";
import { impresorasParaStock, vincularStock } from "../impresoras/actions";
import { Muestra } from "../impresoras/piezas";

// Consumibles › item panel (user, 2026-12-03): link the item to a monitored
// printer's cartridge from the warehouse side ("Asignar a impresora") and
// unlink it from "Lo usan". The link is the same one the printer's panel
// sets (inv_impresora_suministros.stock_item_id, via vincularStock).

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";
const BOTON = "bg-[#036E6C] text-white hover:bg-[#036E6C]/90";

const porcentajeTexto = (p: number | null | undefined) => (p === null || p === undefined ? "—" : `${p} %`);

/** The "Asignar a impresora" form: a monitored printer (compatible ones first) and one of its cartridges. */
export function AsignarImpresora({
  item,
  items = [],
  nombreItem,
  onCancelar,
  onAsignado,
}: {
  item: ItemStock;
  /** Every consumable, to tell which one each cartridge uses by its model. */
  items?: TonerStock[];
  /** Name of another consumable (a cartridge already linked to it). */
  nombreItem: (id: string) => string | undefined;
  onCancelar: () => void;
  onAsignado: () => Promise<unknown>;
}) {
  const [impresoras, setImpresoras] = useState<ImpresoraParaStock[] | null | undefined>(undefined);
  const [activoId, setActivoId] = useState("");
  const [indice, setIndice] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  useEffect(() => {
    let vivo = true;
    impresorasParaStock()
      .then((lista) => {
        if (!vivo) return;
        setImpresoras(lista);
        // One obvious printer: the first compatible one is preselected.
        const primera = lista ? impresorasParaConsumible(lista, item).compatibles[0] : undefined;
        if (primera) {
          setActivoId(primera.activoId);
          const libres = primera.suministros.filter((s) => usoDelSuministro(primera, s, item.id, items).vinculo !== "este");
          if (libres.length === 1) setIndice(libres[0].indice);
        }
      })
      .catch(() => vivo && setImpresoras(null));
    return () => {
      vivo = false;
    };
  }, [item, items]);

  const grupos = useMemo(() => (impresoras ? impresorasParaConsumible(impresoras, item) : { compatibles: [], otras: [] }), [impresoras, item]);
  const impresora = impresoras?.find((i) => i.activoId === activoId);
  const elegido = impresora?.suministros.find((s) => s.indice === indice);
  const usoElegido = impresora && elegido ? usoDelSuministro(impresora, elegido, item.id, items) : null;
  const reemplaza = usoElegido?.otroId ? `${nombreItem(usoElegido.otroId) ?? "otro consumible"}${usoElegido.porModelo ? " (el de su modelo)" : ""}` : null;

  function elegirImpresora(id: string) {
    setActivoId(id);
    setError(null);
    const i = impresoras?.find((x) => x.activoId === id);
    const libres = i ? i.suministros.filter((s) => usoDelSuministro(i, s, item.id, items).vinculo !== "este") : [];
    setIndice(libres.length === 1 ? libres[0].indice : null);
  }

  function asignar() {
    setError(null);
    if (!impresora) return setError("Elige la impresora.");
    if (indice === null) return setError("Elige el cartucho de la impresora.");
    iniciar(async () => {
      const r = await vincularStock(impresora.activoId, indice, item.id);
      if (r.error) return setError(r.error);
      mostrarGuardado("Consumible asignado a la impresora");
      await onAsignado();
    });
  }

  const opcion = (i: ImpresoraParaStock) => (
    <option key={i.activoId} value={i.activoId}>
      {[i.nombre, i.ubicacion ?? i.ip].join(" · ")}
    </option>
  );

  return (
    <div className="space-y-3 rounded-xl border bg-muted/30 p-3" role="group" aria-label="Asignar a impresora">
      {impresoras === undefined ? (
        <p className="text-sm text-muted-foreground">Cargando impresoras…</p>
      ) : impresoras === null ? (
        <p className="text-sm text-red-600">No se pudieron cargar las impresoras.</p>
      ) : impresoras.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay impresoras monitoreadas. Agrégalas en la pestaña Impresoras.</p>
      ) : (
        <>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Impresora</span>
            <select className={CAMPO} value={activoId} onChange={(e) => elegirImpresora(e.target.value)} disabled={pendiente}>
              <option value="">Elige la impresora…</option>
              {grupos.compatibles.length > 0 && <optgroup label={`Compatibles con ${item.compatibleCon || item.modelo || item.nombre}`}>{grupos.compatibles.map(opcion)}</optgroup>}
              {grupos.otras.length > 0 && (grupos.compatibles.length > 0 ? <optgroup label="Otras impresoras">{grupos.otras.map(opcion)}</optgroup> : grupos.otras.map(opcion))}
            </select>
          </label>

          {impresora && (
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-xs font-medium text-muted-foreground">Cartucho</legend>
              {impresora.suministros.length === 0 ? (
                <p className="text-sm text-muted-foreground">Esta impresora todavía no ha informado sus cartuchos. Espera la primera lectura del agente.</p>
              ) : (
                impresora.suministros.map((s) => {
                  const uso = usoDelSuministro(impresora, s, item.id, items);
                  const v = uso.vinculo;
                  const otro = uso.otroId ? `${nombreItem(uso.otroId) ?? "otro consumible"}${uso.porModelo ? " (por modelo)" : ""}` : null;
                  return (
                    <label
                      key={s.indice}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2 text-sm",
                        v === "este" ? "cursor-default opacity-60" : "cursor-pointer hover:border-[#04B1AF]/60",
                        indice === s.indice && "border-[#04B1AF] bg-[#E6F7F7] dark:bg-[#04B1AF]/15",
                      )}
                    >
                      <input
                        type="radio"
                        name={`cartucho-${item.id}`}
                        className="size-4 shrink-0 accent-[#036E6C]"
                        checked={indice === s.indice}
                        onChange={() => setIndice(s.indice)}
                        disabled={v === "este" || pendiente}
                        aria-label={`${s.nombre} (${porcentajeTexto(s.porcentaje)})`}
                      />
                      <Muestra suministro={s} className="size-3" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{s.nombre}</span>
                        {v === "este" ? (
                          <span className="block text-xs text-muted-foreground">{uso.porModelo ? "Ya lo usa por modelo" : "Ya usa este consumible"}</span>
                        ) : otro ? (
                          <span className="block truncate text-xs text-amber-700 dark:text-amber-400">Ahora: {otro}</span>
                        ) : null}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">{porcentajeTexto(s.porcentaje)}</span>
                    </label>
                  );
                })
              )}
            </fieldset>
          )}

          <p className="flex gap-1.5 text-xs text-muted-foreground">
            <Info className="mt-px size-3.5 shrink-0" aria-hidden />
            <span>
              Cuando el agente detecte que se cambió ese cartucho, se descuenta 1 unidad de <span className="font-medium text-foreground/80">{item.nombre}</span> automáticamente.
              {reemplaza && <> Reemplaza el vínculo con {reemplaza}.</>}
              {(item.modelosImpresora?.length ?? 0) > 0 && <> Solo para excepciones: las impresoras de sus modelos ya lo usan.</>}
            </span>
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onCancelar} disabled={pendiente}>
          Cancelar
        </Button>
        <Button size="sm" className={BOTON} onClick={asignar} disabled={pendiente || !impresora || indice === null}>
          {pendiente ? "Asignando…" : "Asignar"}
        </Button>
      </div>
    </div>
  );
}

const CHIP = "inline-flex shrink-0 items-center rounded-full px-1.5 py-px text-[11px] leading-4 font-semibold whitespace-nowrap";

/**
 * "Lo usan (N impresoras)": every cartridge that takes this consumable — the
 * printers of its models ("por modelo") and the exceptions linked to it
 * ("asignado a esta impresora", with "Quitar" for TI) — and the cartridges
 * where it collides with another consumable of the same model and color.
 */
export function UsosImpresoras({
  item,
  usos,
  choques = [],
  puedeEditar,
  onCambio,
}: {
  item: ItemStock;
  usos: UsoConsumible[];
  choques?: ChoqueConsumible[];
  puedeEditar: boolean;
  onCambio: () => Promise<unknown>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  if (usos.length === 0 && choques.length === 0) return null;
  const impresoras = new Set(usos.map((u) => u.activoId)).size;
  const porModelo = usos.some((u) => u.origen === "modelo");

  function quitar(u: UsoConsumible) {
    if (u.indice === null) return;
    if (!window.confirm(`¿Quitar ${item.nombre} de ${u.suministro} de ${u.impresora}? Al cambiar ese cartucho se usará el consumible de su modelo, si hay uno.`)) return;
    setError(null);
    iniciar(async () => {
      const r = await vincularStock(u.activoId, u.indice as number, null);
      if (r.error) return setError(r.error);
      mostrarGuardado("Se quitó de la impresora");
      await onCambio();
    });
  }

  return (
    <section className="space-y-2">
      {usos.length > 0 && (
        <>
          <h3 className="text-[13px] font-semibold">Lo usan ({textoImpresoras(impresoras)})</h3>
          <ul className="divide-y rounded-lg border text-sm">
            {usos.map((u) => (
              <li key={`${u.activoId}:${u.indice ?? u.suministro}`} className="flex items-center gap-2.5 px-3 py-2">
                {u.color !== null || u.indice !== null ? <Muestra suministro={{ color: u.color }} className="size-3" /> : <Printer className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="min-w-0 truncate font-medium">{u.impresora}</span>
                    {u.origen === "modelo" ? (
                      <span className={cn(CHIP, "bg-[#E6F7F7] text-[#036E6C] dark:bg-[#04B1AF]/15 dark:text-[#5FD6D4]")} title={u.modelo ? `Por su modelo ${u.modelo}` : undefined}>
                        por modelo
                      </span>
                    ) : (
                      <span className={cn(CHIP, "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300")}>asignado a esta impresora</span>
                    )}
                    {!u.activa && <span className={cn(CHIP, "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300")}>No monitoreada</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {u.suministro}
                    {u.modelo && u.origen === "modelo" && <> · {u.modelo}</>}
                  </span>
                </span>
                {u.porcentaje !== null && <span className="shrink-0 text-sm font-semibold tabular-nums">{u.porcentaje} %</span>}
                {puedeEditar && u.origen === "impresora" && u.indice !== null && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 shrink-0 px-2 text-xs text-red-600 hover:text-red-700"
                    onClick={() => quitar(u)}
                    disabled={pendiente}
                    aria-label={`Quitar de ${u.impresora} (${u.suministro})`}
                  >
                    Quitar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {choques.length > 0 && (
        <div role="note" className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/25 dark:text-amber-200">
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
            Choca con otro consumible del mismo modelo y color
          </p>
          <ul className="space-y-0.5">
            {choques.map((c) => (
              <li key={`${c.activoId}:${c.indice}`}>
                {c.impresora} ({c.suministro}): también {c.items.filter((i) => i.id !== item.id).map((i) => i.nombre).join(", ")}
              </li>
            ))}
          </ul>
          <p className="text-amber-900/80 dark:text-amber-300/80">No se descuenta de ninguno hasta que ajustes sus modelos o colores, o asignes uno a la impresora.</p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {usos.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Cuando el agente detecta un cambio de cartucho en una de ellas, se registra la salida de 1 unidad.
          {porModelo && " Las impresoras nuevas de sus modelos lo usan sin hacer nada."}
        </p>
      )}
    </section>
  );
}
