"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { Download, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { toCsv } from "@/lib/csv";
import {
  calcularPresupuesto,
  filasCsvCapex,
  filasCsvOpex,
  titularDe,
  type EntradaPresupuesto,
  type FilaOpex,
  type ModoGrupo,
  type PersonaRef,
  type Titular,
} from "@/lib/inventario/presupuesto";
import { formatoRD } from "@/lib/inventario/valor";
import type { PropsPestanaCostos } from "../costos/props";
import { guardarAjustesCostos } from "../costos/actions";
import { ajustarReposicion, borrarCapexItem, cargarPresupuesto, type DatosPresupuesto } from "./actions";
import { CapexVista, type CambioReposicion } from "./CapexVista";

// Presupuesto (user, 2026-12-01): "el presupuesto se separa por el opex y el
// capex". OPEX = today's recurring IT spending (lines, licenses, services)
// projected to next year with the adjustment %; CAPEX = the equipment to buy
// next year (replacements by useful life + planned purchases). The year's
// budget is both. Anyone may try another rate or adjustment here; only
// "Administrar" saves them for everyone, and only "Editar" changes the CAPEX.

type Vista = "opex" | "capex";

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

function descargarCsv(filas: (string | number)[][], nombre: string) {
  // The BOM makes Excel read the accents (Gestión, Compartido / ubicación) right.
  const blob = new Blob(["﻿", toCsv(filas)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function PresupuestoTab({ permisos, contactos, activos, empresas }: PropsPestanaCostos) {
  const [datos, setDatos] = useState<DatosPresupuesto | null | undefined>(undefined);
  const [modo, setModo] = useState<ModoGrupo>("departamento");
  const [vista, setVista] = useState<Vista>("opex");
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

  // After a CAPEX change: fresh rows, but the rate and adjustment being tried stay.
  const recargar = useCallback(() => {
    cargarPresupuesto().then((d) => d && setDatos(d));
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
    const departamento = new Map(datos.departamentos.map((d) => [d.id, d]));
    const categoria = new Map(datos.categorias.map((c) => [c.id, c.nombre]));
    const modelo = new Map(datos.modelos.map((m) => [m.id, [m.fabricante, m.nombre].filter(Boolean).join(" ")]));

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
      activos: activos.map((a) => ({
        id: a.id,
        etiqueta: a.etiqueta,
        nombre: a.nombre,
        categoria: a.categoria,
        modelo: a.modelo,
        costo: a.costo,
        fechaCompra: a.fechaCompra,
        vidaUtilMeses: a.vidaUtilMeses,
        estado: a.estado,
        titular: titularActivo(a),
      })),
      ajustesReposicion: datos.ajustesReposicion,
      planificadas: datos.compras.map((c) => {
        const dep = c.departamentoId ? departamento.get(c.departamentoId) : undefined;
        return {
          id: c.id,
          descripcion: c.descripcion,
          categoria: c.categoriaId ? (categoria.get(c.categoriaId) ?? null) : null,
          modelo: c.modeloId ? (modelo.get(c.modeloId) ?? null) : null,
          cantidad: c.cantidad,
          costoUnitario: c.costoUnitario,
          moneda: c.moneda,
          departamento: dep?.nombre ?? null,
          // A department of one company is that company's purchase even if none was picked.
          empresa: nombreEmpresa(c.empresaId ?? dep?.empresaId ?? null),
          mes: c.mes,
          incluir: c.incluir,
          notas: c.notas,
        };
      }),
    };
  }, [datos, contactos, activos, empresas]);

  const presupuesto = useMemo(() => (entrada ? calcularPresupuesto({ ...entrada, tasaUsd, ajustePct }, modo) : null), [entrada, tasaUsd, ajustePct, modo]);

  const asignadoA = useMemo(() => new Map(activos.map((a) => [a.id, a.persona ?? a.puesto ?? a.ubicacion ?? "Sin asignar"])), [activos]);

  if (datos === undefined) return <p className="text-sm text-muted-foreground">Calculando el presupuesto…</p>;
  if (datos === null || !presupuesto) return <p className="text-sm text-muted-foreground">No tienes acceso al presupuesto.</p>;

  const { opex, capex, anioPresupuesto: y } = presupuesto;
  const maximo = Math.max(1, ...opex.filas.map((f) => f.opexProximo));
  const cambiado = tasaUsd !== datos.ajustes.tasaUsd || ajustePct !== datos.ajustes.ajustePct;
  const puedeEditarCapex = permisos.editar && datos.capexDisponible;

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

  // Optimistic: the replacement moves at once; it goes back if the server refuses.
  function ajustar(c: CambioReposicion) {
    if (!datos) return;
    setError(null);
    const antes = datos.ajustesReposicion;
    const otros = antes.filter((a) => a.activoId !== c.activoId);
    const nuevo = c.incluir && c.costoUnitario === null && !c.notas ? otros : [...otros, { ...c, moneda: "DOP" as const }];
    setDatos((d) => (d ? { ...d, ajustesReposicion: nuevo } : d));
    iniciar(async () => {
      const r = await ajustarReposicion({ anio: y, ...c });
      if (r.error) {
        setError(r.error);
        setDatos((d) => (d ? { ...d, ajustesReposicion: antes } : d));
        return;
      }
      mostrarGuardado(c.incluir ? "Reposición actualizada" : "Equipo excluido del CAPEX");
    });
  }

  function borrarCompra(id: string, descripcion: string) {
    if (!window.confirm(`¿Borrar la compra planificada "${descripcion}"?`)) return;
    setError(null);
    iniciar(async () => {
      const r = await borrarCapexItem(id);
      if (r.error) return setError(r.error);
      mostrarGuardado("Compra borrada");
      setDatos((d) => (d ? { ...d, compras: d.compras.filter((c) => c.id !== id) } : d));
    });
  }

  function exportar() {
    if (vista === "opex") descargarCsv(filasCsvOpex(opex), `presupuesto-ti-opex-${y}-${modo}.csv`);
    else descargarCsv(filasCsvCapex(capex), `presupuesto-ti-capex-${y}-${modo}.csv`);
  }

  const celdas = (f: FilaOpex) => [f.lineasMes, f.licenciasMes, f.serviciosMes, f.totalMes, f.anualActual];
  const unidades = capex.total.unidades;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Kpi titulo="OPEX mensual" valor={formatoRD(opex.total.totalMes)} nota="Recurrente: líneas + licencias + servicios" />
        <Kpi titulo={`OPEX ${y}`} valor={formatoRD(opex.total.opexProximo)} nota={`Anual con ajuste de +${numero(ajustePct)} %`} />
        <Kpi titulo={`CAPEX ${y}`} valor={formatoRD(capex.total.total)} nota={`${unidades} ${unidades === 1 ? "equipo" : "equipos"} por comprar`} />
        <Kpi titulo={`Presupuesto ${y}`} valor={formatoRD(presupuesto.total)} nota="OPEX + CAPEX" destacado />
      </div>

      <div role="group" aria-label="Vista del presupuesto" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 sm:inline-grid">
        {(
          [
            { v: "opex", label: "OPEX · gastos recurrentes" },
            { v: "capex", label: `CAPEX · compra de equipos ${y}` },
          ] as const
        ).map((o) => (
          <button
            key={o.v}
            type="button"
            aria-pressed={vista === o.v}
            onClick={() => setVista(o.v)}
            className={cn(
              "rounded-lg px-4 py-1.5 text-sm transition-colors",
              vista === o.v ? "bg-background font-semibold text-[#036E6C] shadow-sm dark:text-[#5fd6c6]" : "font-medium text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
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
        {vista === "opex" && (
          <label className="space-y-1">
            <span className="block text-xs font-medium text-muted-foreground">Ajuste %</span>
            <input value={ajuste} onChange={(e) => setAjuste(e.target.value)} inputMode="decimal" className="h-9 w-20 rounded-lg border border-input bg-background px-2.5 text-sm tabular-nums" />
          </label>
        )}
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

      {vista === "opex" ? (
        <>
          <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">{ENCABEZADO_GRUPO[modo]}</th>
                  <th className="px-3 py-2 text-right font-medium">Líneas / mes</th>
                  <th className="px-3 py-2 text-right font-medium">Licencias / mes</th>
                  <th className="px-3 py-2 text-right font-medium">Servicios / mes</th>
                  <th className="px-3 py-2 text-right font-medium">Total mensual</th>
                  <th className="px-3 py-2 text-right font-medium">Anual actual</th>
                  <th className="px-3 py-2 text-right font-medium">OPEX {y}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {opex.filas.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                      Todavía no hay costos recurrentes registrados.
                    </td>
                  </tr>
                )}
                {opex.filas.map((f) => (
                  <tr key={f.grupo}>
                    <td className="px-3 py-2 font-medium">{f.grupo}</td>
                    {celdas(f).map((n, i) => (
                      <td key={i} className={cn("px-3 py-2 text-right tabular-nums", n === 0 && "text-muted-foreground")}>
                        {numero(n)}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right">
                      <span className="block font-semibold tabular-nums">{numero(f.opexProximo)}</span>
                      <span className="mt-1 ml-auto block h-1.5 w-28 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <span className="block h-full rounded-full bg-[#04B1AF]" style={{ width: `${(f.opexProximo / maximo) * 100}%` }} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              {opex.filas.length > 0 && (
                <tfoot className="border-t-2 bg-muted/40 font-semibold">
                  <tr>
                    <td className="px-3 py-2">Total</td>
                    {celdas(opex.total).map((n, i) => (
                      <td key={i} className="px-3 py-2 text-right tabular-nums">
                        {numero(n)}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right text-[#036E6C] tabular-nums dark:text-[#5fd6c6]">{numero(opex.total.opexProximo)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Montos en RD$. Los costos en dólares se convierten a la tasa indicada; los pagos únicos no son recurrentes. El OPEX {y} es lo recurrente de 12 meses más el ajuste.
          </p>
        </>
      ) : (
        <>
          <CapexVista
            capex={capex}
            modo={modo}
            capexDisponible={datos.capexDisponible}
            puedeEditar={puedeEditarCapex}
            asignadoA={asignadoA}
            compras={datos.compras}
            catalogos={datos}
            empresas={empresas}
            onAjustar={ajustar}
            onBorrarCompra={borrarCompra}
            onCambio={recargar}
          />
          <p className="text-xs text-muted-foreground">
            Montos en RD$. La reposición incluye los equipos en uso, en reparación o en almacén cuya fecha de compra más su vida útil llega antes del 31 de diciembre de {y}, al costo
            de compra salvo que TI estime otro; los ya vencidos cuentan en enero.
          </p>
        </>
      )}
    </div>
  );
}
