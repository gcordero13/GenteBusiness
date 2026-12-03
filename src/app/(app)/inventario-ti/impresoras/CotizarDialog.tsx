"use client";

import { useMemo, useState, useTransition } from "react";
import { CheckCircle2, Mail, MessageCircle, RotateCcw, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import {
  agruparPorProveedor,
  claveSuministro,
  correoValido,
  enlaceWhatsApp,
  estadoSuministro,
  mensajeCotizacion,
  whatsappValido,
  zonaImpresora,
  type CanalCotizacion,
  type DatosImpresoras,
  type Proveedor,
  type Suministro,
} from "@/lib/inventario/impresoras";
import { asignarProveedor, crearCotizacion } from "./actions";
import { BOTON_PRIMARIO, CAMPO, Muestra, formatoWhatsApp } from "./piezas";

/** A supply picked to quote, with its printer. */
interface ItemElegido {
  clave: string;
  activoId: string;
  impresora: string;
  modelo: string | null;
  zona: string | null;
  empresa: string | null;
  proveedorId: string | null;
  umbral: number;
  suministro: Suministro;
}

/** The picked supplies (keys activo:indice) as they are in the loaded data. */
function elegidos(datos: DatosImpresoras, claves: string[]): ItemElegido[] {
  const items: ItemElegido[] = [];
  for (const clave of new Set(claves)) {
    for (const i of datos.impresoras) {
      const s = i.suministros.find((x) => claveSuministro(i.activoId, x.indice) === clave);
      if (!s) continue;
      items.push({ clave, activoId: i.activoId, impresora: i.nombre, modelo: i.modelo ?? i.modeloReportado, zona: zonaImpresora(i), empresa: i.empresa, proveedorId: i.proveedorId, umbral: i.umbral, suministro: s });
    }
  }
  return items;
}

// "Enviar a cotizar": the picked supplies grouped by their printer's
// supplier. Per supplier, editable quantities and the pre-written message,
// then WhatsApp (recorded, then wa.me opens in a new tab) or Correo (the
// server sends it). Supplies without a supplier ask to assign one.
export function CotizarDialog({ datos, claves, onCerrar, onEnviado }: { datos: DatosImpresoras; claves: string[]; onCerrar: () => void; onEnviado: () => void }) {
  // The list is taken once: reloading after a send doesn't move things around.
  const [items] = useState(() => elegidos(datos, claves));
  const [asignados, setAsignados] = useState<Map<string, string>>(new Map());
  const [enviados, setEnviados] = useState<Map<string, CanalCotizacion>>(new Map());
  const proveedorDe = useMemo(() => new Map(datos.proveedores.map((p) => [p.id, p])), [datos.proveedores]);
  const grupos = agruparPorProveedor(items.map((it) => ({ ...it, proveedorId: asignados.get(it.activoId) ?? it.proveedorId })));
  const pendientes = grupos.filter((g) => g.proveedorId && !enviados.has(g.proveedorId)).length;

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[94dvh] -translate-y-1/2 grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Enviar a cotizar</DialogTitle>
          <DialogDescription>
            {grupos.length <= 1
              ? "Revisa las cantidades y el mensaje antes de enviarlo."
              : `${items.length} suministros de ${grupos.length} proveedores: se envía un mensaje a cada uno.`}
          </DialogDescription>
        </DialogHeader>

        {items.length === 0 ? (
          <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Esos suministros ya no están en la lista. Recarga la página.</p>
        ) : (
          grupos.map((g) =>
            g.proveedorId && proveedorDe.get(g.proveedorId) ? (
              <GrupoProveedor
                key={g.proveedorId}
                proveedor={proveedorDe.get(g.proveedorId)!}
                items={g.items}
                solicitante={datos.solicitante.nombre}
                enviado={enviados.get(g.proveedorId) ?? null}
                onEnviado={(canal) => {
                  setEnviados((m) => new Map(m).set(g.proveedorId!, canal));
                  onEnviado();
                }}
              />
            ) : (
              <SinProveedor
                key="sin-proveedor"
                items={g.items}
                proveedores={datos.proveedores.filter((p) => p.activo)}
                onAsignado={(activoIds, proveedorId) =>
                  setAsignados((m) => {
                    const n = new Map(m);
                    for (const id of activoIds) n.set(id, proveedorId);
                    return n;
                  })
                }
                onCambio={onEnviado}
              />
            ),
          )
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCerrar}>
            {pendientes === 0 && enviados.size > 0 ? "Listo" : "Cerrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ListaItems({
  items,
  cantidades,
  onCantidad,
  bloqueado,
}: {
  items: ItemElegido[];
  cantidades?: Map<string, number>;
  onCantidad?: (clave: string, n: number) => void;
  bloqueado?: boolean;
}) {
  return (
    <ul className="divide-y rounded-xl border bg-background">
      {items.map((it) => (
        <li key={it.clave} className="flex items-center gap-3 px-3 py-2.5">
          <Muestra suministro={it.suministro} className="size-3" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{it.suministro.nombre}</span>
            <span className="block truncate text-xs text-muted-foreground">{[it.impresora, it.zona].filter(Boolean).join(" · ")}</span>
          </span>
          <span className={cn("shrink-0 text-sm font-semibold tabular-nums", estadoSuministro(it.suministro.porcentaje, it.umbral) === "bajo" && "text-red-600 dark:text-red-400")}>
            {it.suministro.porcentaje === null ? "—" : `${it.suministro.porcentaje} %`}
          </span>
          {cantidades && onCantidad && (
            <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span className="sr-only sm:not-sr-only">Cant.</span>
              <input
                type="number"
                min={1}
                max={999}
                value={cantidades.get(it.clave) ?? 1}
                disabled={bloqueado}
                onChange={(e) => onCantidad(it.clave, Math.min(999, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
                aria-label={`Cantidad de ${it.suministro.nombre} (${it.impresora})`}
                className="h-8 w-16 rounded-lg border border-input bg-background px-2 text-right text-sm tabular-nums disabled:opacity-60"
              />
            </label>
          )}
        </li>
      ))}
    </ul>
  );
}

function GrupoProveedor({
  proveedor,
  items,
  solicitante,
  enviado,
  onEnviado,
}: {
  proveedor: Proveedor;
  items: ItemElegido[];
  solicitante: string;
  enviado: CanalCotizacion | null;
  onEnviado: (canal: CanalCotizacion) => void;
}) {
  const [cantidades, setCantidades] = useState<Map<string, number>>(() => new Map(items.map((it) => [it.clave, 1])));
  // null = follow the pre-written message; text = TI edited it.
  const [editado, setEditado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const sugerido = mensajeCotizacion({
    proveedor,
    solicitante,
    items: items.map((it) => ({
      impresora: it.impresora,
      modelo: it.modelo,
      zona: it.zona,
      empresa: it.empresa,
      suministro: it.suministro.nombre,
      porcentaje: it.suministro.porcentaje,
      cantidad: cantidades.get(it.clave) ?? 1,
    })),
  });
  const mensaje = editado ?? sugerido;
  const tieneWhatsApp = whatsappValido(proveedor.whatsapp);
  const tieneCorreo = correoValido(proveedor.correo);

  function enviar(canal: CanalCotizacion) {
    setError(null);
    if (!mensaje.trim()) return setError("Escribe el mensaje.");
    iniciar(async () => {
      const r = await crearCotizacion({
        proveedor_id: proveedor.id,
        canal,
        items: items.map((it) => ({ activo_id: it.activoId, suministro_indice: it.suministro.indice, cantidad: cantidades.get(it.clave) ?? 1 })),
        mensaje,
      });
      if (r.error) return setError(r.error);
      if (canal === "whatsapp") window.open(enlaceWhatsApp(proveedor.whatsapp as string, mensaje), "_blank", "noopener");
      mostrarGuardado(canal === "whatsapp" ? "Cotización registrada: termina de enviarla en WhatsApp" : `Correo enviado a ${proveedor.nombre}`);
      onEnviado(canal);
    });
  }

  return (
    <section className={cn("space-y-3 rounded-2xl border p-3.5 sm:p-4", enviado ? "border-emerald-300 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20" : "bg-muted/30")}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300" aria-hidden>
          <Truck className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{proveedor.nombre}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {[proveedor.contacto, formatoWhatsApp(proveedor.whatsapp), proveedor.correo].filter(Boolean).join(" · ") || "Sin datos de contacto"}
          </span>
        </span>
        {enviado && (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="size-4" aria-hidden />
            {enviado === "whatsapp" ? "Registrada · WhatsApp" : "Enviada por correo"}
          </span>
        )}
      </header>

      <ListaItems items={items} cantidades={cantidades} onCantidad={(clave, n) => setCantidades((m) => new Map(m).set(clave, n))} bloqueado={!!enviado || pendiente} />

      <label className="block space-y-1">
        <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
          Mensaje
          {editado !== null && !enviado && (
            <button type="button" className="inline-flex items-center gap-1 text-[#036E6C] hover:underline dark:text-[#5FD6D4]" onClick={() => setEditado(null)}>
              <RotateCcw className="size-3" aria-hidden />
              Volver al mensaje sugerido
            </button>
          )}
        </span>
        <textarea
          value={mensaje}
          onChange={(e) => setEditado(e.target.value)}
          disabled={!!enviado || pendiente}
          rows={Math.min(14, mensaje.split("\n").length + 1)}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-[12.5px] leading-relaxed disabled:opacity-70"
        />
      </label>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {!enviado && (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          {(!tieneWhatsApp || !tieneCorreo) && (
            <span className="text-xs text-muted-foreground sm:mr-auto">
              {!tieneWhatsApp && !tieneCorreo ? "Este proveedor no tiene WhatsApp ni correo." : !tieneWhatsApp ? "Sin WhatsApp registrado." : "Sin correo registrado."}
            </span>
          )}
          <Button
            type="button"
            className="gap-1.5 bg-[#25D366] text-white hover:bg-[#1EBE5A] disabled:bg-zinc-300 disabled:text-zinc-600 dark:disabled:bg-zinc-700 dark:disabled:text-zinc-300"
            disabled={!tieneWhatsApp || pendiente}
            title={tieneWhatsApp ? `Abrir WhatsApp con ${formatoWhatsApp(proveedor.whatsapp)}` : "El proveedor no tiene WhatsApp"}
            onClick={() => enviar("whatsapp")}
          >
            <MessageCircle className="size-4" aria-hidden />
            WhatsApp
          </Button>
          <Button
            type="button"
            className={cn("gap-1.5", BOTON_PRIMARIO)}
            disabled={!tieneCorreo || pendiente}
            title={tieneCorreo ? `Enviar a ${proveedor.correo}` : "El proveedor no tiene correo"}
            onClick={() => enviar("correo")}
          >
            <Mail className="size-4" aria-hidden />
            {pendiente ? "Enviando…" : "Correo"}
          </Button>
        </div>
      )}
    </section>
  );
}

function SinProveedor({
  items,
  proveedores,
  onAsignado,
  onCambio,
}: {
  items: ItemElegido[];
  proveedores: Proveedor[];
  onAsignado: (activoIds: string[], proveedorId: string) => void;
  onCambio: () => void;
}) {
  const [proveedorId, setProveedorId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const activoIds = [...new Set(items.map((it) => it.activoId))];

  function asignar() {
    if (!proveedorId) return;
    setError(null);
    iniciar(async () => {
      for (const id of activoIds) {
        const r = await asignarProveedor(id, proveedorId);
        if (r.error) return setError(r.error);
      }
      mostrarGuardado(activoIds.length === 1 ? "Proveedor asignado a la impresora" : "Proveedor asignado a las impresoras");
      onAsignado(activoIds, proveedorId);
      onCambio();
    });
  }

  return (
    <section className="space-y-3 rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 p-3.5 sm:p-4 dark:border-amber-900 dark:bg-amber-950/20">
      <header>
        <p className="font-semibold">Sin proveedor</p>
        <p className="text-xs text-muted-foreground">
          {activoIds.length === 1 ? "Esta impresora no tiene proveedor." : "Estas impresoras no tienen proveedor."} Asígnale uno para poder enviar la cotización.
        </p>
      </header>
      <ListaItems items={items} />
      {proveedores.length === 0 ? (
        <p className="text-sm text-muted-foreground">Primero crea un proveedor en la sección Proveedores.</p>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <select className={CAMPO} value={proveedorId} onChange={(e) => setProveedorId(e.target.value)} aria-label="Proveedor para estas impresoras">
            <option value="">Elige un proveedor…</option>
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
          <Button type="button" className={cn("shrink-0", BOTON_PRIMARIO)} disabled={!proveedorId || pendiente} onClick={asignar}>
            {pendiente ? "Guardando…" : "Asignar proveedor"}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
