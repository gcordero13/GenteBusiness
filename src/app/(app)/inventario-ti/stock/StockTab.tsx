"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Plus, Printer, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { sinAcentos } from "@/lib/inventario/lista";
import { asignadosPorItem, estadoStock, resumenStock, TIPOS_STOCK, type DatosStock, type EstadoStock, type ItemStock, type TipoStock } from "@/lib/inventario/stock";
import { formatoRD } from "@/lib/inventario/valor";
import { avisoConsumible, consumoDelAlmacen, opcionesModelos, textoColorTipo } from "@/lib/inventario/tonerModelo";
import type { PropsPestanaCostos } from "../costos/props";
import { Insignia } from "../piezas";
import { cargarStock } from "./actions";
import { StockItemDialog } from "./StockItemDialog";
import { StockPanel } from "./StockPanel";

// Accesorios and Consumibles (user, 2026-12-01; approved mockup): items kept
// by quantity with a minimum, so TI sees at a glance what to buy before it
// runs out. One component serves both tabs; `tipo` picks columns and labels.

function Kpi({
  titulo,
  valor,
  nota,
  tono,
  onClick,
  activo,
}: {
  titulo: string;
  valor: string | number;
  nota: string;
  tono?: "warn" | "bad";
  onClick?: () => void;
  activo?: boolean;
}) {
  const clases = cn(
    "rounded-xl border bg-card px-3.5 py-3 text-left shadow-sm",
    tono === "warn" && "border-amber-300 dark:border-amber-800",
    tono === "bad" && "border-red-300 dark:border-red-900",
    activo && "ring-2 ring-[#04B1AF]",
  );
  const cuerpo = (
    <>
      <span className="block text-xs text-muted-foreground">{titulo}</span>
      <span className={cn("block text-2xl font-semibold tabular-nums", tono === "warn" && "text-amber-700 dark:text-amber-400", tono === "bad" && "text-red-600 dark:text-red-400")}>
        {valor}
      </span>
      <span className="block truncate text-xs text-muted-foreground">{nota}</span>
    </>
  );
  return onClick ? (
    <button type="button" className={cn(clases, "hover:bg-muted/40")} onClick={onClick} aria-pressed={activo}>
      {cuerpo}
    </button>
  ) : (
    <div className={clases}>{cuerpo}</div>
  );
}

const BARRA: Record<EstadoStock["tono"], string> = { ok: "bg-emerald-500", warn: "bg-amber-500", bad: "bg-red-500" };

/** How full it is, against twice the minimum (the restock target). */
function Barra({ e, minimo }: { e: EstadoStock; minimo: number }) {
  const meta = Math.max(1, minimo * 2);
  const pct = e.disponibles <= 0 ? 0 : Math.min(100, Math.round((e.disponibles / meta) * 100));
  return (
    <span className="mt-1 block h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
      <span className={cn("block h-full rounded-full", BARRA[e.tono])} style={{ width: `${Math.max(pct, e.disponibles > 0 ? 4 : 0)}%` }} />
    </span>
  );
}

export function StockTab({ tipo, permisos, contactos }: PropsPestanaCostos & { tipo: TipoStock }) {
  const [datos, setDatos] = useState<DatosStock | null | undefined>(undefined);
  const [q, setQ] = useState("");
  const [soloBajo, setSoloBajo] = useState(false);
  const [inactivos, setInactivos] = useState(false);
  const [abiertoId, setAbiertoId] = useState<string | null>(null);
  const [editando, setEditando] = useState<{ item: ItemStock | null; destacarModelos?: boolean } | null>(null);

  const recargar = useCallback(() => cargarStock(tipo).then(setDatos), [tipo]);
  useEffect(() => {
    let vivo = true;
    cargarStock(tipo).then((d) => vivo && setDatos(d));
    return () => {
      vivo = false;
    };
  }, [tipo]);

  const t = TIPOS_STOCK[tipo];
  const esAccesorio = tipo === "accesorio";
  const asignados = useMemo(() => asignadosPorItem(datos?.asignaciones ?? []), [datos]);
  // Toner: the printers that use each item, by model or by their own link
  // (Impresoras, 2026-12-03), and the known printer models.
  const consumo = useMemo(() => (datos && !esAccesorio ? consumoDelAlmacen(datos) : null), [datos, esAccesorio]);
  const impresorasDe = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const [itemId, usos] of consumo?.usos ?? []) m.set(itemId, [...new Set(usos.map((u) => u.impresora))]);
    return m;
  }, [consumo]);

  const filas = useMemo(() => {
    const texto = sinAcentos(q.trim());
    return (datos?.items ?? [])
      .filter((i) => inactivos || i.activo)
      .map((i) => ({ item: i, asignados: asignados.get(i.id) ?? 0, e: estadoStock(i, asignados.get(i.id) ?? 0) }))
      .filter(
        (f) =>
          (!soloBajo || f.e.nivel !== "ok") &&
          (!texto ||
            sinAcentos(`${f.item.nombre} ${f.item.modelo ?? ""} ${f.item.compatibleCon ?? ""} ${f.item.categoria ?? ""} ${(impresorasDe.get(f.item.id) ?? []).join(" ")}`).includes(texto)),
      );
  }, [datos, asignados, q, soloBajo, inactivos, impresorasDe]);

  if (datos === undefined) return <p className="text-sm text-muted-foreground">Cargando {t.plural.toLowerCase()}…</p>;
  if (datos === null) return <p className="text-sm text-muted-foreground">No tienes acceso a los {t.plural.toLowerCase()}.</p>;

  const k = resumenStock(datos.items, asignados, datos.tasaUsd);
  const abierto = abiertoId ? datos.items.find((i) => i.id === abiertoId) : undefined;
  const columnas = esAccesorio ? 5 : 4;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Kpi titulo="Artículos" valor={k.articulos} nota={`${t.plural} activos`} />
        <Kpi titulo="Disponibles" valor={k.disponibles} nota={esAccesorio ? "Unidades sin asignar" : "Unidades en existencia"} />
        <Kpi
          titulo={t.bajo}
          valor={k.bajos}
          nota={soloBajo ? "Mostrando solo estos" : "En o por debajo del mínimo"}
          tono={k.bajos > 0 ? (esAccesorio ? "warn" : "bad") : undefined}
          onClick={() => setSoloBajo((v) => !v)}
          activo={soloBajo}
        />
        <Kpi titulo="Costo de reposición" valor={formatoRD(k.costoReposicion)} nota={k.sinCosto > 0 ? `${k.sinCosto} sin costo unitario` : "Hasta el doble del mínimo"} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={esAccesorio ? "Buscar por nombre, modelo o categoría…" : "Buscar por nombre o impresora…"}
            aria-label={`Buscar ${t.plural.toLowerCase()}`}
            className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm"
          />
        </label>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <input type="checkbox" checked={soloBajo} onChange={(e) => setSoloBajo(e.target.checked)} />
          Solo bajo mínimo
        </label>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <input type="checkbox" checked={inactivos} onChange={(e) => setInactivos(e.target.checked)} />
          Incluir inactivos
        </label>
        {permisos.editar && (
          <Button size="sm" className="ml-auto gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={() => setEditando({ item: null })}>
            <Plus className="size-4" aria-hidden />
            {t.nuevo}
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">{t.singular}</th>
              {esAccesorio ? (
                <>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                  <th className="px-3 py-2 text-right font-medium">Asignados</th>
                </>
              ) : (
                <th className="px-3 py-2 text-right font-medium">Mínimo</th>
              )}
              <th className="px-3 py-2 text-right font-medium">Disponibles</th>
              <th className="px-3 py-2 font-medium">Stock</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filas.length === 0 && (
              <tr>
                <td colSpan={columnas} className="px-3 py-8 text-center text-muted-foreground">
                  {datos.items.length === 0 ? `Todavía no hay ${t.plural.toLowerCase()} registrados.` : "Ningún artículo coincide con los filtros."}
                </td>
              </tr>
            )}
            {filas.map(({ item: i, asignados: n, e }) => {
              // Consumables for printer models: "Para RICOH IM C300 · Negro"; else the free text.
              const modelos = consumo && (i.modelosImpresora?.length ?? 0) > 0 ? opcionesModelos(consumo.conocidos, i.modelosImpresora).filter((m) => i.modelosImpresora?.includes(m.clave)) : [];
              const sub = esAccesorio
                ? i.modelo
                : modelos.length > 0
                  ? [`Para ${modelos.map((m) => m.etiqueta).join(", ")}`, textoColorTipo(i)].filter(Boolean).join(" · ")
                  : i.compatibleCon && `Compatible con ${i.compatibleCon}`;
              const choca = (consumo?.choques.get(i.id) ?? []).length > 0;
              const usan = esAccesorio ? [] : (impresorasDe.get(i.id) ?? []);
              const aviso = consumo ? avisoConsumible(i, consumo.conocidos) : null;
              return (
                <tr key={i.id} className={cn("cursor-pointer hover:bg-muted/40", !i.activo && "opacity-60")} onClick={() => setAbiertoId(i.id)}>
                  <td className="px-3 py-2.5">
                    <button type="button" className="text-left font-medium hover:underline" onClick={(ev) => {
                        ev.stopPropagation();
                        setAbiertoId(i.id);
                      }}>
                      {i.nombre}
                      {!i.activo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(inactivo)</span>}
                    </button>
                    <p className="text-xs text-muted-foreground">{sub || i.categoria || "—"}</p>
                    {usan.length > 0 && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-[#036E6C] dark:text-[#5FD6D4]" title={usan.join(", ")}>
                        <Printer className="size-3 shrink-0" aria-hidden />
                        <span className="truncate">
                          Lo usa{usan.length === 1 ? "" : "n"}: {usan.slice(0, 2).join(", ")}
                          {usan.length > 2 ? ` y ${usan.length - 2} más` : ""}
                        </span>
                      </p>
                    )}
                    {choca && (
                      <span className="mt-1 mr-1 inline-flex max-w-full items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] leading-4 font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                        <AlertTriangle className="size-3 shrink-0" aria-hidden />
                        <span className="truncate">Choca con otro del mismo modelo y color</span>
                      </span>
                    )}
                    {aviso &&
                      (permisos.editar ? (
                        <button
                          type="button"
                          className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-left text-[11px] leading-4 font-semibold text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:hover:bg-amber-900"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setEditando({ item: i, destacarModelos: true });
                          }}
                          title={aviso.tipo === "sin_modelo" && aviso.sugerencias.length > 0 ? `¿Es ${aviso.sugerencias.map((m) => m.etiqueta).join(" o ")}?` : undefined}
                        >
                          <AlertTriangle className="size-3 shrink-0" aria-hidden />
                          <span className="truncate">{aviso.tipo === "sin_modelo" ? "No coincide con ninguna impresora — elige el modelo" : "Falta el color — elígelo"}</span>
                        </button>
                      ) : (
                        <span className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] leading-4 font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                          <AlertTriangle className="size-3 shrink-0" aria-hidden />
                          <span className="truncate">{aviso.tipo === "sin_modelo" ? "No coincide con ninguna impresora" : "Falta el color"}</span>
                        </span>
                      ))}
                  </td>
                  {esAccesorio ? (
                    <>
                      <td className="px-3 py-2.5 text-right tabular-nums">{i.total}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{n}</td>
                    </>
                  ) : (
                    <td className="px-3 py-2.5 text-right tabular-nums">{i.minimo}</td>
                  )}
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{e.disponibles}</td>
                  <td className="px-3 py-2.5">
                    <Insignia tono={e.tono}>{e.label}</Insignia>
                    <Barra e={e} minimo={i.minimo} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {abierto && (
        <StockPanel
          item={abierto}
          datos={datos}
          contactos={contactos}
          permisos={permisos}
          onCerrar={() => setAbiertoId(null)}
          onCambio={recargar}
          onEditar={() => {
            // One dialog at a time: the form replaces the drawer instead of stacking on it.
            setAbiertoId(null);
            setEditando({ item: abierto });
          }}
          onElegirModelo={() => {
            setAbiertoId(null);
            setEditando({ item: abierto, destacarModelos: true });
          }}
        />
      )}
      {editando && (
        <StockItemDialog
          tipo={tipo}
          item={editando.item}
          ubicaciones={datos.ubicaciones}
          puedeBorrar={permisos.administrar}
          modelos={consumo?.conocidos}
          destacarModelos={editando.destacarModelos}
          onCerrar={() => setEditando(null)}
          onGuardado={recargar}
        />
      )}
    </div>
  );
}
