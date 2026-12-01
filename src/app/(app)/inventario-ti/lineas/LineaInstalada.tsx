"use client";

import { useEffect, useState } from "react";
import { lineasDeActivo } from "./actions";

// "Línea instalada" row of the asset drawer: the SIM(s) inside this phone /
// tablet / GPS. Nothing shows for devices without a line so laptops and
// monitors don't get an empty row.

type LineaDeActivo = Awaited<ReturnType<typeof lineasDeActivo>>[number];

export function LineaInstalada({ activoId }: { activoId: string }) {
  const [lineas, setLineas] = useState<LineaDeActivo[]>([]);
  useEffect(() => {
    let vigente = true;
    lineasDeActivo(activoId)
      .then((ls) => vigente && setLineas(ls ?? []))
      // The row is an extra: if it can't load, the drawer still works.
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [activoId]);

  if (!lineas.length) return null;
  return (
    <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
      <dt className="text-muted-foreground">{lineas.length === 1 ? "Línea instalada" : "Líneas instaladas"}</dt>
      <dd className="min-w-0 space-y-0.5 break-words">
        {lineas.map((l) => (
          <a key={l.id} href="/inventario-ti?tab=lineas" className="block hover:underline">
            <span className="tabular-nums">{l.numero}</span>
            <span className="text-muted-foreground"> · {l.plan ? `${l.operador} ${l.plan}` : l.operador}</span>
          </a>
        ))}
      </dd>
    </dl>
  );
}
