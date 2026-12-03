import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearFakeSupabase, type FakeSupabase } from "@/test/fakeSupabase";

let fake: FakeSupabase;
let flags: Record<string, boolean> = {};
let usuario: { id: string; email?: string } | null = { id: "u1", email: "geronimo@example.com" };
const enviarCorreo = vi.fn(async (input: unknown) => void input);

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: usuario } }) },
    rpc: async () => ({ data: [flags], error: null }),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/sendInventarioEmail", () => ({ sendCotizacionEmail: (input: unknown) => enviarCorreo(input) }));

const {
  asignarProveedor,
  cambiarEstadoCotizacion,
  cargarImpresoras,
  crearCotizacion,
  crearImpresora,
  crearProveedor,
  desactivarProveedor,
  editarImpresora,
  editarProveedor,
  monitorearActivo,
  quitarMonitoreo,
  reactivarMonitoreo,
  impresorasParaStock,
  vincularStock,
  crearTonerAlmacen,
  registrarEntradaFaltante,
  guardarZonaImpresoras,
} = await import("./actions");

let seq = 0;
const AHORA = new Date().toISOString();

beforeEach(() => {
  usuario = { id: "u1", email: "geronimo@example.com" };
  flags = { can_view: true, can_edit: true };
  enviarCorreo.mockReset();
  enviarCorreo.mockResolvedValue(undefined);
  fake = crearFakeSupabase(
    {
      inv_categorias: [
        { id: "cat-imp", nombre: "Impresoras" },
        { id: "cat-lap", nombre: "Laptops" },
      ],
      inv_ubicaciones: [
        { id: "z1", nombre: "Recursos Humanos" },
        { id: "z2", nombre: "Kexford" },
      ],
      companies: [{ id: "e1", name: "Sánchez Business" }],
      inv_activos: [
        { id: "a1", etiqueta: "GSB-01001", nombre: "RICOH IM 430 RRHH", modelo: "RICOH IM 430", fabricante: "Ricoh", serie: null, company_id: "e1", categoria_id: "cat-imp", estado: "disponible" },
        { id: "a2", etiqueta: "GSB-01002", nombre: "Samsung M2020", modelo: "Samsung M2020", fabricante: "Samsung", serie: null, company_id: null, categoria_id: "cat-imp", estado: "disponible" },
        { id: "a3", etiqueta: "GSB-01003", nombre: "EPSON EM-C8100", modelo: null, fabricante: "Epson", serie: null, company_id: null, categoria_id: "cat-imp", estado: "disponible" },
        { id: "a9", etiqueta: "GSB-01009", nombre: "Laptop", modelo: null, fabricante: null, serie: null, company_id: null, categoria_id: "cat-lap", estado: "disponible" },
      ],
      inv_proveedores: [
        { id: "p1", nombre: "Suplidora Tóner RD", contacto: "Carlos", whatsapp: "18095551234", correo: "ventas@toner.example", notas: null, activo: true },
        { id: "p2", nombre: "Solo correo SRL", contacto: null, whatsapp: null, correo: "cotiza@solo.example", notas: null, activo: true },
        { id: "p3", nombre: "Viejo", contacto: null, whatsapp: "18095550000", correo: null, notas: null, activo: false },
      ],
      inv_impresoras: [
        {
          activo_id: "a1",
          ip: "192.168.30.75",
          comunidad: "public",
          ubicacion_id: "z1",
          contacto_id: null,
          proveedor_id: "p1",
          umbral: 15,
          activa: true,
          ultima_lectura_at: AHORA,
          ultima_respuesta_at: AHORA,
          en_linea: true,
          estado: "lista",
          alertas: ["Poco tóner"],
          modelo_reportado: "RICOH IM 430",
          serie_reportada: null,
          contador_paginas: 1200,
          error: null,
          actualizado_at: "2026-12-01T00:00:00Z",
          created_at: "2026-12-01T00:00:00Z",
        },
        {
          activo_id: "a2",
          ip: "192.168.31.66",
          comunidad: "public",
          ubicacion_id: null,
          contacto_id: "c1",
          proveedor_id: null,
          umbral: 15,
          activa: false,
          ultima_lectura_at: null,
          ultima_respuesta_at: null,
          en_linea: null,
          estado: null,
          alertas: [],
          modelo_reportado: null,
          serie_reportada: null,
          contador_paginas: null,
          error: null,
          actualizado_at: "2026-12-01T00:00:00Z",
          created_at: "2026-12-01T00:00:00Z",
        },
      ],
      inv_impresora_suministros: [
        { activo_id: "a1", indice: 1, nombre: "Black Toner", tipo: "toner", color: "negro", porcentaje: 8, nivel: 8, capacidad: 100 },
        { activo_id: "a1", indice: 2, nombre: "Waste Toner", tipo: "residuos", color: null, porcentaje: null, nivel: -3, capacidad: null },
      ],
      inv_cotizaciones: [],
      inv_eventos: [],
      contacts: [
        { id: "c1", first_name: "Ana", last_name: "Díaz", email: "ana@example.com", department_id: "d1", status: "active" },
        { id: "c2", first_name: "Gerónimo", last_name: "Cordero", email: "Geronimo@Example.com", department_id: "d1", status: "active" },
        { id: "c3", first_name: "Pedro", last_name: "Gómez", email: null, department_id: null, status: "deactivated" },
      ],
      departments: [{ id: "d1", name: "Tecnología" }],
      app_users: [{ id: "u1", full_name: "G. Cordero", email: "geronimo@example.com" }],
    },
    {
      inv_activos: { defaults: () => ({ id: `nuevo-${++seq}`, etiqueta: `GSB-0${2000 + seq}` }) },
      inv_proveedores: { defaults: () => ({ id: `prov-${++seq}` }) },
      inv_cotizaciones: { defaults: () => ({ id: `cot-${++seq}`, monto: null, moneda: null, notas: null }) },
      inv_stock_items: { defaults: () => ({ id: `stk-${++seq}` }) },
      inv_stock_movimientos: { defaults: () => ({ id: `mov-${++seq}`, sin_existencia: false }) },
      inv_ubicaciones: { defaults: () => ({ id: `zona-${++seq}`, es_almacen: false }) },
      inv_impresoras: { pk: ["activo_id"], defaults: () => ({ created_at: AHORA, alertas: [], ultima_lectura_at: null, ultima_respuesta_at: null }) },
    },
  );
});

const base = { ip: "192.168.30.136", comunidad: "", ubicacionId: "z2", contactoId: null, proveedorId: "p1", umbral: 20 };

describe("cargarImpresoras", () => {
  it("returns null without Ver or without a session", async () => {
    flags = { can_view: false, can_edit: true };
    expect(await cargarImpresoras()).toBeNull();
    flags = { can_view: true };
    usuario = null;
    expect(await cargarImpresoras()).toBeNull();
  });

  it("loads printers with asset, zone, person, supplier and supplies, plus catalogs and the requester", async () => {
    const d = (await cargarImpresoras())!;
    expect(d.permisos).toEqual({ ver: true, editar: true });
    expect(d.impresoras.map((i) => i.nombre)).toEqual(["RICOH IM 430 RRHH", "Samsung M2020"]);
    expect(d.impresoras[0]).toMatchObject({
      activoId: "a1",
      etiqueta: "GSB-01001",
      empresa: "Sánchez Business",
      ip: "192.168.30.75",
      ubicacion: "Recursos Humanos",
      proveedor: "Suplidora Tóner RD",
      alertas: ["Poco tóner"],
      contadorPaginas: 1200,
    });
    expect(d.impresoras[0].suministros.map((s) => [s.indice, s.porcentaje])).toEqual([
      [1, 8],
      [2, null],
    ]);
    expect(d.impresoras[1]).toMatchObject({ persona: "Ana Díaz", activa: false });
    expect(d.proveedores.map((p) => p.nombre)).toEqual(["Solo correo SRL", "Suplidora Tóner RD", "Viejo"]);
    expect(d.ubicaciones).toHaveLength(2);
    // Only active contacts, with their department.
    expect(d.contactos.map((c) => c.nombre)).toEqual(["Ana Díaz", "Gerónimo Cordero"]);
    expect(d.contactos[0].departamento).toBe("Tecnología");
    // Printer assets not monitored now (a2 was, it can be monitored again); laptops never.
    expect(d.activosSinMonitorear.map((a) => a.id)).toEqual(["a3", "a2"]);
    // The Agenda name of the logged-in person (email matched without case).
    expect(d.solicitante).toEqual({ nombre: "Gerónimo Cordero", email: "geronimo@example.com" });
  });
});

describe("printers", () => {
  it("needs Editar for every write", async () => {
    flags = { can_view: true, can_edit: false };
    expect((await crearImpresora({ ...base, nombre: "X" })).error).toMatch(/permiso/);
    expect((await editarImpresora("a1", { ...base, nombre: "X" })).error).toMatch(/permiso/);
    expect((await monitorearActivo("a3", base)).error).toMatch(/permiso/);
    expect((await quitarMonitoreo("a1")).error).toMatch(/permiso/);
    expect((await reactivarMonitoreo("a2")).error).toMatch(/permiso/);
    expect((await asignarProveedor("a1", "p2")).error).toMatch(/permiso/);
    expect((await crearProveedor({ nombre: "X" })).error).toMatch(/permiso/);
    expect((await editarProveedor("p1", { nombre: "X" })).error).toMatch(/permiso/);
    expect((await desactivarProveedor("p1")).error).toMatch(/permiso/);
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [{ activo_id: "a1", suministro_indice: 1, cantidad: 1 }], mensaje: "Hola" })).error).toMatch(/permiso/);
    expect((await cambiarEstadoCotizacion("x", "cotizada")).error).toMatch(/permiso/);
    expect(fake.db.inv_activos).toHaveLength(4);
  });

  it("creates the asset in Impresoras and its printer row", async () => {
    const r = await crearImpresora({ ...base, nombre: " RICOH IM C300 ", modelo: "IM C300", fabricante: "Ricoh", serie: "3100R8" });
    expect(r.error).toBeUndefined();
    const activo = fake.db.inv_activos.find((a) => a.id === r.id)!;
    expect(activo).toMatchObject({ nombre: "RICOH IM C300", modelo: "IM C300", fabricante: "Ricoh", serie: "3100R8", categoria_id: "cat-imp", ubicacion_id: "z2", estado: "disponible", created_by: "u1" });
    expect(fake.db.inv_impresoras.find((i) => i.activo_id === r.id)).toMatchObject({
      ip: "192.168.30.136",
      comunidad: "public",
      ubicacion_id: "z2",
      contacto_id: null,
      proveedor_id: "p1",
      umbral: 20,
      activa: true,
    });
    expect(fake.db.inv_eventos).toEqual([expect.objectContaining({ activo_id: r.id, tipo: "creado" })]);
  });

  it("validates IP, threshold, uniqueness, zone, person and supplier", async () => {
    expect((await crearImpresora({ ...base, nombre: "" })).error).toMatch(/nombre/);
    expect((await crearImpresora({ ...base, nombre: "X", ip: "192.168.30.300" })).error).toMatch(/IP válida/);
    expect((await crearImpresora({ ...base, nombre: "X", umbral: 0 })).error).toMatch(/umbral/);
    expect((await crearImpresora({ ...base, nombre: "X", umbral: 91 })).error).toMatch(/umbral/);
    expect((await crearImpresora({ ...base, nombre: "X", ip: "192.168.30.75" })).error).toBe("Ya hay otra impresora con esa IP.");
    expect((await crearImpresora({ ...base, nombre: "X", ip: "192.168.31.66" })).error).toMatch(/ya no se monitorea/);
    expect((await crearImpresora({ ...base, nombre: "X", ubicacionId: "nada" })).error).toMatch(/zona/);
    expect((await crearImpresora({ ...base, nombre: "X", contactoId: "c3" })).error).toMatch(/desactivada/);
    expect((await crearImpresora({ ...base, nombre: "X", proveedorId: "p3" })).error).toMatch(/desactivado/);
    expect(fake.db.inv_activos).toHaveLength(4);
  });

  it("undoes the asset when the printer row can't be saved", async () => {
    fake.fallar("inv_impresoras", "insert", 'duplicate key value violates unique constraint "inv_impresoras_ip_key"');
    expect((await crearImpresora({ ...base, nombre: "X" })).error).toBe("Ya hay otra impresora con esa IP.");
    expect(fake.db.inv_activos).toHaveLength(4);
  });

  it("edits a printer and marks it to be read again only when IP or community change", async () => {
    expect((await editarImpresora("a1", { ...base, ip: "192.168.30.75", comunidad: "public", nombre: "RICOH RRHH", umbral: 10, contactoId: "c1" })).error).toBeUndefined();
    const i = fake.db.inv_impresoras[0];
    expect(i).toMatchObject({ umbral: 10, contacto_id: "c1", ubicacion_id: "z2", actualizado_at: "2026-12-01T00:00:00Z" });
    expect(fake.db.inv_activos[0]).toMatchObject({ nombre: "RICOH RRHH", ubicacion_id: "z2" });

    expect((await editarImpresora("a1", { ...base, nombre: "RICOH RRHH", ip: "192.168.30.76" })).error).toBeUndefined();
    expect(i.ip).toBe("192.168.30.76");
    expect(i.actualizado_at).not.toBe("2026-12-01T00:00:00Z");
    expect((await editarImpresora("nada", { ...base, nombre: "X" })).error).toMatch(/ya no existe/);
  });

  it("monitors an existing printer asset (again) and stops monitoring", async () => {
    expect((await monitorearActivo("a9", base)).error).toMatch(/categoría Impresoras/);
    expect((await monitorearActivo("a1", base)).error).toMatch(/ya se está monitoreando/);
    expect((await monitorearActivo("a3", { ...base, ip: "192.168.30.60" })).error).toBeUndefined();
    expect(fake.db.inv_impresoras.find((i) => i.activo_id === "a3")).toMatchObject({ ip: "192.168.30.60", activa: true });
    // a2 was monitored before: it is reactivated, keeping its row.
    expect((await monitorearActivo("a2", { ...base, ip: "192.168.31.66" })).error).toBeUndefined();
    expect(fake.db.inv_impresoras.filter((i) => i.activo_id === "a2")).toHaveLength(1);
    expect(fake.db.inv_impresoras.find((i) => i.activo_id === "a2")).toMatchObject({ activa: true, proveedor_id: "p1" });

    expect((await quitarMonitoreo("a1")).error).toBeUndefined();
    expect(fake.db.inv_impresoras[0].activa).toBe(false);
    expect((await quitarMonitoreo("nada")).error).toMatch(/ya no existe/);
  });

  it("monitors a printer again as it was, so the agent reads it at once", async () => {
    expect((await reactivarMonitoreo("a2")).error).toBeUndefined();
    const fila = fake.db.inv_impresoras.find((i) => i.activo_id === "a2")!;
    expect(fila).toMatchObject({ activa: true, ip: "192.168.31.66", contacto_id: "c1" });
    // actualizado_at after the last reading → leer_ya for the agent.
    expect(fila.actualizado_at).not.toBe("2026-12-01T00:00:00Z");
    expect(Date.now() - Date.parse(String(fila.actualizado_at))).toBeLessThan(60_000);
    expect(fake.db.inv_eventos).toEqual([expect.objectContaining({ activo_id: "a2", tipo: "editado", detalle: "Se volvió a monitorear la impresora en 192.168.31.66" })]);
    expect((await reactivarMonitoreo("a2")).error).toBe("Esa impresora ya se está monitoreando.");
    expect((await reactivarMonitoreo("nada")).error).toMatch(/ya no existe/);
  });

  it("refuses to monitor again while another monitored printer has its IP, or when the asset was sold", async () => {
    fake.db.inv_impresoras[0].ip = "192.168.31.66";
    expect((await reactivarMonitoreo("a2")).error).toBe("La IP 192.168.31.66 ya la usa RICOH IM 430 RRHH, que sí se monitorea. Cámbiale la IP a una de las dos (Editar) y vuelve a intentarlo.");
    expect(fake.db.inv_impresoras.find((i) => i.activo_id === "a2")!.activa).toBe(false);

    fake.db.inv_impresoras[0].ip = "192.168.30.75";
    fake.db.inv_activos.find((a) => a.id === "a2")!.estado = "vendido";
    expect((await reactivarMonitoreo("a2")).error).toMatch(/vendida en el inventario/);
    expect(fake.db.inv_impresoras.find((i) => i.activo_id === "a2")!.activa).toBe(false);
  });

  it("dates an unmonitored printer from its 'Dejar de monitorear' event", async () => {
    expect((await cargarImpresoras())!.impresoras.find((i) => i.activoId === "a2")!.desactivadaAt).toBeNull();
    fake.db.inv_eventos.push(
      { activo_id: "a2", tipo: "editado", detalle: "Se dejó de monitorear la impresora", created_at: "2026-11-20T15:00:00Z" },
      { activo_id: "a2", tipo: "editado", detalle: "Se dejó de monitorear la impresora", created_at: "2026-11-28T15:00:00Z" },
      { activo_id: "a2", tipo: "editado", detalle: "Datos de impresora", created_at: "2026-11-30T15:00:00Z" },
    );
    const d = (await cargarImpresoras())!;
    expect(d.impresoras.find((i) => i.activoId === "a2")!.desactivadaAt).toBe("2026-11-28T15:00:00Z");
    expect(d.impresoras.find((i) => i.activoId === "a1")!.desactivadaAt).toBeUndefined();
  });

  it("assigns a supplier", async () => {
    expect((await asignarProveedor("a1", "p2")).error).toBeUndefined();
    expect(fake.db.inv_impresoras[0].proveedor_id).toBe("p2");
    expect((await asignarProveedor("a1", "p3")).error).toMatch(/no está disponible/);
  });
});

describe("suppliers", () => {
  it("creates one with the WhatsApp normalized and checks the email", async () => {
    const r = await crearProveedor({ nombre: " Toner Express ", contacto: "María", whatsapp: "(829) 555-1234", correo: " Ventas@Express.example ", notas: "" });
    expect(r.error).toBeUndefined();
    expect(fake.db.inv_proveedores.find((p) => p.id === r.id)).toMatchObject({ nombre: "Toner Express", contacto: "María", whatsapp: "18295551234", correo: "ventas@express.example", notas: null, activo: true });
    expect((await crearProveedor({ nombre: "" })).error).toMatch(/nombre/);
    expect((await crearProveedor({ nombre: "X", whatsapp: "12345" })).error).toMatch(/WhatsApp/);
    expect((await crearProveedor({ nombre: "X", correo: "no-es-correo" })).error).toMatch(/correo/);
  });

  it("edits, reactivates and deactivates", async () => {
    expect((await editarProveedor("p3", { nombre: "Viejo SRL", whatsapp: "", activo: true })).error).toBeUndefined();
    expect(fake.db.inv_proveedores[2]).toMatchObject({ nombre: "Viejo SRL", whatsapp: null, activo: true });
    expect((await desactivarProveedor("p1")).error).toBeUndefined();
    expect(fake.db.inv_proveedores[0].activo).toBe(false);
    expect((await editarProveedor("nada", { nombre: "X" })).error).toMatch(/ya no existe/);
  });
});

describe("quotes", () => {
  const item = { activo_id: "a1", suministro_indice: 1, cantidad: 2 };

  it("records a WhatsApp quote with the printer and supply read on the server, without sending email", async () => {
    const r = await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [item], mensaje: "  Hola, Carlos.  " });
    expect(r.error).toBeUndefined();
    expect(enviarCorreo).not.toHaveBeenCalled();
    expect(fake.db.inv_cotizaciones[0]).toMatchObject({
      id: r.id,
      proveedor_id: "p1",
      canal: "whatsapp",
      estado: "enviada",
      mensaje: "Hola, Carlos.",
      creado_por: "u1",
      items: [{ activo_id: "a1", impresora: "RICOH IM 430 RRHH", modelo: "RICOH IM 430", suministro_indice: 1, suministro: "Black Toner", porcentaje: 8, cantidad: 2 }],
    });
    // Not twice: the supply is now in an open quote.
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [item], mensaje: "Otra vez" })).error).toMatch(/cotización abierta/);
  });

  it("sends the email to the supplier with reply-to the requester, then records it", async () => {
    const r = await crearCotizacion({ proveedor_id: "p2", canal: "correo", items: [item], mensaje: "Buen día" });
    expect(r.error).toBeUndefined();
    expect(enviarCorreo).toHaveBeenCalledWith({ to: "cotiza@solo.example", replyTo: "geronimo@example.com", proveedor: "Solo correo SRL", solicitante: "Gerónimo Cordero", mensaje: "Buen día" });
    expect(fake.db.inv_cotizaciones[0]).toMatchObject({ canal: "correo", proveedor_id: "p2" });
  });

  it("records nothing when the email fails", async () => {
    enviarCorreo.mockRejectedValue(new Error("Configuración SMTP incompleta"));
    expect((await crearCotizacion({ proveedor_id: "p2", canal: "correo", items: [item], mensaje: "Buen día" })).error).toBe("No se pudo enviar el correo: Configuración SMTP incompleta");
    expect(fake.db.inv_cotizaciones).toHaveLength(0);
  });

  it("refuses a channel the supplier lacks, bad items and inactive suppliers", async () => {
    expect((await crearCotizacion({ proveedor_id: "p2", canal: "whatsapp", items: [item], mensaje: "x" })).error).toMatch(/no tiene WhatsApp/);
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "correo", items: [item], mensaje: "x" })).error).toBeUndefined();
    fake.db.inv_cotizaciones.length = 0;
    expect((await crearCotizacion({ proveedor_id: "p3", canal: "whatsapp", items: [item], mensaje: "x" })).error).toMatch(/desactivado/);
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [], mensaje: "x" })).error).toMatch(/al menos un/);
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [item], mensaje: "  " })).error).toMatch(/mensaje/);
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [{ ...item, cantidad: 0 }], mensaje: "x" })).error).toMatch(/cantidad/);
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [item, item], mensaje: "x" })).error).toMatch(/repetido/);
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [{ ...item, suministro_indice: 7 }], mensaje: "x" })).error).toMatch(/ya no existe/);
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "sms" as "correo", items: [item], mensaje: "x" })).error).toMatch(/Canal/);
    expect(fake.db.inv_cotizaciones).toHaveLength(0);
  });

  it("moves a quote enviada → cotizada (amount) → comprada and keeps it closed", async () => {
    const { id } = await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [item], mensaje: "x" });
    expect((await cambiarEstadoCotizacion(id!, "cotizada", 4850.456, "DOP", " Entrega en 2 días ")).error).toBeUndefined();
    expect(fake.db.inv_cotizaciones[0]).toMatchObject({ estado: "cotizada", monto: 4850.46, moneda: "DOP", notas: "Entrega en 2 días" });
    expect((await cambiarEstadoCotizacion(id!, "comprada")).error).toBeUndefined();
    expect(fake.db.inv_cotizaciones[0]).toMatchObject({ estado: "comprada", monto: 4850.46, moneda: "DOP" });
    expect((await cambiarEstadoCotizacion(id!, "cancelada")).error).toMatch(/cerrada/);
    // Closed: the supply can be quoted again.
    expect((await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [item], mensaje: "x" })).error).toBeUndefined();
  });

  it("validates state, amount and currency", async () => {
    const { id } = await crearCotizacion({ proveedor_id: "p1", canal: "whatsapp", items: [item], mensaje: "x" });
    expect((await cambiarEstadoCotizacion(id!, "otra" as "cotizada")).error).toMatch(/Estado/);
    expect((await cambiarEstadoCotizacion(id!, "cotizada", -1)).error).toMatch(/monto/);
    expect((await cambiarEstadoCotizacion(id!, "cotizada", 10, "EUR" as "USD")).error).toMatch(/Moneda/);
    expect((await cambiarEstadoCotizacion("nada", "cotizada")).error).toMatch(/ya no existe/);
    // An amount without currency defaults to pesos.
    expect((await cambiarEstadoCotizacion(id!, "cotizada", 25)).error).toBeUndefined();
    expect(fake.db.inv_cotizaciones[0]).toMatchObject({ monto: 25, moneda: "DOP" });
  });
});

describe("printers for the Consumibles side", () => {
  it("lists only monitored printers with their cartridges (no waste boxes); null without Ver", async () => {
    fake.db.inv_impresora_suministros.push({ activo_id: "a2", indice: 1, nombre: "Toner MLT-D111S", tipo: "toner", color: "negro", porcentaje: 40, nivel: 40, capacidad: 100 });
    const lista = (await impresorasParaStock())!;
    expect(lista).toEqual([
      {
        activoId: "a1",
        nombre: "RICOH IM 430 RRHH",
        modelo: "RICOH IM 430",
        modeloReportado: "RICOH IM 430",
        ip: "192.168.30.75",
        ubicacion: "Recursos Humanos",
        suministros: [expect.objectContaining({ indice: 1, nombre: "Black Toner", color: "negro", porcentaje: 8 })],
      },
    ]);
    flags = { can_view: false };
    expect(await impresorasParaStock()).toBeNull();
  });
});

describe("toner in the warehouse", () => {
  beforeEach(() => {
    fake.db.inv_stock_items = [
      { id: "s1", tipo: "consumible", nombre: "Print Cartridge IM 430", modelo: "418127", compatible_con: "RICOH IM 430", total: 0, minimo: 2, activo: true },
      { id: "s2", tipo: "consumible", nombre: "Viejo", modelo: null, compatible_con: null, total: 4, minimo: 1, activo: false },
      { id: "s3", tipo: "accesorio", nombre: "Mouse", modelo: null, compatible_con: null, total: 5, minimo: 1, activo: true },
    ];
    fake.db.inv_stock_movimientos = [{ id: "mov-a", item_id: "s1", tipo: "salida", cantidad: -1, detalle: "Cambio…", sin_existencia: true }];
    fake.db.inv_impresora_cambios = [
      { id: "cam-1", activo_id: "a1", suministro_indice: 1, suministro: "Black Toner", stock_item_id: "s1", porcentaje_antes: 8, porcentaje_despues: 100, detectado_at: "2026-12-02T15:00:00Z", movimiento_id: "mov-a", sin_existencia: true, regularizado_at: null },
      { id: "cam-2", activo_id: "a1", suministro_indice: 1, suministro: "Black Toner", stock_item_id: null, porcentaje_antes: 5, porcentaje_despues: 98, detectado_at: "2026-11-20T15:00:00Z", movimiento_id: null, sin_existencia: true, regularizado_at: null },
      { id: "cam-3", activo_id: "a1", suministro_indice: 1, suministro: "Black Toner", stock_item_id: "s1", porcentaje_antes: 5, porcentaje_despues: 98, detectado_at: "2026-11-01T15:00:00Z", movimiento_id: "mov-x", sin_existencia: false, regularizado_at: null },
    ];
  });

  it("needs Editar", async () => {
    flags = { can_view: true, can_edit: false };
    expect((await vincularStock("a1", 1, "s1")).error).toMatch(/permiso/);
    expect((await crearTonerAlmacen("a1", 1, { nombre: "X", total: 1, minimo: 1 })).error).toMatch(/permiso/);
    expect((await registrarEntradaFaltante("cam-1")).error).toMatch(/permiso/);
    expect((await guardarZonaImpresoras({ nombre: "Contabilidad" })).error).toMatch(/permiso/);
    expect(fake.db.inv_stock_movimientos).toHaveLength(1);
  });

  it("loads the warehouse consumables and the changes with the tab data", async () => {
    const d = (await cargarImpresoras())!;
    expect(d.stock.map((i) => [i.id, i.total, i.activo])).toEqual([
      ["s1", 0, true],
      ["s2", 4, false],
    ]);
    expect(d.cambios.map((c) => [c.id, c.sinExistencia, c.stockItemId])).toEqual([
      ["cam-1", true, "s1"],
      ["cam-2", true, null],
      ["cam-3", false, "s1"],
    ]);
  });

  it("links and unlinks a supply to a consumable", async () => {
    expect((await vincularStock("a1", 1, "s1")).error).toBeUndefined();
    expect(fake.db.inv_impresora_suministros[0].stock_item_id).toBe("s1");
    const d = (await cargarImpresoras())!;
    expect(d.impresoras[0].suministros[0].stockItemId).toBe("s1");
    expect((await vincularStock("a1", 1, null)).error).toBeUndefined();
    expect(fake.db.inv_impresora_suministros[0].stock_item_id).toBeNull();
    // Only consumables, active ones, on cartridges that exist.
    expect((await vincularStock("a1", 1, "s3")).error).toMatch(/ya no existe/);
    expect((await vincularStock("a1", 1, "s2")).error).toMatch(/inactivo/);
    expect((await vincularStock("a1", 2, "s1")).error).toMatch(/Solo el tóner/);
    expect((await vincularStock("a1", 7, "s1")).error).toMatch(/ya no existe/);
  });

  it("creates the consumable with its initial entry and links it", async () => {
    const r = await crearTonerAlmacen("a1", 1, { nombre: " Tóner negro IM 430 ", modelo: "418127", compatibleCon: "RICOH IM 430", total: 3, minimo: 2, costoUnitario: 4850.456, moneda: "DOP" });
    expect(r.error).toBeUndefined();
    expect(fake.db.inv_stock_items.find((i) => i.id === r.id)).toMatchObject({
      tipo: "consumible",
      nombre: "Tóner negro IM 430",
      categoria: "Tóner",
      modelo: "418127",
      compatible_con: "RICOH IM 430",
      total: 3,
      minimo: 2,
      costo_unitario: 4850.46,
      moneda: "DOP",
      activo: true,
    });
    expect(fake.db.inv_stock_movimientos.at(-1)).toMatchObject({ item_id: r.id, tipo: "entrada", cantidad: 3, detalle: "Existencia inicial", app_user_id: "u1" });
    expect(fake.db.inv_impresora_suministros[0].stock_item_id).toBe(r.id);

    expect((await crearTonerAlmacen("a1", 1, { nombre: "", total: 1, minimo: 1 })).error).toMatch(/nombre/);
    expect((await crearTonerAlmacen("a1", 1, { nombre: "X", total: -1, minimo: 1 })).error).toMatch(/unidades/);
    expect((await crearTonerAlmacen("a1", 2, { nombre: "X", total: 1, minimo: 1 })).error).toMatch(/Solo el tóner/);
  });

  it("registers the missing entry of a linked exit without touching the total, once", async () => {
    expect((await registrarEntradaFaltante("cam-1")).error).toBeUndefined();
    const entrada = fake.db.inv_stock_movimientos.at(-1)!;
    expect(entrada).toMatchObject({ item_id: "s1", tipo: "entrada", cantidad: 1, app_user_id: "u1" });
    expect(String(entrada.detalle)).toMatch(/^Entrada no registrada: cartucho usado en RICOH IM 430 RRHH \(Black Toner\)/);
    expect(fake.db.inv_stock_items[0].total).toBe(0);
    expect(fake.db.inv_impresora_cambios[0]).toMatchObject({ entrada_movimiento_id: entrada.id, stock_item_id: "s1", movimiento_id: "mov-a" });
    expect(fake.db.inv_impresora_cambios[0].regularizado_at).toBeTruthy();
    expect((await registrarEntradaFaltante("cam-1")).error).toMatch(/ya tiene su entrada/);
    expect((await registrarEntradaFaltante("cam-3")).error).toMatch(/ya tiene su entrada/);
    expect((await registrarEntradaFaltante("nada")).error).toMatch(/ya no existe/);
  });

  it("an unlinked exit needs the item: records exit and entry, links the supply", async () => {
    expect((await registrarEntradaFaltante("cam-2")).error).toMatch(/Elige el tóner/);
    expect((await registrarEntradaFaltante("cam-2", "s1")).error).toBeUndefined();
    const [salida, entrada] = fake.db.inv_stock_movimientos.slice(-2);
    expect(salida).toMatchObject({ item_id: "s1", tipo: "salida", cantidad: -1, sin_existencia: true, created_at: "2026-11-20T15:00:00Z" });
    expect(String(salida.detalle)).toBe("Cambio de tóner detectado en RICOH IM 430 RRHH (Black Toner): de 5 % a 98 %");
    expect(entrada).toMatchObject({ item_id: "s1", tipo: "entrada", cantidad: 1 });
    expect(fake.db.inv_stock_items[0].total).toBe(0);
    expect(fake.db.inv_impresora_cambios[1]).toMatchObject({ stock_item_id: "s1", movimiento_id: salida.id, entrada_movimiento_id: entrada.id });
    expect(fake.db.inv_impresora_suministros[0].stock_item_id).toBe("s1");
  });

  describe("by printer model", () => {
    const negro430 = { id: "s4", tipo: "consumible", nombre: "Tóner negro IM 430", modelo: null, compatible_con: null, total: 2, minimo: 1, activo: true, modelos_impresora: ["RICOH IM 430"], color_toner: "negro", tipo_suministro: "toner" };

    it("loads each consumable's printer models, color and type (empty before the migration)", async () => {
      fake.db.inv_stock_items.push(negro430);
      const d = (await cargarImpresoras())!;
      expect(d.stock.find((i) => i.id === "s4")).toMatchObject({ modelosImpresora: ["RICOH IM 430"], colorToner: "negro", tipoSuministro: "toner" });
      expect(d.stock.find((i) => i.id === "s1")).toMatchObject({ modelosImpresora: [], colorToner: null, tipoSuministro: null });
    });

    it("creates the consumable for the printer's model: the supply uses it by model, without a link of its own", async () => {
      fake.db.inv_impresora_suministros[0].stock_item_id = "s1";
      const r = await crearTonerAlmacen("a1", 1, { nombre: "Tóner negro IM 430", total: 2, minimo: 1, modelosImpresora: ["Ricoh IM 430"], colorToner: "negro", tipoSuministro: "toner" });
      expect(r).toEqual({ id: expect.any(String), origen: "modelo" });
      expect(fake.db.inv_stock_items.find((i) => i.id === r.id)).toMatchObject({ modelos_impresora: ["RICOH IM 430"], color_toner: "negro", tipo_suministro: "toner" });
      // The exception it had is gone: the model's consumable is this one now.
      expect(fake.db.inv_impresora_suministros[0].stock_item_id).toBeNull();
    });

    it("creates it as an exception when the model doesn't resolve to it", async () => {
      // Another active black IM 430 already: two candidates, so this printer keeps its own link.
      fake.db.inv_stock_items.push(negro430);
      const r = await crearTonerAlmacen("a1", 1, { nombre: "Genérico IM 430", total: 0, minimo: 1, modelosImpresora: ["RICOH IM 430"], colorToner: "negro", tipoSuministro: "toner" });
      expect(r.origen).toBe("impresora");
      expect(fake.db.inv_impresora_suministros[0].stock_item_id).toBe(r.id);
      // Without models it is always an exception.
      const r2 = await crearTonerAlmacen("a1", 1, { nombre: "Otro", total: 0, minimo: 1 });
      expect(r2.origen).toBe("impresora");
      expect(fake.db.inv_stock_items.find((i) => i.id === r2.id)?.modelos_impresora).toBeUndefined();
    });

    it("validates the color, the type and the models", async () => {
      const malo = (o: object) => crearTonerAlmacen("a1", 1, { nombre: "X", total: 0, minimo: 0, ...o });
      expect((await malo({ colorToner: "verde" })).error).toMatch(/Color no válido/);
      expect((await malo({ tipoSuministro: "residuos" })).error).toMatch(/Tipo de suministro no válido/);
      expect((await malo({ modelosImpresora: Array.from({ length: 21 }, (_, n) => `M${n}`) })).error).toMatch(/como máximo 20/);
      expect(fake.db.inv_stock_items).toHaveLength(3);
    });

    it("'Usar el del modelo' removes the printer's exception", async () => {
      fake.db.inv_impresora_suministros[0].stock_item_id = "s1";
      expect((await vincularStock("a1", 1, null)).error).toBeUndefined();
      expect(fake.db.inv_impresora_suministros[0].stock_item_id).toBeNull();
    });

    it("the missing entry of an unlinked exit doesn't add an exception when the model already uses that item", async () => {
      fake.db.inv_stock_items.push(negro430);
      expect((await registrarEntradaFaltante("cam-2", "s4")).error).toBeUndefined();
      expect(fake.db.inv_impresora_cambios[1]).toMatchObject({ stock_item_id: "s4" });
      expect(fake.db.inv_impresora_suministros[0].stock_item_id).toBeUndefined();
    });
  });

  it("releases the change when the entry can't be written", async () => {
    fake.fallar("inv_stock_movimientos", "insert");
    expect((await registrarEntradaFaltante("cam-1")).error).toMatch(/No se pudo/);
    expect(fake.db.inv_impresora_cambios[0].regularizado_at).toBeNull();
  });
});

describe("zones", () => {
  it("creates a zone with Editar and refuses a repeated name", async () => {
    const r = await guardarZonaImpresoras({ nombre: " Contabilidad ", descripcion: "Piso 2, junto a RRHH" });
    expect(r.error).toBeUndefined();
    expect(fake.db.inv_ubicaciones.find((z) => z.id === r.id)).toMatchObject({ nombre: "Contabilidad", descripcion: "Piso 2, junto a RRHH", es_almacen: false });
    expect((await guardarZonaImpresoras({ nombre: "contabilidad" })).error).toBe("Ya hay una zona con ese nombre.");
    expect((await guardarZonaImpresoras({ nombre: "  " })).error).toMatch(/nombre/);
    // Without a description the column isn't sent (it may not exist yet).
    const sinDescripcion = await guardarZonaImpresoras({ nombre: "Ferretería" });
    expect(fake.db.inv_ubicaciones.find((z) => z.id === sinDescripcion.id)).not.toHaveProperty("descripcion");
  });

  it("renames a zone and keeps the names unique", async () => {
    expect((await guardarZonaImpresoras({ id: "z1", nombre: "RRHH", descripcion: "Piso 2" })).error).toBeUndefined();
    expect(fake.db.inv_ubicaciones[0]).toMatchObject({ id: "z1", nombre: "RRHH", descripcion: "Piso 2" });
    expect((await guardarZonaImpresoras({ id: "z1", nombre: "Kexford" })).error).toBe("Ya hay una zona con ese nombre.");
    expect((await guardarZonaImpresoras({ id: "nada", nombre: "Otra" })).error).toMatch(/ya no existe/);
  });
});
