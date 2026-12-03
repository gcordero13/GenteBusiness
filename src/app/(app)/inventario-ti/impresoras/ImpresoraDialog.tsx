"use client";

import { useMemo, useState, useTransition } from "react";
import { Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mostrarGuardado } from "@/components/Guardado";
import { cn } from "@/lib/utils";
import { sinAcentos } from "@/lib/inventario/lista";
import { UMBRAL_MAX, UMBRAL_MIN, UMBRAL_POR_DEFECTO, esIPv4, umbralValido, type DatosImpresoras, type Impresora, type Proveedor, type Zona } from "@/lib/inventario/impresoras";
import { crearImpresora, editarImpresora, monitorearActivo } from "./actions";
import { BOTON_PRIMARIO, CAMPO, Campo } from "./piezas";
import { ProveedorDialog } from "./ProveedoresVista";
import { ZonaDialog } from "./ZonasVista";

type Modo = "nueva" | "existente";

// New printer (creates the inventory asset too), monitor an existing
// "Impresoras" asset by adding its IP, or edit a monitored printer.
export function ImpresoraDialog({
  datos,
  impresora,
  onCerrar,
  onGuardado,
}: {
  datos: DatosImpresoras;
  impresora: Impresora | null;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [modo, setModo] = useState<Modo>("nueva");
  const [f, setF] = useState({
    activoId: "",
    nombre: impresora?.nombre ?? "",
    modelo: impresora?.modelo ?? "",
    fabricante: impresora?.fabricante ?? "",
    serie: "",
    ip: impresora?.ip ?? "",
    comunidad: impresora?.comunidad ?? "public",
    ubicacionId: impresora?.ubicacionId ?? "",
    contactoId: impresora?.contactoId ?? "",
    proveedorId: impresora?.proveedorId ?? "",
    umbral: String(impresora?.umbral ?? UMBRAL_POR_DEFECTO),
  });
  const [proveedores, setProveedores] = useState<Proveedor[]>(datos.proveedores);
  const [nuevoProveedor, setNuevoProveedor] = useState(false);
  const [zonas, setZonas] = useState<Zona[]>(datos.ubicaciones);
  const [nuevaZona, setNuevaZona] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const poner = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((v) => ({ ...v, [k]: e.target.value }));

  const existente = !impresora && modo === "existente";
  const ipMal = !!f.ip.trim() && !esIPv4(f.ip);
  const umbral = Number(f.umbral);
  const listo = esIPv4(f.ip) && umbralValido(umbral) && (existente ? !!f.activoId : !!f.nombre.trim());

  function guardar() {
    setError(null);
    if (!existente && !f.nombre.trim()) return setError("Escribe el nombre de la impresora.");
    if (existente && !f.activoId) return setError("Elige el activo de la impresora.");
    if (!esIPv4(f.ip)) return setError("Escribe una IP válida, por ejemplo 192.168.30.136.");
    if (!umbralValido(umbral)) return setError(`El umbral debe estar entre ${UMBRAL_MIN} y ${UMBRAL_MAX} %.`);
    const comun = { ip: f.ip.trim(), comunidad: f.comunidad, ubicacionId: f.ubicacionId || null, contactoId: f.contactoId || null, proveedorId: f.proveedorId || null, umbral };
    iniciar(async () => {
      const r = impresora
        ? await editarImpresora(impresora.activoId, { ...comun, nombre: f.nombre, modelo: f.modelo, fabricante: f.fabricante })
        : existente
          ? await monitorearActivo(f.activoId, comun)
          : await crearImpresora({ ...comun, nombre: f.nombre, modelo: f.modelo, fabricante: f.fabricante, serie: f.serie });
      if (r.error) return setError(r.error);
      mostrarGuardado(impresora ? "Impresora actualizada" : "Impresora agregada: el agente la leerá en unos minutos");
      onGuardado();
      onCerrar();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="top-1/2 max-h-[92dvh] -translate-y-1/2 grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{impresora ? `Editar ${impresora.nombre}` : "Nueva impresora"}</DialogTitle>
          <DialogDescription>
            {impresora
              ? "Si cambias la IP o la comunidad, el agente la vuelve a leer en los próximos minutos."
              : "El agente del servidor lee el nivel de tóner o tinta por la red (SNMP, solo lectura). La impresora también aparece en el inventario."}
          </DialogDescription>
        </DialogHeader>

        {!impresora && datos.activosSinMonitorear.length > 0 && (
          <div role="radiogroup" aria-label="Tipo" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
            {(
              [
                ["nueva", "Impresora nueva"],
                ["existente", `Activo del inventario (${datos.activosSinMonitorear.length})`],
              ] as const
            ).map(([m, texto]) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={modo === m}
                onClick={() => setModo(m)}
                className={cn("h-8 truncate rounded-lg px-2 text-sm", modo === m ? "bg-background font-semibold shadow-sm" : "font-medium text-muted-foreground hover:text-foreground")}
              >
                {texto}
              </button>
            ))}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {existente ? (
            <Campo etiqueta="Activo (categoría Impresoras) *" ancho>
              <select className={CAMPO} value={f.activoId} onChange={poner("activoId")}>
                <option value="">Elige la impresora…</option>
                {datos.activosSinMonitorear.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nombre}
                    {a.modelo && a.modelo !== a.nombre ? ` · ${a.modelo}` : ""} ({a.etiqueta})
                  </option>
                ))}
              </select>
            </Campo>
          ) : (
            <>
              <Campo etiqueta="Nombre *" ancho>
                <input className={CAMPO} value={f.nombre} onChange={poner("nombre")} placeholder="Ej. RICOH IM 430 RRHH" />
              </Campo>
              <Campo etiqueta="Modelo">
                <input className={CAMPO} value={f.modelo} onChange={poner("modelo")} placeholder="Ej. RICOH IM 430" />
              </Campo>
              <Campo etiqueta="Fabricante">
                <input className={CAMPO} value={f.fabricante} onChange={poner("fabricante")} placeholder="Ej. Ricoh" />
              </Campo>
            </>
          )}
          {!impresora && !existente && (
            <Campo etiqueta="Serie">
              <input className={CAMPO} value={f.serie} onChange={poner("serie")} placeholder="Opcional" />
            </Campo>
          )}
          <Campo etiqueta="IP *" ayuda={ipMal ? "Debe ser una IPv4, ej. 192.168.30.136" : undefined}>
            <input className={cn(CAMPO, "font-mono", ipMal && "border-red-400")} value={f.ip} onChange={poner("ip")} inputMode="decimal" placeholder="192.168.30.136" />
          </Campo>
          <Campo etiqueta="Zona">
            <span className="flex gap-1.5">
              <select className={CAMPO} value={f.ubicacionId} onChange={poner("ubicacionId")}>
                <option value="">Sin zona</option>
                {zonas.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre}
                  </option>
                ))}
              </select>
              <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1" onClick={() => setNuevaZona(true)} aria-label="Nueva zona">
                <Plus className="size-3.5" aria-hidden />
                Nueva
              </Button>
            </span>
          </Campo>
          <Campo etiqueta="Persona responsable">
            <BuscarPersona contactos={datos.contactos} valor={f.contactoId} onCambio={(id) => setF((v) => ({ ...v, contactoId: id }))} />
          </Campo>
          <Campo etiqueta="Proveedor del tóner o tinta">
            <span className="flex gap-1.5">
              <select className={CAMPO} value={f.proveedorId} onChange={poner("proveedorId")}>
                <option value="">Sin proveedor</option>
                {proveedores
                  .filter((p) => p.activo || p.id === f.proveedorId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
              </select>
              <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1" onClick={() => setNuevoProveedor(true)}>
                <Plus className="size-3.5" aria-hidden />
                Nuevo
              </Button>
            </span>
          </Campo>
          <Campo etiqueta="Alertar cuando quede (%)" ayuda="Un suministro en o por debajo de este nivel sale como tóner bajo.">
            <input className={CAMPO} value={f.umbral} onChange={poner("umbral")} inputMode="numeric" type="number" min={UMBRAL_MIN} max={UMBRAL_MAX} />
          </Campo>
          <Campo etiqueta="Comunidad SNMP" ayuda="Solo lectura. Casi siempre es “public”.">
            <input className={cn(CAMPO, "font-mono")} value={f.comunidad} onChange={poner("comunidad")} placeholder="public" />
          </Campo>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCerrar} disabled={pendiente}>
            Cancelar
          </Button>
          <Button type="button" className={BOTON_PRIMARIO} onClick={guardar} disabled={pendiente || !listo}>
            {pendiente ? "Guardando…" : impresora ? "Guardar" : "Agregar impresora"}
          </Button>
        </DialogFooter>

        {nuevaZona && (
          <ZonaDialog
            zona={null}
            onCerrar={() => setNuevaZona(false)}
            onGuardado={(z) => {
              // Picked at once; the tab reloads its data in the background.
              setZonas((zs) => [...zs, z].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")));
              setF((v) => ({ ...v, ubicacionId: z.id }));
              onGuardado();
            }}
          />
        )}
        {nuevoProveedor && (
          <ProveedorDialog
            proveedor={null}
            onCerrar={() => setNuevoProveedor(false)}
            onGuardado={({ id, nombre }) => {
              // Picked at once; the tab reloads its data in the background.
              if (!id) return;
              setProveedores((ps) => [...ps, { id, nombre, contacto: null, whatsapp: null, correo: null, notas: null, activo: true }]);
              setF((v) => ({ ...v, proveedorId: id }));
              onGuardado();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Search an Agenda person by name or department; the chosen one shows as a chip. */
function BuscarPersona({ contactos, valor, onCambio }: { contactos: DatosImpresoras["contactos"]; valor: string; onCambio: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [abierta, setAbierta] = useState(false);
  const elegido = contactos.find((c) => c.id === valor) ?? null;
  const resultados = useMemo(() => {
    const t = sinAcentos(q.trim());
    if (!t) return [];
    return contactos.filter((c) => sinAcentos(`${c.nombre} ${c.departamento ?? ""}`).includes(t)).slice(0, 6);
  }, [contactos, q]);

  if (elegido)
    return (
      <span className="flex h-9 items-center gap-2 rounded-lg border border-input bg-background pr-1 pl-2.5 text-sm">
        <span className="min-w-0 flex-1 truncate">
          {elegido.nombre}
          {elegido.departamento && <span className="text-muted-foreground"> · {elegido.departamento}</span>}
        </span>
        <Button type="button" size="icon-xs" variant="ghost" aria-label="Quitar persona" onClick={() => onCambio("")}>
          <X className="size-3.5" aria-hidden />
        </Button>
      </span>
    );
  return (
    <span className="relative block">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        className={cn(CAMPO, "pl-8")}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setAbierta(true);
        }}
        onFocus={() => setAbierta(true)}
        onBlur={() => setTimeout(() => setAbierta(false), 150)}
        placeholder="Buscar en la Agenda…"
        aria-label="Buscar persona responsable"
      />
      {abierta && resultados.length > 0 && (
        <span className="absolute top-full right-0 left-0 z-50 mt-1 block overflow-hidden rounded-lg border bg-popover shadow-lg">
          {resultados.map((c) => (
            <button
              key={c.id}
              type="button"
              className="block w-full px-3 py-2 text-left text-sm hover:bg-muted"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onCambio(c.id);
                setQ("");
                setAbierta(false);
              }}
            >
              {c.nombre}
              {c.departamento && <span className="text-xs text-muted-foreground"> · {c.departamento}</span>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
