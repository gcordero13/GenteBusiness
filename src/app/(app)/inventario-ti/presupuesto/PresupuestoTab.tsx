"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Download, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { toCsv } from "@/lib/csv";
import {
  calcularPresupuesto,
  filasCsvPresupuesto,
  titularDe,
  type EntradaPresupuesto,
  type FilaPresupuesto,
  type ModoGrupo,
  type PersonaRef,
  type Titular,
} from "@/lib/inventario/presupuesto";
import { formatoRD } from "@/lib/inventario/valor";
import type { PropsPestanaCostos } from "../costos/props";
import { guardarAjustesCostos } from "../costos/actions";
import { cargarPresupuesto, type DatosPresupuesto } from "./actions";

// Presupuesto (user, 2026-12-01, as in the mockup): today's recurring IT
// spending (lines, licenses, services) and next year's budget = that
// spending + the adjustment % + replacing the equipment that reaches its
// useful life. Anyone may try another rate or adjustment here; only
// "Administrar" saves them for everyone.

const MODOS: { modo: ModoGrupo; label: string }[] = [
  { modo: "departamento", label: "Por departamento" },
  { modo: "empresa", label: "Por empresa" },
  { modo: "persona", label: "Por persona" },
];

const ENCABEZADO_GRUPO: Record<ModoGrupo, string> = { departamento: "Departamento", empresa: "Empresa", persona: "Persona" };

const ENTERO = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const numero = (n: number) => ENTERO.format(n);

function Kpi({ titulo, valor, nota, destacado }: { titulo: string; valor: string; nota: string; destacado?: boolean }) {
  return (
    <div className={cn("rounded-xl border bg-card px-3.5 py-3 shadow-sm", destacado && "border-[#04B1AF] ring-1 ring-[#04B1AF]")}>
      <span className="block text-xs text-muted-foreground">{titulo}</span>
      <span className={cn("block text-2xl font-semibold tabular-nums", destacado && "text-[#036E6C] dark:text-[#5fd6c6]")}>{valor}</span>
      <span className="block truncate text-xs text-muted-foreground">{nota}</span>
    </div>
  );
}

/** A number typed with commas or nothing; falls back to the saved value so the table never shows NaN. */
function leerNumero(texto: string, defecto: number): number {
  const n = Number(texto.replace(/,/g, "").trim());
  return texto.trim() && Number.isFinite(n) ? n : defecto;
}

export function PresupuestoTab({ permisos, contactos, activos, empresas }: PropsPestanaCostos) {
  const [datos, setDatos] = useState<DatosPresupuesto | null | undefined>(undefined);
  const [modo, setModo] = useState<ModoGrupo>("departamento");
  const [tasa, setTasa] = useState("");
  const [ajuste, setAjuste] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  useEffect(() => {
    let vivo = true;
    cargarPresupuesto().then((d) => {
      if (!vivo) return;
      setDatos(d);
      if (d) {
        setTasa(String(d.ajustes.tasaUsd));
        setAjuste(String(d.ajustes.ajustePct));
      }
    });
    return () => {
      vivo = false;
    };
  }, []);

  const tasaUsd = leerNumero(tasa, datos?.ajustes.tasaUsd ?? 0);
  const ajustePct = leerNumero(ajuste, datos?.ajustes.ajustePct ?? 0);

  // People and equipment come from the inventory page; the budget only needs
  // to know whose each cost is.
  const entrada = useMemo((): Omit<EntradaPresupuesto, "tasaUsd" | "ajustePct"> | null => {
    if (!datos) return null;
    const empresa = new Map(empresas.map((e) => [e.id, e.nombre]));
    const nombreEmpresa = (id: string | null) => (id ? (empresa.get(id) ?? null) : null);
    const personas = new Map<string, PersonaRef>(contactos.map((c) => [c.id, { nombre: c.nombre, departamento: c.departamento, empresa: c.empresa }]));
    const activoDe = new Map(activos.map((a) => [a.id, a]));
    const titularActivo = (a: (typeof activos)[number]) => titularDe({ contactoId: a.contactoId, puesto: a.puesto, empresa: a.empresa }, personas);

    return {
      anio: datos.anio,
      lineas: datos.lineas.map((l) => ({
        estado: l.estado,
        precio: l.precio,
        moneda: l.moneda,
        titular: titularDe({ contactoId: l.contactoId, puesto: l.puesto, empresa: nombreEmpresa(l.empresaId) }, personas),
      })),
      licencias: datos.licencias.map((l) => ({
        ...l,
        empresa: nombreEmpresa(l.empresaId),
        asignaciones: l.asignaciones.map((a): Titular => {
          if (a.contactoId) return titularDe({ contactoId: a.contactoId, empresa: nombreEmpresa(l.empresaId) }, personas);
          // A device seat follows whoever holds the device; a device in the
          // warehouse (or only an account) is still a seat in use, not spare.
          const equipo = a.activoId ? activoDe.get(a.activoId) : undefined;
          const t = equipo ? titularActivo(equipo) : null;
          return t && t.tipo !== "sin_asignar" ? t : { tipo: "compartido", empresa: equipo?.empresa ?? nombreEmpresa(l.empresaId) };
        }),
      })),
      servicios: datos.servicios.map((s) => ({ ...s, empresa: nombreEmpresa(s.empresaId) })),
      activos: activos.map((a) => ({ costo: a.costo, fechaCompra: a.fechaCompra, vidaUtilMeses: a.vidaUtilMeses, estado: a.estado, titular: titularActivo(a) })),
    };
  }, [datos, contactos, activos, empresas]);

  const presupuesto = useMemo(
    () => (entrada ? calcularPresupuesto({ ...entrada, tasaUsd, ajustePct }, modo) : null),
    [entrada, tasaUsd, ajustePct, modo],
  );

  if (datos === undefined) return <p className="text-sm text-muted-foreground">Calculando el presupuesto…</p>;
  if (datos === null || !presupuesto) return <p className="text-sm text-muted-foreground">No tienes acceso al presupuesto.</p>;

  const actual = presupuesto;
  const { total, filas, anioPresupuesto: y } = actual;
  const maximo = Math.max(1, ...filas.map((f) => f.presupuesto));
  const cambiado = tasaUsd !== datos.ajustes.tasaUsd || ajustePct !== datos.ajustes.ajustePct;

  function guardar() {
    setError(null);
    if (tasaUsd <= 0) return setError("La tasa del dólar debe ser mayor que 0.");
    iniciar(async () => {
      const r = await guardarAjustesCostos({ tasaUsd, ajustePct });
      if (r.error) return setError(r.error);
      mostrarGuardado("Tasa y ajuste guardados");
      setDatos((d) => (d ? { ...d, ajustes: { tasaUsd, ajustePct } } : d));
    });
  }

  function exportar() {
    const csv = toCsv(filasCsvPresupuesto(actual));
    // The BOM makes Excel read the accents (Gestión, Compartido / ubicación) right.
    const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `presupuesto-ti-${y}-${modo}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const celdas = (f: FilaPresupuesto) => [f.lineasMes, f.licenciasMes, f.serviciosMes, f.totalMes, f.anualActual, f.recurrenteProximo, f.reposicion];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Kpi titulo="Gasto mensual recurrente" valor={formatoRD(total.totalMes)} nota="Líneas + licencias + servicios" />
        <Kpi titulo="Gasto anual actual" valor={formatoRD(total.anualActual)} nota="Lo recurrente durante 12 meses" />
        <Kpi titulo={`Reposición ${y}`} valor={formatoRD(total.reposicion)} nota={`${total.nReposicion} ${total.nReposicion === 1 ? "equipo cumple" : "equipos cumplen"} su vida útil`} />
        <Kpi titulo={`Presupuesto ${y}`} valor={formatoRD(total.presupuesto)} nota={`Recurrente +${numero(ajustePct)} % + reposición`} destacado />
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div role="group" aria-label="Agrupar" className="flex gap-0.5 rounded-xl bg-muted p-1">
          {MODOS.map((m) => (
            <button
              key={m.modo}
              type="button"
              aria-pressed={modo === m.modo}
              onClick={() => setModo(m.modo)}
              className={cn(
                "inline-flex h-7 items-center rounded-lg px-3 text-sm transition-colors",
                modo === m.modo ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        <label className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Tasa US$</span>
          <input value={tasa} onChange={(e) => setTasa(e.target.value)} inputMode="decimal" className="h-9 w-24 rounded-lg border border-input bg-background px-2.5 text-sm tabular-nums" />
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Ajuste %</span>
          <input value={ajuste} onChange={(e) => setAjuste(e.target.value)} inputMode="decimal" className="h-9 w-20 rounded-lg border border-input bg-background px-2.5 text-sm tabular-nums" />
        </label>
        {permisos.administrar ? (
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={guardar} disabled={pendiente || !cambiado}>
            <Save className="size-4" aria-hidden />
            {pendiente ? "Guardando…" : "Guardar tasa y ajuste"}
          </Button>
        ) : (
          cambiado && <span className="pb-2 text-xs text-muted-foreground">Solo para esta vista; no se guarda.</span>
        )}
        <Button size="sm" className="ml-auto h-9 gap-1.5 bg-[#036E6C] text-white hover:bg-[#036E6C]/90" onClick={exportar}>
          <Download className="size-4" aria-hidden />
          Exportar CSV
        </Button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">{ENCABEZADO_GRUPO[modo]}</th>
              <th className="px-3 py-2 text-right font-medium">Líneas / mes</th>
              <th className="px-3 py-2 text-right font-medium">Licencias / mes</th>
              <th className="px-3 py-2 text-right font-medium">Servicios / mes</th>
              <th className="px-3 py-2 text-right font-medium">Total / mes</th>
              <th className="px-3 py-2 text-right font-medium">Anual actual</th>
              <th className="px-3 py-2 text-right font-medium">Recurrente {y}</th>
              <th className="px-3 py-2 text-right font-medium">Reposición {y}</th>
              <th className="px-3 py-2 text-right font-medium">Presupuesto {y}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filas.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-8 text-center text-muted-foreground">
                  Todavía no hay costos registrados ni equipos por reponer.
                </td>
              </tr>
            )}
            {filas.map((f) => (
              <tr key={f.grupo}>
                <td className="px-3 py-2 font-medium">{f.grupo}</td>
                {celdas(f).map((n, i) => (
                  <td key={i} className={cn("px-3 py-2 text-right tabular-nums", n === 0 && "text-muted-foreground")}>
                    {numero(n)}
                    {i === 6 && f.nReposicion > 0 && <span className="block text-[11px] text-muted-foreground">{f.nReposicion} eq.</span>}
                  </td>
                ))}
                <td className="px-3 py-2 text-right">
                  <span className="block font-semibold tabular-nums">{numero(f.presupuesto)}</span>
                  <span className="mt-1 ml-auto block h-1.5 w-28 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <span className="block h-full rounded-full bg-[#04B1AF]" style={{ width: `${(f.presupuesto / maximo) * 100}%` }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          {filas.length > 0 && (
            <tfoot className="border-t-2 bg-muted/40 font-semibold">
              <tr>
                <td className="px-3 py-2">Total</td>
                {celdas(total).map((n, i) => (
                  <td key={i} className="px-3 py-2 text-right tabular-nums">
                    {numero(n)}
                  </td>
                ))}
                <td className="px-3 py-2 text-right text-[#036E6C] tabular-nums dark:text-[#5fd6c6]">{numero(total.presupuesto)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Montos en RD$. Los costos en dólares se convierten a la tasa indicada; los pagos únicos no son recurrentes. La reposición incluye los equipos en uso o en almacén cuya fecha de compra más su vida útil
        llega antes del 31 de diciembre de {y}.
      </p>
    </div>
  );
}
