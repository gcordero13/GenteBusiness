"use client";

import { useEffect, useState } from "react";
import { licenciasDePersona, type LicenciaDePersona } from "./actions";
import { InsigniaAsignacion } from "./LicenciaPanel";

// The person's license seats, inside the Personas drawer: when someone
// leaves, TI sees in one place the equipment to collect AND the seats to free.
export function LicenciasPersona({ contactoId }: { contactoId: string }) {
  const [lista, setLista] = useState<LicenciaDePersona[] | null>(null);

  useEffect(() => {
    let vigente = true;
    licenciasDePersona(contactoId)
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
      <h3 className="text-[13px] font-semibold">Licencias ({lista.filter((l) => l.estado !== "liberada").length})</h3>
      <ul className="space-y-1.5 text-sm">
        {lista.map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate">
              <span className="font-medium">{l.licencia}</span>
              {l.cuenta && <span className="text-xs text-muted-foreground"> · {l.cuenta}</span>}
            </span>
            <InsigniaAsignacion estado={l.estado} />
          </li>
        ))}
      </ul>
    </section>
  );
}
