"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, FileText, Printer, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { avisosDatos, ESTADOS_CARNET, TEXTO_AVISO, type AvisoCarnet } from "@/lib/carnet/datos";
import { NOMBRES_OPCION } from "@/lib/carnet/diseno";
import { Panel, Insignia, fecha } from "../inventario-ti/piezas";
import { guardarAjustesPersona, type EmpresaCarnetizacion, type PersonaCarnetizacion } from "./actions";
import { CarnetPreview, avisosEscena } from "./CarnetPreview";
import { urlPdfCarnets } from "./ImprimirDialog";

type Campos = { nombre: string; apellidos: string; puesto: string; departamento: string };

const TONO = { neutral: "grey", ok: "ok", warn: "warn" } as const;

/** Photos under this size print visibly soft on a 300 dpi card printer (the frame is ~24 × 29 mm). */
const MIN_FOTO = { ancho: 280, alto: 340 };

export function PersonaPanel({
  persona,
  empresa,
  puedeEditar,
  onCerrar,
  onImprimir,
}: {
  persona: PersonaCarnetizacion;
  empresa: EmpresaCarnetizacion | null;
  puedeEditar: boolean;
  onCerrar: () => void;
  onImprimir: () => void;
}) {
  const router = useRouter();
  const guardados: Campos = { nombre: persona.datos.nombre, apellidos: persona.datos.apellidos, puesto: persona.datos.puesto, departamento: persona.datos.departamento };
  const [campos, setCampos] = useState<Campos>(guardados);
  const [error, setError] = useState<string | null>(null);
  const [guardando, startGuardar] = useTransition();
  const [fotoChica, setFotoChica] = useState<{ ancho: number; alto: number } | null>(null);
  const sucio = (Object.keys(campos) as (keyof Campos)[]).some((k) => campos[k].trim() !== guardados[k]);
  const igualAgenda = (Object.keys(campos) as (keyof Campos)[]).every((k) => campos[k].trim() === persona.agenda[k]);

  const fotoUrl = persona.datos.fotoUrl;
  useEffect(() => {
    if (!fotoUrl) return;
    let vigente = true;
    const img = new Image();
    img.onload = () => {
      if (!vigente) return;
      setFotoChica(img.naturalWidth < MIN_FOTO.ancho || img.naturalHeight < MIN_FOTO.alto ? { ancho: img.naturalWidth, alto: img.naturalHeight } : null);
    };
    img.src = fotoUrl;
    return () => {
      vigente = false;
    };
  }, [fotoUrl]);

  const empresaNombre = empresa?.nombre ?? persona.contacto.empresa ?? "Sánchez Business & Corp";
  const texto = useMemo(() => ({ nombre: campos.nombre.trim(), apellidos: campos.apellidos.trim(), puesto: campos.puesto.trim(), departamento: campos.departamento.trim() }), [campos]);
  const avisos: AvisoCarnet[] = [
    ...avisosDatos({ ...persona.datos, ...texto }),
    ...avisosEscena({ texto, fotoUrl, empresa: empresaNombre, marca: persona.marca, opcion: persona.opcion, logo: empresa?.logo ?? null }),
  ];

  function guardar() {
    setError(null);
    startGuardar(async () => {
      const r = await guardarAjustesPersona(persona.id, campos);
      if (r.error) {
        setError(r.error);
        return;
      }
      mostrarGuardado();
      router.refresh();
    });
  }

  const estado = ESTADOS_CARNET[persona.estado];
  const campo = (clave: keyof Campos, etiqueta: string) => (
    <label className="block space-y-1">
      <span className="flex items-baseline justify-between gap-2 text-xs font-medium text-muted-foreground">
        {etiqueta}
        {campos[clave].trim() !== persona.agenda[clave] && <span className="font-normal text-[#036E6C] dark:text-[#5FD6D4]">ajustado</span>}
      </span>
      <input
        value={campos[clave]}
        onChange={(e) => setCampos((c) => ({ ...c, [clave]: e.target.value }))}
        disabled={!puedeEditar}
        maxLength={120}
        placeholder={persona.agenda[clave] || "—"}
        className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm disabled:opacity-70"
      />
    </label>
  );

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta={`Carnet de ${persona.datos.nombre} ${persona.datos.apellidos}`}>
      <div className="border-b px-5 pt-5 pb-4 pr-12">
        <h2 className="text-lg leading-tight font-semibold">
          {persona.datos.nombre} {persona.datos.apellidos}
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {empresaNombre} · {NOMBRES_OPCION[persona.opcion]}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Insignia tono={TONO[estado.tono]}>{estado.label}</Insignia>
          {persona.ultimaEmision && (
            <span>
              Último: {fecha(persona.ultimaEmision)} · {persona.totalEmitidos} {persona.totalEmitidos === 1 ? "emitido" : "emitidos"}
            </span>
          )}
        </div>
      </div>

      <div className="space-y-5 px-5 py-5">
        <div className="flex justify-center rounded-xl bg-muted/60 p-4">
          <CarnetPreview
            texto={texto}
            fotoUrl={fotoUrl}
            empresa={empresaNombre}
            marca={persona.marca}
            opcion={persona.opcion}
            logo={empresa?.logo ?? null}
            className="h-auto w-full max-w-[280px] rounded-[10px] shadow-md ring-1 ring-black/5"
          />
        </div>

        {(avisos.length > 0 || fotoChica || empresa?.avisoLogo) && (
          <ul className="space-y-1.5" aria-label="Avisos">
            {avisos.map((a) => (
              <Aviso key={a}>{TEXTO_AVISO[a]}</Aviso>
            ))}
            {fotoChica && (
              <Aviso>
                Foto de baja resolución ({fotoChica.ancho} × {fotoChica.alto} px): puede verse borrosa. Se recomienda al menos {MIN_FOTO.ancho} × {MIN_FOTO.alto} px.
              </Aviso>
            )}
            {empresa?.avisoLogo && <Aviso>{empresa.avisoLogo}</Aviso>}
          </ul>
        )}

        <section className="space-y-3" aria-labelledby="texto-carnet">
          <div className="flex items-center justify-between gap-2">
            <h3 id="texto-carnet" className="text-sm font-semibold">
              Texto del carnet
            </h3>
            {puedeEditar && (
              <button
                type="button"
                onClick={() => setCampos({ ...persona.agenda })}
                disabled={igualAgenda}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#036E6C] hover:underline disabled:pointer-events-none disabled:opacity-40 dark:text-[#5FD6D4]"
              >
                <RotateCcw className="size-3.5" aria-hidden />
                Restaurar desde la Agenda
              </button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Viene de la Agenda. Puedes acortar un nombre largo o ajustar cómo se lee el puesto solo en el carnet; la Agenda no cambia.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {campo("nombre", "Nombre(s)")}
            {campo("apellidos", "Apellidos")}
            {campo("puesto", "Puesto")}
            {campo("departamento", "Departamento")}
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          {puedeEditar && (
            <div className="flex justify-end gap-2">
              {sucio && (
                <Button variant="outline" size="sm" onClick={() => setCampos(guardados)} disabled={guardando}>
                  Descartar
                </Button>
              )}
              <Button size="sm" onClick={guardar} disabled={!sucio || guardando}>
                {guardando ? "Guardando…" : "Guardar cambios"}
              </Button>
            </div>
          )}
        </section>
      </div>

      <div className="sticky bottom-0 mt-auto flex flex-wrap justify-end gap-2 border-t bg-background px-5 py-3">
        <a
          href={urlPdfCarnets([persona.id])}
          target="_blank"
          rel="noopener"
          className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium hover:bg-muted", sucio && "pointer-events-none opacity-50")}
          aria-disabled={sucio}
          title={sucio ? "Guarda los cambios antes de generar el PDF" : "Ver el PDF sin registrar la emisión"}
        >
          <FileText className="size-4" aria-hidden />
          Vista previa PDF
        </a>
        {puedeEditar && (
          <Button size="sm" className="gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={onImprimir} disabled={sucio} title={sucio ? "Guarda los cambios antes de imprimir" : undefined}>
            <Printer className="size-4" aria-hidden />
            Imprimir y registrar
          </Button>
        )}
      </div>
    </Panel>
  );
}

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </li>
  );
}
