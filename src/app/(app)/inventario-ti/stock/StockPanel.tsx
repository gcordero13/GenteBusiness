"use client";

import { useMemo, useState, useTransition } from "react";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Pencil, Printer, Scale, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { MONEDAS } from "@/lib/inventario/costos";
import { sinAcentos } from "@/lib/inventario/lista";
import { costoReposicion, estadoStock, MOVIMIENTOS, reposicionSugerida, type DatosStock, type ItemStock } from "@/lib/inventario/stock";
import { formatoRD } from "@/lib/inventario/valor";
import { avisoConsumible, consumoDelAlmacen, opcionesModelos, textoColorTipo } from "@/lib/inventario/tonerModelo";
import type { Contacto, PermisosInventario } from "@/lib/inventario/tipos";
import { cn } from "@/lib/utils";
import { Avatar, fecha, Insignia, Panel } from "../piezas";
import { ajustarStock, asignarAccesorio, devolverAccesorio, registrarEntrada, registrarSalida } from "./actions";
import { AsignarImpresora, UsosImpresoras } from "./AsignarImpresora";

const CAMPO = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";
const BOTON = "bg-[#036E6C] text-white hover:bg-[#036E6C]/90";

type Accion = "entrada" | "salida" | "asignar" | "ajuste" | "impresora";

function Dato({ etiqueta, valor }: { etiqueta: string; valor: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm">{valor || <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

function Etiquetado({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{etiqueta}</span>
      {children}
    </label>
  );
}

const enteroPositivo = (s: string) => {
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : null;
};

// The item's drawer: details, quick moves and, for accessories, who holds
// them. Every move reloads the tab so KPIs, badge and history stay in step.
export function StockPanel({
  item,
  datos,
  contactos,
  permisos,
  onCerrar,
  onCambio,
  onEditar,
  onElegirModelo,
}: {
  item: ItemStock;
  datos: DatosStock;
  contactos: Contacto[];
  permisos: PermisosInventario;
  onCerrar: () => void;
  onCambio: () => Promise<unknown>;
  onEditar: () => void;
  /** "Elegir el modelo" of the warning: the edit form with the models standing out. */
  onElegirModelo?: () => void;
}) {
  const esAccesorio = item.tipo === "accesorio";
  const tenencias = useMemo(() => datos.asignaciones.filter((a) => a.itemId === item.id), [datos.asignaciones, item.id]);
  const asignados = tenencias.reduce((s, a) => s + a.cantidad, 0);
  const e = estadoStock(item, asignados);
  const sugerida = reposicionSugerida(item, asignados);
  const costoSugerida = costoReposicion(item, asignados, datos.tasaUsd);
  const movimientos = datos.movimientos.filter((m) => m.itemId === item.id).slice(0, 20);
  // Toner por modelo: the printers of its models plus the exceptions linked to it.
  const consumo = useMemo(() => (esAccesorio ? null : consumoDelAlmacen(datos)), [datos, esAccesorio]);
  const usos = consumo?.usos.get(item.id) ?? [];
  const choques = consumo?.choques.get(item.id) ?? [];
  const aviso = consumo ? avisoConsumible(item, consumo.conocidos) : null;
  const modelos = consumo ? opcionesModelos(consumo.conocidos, item.modelosImpresora).filter((m) => (item.modelosImpresora ?? []).includes(m.clave)) : [];
  const ubicacion = datos.ubicaciones.find((u) => u.id === item.ubicacionId)?.nombre;
  // Only people still working here can receive anything.
  const activos = useMemo(() => contactos.filter((c) => c.activo), [contactos]);

  const [accion, setAccion] = useState<Accion | null>(null);
  const [cantidad, setCantidad] = useState("1");
  const [detalle, setDetalle] = useState("");
  const [personaId, setPersonaId] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function abrir(a: Accion) {
    setAccion((v) => (v === a ? null : a));
    setCantidad(a === "ajuste" ? String(item.total) : "1");
    setDetalle("");
    setPersonaId("");
    setBusqueda("");
    setError(null);
  }

  const n = enteroPositivo(cantidad);
  // Entradas have no ceiling; anything that hands units out can't exceed what's available.
  const excede = n !== null && (accion === "salida" || accion === "asignar") && n > e.disponibles;
  const candidatos = useMemo(() => {
    const t = sinAcentos(busqueda.trim());
    if (!t) return [];
    return activos.filter((c) => sinAcentos(`${c.nombre} ${c.email ?? ""} ${c.departamento ?? ""}`).includes(t)).slice(0, 6);
  }, [activos, busqueda]);
  const persona = activos.find((c) => c.id === personaId);

  function ejecutar() {
    setError(null);
    if (accion === "ajuste") {
      const total = Number(cantidad);
      if (!Number.isInteger(total) || total < 0) return setError("El total debe ser un número entero.");
      if (!detalle.trim()) return setError("Escribe el motivo del ajuste.");
      return correr(() => ajustarStock(item.id, total, detalle), "Stock ajustado");
    }
    if (n === null) return setError("La cantidad debe ser un número entero mayor que 0.");
    if (excede) return setError(`Solo hay ${e.disponibles} disponibles.`);
    if (accion === "entrada") return correr(() => registrarEntrada(item.id, n, detalle), "Entrada registrada");
    if (accion === "salida") return correr(() => registrarSalida(item.id, n, detalle, personaId || null), "Salida registrada");
    if (accion === "asignar") {
      if (!personaId) return setError("Elige a la persona.");
      return correr(() => asignarAccesorio(item.id, personaId, n, detalle), "Accesorio asignado");
    }
  }

  function correr(fn: () => Promise<{ error?: string }>, ok: string) {
    iniciar(async () => {
      const r = await fn();
      if (r.error) return setError(r.error);
      mostrarGuardado(ok);
      setAccion(null);
      await onCambio();
    });
  }

  function devolver(id: string, nombre: string) {
    if (!window.confirm(`¿Registrar que ${nombre} devolvió este accesorio?`)) return;
    iniciar(async () => {
      const r = await devolverAccesorio(id);
      if (r.error) return setError(r.error);
      mostrarGuardado("Devolución registrada");
      await onCambio();
    });
  }

  const subtitulo = [item.modelo, item.compatibleCon && `Compatible con ${item.compatibleCon}`, item.categoria].filter(Boolean).join(" · ");

  return (
    <Panel abierto onCerrar={onCerrar} etiqueta={`Detalle de ${item.nombre}`}>
      <div className="border-b px-5 py-4 pr-12">
        <DialogTitle className="text-base font-semibold">
          {item.nombre}
          {!item.activo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(inactivo)</span>}
        </DialogTitle>
        <DialogDescription className="text-xs">{subtitulo || (esAccesorio ? "Accesorio" : "Consumible")}</DialogDescription>
      </div>

      <div className="space-y-5 px-5 py-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          {esAccesorio ? (
            <>
              <Cifra titulo="Total" valor={item.total} />
              <Cifra titulo="Asignados" valor={asignados} />
              <Cifra titulo="Disponibles" valor={e.disponibles} />
            </>
          ) : (
            <>
              <Cifra titulo="Disponibles" valor={e.disponibles} />
              <Cifra titulo="Mínimo" valor={item.minimo} />
              <div className="flex items-center justify-center rounded-xl border px-2 py-2">
                <Insignia tono={e.tono}>{e.label}</Insignia>
              </div>
            </>
          )}
        </div>
        {esAccesorio && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Insignia tono={e.tono}>{e.label}</Insignia> Mínimo {item.minimo}
          </p>
        )}
        {aviso && (
          <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm dark:border-amber-900/60 dark:bg-amber-950/40">
            <AlertTriangle className="size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
            <span className="min-w-0 flex-1 basis-56">
              <span className="block font-medium text-amber-900 dark:text-amber-200">
                {aviso.tipo === "sin_modelo" ? "No coincide con ninguna impresora — elige el modelo" : "Falta el color o el tipo"}
              </span>
              <span className="block text-xs text-amber-900/80 dark:text-amber-300/80">
                {aviso.tipo === "sin_color"
                  ? "Elige su color (o el tipo, si es monocromático) para saber qué cartucho reemplaza."
                  : aviso.sugerencias.length > 0
                    ? `¿Es ${aviso.sugerencias.map((m) => m.etiqueta).join(" o ")}?`
                    : "Ninguno de sus modelos es el de una impresora monitoreada."}
              </span>
            </span>
            {permisos.editar && (
              <Button size="sm" variant="outline" className="h-7 border-amber-300 bg-background text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:text-amber-200" onClick={onElegirModelo ?? onEditar}>
                {aviso.tipo === "sin_modelo" ? "Elegir el modelo" : "Elegir el color"}
              </Button>
            )}
          </div>
        )}
        {sugerida > 0 && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm dark:border-amber-900/60 dark:bg-amber-950/40">
            Reposición sugerida: <strong>{sugerida}</strong> {item.unidad}
            {costoSugerida > 0 && <> · ≈ {formatoRD(costoSugerida)}</>}
          </p>
        )}

        {permisos.editar && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={accion === "entrada" ? "default" : "outline"} className="gap-1.5" onClick={() => abrir("entrada")}>
                <ArrowDownToLine className="size-4" aria-hidden />
                Entrada
              </Button>
              <Button size="sm" variant={accion === "salida" ? "default" : "outline"} className="gap-1.5" onClick={() => abrir("salida")}>
                <ArrowUpFromLine className="size-4" aria-hidden />
                Salida
              </Button>
              {esAccesorio && item.activo && (
                <Button size="sm" variant={accion === "asignar" ? "default" : "outline"} className="gap-1.5" onClick={() => abrir("asignar")}>
                  <UserPlus className="size-4" aria-hidden />
                  Asignar a persona
                </Button>
              )}
              {!esAccesorio && item.activo && (
                <Button size="sm" variant={accion === "impresora" ? "default" : "outline"} className="gap-1.5" onClick={() => abrir("impresora")}>
                  <Printer className="size-4" aria-hidden />
                  Asignar a impresora
                </Button>
              )}
              {permisos.administrar && (
                <Button size="sm" variant={accion === "ajuste" ? "default" : "outline"} className="gap-1.5" onClick={() => abrir("ajuste")}>
                  <Scale className="size-4" aria-hidden />
                  Ajustar
                </Button>
              )}
              <Button size="sm" variant="ghost" className="gap-1.5" onClick={onEditar}>
                <Pencil className="size-4" aria-hidden />
                Editar
              </Button>
            </div>

            {accion === "impresora" && (
              <AsignarImpresora
                item={item}
                items={datos.items}
                nombreItem={(id) => datos.items.find((i) => i.id === id)?.nombre}
                onCancelar={() => setAccion(null)}
                onAsignado={async () => {
                  setAccion(null);
                  await onCambio();
                }}
              />
            )}
            {accion && accion !== "impresora" && (
              <div className="space-y-2.5 rounded-xl border bg-muted/30 p-3">
                {accion === "asignar" && (
                  <div className="space-y-1.5">
                    {persona ? (
                      <div className="flex items-center gap-2 text-sm">
                        <Avatar nombre={persona.nombre} />
                        <span className="flex-1 font-medium">{persona.nombre}</span>
                        <Button size="sm" variant="ghost" onClick={() => setPersonaId("")}>
                          Cambiar
                        </Button>
                      </div>
                    ) : (
                      <>
                        <Etiquetado etiqueta="Buscar persona">
                          <input className={CAMPO} value={busqueda} onChange={(ev) => setBusqueda(ev.target.value)} placeholder="Nombre, correo o departamento" />
                        </Etiquetado>
                        {candidatos.length > 0 && (
                          <ul className="divide-y rounded-lg border bg-background">
                            {candidatos.map((c) => (
                              <li key={c.id}>
                                <button type="button" className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm hover:bg-muted/50" onClick={() => setPersonaId(c.id)}>
                                  <Avatar nombre={c.nombre} className="size-6 text-[9px]" />
                                  <span className="min-w-0 flex-1 truncate">{c.nombre}</span>
                                  {c.departamento && <span className="truncate text-xs text-muted-foreground">{c.departamento}</span>}
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {busqueda.trim() && candidatos.length === 0 && <p className="text-xs text-muted-foreground">Ninguna persona activa coincide.</p>}
                      </>
                    )}
                  </div>
                )}
                {accion === "salida" && !esAccesorio && (
                  <Etiquetado etiqueta="Entregado a (opcional)">
                    <select className={CAMPO} value={personaId} onChange={(ev) => setPersonaId(ev.target.value)}>
                      <option value="">Nadie en particular</option>
                      {activos.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  </Etiquetado>
                )}
                <Etiquetado etiqueta={accion === "ajuste" ? "Nuevo total" : "Cantidad"}>
                  <input className={CAMPO} value={cantidad} onChange={(ev) => setCantidad(ev.target.value)} inputMode="numeric" />
                </Etiquetado>
                <Etiquetado etiqueta={accion === "ajuste" ? "Motivo" : "Detalle"}>
                  <input
                    className={CAMPO}
                    value={detalle}
                    onChange={(ev) => setDetalle(ev.target.value)}
                    placeholder={
                      accion === "entrada"
                        ? "Compra, factura, donación…"
                        : accion === "salida"
                          ? esAccesorio
                            ? "Dañado, perdido, descartado…"
                            : "Impresora, área…"
                          : accion === "ajuste"
                            ? "Conteo físico…"
                            : "Opcional"
                    }
                  />
                </Etiquetado>
                {excede && <p className="text-xs text-red-600">Solo hay {e.disponibles} disponibles.</p>}
                {accion === "salida" && esAccesorio && <p className="text-xs text-muted-foreground">Para lo que tiene una persona usa Devolver.</p>}
                {error && <p className="text-sm text-red-600">{error}</p>}
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setAccion(null)} disabled={pendiente}>
                    Cancelar
                  </Button>
                  <Button size="sm" className={BOTON} onClick={ejecutar} disabled={pendiente || excede || (accion === "asignar" && !personaId)}>
                    {accion === "entrada" ? "Registrar entrada" : accion === "salida" ? "Registrar salida" : accion === "asignar" ? "Asignar" : "Guardar ajuste"}
                  </Button>
                </div>
              </div>
            )}
            {!accion && error && <p className="text-sm text-red-600">{error}</p>}
          </div>
        )}

        {esAccesorio && (
          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold">Lo tienen ({asignados})</h3>
            {tenencias.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nadie tiene este accesorio asignado.</p>
            ) : (
              <ul className="divide-y rounded-xl border">
                {tenencias.map((a) => (
                  <li key={a.id} className="flex items-center gap-2.5 px-3 py-2">
                    <Avatar nombre={a.persona} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.persona}</span>
                      <span className="block text-xs text-muted-foreground">
                        {a.cantidad} {item.unidad} · desde {fecha(a.entregadoAt)}
                      </span>
                    </span>
                    {permisos.editar && (
                      <Button size="sm" variant="outline" aria-label={`Devolver ${a.persona}`} onClick={() => devolver(a.id, a.persona)} disabled={pendiente}>
                        Devolver
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <UsosImpresoras item={item} usos={usos} choques={choques} puedeEditar={permisos.editar} onCambio={onCambio} />

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold">Detalles</h3>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            <Dato etiqueta="Categoría" valor={item.categoria} />
            <Dato etiqueta="Unidad" valor={item.unidad} />
            <Dato etiqueta="Modelo" valor={item.modelo} />
            <Dato etiqueta="Compatible con" valor={item.compatibleCon} />
            {!esAccesorio && (
              <>
                <Dato etiqueta="Modelos de impresora" valor={modelos.length > 0 ? modelos.map((m) => m.etiqueta).join(", ") : null} />
                <Dato etiqueta="Color · tipo" valor={textoColorTipo(item)} />
              </>
            )}
            <Dato
              etiqueta="Costo unitario"
              valor={item.costoUnitario !== null ? `${MONEDAS[item.moneda]} ${item.costoUnitario.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : null}
            />
            <Dato etiqueta="Ubicación" valor={ubicacion} />
            <Dato etiqueta="Proveedor" valor={item.proveedor} />
          </dl>
          {item.notas && <p className="text-sm whitespace-pre-line text-muted-foreground">{item.notas}</p>}
        </section>

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold">Movimientos</h3>
          {movimientos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin movimientos todavía.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {movimientos.map((m) => (
                <li key={m.id} className="flex items-start gap-2">
                  <span className={cn("w-10 shrink-0 text-right font-semibold tabular-nums", m.cantidad > 0 ? "text-emerald-700 dark:text-emerald-400" : m.cantidad < 0 ? "text-red-600 dark:text-red-400" : "")}>
                    {m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad < 0 ? `−${-m.cantidad}` : "0"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block">
                      <span className="font-medium">{MOVIMIENTOS[m.tipo]}</span>
                      {m.persona && ` · ${m.persona}`}
                      {m.detalle && <span className="text-muted-foreground"> · {m.detalle}</span>}
                      {m.sinExistencia && (
                        <span className="ml-1.5 inline-flex rounded-full bg-amber-100 px-1.5 py-px align-middle text-[11px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                          Sin existencia
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {fecha(m.createdAt)}
                      {m.quien && ` · ${m.quien}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Panel>
  );
}

function Cifra({ titulo, valor }: { titulo: string; valor: number }) {
  return (
    <div className="rounded-xl border px-2 py-2">
      <span className="block text-xs text-muted-foreground">{titulo}</span>
      <span className="block text-xl font-semibold tabular-nums">{valor}</span>
    </div>
  );
}
