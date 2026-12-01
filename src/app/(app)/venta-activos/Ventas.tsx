"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { formatoRD } from "@/lib/inventario/valor";
import { ESTADOS_VENTA, montosCuotas } from "@/lib/venta/reglas";
import type { VentaResumen } from "@/lib/venta/tipos";
import { Avatar, Insignia, fecha } from "../inventario-ti/piezas";
import { Vacio, ponerEnUrl } from "./piezas";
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
        <Vacio>Todavía no hay ventas. Se crean al adjudicar o sortear una publicación.</Vacio>
        {panel}
      </>
    );

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[56rem] text-sm">
          <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">Venta</th>
              <th scope="col" className="px-4 py-2 font-medium">Equipo</th>
              <th scope="col" className="px-4 py-2 font-medium">Colaborador</th>
              <th scope="col" className="px-4 py-2 font-medium">Cuotas</th>
              <th scope="col" className="px-4 py-2 font-medium">Fecha</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">Precio</th>
              <th scope="col" className="px-4 py-2 font-medium">Estado</th>
              <th scope="col" className="px-4 py-2 font-medium">Forma</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {ventas.map((v) => {
              const estado = ESTADOS_VENTA[v.estado];
              return (
                // The whole row is clickable for the mouse; the number is the real button, so keyboard and screen readers reach it.
                <tr key={v.id} onClick={() => abrir(v.id)} className={cn("cursor-pointer hover:bg-muted/40", abierta === v.id && "bg-[#04B1AF]/8")}>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <button
                      type="button"
                      aria-label={`Abrir ${v.numero}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        abrir(v.id);
                      }}
                      className="rounded font-mono text-xs font-medium text-[#036E6C] underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-[#04B1AF] focus-visible:outline-none dark:text-[#5fd6c6]"
                    >
                      {v.numero}
                    </button>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="block font-medium">{v.nombre}</span>
                    <span className="block text-xs text-muted-foreground">
                      <span className="font-mono">{v.etiqueta}</span>
                      {v.modelo && ` · ${v.modelo}`}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="flex items-center gap-2">
                      <Avatar nombre={v.comprador} />
                      <span className="min-w-0">
                        <span className="block">{v.comprador}</span>
                        {v.departamento && <span className="block text-xs text-muted-foreground">{v.departamento}</span>}
                      </span>
                    </span>
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">{textoCuotas(v.precio, v.cuotas)}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">{fecha(v.creadaAt)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">{formatoRD(v.precio)}</td>
                  <td className="px-4 py-2.5">
                    <Insignia tono={estado.tono}>{estado.label}</Insignia>
                  </td>
                  <td className="px-4 py-2.5">{v.forma === "sorteo" ? "Sorteo" : "Adjudicado"}</td>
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
