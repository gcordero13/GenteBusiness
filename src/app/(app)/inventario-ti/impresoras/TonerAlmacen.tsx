"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, ArrowRight, Check, PackageCheck, PackageOpen, PackagePlus, PackageX, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { MONEDAS, type Moneda } from "@/lib/inventario/costos";
import { formatoPaginas, type CambioToner, type Impresora, type Suministro, type TonerStock } from "@/lib/inventario/impresoras";
import { opcionesStock, textoDisponibles } from "@/lib/inventario/impresorasStock";
import { estadoStock } from "@/lib/inventario/stock";
import { esTipoCartucho, modeloImpresora, textoCartucho, tonerParaSuministro, type ModeloConocido } from "@/lib/inventario/tonerModelo";
import { CamposToner, type ValorToner } from "../stock/CamposToner";
import { fecha } from "../piezas";
import { crearTonerAlmacen, registrarEntradaFaltante, vincularStock } from "./actions";
import { BOTON_PRIMARIO, CAMPO, Campo, Muestra, TEAL_TEXTO } from "./piezas";

// Impresoras + almacén (user, 2026-12-03): the warehouse toner of each
// supply — by the printer's model, or an exception linked to this printer —
// the cartridge changes the agent detected and the exits recorded without
// stock, with the button that registers the missing entry.

const CHIP = "inline-flex shrink-0 items-center rounded-full px-1.5 py-px text-[11px] leading-4 font-semibold whitespace-nowrap";
const TONO_CHIP = {
  ok: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  bad: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
};

/** "3 disponibles" in green, amber at the minimum, red when empty. */
export function ChipDisponibles({ item }: { item: Pick<TonerStock, "total" | "minimo"> }) {
  const e = estadoStock({ tipo: "consumible", total: item.total, minimo: item.minimo });
  return <span className={cn(CHIP, TONO_CHIP[e.nivel === "ok" ? "ok" : e.nivel === "bajo" ? "warn" : "bad"])}>{textoDisponibles(item.total)}</span>;
}

/** The select of warehouse consumables: compatible with the printer first. */
function SelectStock({
  stock,
  impresora,
  valor,
  onCambio,
  etiqueta,
  vacio,
  disabled,
}: {
  stock: TonerStock[];
  impresora: Pick<Impresora, "modelo" | "modeloReportado"> | null;
  valor: string;
  onCambio: (id: string) => void;
  etiqueta: string;
  vacio: string;
  disabled?: boolean;
}) {
  const { compatibles, otros } = opcionesStock(stock, impresora ?? null, valor || null);
  const modelo = impresora ? (modeloImpresora(impresora)?.etiqueta ?? null) : null;
  const opcion = (i: TonerStock) => (
    <option key={i.id} value={i.id}>
      {i.nombre} ({i.total})
    </option>
  );
  return (
    <select className={cn(CAMPO, "h-8 text-[13px]")} value={valor} onChange={(e) => onCambio(e.target.value)} aria-label={etiqueta} disabled={disabled}>
      <option value="">{vacio}</option>
      {compatibles.length > 0 && <optgroup label={modelo ? `Compatibles con ${modelo}` : "Compatibles"}>{compatibles.map(opcion)}</optgroup>}
      {otros.length > 0 && (compatibles.length > 0 ? <optgroup label="Otros consumibles">{otros.map(opcion)}</optgroup> : otros.map(opcion))}
    </select>
  );
}

/**
 * Under a supply in the printer's panel: "Tóner en almacén: <item> (N
 * disponibles)" and where it comes from — the printer's model or an
 * exception for this printer — or the consumables that collide. Editors get
 * the select to set an exception, "Usar el del modelo" to clear it and the
 * shortcut that creates the consumable in the warehouse.
 */
export function SuministroAlmacen({
  impresora,
  suministro: s,
  stock,
  modelos = [],
  puedeEditar,
  onCambio,
}: {
  impresora: Impresora;
  suministro: Suministro;
  stock: TonerStock[];
  /** The models of the monitored printers (for "Registrar tóner en almacén"). */
  modelos?: ModeloConocido[];
  puedeEditar: boolean;
  onCambio: () => void;
}) {
  const [registrar, setRegistrar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const r = tonerParaSuministro(impresora, s, stock);
  // What the model alone gives: what "Usar el del modelo" goes back to.
  const delModelo = s.stockItemId ? tonerParaSuministro(impresora, { ...s, stockItemId: null }, stock) : r;
  const modelo = modeloImpresora(impresora);
  const cartucho = textoCartucho(s);

  function vincular(id: string) {
    setError(null);
    iniciar(async () => {
      const res = await vincularStock(impresora.activoId, s.indice, id || null);
      if (res.error) return setError(res.error);
      mostrarGuardado(id ? "Consumible asignado a esta impresora" : delModelo.item ? `Usa el del modelo: ${delModelo.item.nombre}` : "Se quitó el consumible asignado");
      onCambio();
    });
  }

  return (
    <div className={cn("mt-2 rounded-lg border border-dashed px-2.5 py-2", r.ambiguo.length > 0 ? "border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20" : "bg-muted/30")}>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
        {r.item ? (
          <PackageCheck className={cn("size-3.5 shrink-0", TEAL_TEXTO)} aria-hidden />
        ) : r.ambiguo.length > 0 ? (
          <AlertTriangle className="size-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
        ) : (
          <PackageOpen className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <span className="text-muted-foreground">Tóner en almacén:</span>
        {r.item ? (
          <>
            <span className="min-w-0 truncate font-medium">{r.item.nombre}</span>
            <ChipDisponibles item={r.item} />
          </>
        ) : r.ambiguo.length > 0 ? (
          <span className="font-medium text-amber-800 dark:text-amber-300">varios coinciden</span>
        ) : (
          <span className="text-muted-foreground italic">ninguno</span>
        )}
      </p>
      <p className="mt-0.5 pl-5 text-[11px] text-muted-foreground">
        {r.origen === "modelo" && modelo ? (
          <>por modelo {modelo.etiqueta}</>
        ) : r.origen === "impresora" ? (
          <span className="font-medium text-violet-700 dark:text-violet-300">asignado a esta impresora</span>
        ) : r.ambiguo.length > 0 ? (
          <span className="text-amber-800 dark:text-amber-300">
            {r.ambiguo.map((i) => i.nombre).join(" y ")} son para {modelo?.etiqueta ?? "este modelo"}
            {cartucho && ` · ${cartucho}`}: no se descuenta de ninguno. Asigna uno a esta impresora o ajusta sus modelos en Consumibles.
          </span>
        ) : modelo ? (
          <>
            Ningún consumible es para {modelo.etiqueta}
            {cartucho && ` · ${cartucho}`}.
          </>
        ) : (
          <>Sin modelo: asigna un consumible a esta impresora.</>
        )}
      </p>
      {puedeEditar && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="min-w-0 flex-1 basis-44">
            <SelectStock
              stock={stock}
              impresora={impresora}
              valor={s.stockItemId ?? ""}
              onCambio={vincular}
              etiqueta={`Tóner en almacén de ${s.nombre}`}
              vacio={s.stockItemId ? "Usar el del modelo" : stock.length ? "Asignar otro a esta impresora…" : "No hay consumibles en el almacén"}
              disabled={pendiente}
            />
          </span>
          {s.stockItemId && (
            <button
              type="button"
              className={cn("inline-flex items-center gap-1 text-xs font-medium hover:underline", TEAL_TEXTO)}
              onClick={() => vincular("")}
              disabled={pendiente}
              title={delModelo.item ? `Volver a ${delModelo.item.nombre}` : "Su modelo no tiene consumible: quedará sin tóner del almacén"}
            >
              <RotateCcw className="size-3.5" aria-hidden />
              Usar el del modelo
            </button>
          )}
          <button type="button" className={cn("inline-flex items-center gap-1 text-xs font-medium hover:underline", TEAL_TEXTO)} onClick={() => setRegistrar(true)} disabled={pendiente}>
            <PackagePlus className="size-3.5" aria-hidden />
            Registrar tóner en almacén
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
      {registrar && <RegistrarTonerDialog impresora={impresora} suministro={s} modelos={modelos} onCerrar={() => setRegistrar(false)} onGuardado={onCambio} />}
    </div>
  );
}

/**
 * "+ Registrar tóner en almacén": a consumable for this cartridge, for the
 * printer's model (and its color / type) so every printer of that model
 * uses it; the server links it to this printer only if the model doesn't
 * resolve to it.
 */
export function RegistrarTonerDialog({
  impresora,
  suministro: s,
  modelos = [],
  onCerrar,
  onGuardado,
}: {
  impresora: Impresora;
  suministro: Suministro;
  /** The models of the monitored printers. */
  modelos?: ModeloConocido[];
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const propio = modeloImpresora(impresora);
  const [f, setF] = useState({ nombre: s.nombre, modelo: "", total: "0", minimo: "1", costo: "", moneda: "DOP" as Moneda });
  const [toner, setToner] = useState<ValorToner>({ modelos: propio ? [propio.clave] : [], color: s.color ?? "", tipo: esTipoCartucho(s.tipo) ? s.tipo : "" });
  // This printer's model is always offered, even without the list.
  const conocidos = propio && !modelos.some((m) => m.clave === propio.clave) ? [...modelos, { ...propio, impresoras: 1 }] : modelos;
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const poner = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((v) => ({ ...v, [k]: e.target.value }));

  function guardar() {
    setError(null);
    const total = Number(f.total);
    const minimo = Number(f.minimo);
    const costo = f.costo.trim() ? Number(f.costo.replace(/,/g, "")) : null;
    if (!f.nombre.trim()) return setError("Escribe el nombre del tóner.");
    if (!Number.isInteger(total) || total < 0) return setError("Las unidades en almacén deben ser un número entero.");
    if (!Number.isInteger(minimo) || minimo < 0) return setError("El mínimo debe ser un número entero.");
    if (costo !== null && (!Number.isFinite(costo) || costo < 0)) return setError("El costo unitario no es válido.");
    iniciar(async () => {
      const r = await crearTonerAlmacen(impresora.activoId, s.indice, {
        nombre: f.nombre,
        modelo: f.modelo,
        compatibleCon: propio?.etiqueta ?? null,
        total,
        minimo,
        costoUnitario: costo,
        moneda: f.moneda,
        modelosImpresora: toner.modelos,
        colorToner: toner.color,
        tipoSuministro: toner.tipo,
      });
      if (r.error) return setError(r.error);
      mostrarGuardado(r.origen === "modelo" ? "Tóner registrado: lo usan las impresoras de su modelo" : "Tóner registrado y asignado a esta impresora");
      onGuardado();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registrar tóner en almacén</DialogTitle>
          <DialogDescription>
            Se crea en Consumibles para {s.nombre}. Lo usan todas las impresoras de los modelos que marques: cada cambio de cartucho que detecte el agente descuenta 1 unidad.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Nombre *" ancho>
            <input className={CAMPO} value={f.nombre} onChange={poner("nombre")} placeholder="Ej. Tóner negro HP 26A" autoFocus />
          </Campo>
          <Campo etiqueta="Modelo del cartucho">
            <input className={CAMPO} value={f.modelo} onChange={poner("modelo")} placeholder="Ej. CF226A" />
          </Campo>
          <Campo etiqueta="Unidades en almacén">
            <input className={CAMPO} value={f.total} onChange={poner("total")} type="number" min={0} inputMode="numeric" />
          </Campo>
          <Campo etiqueta="Mínimo" ayuda="Por debajo sale como “Bajo mínimo”.">
            <input className={CAMPO} value={f.minimo} onChange={poner("minimo")} type="number" min={0} inputMode="numeric" />
          </Campo>
          <Campo etiqueta="Costo unitario">
            <input className={CAMPO} value={f.costo} onChange={poner("costo")} inputMode="decimal" placeholder="Opcional" />
          </Campo>
          <Campo etiqueta="Moneda">
            <select className={CAMPO} value={f.moneda} onChange={poner("moneda")}>
              {(Object.keys(MONEDAS) as Moneda[]).map((m) => (
                <option key={m} value={m}>
                  {MONEDAS[m]}
                </option>
              ))}
            </select>
          </Campo>
          <CamposToner conocidos={conocidos} valor={toner} onCambio={setToner} disabled={pendiente} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className={BOTON_PRIMARIO} onClick={guardar} disabled={pendiente || !f.nombre.trim()}>
            {pendiente ? "Guardando…" : "Registrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * "Registrar entrada" of an exit without stock, inline: with a linked item
 * it only confirms; without one TI picks the item first.
 */
export function EntradaFaltante({
  cambio,
  impresora,
  stock,
  onCambio,
  compacto,
}: {
  cambio: CambioToner;
  impresora: Pick<Impresora, "modelo" | "modeloReportado"> | null;
  stock: TonerStock[];
  onCambio: () => void;
  compacto?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [itemId, setItemId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const item = cambio.stockItemId ? stock.find((i) => i.id === cambio.stockItemId) : null;

  function confirmar() {
    setError(null);
    if (!cambio.stockItemId && !itemId) return setError("Elige el tóner del almacén.");
    iniciar(async () => {
      const r = await registrarEntradaFaltante(cambio.id, cambio.stockItemId ? null : itemId);
      if (r.error) return setError(r.error);
      mostrarGuardado("Entrada registrada");
      setAbierto(false);
      onCambio();
    });
  }

  if (!abierto)
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={cn("h-7 shrink-0 gap-1 border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/40", compacto && "px-2")}
        onClick={() => setAbierto(true)}
      >
        <PackagePlus className="size-3.5" aria-hidden />
        Registrar entrada
      </Button>
    );
  return (
    <div className={cn("w-full space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 text-xs dark:border-amber-900/60 dark:bg-amber-950/20", !compacto && "sm:ml-auto sm:max-w-lg")}>
      <p className="text-amber-900 dark:text-amber-200">
        {item
          ? `Se registra una entrada de 1 unidad de ${item.nombre}. La existencia no cambia: esa unidad ya salió con el cambio de cartucho.`
          : "Elige el tóner del almacén: se registran la entrada y la salida de 1 unidad (la existencia no cambia) y el suministro queda vinculado."}
      </p>
      {!cambio.stockItemId && (
        <SelectStock
          stock={stock}
          impresora={impresora}
          valor={itemId}
          onCambio={setItemId}
          etiqueta={`Tóner del almacén para ${cambio.suministro}`}
          vacio={stock.length ? "Elige el tóner…" : "No hay consumibles en el almacén"}
          disabled={pendiente}
        />
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setAbierto(false)} disabled={pendiente}>
          Cancelar
        </Button>
        <Button type="button" size="sm" className={cn("h-7 gap-1", BOTON_PRIMARIO)} onClick={confirmar} disabled={pendiente || (!cambio.stockItemId && !itemId)}>
          <Check className="size-3.5" aria-hidden />
          {pendiente ? "Registrando…" : "Confirmar entrada"}
        </Button>
      </div>
    </div>
  );
}

/** What happened to the warehouse with a change. */
function EstadoSalida({ cambio, item }: { cambio: CambioToner; item: TonerStock | null | undefined }) {
  if (cambio.sinExistencia && cambio.regularizadoAt)
    return <span className={cn(CHIP, "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300")}>Entrada registrada</span>;
  if (cambio.sinExistencia) return <span className={cn(CHIP, TONO_CHIP.warn)}>Sin existencia</span>;
  return (
    <span className={cn(CHIP, TONO_CHIP.ok)} title={item ? `Salida de 1 · ${item.nombre}` : undefined}>
      Salida del almacén
    </span>
  );
}

/** A printer's cartridge changes, newest first: date, supply, from → to %, pages yielded and the warehouse exit. */
export function HistorialCambios({
  impresora,
  cambios,
  stock,
  puedeEditar,
  onCambio,
}: {
  impresora: Impresora;
  cambios: CambioToner[];
  stock: TonerStock[];
  puedeEditar: boolean;
  onCambio: () => void;
}) {
  const [todos, setTodos] = useState(false);
  const suyos = cambios.filter((c) => c.activoId === impresora.activoId);
  const visibles = todos ? suyos : suyos.slice(0, 6);
  const colorDe = new Map(impresora.suministros.map((s) => [s.indice, s]));

  return (
    <section aria-label="Cambios de tóner">
      <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Cambios de tóner</h3>
      {suyos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no se ha detectado ningún cambio de cartucho. Cuando un tóner pase de bajo a lleno se registra aquí y sale del almacén.</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {visibles.map((c) => {
            const item = c.stockItemId ? stock.find((i) => i.id === c.stockItemId) : null;
            const pendiente = c.sinExistencia && !c.regularizadoAt;
            return (
              <li key={c.id} className={cn("flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2.5 text-sm", pendiente && "bg-amber-50/50 dark:bg-amber-950/15")}>
                <Muestra suministro={colorDe.get(c.indice) ?? { color: null }} className="mt-1.5" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate font-medium">{c.suministro}</span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
                      {c.porcentajeAntes ?? "?"} %<ArrowRight className="size-3" aria-label="a" />
                      {c.porcentajeDespues ?? "?"} %
                    </span>
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {fecha(c.detectadoAt)}
                    {c.paginasRendidas !== null && <span className="tabular-nums"> · {formatoPaginas(c.paginasRendidas)} págs. con el anterior</span>}
                  </span>
                  {(item || !c.stockItemId) && (
                    <span className="block truncate text-xs text-muted-foreground">{item ? item.nombre : "Sin tóner vinculado"}</span>
                  )}
                </span>
                {pendiente && puedeEditar ? (
                  <span className="flex w-full justify-end sm:w-auto">
                    <EntradaFaltante cambio={c} impresora={impresora} stock={stock} onCambio={onCambio} compacto />
                  </span>
                ) : (
                  <EstadoSalida cambio={c} item={item} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {suyos.length > 6 && (
        <button type="button" className={cn("mt-1.5 text-xs font-medium hover:underline", TEAL_TEXTO)} onClick={() => setTodos((v) => !v)}>
          {todos ? "Ver menos" : `Ver los ${suyos.length} cambios`}
        </button>
      )}
    </section>
  );
}

/**
 * "Salidas sin existencia" of the Impresoras tab: changes whose unit was
 * never entered in the warehouse, each with its "Registrar entrada".
 */
export function SalidasSinExistencia({
  pendientes,
  impresoras,
  stock,
  puedeEditar,
  onAbrir,
  onCambio,
}: {
  pendientes: CambioToner[];
  impresoras: Impresora[];
  stock: TonerStock[];
  puedeEditar: boolean;
  onAbrir: (activoId: string) => void;
  onCambio: () => void;
}) {
  if (pendientes.length === 0) return null;
  const impresoraDe = new Map(impresoras.map((i) => [i.activoId, i]));
  return (
    <section className="overflow-hidden rounded-2xl border border-amber-200 bg-card dark:border-amber-900/60" aria-label="Salidas sin existencia">
      <header className="flex items-center gap-3 border-b border-amber-100 bg-amber-50/70 px-4 py-2.5 dark:border-amber-900/40 dark:bg-amber-950/30">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300" aria-hidden>
          <PackageX className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-amber-900 dark:text-amber-200">
            {pendientes.length === 1 ? "1 salida sin existencia" : `${pendientes.length} salidas sin existencia`}
          </span>
          <span className="block text-xs text-amber-900/80 dark:text-amber-300/80">
            Se cambió un cartucho que no estaba registrado en el almacén. {puedeEditar ? "Registra la entrada que faltó." : "TI registra la entrada que faltó."}
          </span>
        </span>
      </header>
      <ul className="divide-y">
        {pendientes.map((c) => {
          const i = impresoraDe.get(c.activoId);
          const item = c.stockItemId ? stock.find((x) => x.id === c.stockItemId) : null;
          const s = i?.suministros.find((x) => x.indice === c.indice);
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
              <Muestra suministro={s ?? { color: null }} className="size-3" />
              <span className="min-w-0 flex-1 basis-56">
                <span className="block truncate text-sm font-medium">{c.suministro}</span>
                <span className="block text-xs text-muted-foreground sm:truncate">
                  <button type="button" className="hover:underline" onClick={() => onAbrir(c.activoId)}>
                    {i?.nombre ?? "Impresora"}
                  </button>
                  {` · ${fecha(c.detectadoAt)} · ${c.porcentajeAntes ?? "?"} % → ${c.porcentajeDespues ?? "?"} % · ${item ? item.nombre : "Sin tóner vinculado"}`}
                </span>
              </span>
              {puedeEditar && <EntradaFaltante cambio={c} impresora={i ?? null} stock={stock} onCambio={onCambio} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
