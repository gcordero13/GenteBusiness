"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MONEDAS } from "@/lib/inventario/costos";
import { MESES, type Capex, type ItemCapex, type ModoGrupo } from "@/lib/inventario/presupuesto";
import { formatoRD } from "@/lib/inventario/valor";
import type { Empresa } from "@/lib/inventario/tipos";
import type { CompraCruda, DatosPresupuesto } from "./actions";
import { CompraDialog } from "./CompraDialog";

// CAPEX of next year (user, 2026-12-01): "el capex se manejará en base a los
// equipos que se tienen que comprar en el próximo año". Replacements come
// from each asset's useful life (TI may change the estimated cost or leave
// one out); planned purchases are added by hand. Only "Editar" changes them.

const ENTERO = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const numero = (n: number) => ENTERO.format(n);
const COMPACTO = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const ENCABEZADO_GRUPO: Record<ModoGrupo, string> = { departamento: "Departamento", empresa: "Empresa", persona: "Persona" };

/** "2027-06" → "Jun 2027". */
function textoFin(ym: string | null): string {
  if (!ym) return "—";
  const [y, m] = ym.split("-").map(Number);
  return `${MESES[m - 1].slice(0, 3)} ${y}`;
}

export interface CambioReposicion {
  activoId: string;
  incluir: boolean;
  costoUnitario: number | null;
  notas: string | null;
}

function FilaReposicion({
  item,
  asignadoA,
  anio,
  puedeEditar,
  onAjustar,
}: {
  item: ItemCapex;
  asignadoA: string;
  anio: number;
  puedeEditar: boolean;
  onAjustar: (c: CambioReposicion) => void;
}) {
  const ajuste = item.costoAjustado ? item.costoUnitario : null;
  const [texto, setTexto] = useState(ajuste === null ? "" : String(ajuste));
  const vencido = item.finVidaUtil !== null && Number(item.finVidaUtil.slice(0, 4)) < anio;

  function confirmarCosto() {
    const limpio = texto.replace(/,/g, "").trim();
    // Empty = back to the purchase cost.
    const nuevo = limpio ? Number(limpio) : null;
    if (nuevo !== null && (!Number.isFinite(nuevo) || nuevo < 0)) return setTexto(ajuste === null ? "" : String(ajuste));
    if (nuevo === ajuste) return;
    onAjustar({ activoId: item.id, incluir: item.incluir, costoUnitario: nuevo, notas: item.notas });
  }

  return (
    <tr className={cn(!item.incluir && "text-muted-foreground")}>
      <td className="px-3 py-2">
        <input
          type="checkbox"
          aria-label={`Incluir ${item.etiqueta ?? item.descripcion}`}
          checked={item.incluir}
          disabled={!puedeEditar}
          onChange={(e) => onAjustar({ activoId: item.id, incluir: e.target.checked, costoUnitario: ajuste, notas: item.notas })}
          className="size-4 accent-[#04B1AF]"
        />
      </td>
      <td className="px-3 py-2">
        <span className={cn("block font-medium", !item.incluir && "line-through")}>{item.descripcion}</span>
        <span className="block text-xs text-muted-foreground">{item.etiqueta}</span>
      </td>
      <td className="px-3 py-2 text-xs">
        <span className="block">{item.categoria ?? "—"}</span>
        {item.modelo && <span className="block text-muted-foreground">{item.modelo}</span>}
      </td>
      <td className="px-3 py-2">
        <span className="block">{asignadoA}</span>
        <span className="block text-xs text-muted-foreground">{item.grupo}</span>
      </td>
      <td className="px-3 py-2 whitespace-nowrap">
        <span className="block">{textoFin(item.finVidaUtil)}</span>
        <span className={cn("block text-xs", vencido ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
          {vencido ? "Vencido · enero" : MESES[item.mes - 1]}
        </span>
      </td>
      <td className="px-3 py-2 text-right">
        {puedeEditar ? (
          <input
            aria-label={`Costo estimado ${item.etiqueta ?? item.descripcion}`}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onBlur={confirmarCosto}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            inputMode="decimal"
            placeholder={numero(item.costoCompra ?? 0)}
            className="h-8 w-28 rounded-lg border border-input bg-background px-2 text-right text-sm tabular-nums"
          />
        ) : (
          <span className="tabular-nums">{numero(item.total)}</span>
        )}
        <span className="block text-[11px] text-muted-foreground">
          {item.costoAjustado ? `Compra: ${item.costoCompra === null ? "sin costo" : numero(item.costoCompra)}` : item.costoCompra === null ? "Sin costo de compra" : "Costo de compra"}
        </span>
      </td>
    </tr>
  );
}

export function CapexVista({
  capex,
  modo,
  capexDisponible,
  puedeEditar,
  asignadoA,
  compras,
  catalogos,
  empresas,
  onAjustar,
  onBorrarCompra,
  onCambio,
}: {
  capex: Capex;
  modo: ModoGrupo;
  capexDisponible: boolean;
  /** "Editar" and the CAPEX table exists. */
  puedeEditar: boolean;
  /** Who holds each asset, by asset id. */
  asignadoA: Map<string, string>;
  compras: CompraCruda[];
  catalogos: Pick<DatosPresupuesto, "departamentos" | "categorias" | "modelos">;
  empresas: Empresa[];
  onAjustar: (c: CambioReposicion) => void;
  onBorrarCompra: (id: string, descripcion: string) => void;
  /** Reload after a purchase was saved. */
  onCambio: () => void;
}) {
  const [dialogo, setDialogo] = useState<CompraCruda | "nueva" | null>(null);
  const y = capex.anioPresupuesto;
  const { filas, total, porMes } = capex;
  const reposiciones = capex.items.filter((i) => i.origen === "reposicion");
  const planificadas = capex.items.filter((i) => i.origen === "planificada");
  const compraDe = new Map(compras.map((c) => [c.id, c]));
  const maxMes = Math.max(1, ...porMes);
  const maxGrupo = Math.max(1, ...filas.map((f) => f.total));
  const departamento = new Map(catalogos.departamentos.map((d) => [d.id, d.nombre]));
  const empresa = new Map(empresas.map((e) => [e.id, e.nombre]));

  return (
    <div className="space-y-4">
      {!capexDisponible && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          Falta aplicar la migración del CAPEX: se muestra solo la reposición calculada por vida útil. Las compras planificadas y los ajustes estarán disponibles después.
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">{ENCABEZADO_GRUPO[modo]}</th>
              <th className="px-3 py-2 text-right font-medium">Reposición</th>
              <th className="px-3 py-2 text-right font-medium">Planificadas</th>
              <th className="px-3 py-2 text-right font-medium">Unidades</th>
              <th className="px-3 py-2 text-right font-medium">CAPEX {y}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filas.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                  No hay equipos por reponer ni compras planificadas para {y}.
                </td>
              </tr>
            )}
            {filas.map((f) => (
              <tr key={f.grupo}>
                <td className="px-3 py-2 font-medium">{f.grupo}</td>
                <td className={cn("px-3 py-2 text-right tabular-nums", f.reposicion === 0 && "text-muted-foreground")}>
                  {numero(f.reposicion)}
                  {f.nReposicion > 0 && <span className="block text-[11px] text-muted-foreground">{f.nReposicion} eq.</span>}
                </td>
                <td className={cn("px-3 py-2 text-right tabular-nums", f.planificadas === 0 && "text-muted-foreground")}>
                  {numero(f.planificadas)}
                  {f.nPlanificadas > 0 && <span className="block text-[11px] text-muted-foreground">{f.nPlanificadas} u.</span>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{numero(f.unidades)}</td>
                <td className="px-3 py-2 text-right">
                  <span className="block font-semibold tabular-nums">{numero(f.total)}</span>
                  <span className="mt-1 ml-auto block h-1.5 w-28 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <span className="block h-full rounded-full bg-[#04B1AF]" style={{ width: `${(f.total / maxGrupo) * 100}%` }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          {filas.length > 0 && (
            <tfoot className="border-t-2 bg-muted/40 font-semibold">
              <tr>
                <td className="px-3 py-2">Total</td>
                <td className="px-3 py-2 text-right tabular-nums">{numero(total.reposicion)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{numero(total.planificadas)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{numero(total.unidades)}</td>
                <td className="px-3 py-2 text-right text-[#036E6C] tabular-nums dark:text-[#5fd6c6]">{numero(total.total)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <section aria-label={`CAPEX por mes ${y}`} className="rounded-xl border bg-card p-3 shadow-sm">
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">Salida estimada por mes · {y}</h3>
        <ol className="grid grid-cols-6 gap-2 sm:grid-cols-12">
          {porMes.map((monto, i) => (
            <li key={MESES[i]} className="flex flex-col items-center gap-1" title={`${MESES[i]}: ${formatoRD(monto)}`}>
              <span className={cn("text-[11px] tabular-nums", monto === 0 ? "text-muted-foreground" : "font-medium")}>{monto === 0 ? "—" : COMPACTO.format(monto)}</span>
              <span className="flex h-14 w-full items-end overflow-hidden rounded-md bg-muted" aria-hidden>
                <span className="block w-full rounded-md bg-[#04B1AF]" style={{ height: `${(monto / maxMes) * 100}%` }} />
              </span>
              <span className="text-[11px] text-muted-foreground">{MESES[i].slice(0, 3)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">
          Reposición por vida útil <span className="font-normal text-muted-foreground">· {reposiciones.length}</span>
        </h3>
        <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="w-10 px-3 py-2 text-left font-medium">Incluir</th>
                <th className="px-3 py-2 text-left font-medium">Equipo</th>
                <th className="px-3 py-2 text-left font-medium">Categoría / modelo</th>
                <th className="px-3 py-2 text-left font-medium">Asignado a</th>
                <th className="px-3 py-2 text-left font-medium">Fin de vida útil</th>
                <th className="px-3 py-2 text-right font-medium">Costo estimado (RD$)</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {reposiciones.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                    Ningún equipo cumple su vida útil antes del 31 de diciembre de {y}.
                  </td>
                </tr>
              )}
              {reposiciones.map((it) => (
                <FilaReposicion
                  key={`${it.clave}:${it.costoAjustado ? it.costoUnitario : ""}`}
                  item={it}
                  asignadoA={asignadoA.get(it.id) ?? "—"}
                  anio={y}
                  puedeEditar={puedeEditar}
                  onAjustar={onAjustar}
                />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">
            Compras planificadas <span className="font-normal text-muted-foreground">· {planificadas.length}</span>
          </h3>
          {puedeEditar && (
            <Button size="sm" variant="outline" className="ml-auto h-8 gap-1.5" onClick={() => setDialogo("nueva")}>
              <Plus className="size-4" aria-hidden />
              Agregar compra
            </Button>
          )}
        </div>
        <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Descripción</th>
                <th className="px-3 py-2 text-left font-medium">Categoría / modelo</th>
                <th className="px-3 py-2 text-left font-medium">Para</th>
                <th className="px-3 py-2 text-left font-medium">Mes</th>
                <th className="px-3 py-2 text-right font-medium">Cantidad</th>
                <th className="px-3 py-2 text-right font-medium">Costo unitario</th>
                <th className="px-3 py-2 text-right font-medium">Total RD$</th>
                {puedeEditar && <th className="w-20 px-3 py-2" aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {planificadas.length === 0 && (
                <tr>
                  <td colSpan={puedeEditar ? 8 : 7} className="px-3 py-6 text-center text-muted-foreground">
                    Sin compras planificadas para {y}.
                  </td>
                </tr>
              )}
              {planificadas.map((it) => {
                const c = compraDe.get(it.id);
                const para = c
                  ? [c.departamentoId ? departamento.get(c.departamentoId) : null, c.empresaId ? empresa.get(c.empresaId) : null].filter(Boolean).join(" · ") || "General"
                  : it.grupo;
                return (
                  <tr key={it.clave} className={cn(!it.incluir && "text-muted-foreground")}>
                    <td className="px-3 py-2">
                      <span className="block font-medium">{it.descripcion}</span>
                      {it.notas && <span className="block text-xs text-muted-foreground">{it.notas}</span>}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      <span className="block">{it.categoria ?? "—"}</span>
                      {it.modelo && <span className="block text-muted-foreground">{it.modelo}</span>}
                    </td>
                    <td className="px-3 py-2">{para}</td>
                    <td className="px-3 py-2">{c?.mes ? MESES[c.mes - 1] : "Sin definir"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{numero(it.cantidad)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {c && c.moneda !== "DOP" ? `${MONEDAS[c.moneda]} ${c.costoUnitario.toLocaleString("en-US")}` : numero(it.costoUnitario)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{numero(it.total)}</td>
                    {puedeEditar && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {c && (
                          <Button size="icon" variant="ghost" className="size-8" aria-label={`Editar ${it.descripcion}`} onClick={() => setDialogo(c)}>
                            <Pencil className="size-4" aria-hidden />
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8 text-red-600 hover:text-red-700"
                          aria-label={`Borrar ${it.descripcion}`}
                          onClick={() => onBorrarCompra(it.id, it.descripcion)}
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {dialogo && (
        <CompraDialog
          compra={dialogo === "nueva" ? null : dialogo}
          anio={y}
          catalogos={catalogos}
          empresas={empresas}
          onCerrar={() => setDialogo(null)}
          onGuardado={onCambio}
        />
      )}
    </div>
  );
}
