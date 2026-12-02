"use client";

import { useState } from "react";
import { Dices, HandCoins } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { ESTADOS_VENTA, montosCuotas } from "@/lib/venta/reglas";
import type { VentaResumen } from "@/lib/venta/tipos";
import { Avatar, Insignia, fecha } from "../inventario-ti/piezas";
import { ChipArticulo, FotoVenta, PasosVenta, Vacio, ponerEnUrl } from "./piezas";
import { VentaPanel } from "./VentaPanel";

/** "3 × RD$ 1,017", or "2 × RD$ 1,000 + RD$ 1,001" when the last one absorbs the rounding. */
export function textoCuotas(precio: number, cuotas: number): string {
  const montos = montosCuotas(precio, cuotas);
  const primera = montos[0];
  const ultima = montos[montos.length - 1];
  if (montos.length === 1) return `1 × ${formatoRD(primera)}`;
  if (ultima === primera) return `${montos.length} × ${formatoRD(primera)}`;
  return `${montos.length - 1} × ${formatoRD(primera)} + ${formatoRD(ultima)}`;
}

/** Every sale and its state; a row opens its panel (approve, prepare, deliver, RRHH). */
export function Ventas({ ventas, ventaInicial = null }: { ventas: VentaResumen[]; ventaInicial?: string | null }) {
  const [abierta, setAbierta] = useState<string | null>(ventaInicial);

  function abrir(id: string | null) {
    setAbierta(id);
    ponerEnUrl({ venta: id });
  }

  // The panel also opens from ?venta= with no rows yet (a notification link), so it lives outside the empty check.
  const panel = abierta && <VentaPanel key={abierta} ventaId={abierta} onCerrar={() => abrir(null)} />;
  if (ventas.length === 0)
    return (
      <>
        <Vacio icono={HandCoins} pista="Se crean al adjudicar o sortear una publicación.">
          Todavía no hay ventas.
        </Vacio>
        {panel}
      </>
    );

  // Below md the table turns into stacked cards (display overrides), so phones
  // never scroll sideways and the rows stay one table for screen readers.
  const celda = "px-4 py-3 max-md:p-0";
  return (
    <div className="space-y-2">
      <div className="md:overflow-hidden md:rounded-2xl md:border md:bg-card md:shadow-sm">
        <table className="w-full text-sm max-md:block">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground max-md:sr-only">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-medium">Venta</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Equipo o artículo</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Colaborador</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Cuotas</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Fecha</th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">Precio</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Forma</th>
            </tr>
          </thead>
          <tbody className="divide-y max-md:block max-md:space-y-3 max-md:divide-y-0">
            {ventas.map((v) => {
              const estado = ESTADOS_VENTA[v.estado];
              return (
                // The whole row is clickable for the mouse; the number is the real button, so keyboard and screen readers reach it.
                <tr
                  key={v.id}
                  onClick={() => abrir(v.id)}
                  className={cn(
                    "cursor-pointer transition-colors hover:bg-muted/40",
                    "max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-2.5 max-md:rounded-2xl max-md:border max-md:bg-card max-md:p-4 max-md:shadow-sm",
                    abierta === v.id && "bg-[#04B1AF]/8",
                  )}
                >
                  <td className={cn(celda, "whitespace-nowrap max-md:col-span-1")}>
                    <button
                      type="button"
                      aria-label={`Abrir ${v.numero}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        abrir(v.id);
                      }}
                      className="rounded font-mono text-xs font-semibold text-[#036E6C] underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-[#04B1AF] focus-visible:outline-none dark:text-[#5fd6c6]"
                    >
                      {v.numero}
                    </button>
                  </td>
                  <td className={cn(celda, "max-md:col-span-2 max-md:row-start-2")}>
                    <span className="flex items-center gap-2.5">
                      <FotoVenta
                        url={v.fotos[0] ?? null}
                        icono="otro"
                        nombre={v.modelo ?? v.nombre}
                        tamano="sm"
                        ajuste={v.origen === "articulo" ? "cover" : "contain"}
                        className="size-10 shrink-0 rounded-lg border"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">{v.nombre}</span>
                        {/* A free article has no asset tag: the chip says what it is instead. */}
                        {v.origen === "articulo" ? (
                          <ChipArticulo origen={v.origen} />
                        ) : (
                          <span className="block text-xs text-muted-foreground">
                            <span className="font-mono">{v.etiqueta}</span>
                            {v.modelo && ` · ${v.modelo}`}
                          </span>
                        )}
                      </span>
                    </span>
                  </td>
                  <td className={cn(celda, "max-md:col-span-2")}>
                    <span className="flex items-center gap-2.5">
                      <Avatar nombre={v.comprador} className="size-8 text-[11px]" />
                      <span className="min-w-0">
                        <span className="block font-medium">{v.comprador}</span>
                        {v.departamento && <span className="block text-xs text-muted-foreground">{v.departamento}</span>}
                      </span>
                    </span>
                  </td>
                  <td className={cn(celda, "whitespace-nowrap tabular-nums max-md:text-xs max-md:text-muted-foreground")}>{textoCuotas(v.precio, v.cuotas)}</td>
                  <td className={cn(celda, "whitespace-nowrap text-muted-foreground max-md:hidden")}>{fecha(v.creadaAt)}</td>
                  <td className={cn(celda, "text-right font-semibold whitespace-nowrap tabular-nums max-md:col-start-2 max-md:row-start-1")}>{formatoRD(v.precio)}</td>
                  <td className={cn(celda, "max-md:col-span-2")}>
                    <span className="flex flex-col items-start gap-1.5">
                      <Insignia tono={estado.tono}>{estado.label}</Insignia>
                      <PasosVenta estado={v.estado} compacto />
                    </span>
                  </td>
                  <td className={cn(celda, "text-muted-foreground max-md:col-start-2 max-md:row-start-4 max-md:text-right max-md:text-xs")}>
                    {v.forma === "sorteo" ? (
                      <span className="inline-flex items-center gap-1">
                        <Dices className="size-3.5" aria-hidden />
                        Sorteo
                      </span>
                    ) : (
                      "Adjudicado"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {panel}
    </div>
  );
}
