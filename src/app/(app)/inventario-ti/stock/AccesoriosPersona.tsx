"use client";

import { useEffect, useState } from "react";
import type { AccesorioDePersona } from "@/lib/inventario/stock";
import { fecha } from "../piezas";
import { accesoriosDePersona } from "./actions";

// The accessories a person holds, inside the Personas drawer: when someone
// leaves, TI also collects the mouse, headset or dock they were given.
export function AccesoriosPersona({ contactoId }: { contactoId: string }) {
  const [lista, setLista] = useState<AccesorioDePersona[] | null>(null);

  useEffect(() => {
    let vigente = true;
    accesoriosDePersona(contactoId)
      .then((l) => vigente && setLista(l))
      // The section is secondary: if it fails the rest of the drawer still works.
      .catch(() => vigente && setLista([]));
    return () => {
      vigente = false;
    };
  }, [contactoId]);

  if (!lista || lista.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-[13px] font-semibold">Accesorios ({lista.reduce((s, a) => s + a.cantidad, 0)})</h3>
      <ul className="space-y-1.5 text-sm">
        {lista.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate">
              <span className="font-medium">
                {a.cantidad > 1 && `${a.cantidad} × `}
                {a.nombre}
              </span>
              {a.modelo && <span className="text-xs text-muted-foreground"> · {a.modelo}</span>}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">desde {fecha(a.entregadoAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
