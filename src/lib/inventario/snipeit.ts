// Pure rules of the Snipe-IT CSV import (/inventario-ti/importar, Fase 1,
// user 2026-12-01): recognize the export's columns, read each row into the
// app's shapes, and plan what the import will do (new / update by tag / omit)
// so the preview can show it before anything is written. The server action
// only executes the plan. See docs/superpowers/specs/2026-12-01-inventario-ti-design.md.

import { parseCsv } from "@/lib/csv";
import type { Categoria, Contacto, Empresa, EstadoActivo, Ubicacion } from "./tipos";

export type CampoImport =
  | "etiqueta"
  | "nombre"
  | "modelo"
  | "fabricante"
  | "categoria"
  | "serie"
  | "mac"
  | "imei"
  | "imei2"
  | "estado"
  | "asignadoA"
  | "emailAsignado"
  | "ubicacion"
  | "empresa"
  | "fechaCompra"
  | "costo"
  | "garantiaMeses"
  | "ordenCompra"
  | "proveedor"
  | "notas";

/** The fields a CSV column can be mapped to, in the order the mapping UI lists them. */
export const CAMPOS_IMPORT: { campo: CampoImport; label: string }[] = [
  { campo: "etiqueta", label: "Etiqueta" },
  { campo: "nombre", label: "Nombre" },
  { campo: "modelo", label: "Modelo" },
  { campo: "fabricante", label: "Fabricante" },
  { campo: "categoria", label: "Categoría" },
  { campo: "serie", label: "Número de serie" },
  { campo: "mac", label: "Dirección MAC" },
  { campo: "imei", label: "IMEI" },
  { campo: "imei2", label: "IMEI 2" },
  { campo: "estado", label: "Estado" },
  { campo: "asignadoA", label: "Asignado a" },
  { campo: "emailAsignado", label: "Correo del asignado" },
  { campo: "ubicacion", label: "Ubicación" },
  { campo: "empresa", label: "Empresa" },
  { campo: "fechaCompra", label: "Fecha de compra" },
  { campo: "costo", label: "Costo" },
  { campo: "garantiaMeses", label: "Garantía (meses)" },
  { campo: "ordenCompra", label: "Orden de compra" },
  { campo: "proveedor", label: "Proveedor" },
  { campo: "notas", label: "Notas" },
];

export interface FilaImport {
  etiqueta: string | null;
  nombre: string | null;
  modelo: string | null;
  fabricante: string | null;
  categoria: string | null;
  serie: string | null;
  mac: string | null;
  imei: string | null;
  imei2: string | null;
  estado: EstadoActivo;
  asignadoA: string | null;
  emailAsignado: string | null;
  ubicacion: string | null;
  empresa: string | null;
  /** YYYY-MM-DD */
  fechaCompra: string | null;
  costo: number | null;
  garantiaMeses: number | null;
  ordenCompra: string | null;
  proveedor: string | null;
  notas: string | null;
  avisos: string[];
}

export interface FilaPlan extends FilaImport {
  /** 1-based data row of the CSV (the header is not counted). */
  numero: number;
  accion: "nueva" | "actualizar" | "omitir";
  activoId: string | null;
  contactoId: string | null;
  empresaId: string | null;
}

const sinAcentos = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Header key: no accents, case or punctuation, so "Número de serie" and "numero-de-serie" agree. */
const claveEncabezado = (s: string) => sinAcentos(s).replace(/[^a-z0-9]/g, "");

/** Name key: no accents or case, punctuation as space, spaces collapsed. */
const claveNombre = (s: string) =>
  sinAcentos(s)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// Snipe-IT exports its column titles in the UI language, and people rename
// them when they massage the file in Excel, so both languages and the usual
// variants are listed. Keys are already in claveEncabezado form.
const ENCABEZADOS: Record<string, CampoImport> = {
  assettag: "etiqueta",
  etiquetadeactivo: "etiqueta",
  etiquetadelactivo: "etiqueta",
  etiqueta: "etiqueta",
  name: "nombre",
  assetname: "nombre",
  nombre: "nombre",
  nombredelactivo: "nombre",
  nombredeactivo: "nombre",
  serial: "serie",
  serialnumber: "serie",
  serie: "serie",
  numerodeserie: "serie",
  model: "modelo",
  modelo: "modelo",
  manufacturer: "fabricante",
  fabricante: "fabricante",
  category: "categoria",
  categoria: "categoria",
  status: "estado",
  statuslabel: "estado",
  estado: "estado",
  checkedoutto: "asignadoA",
  assignedto: "asignadoA",
  asignadoa: "asignadoA",
  email: "emailAsignado",
  correo: "emailAsignado",
  correoelectronico: "emailAsignado",
  location: "ubicacion",
  ubicacion: "ubicacion",
  company: "empresa",
  compania: "empresa",
  empresa: "empresa",
  purchasedate: "fechaCompra",
  fechadecompra: "fechaCompra",
  purchasecost: "costo",
  cost: "costo",
  costo: "costo",
  costodecompra: "costo",
  warranty: "garantiaMeses",
  warrantymonths: "garantiaMeses",
  garantia: "garantiaMeses",
  mesesdegarantia: "garantiaMeses",
  ordernumber: "ordenCompra",
  numerodeorden: "ordenCompra",
  ordendecompra: "ordenCompra",
  supplier: "proveedor",
  proveedor: "proveedor",
  notes: "notas",
  notas: "notas",
  macaddress: "mac",
  mac: "mac",
  direccionmac: "mac",
  imei: "imei",
  imei1: "imei",
  imei2: "imei2",
};

// "Model No." is the manufacturer's part number (e.g. P137G), worse than the
// model name for the app's "modelo", so it is only a fallback.
const ENCABEZADOS_NUMERO_MODELO = new Set(["modelno", "modelnumber", "numerodemodelo"]);

export function mapearEncabezados(headers: string[]): (CampoImport | null)[] {
  const usados = new Set<CampoImport>();
  const mapa = headers.map((h): CampoImport | null => {
    const campo = ENCABEZADOS[claveEncabezado(h)];
    // First match wins: a file with "Name" and "Asset Name" must not feed one
    // field from two columns.
    if (!campo || usados.has(campo)) return null;
    usados.add(campo);
    return campo;
  });
  if (!usados.has("modelo")) {
    const i = headers.findIndex((h) => ENCABEZADOS_NUMERO_MODELO.has(claveEncabezado(h)));
    if (i >= 0) mapa[i] = "modelo";
  }
  return mapa;
}

// Snipe-IT's default status labels plus the Spanish ones people create, keyed
// by claveNombre ("Lost/Stolen" → "lost stolen").
const ESTADOS: Record<string, EstadoActivo> = {
  "ready to deploy": "disponible",
  "listo para asignar": "disponible",
  disponible: "disponible",
  available: "disponible",
  deployed: "asignado",
  asignado: "asignado",
  "checked out": "asignado",
  pending: "pendiente",
  pendiente: "pendiente",
  archived: "archivado",
  archivado: "archivado",
  "out for repair": "en_reparacion",
  "out for diagnostics": "en_reparacion",
  "en reparacion": "en_reparacion",
  broken: "danado",
  danado: "danado",
  defective: "danado",
  lost: "robado",
  stolen: "robado",
  "lost stolen": "robado",
  robado: "robado",
  perdido: "robado",
};

export function mapearEstado(texto: string | null): { estado: EstadoActivo; aviso: string | null } {
  const limpio = texto?.trim() ?? "";
  if (!limpio) return { estado: "disponible", aviso: null };
  const estado = ESTADOS[claveNombre(limpio)];
  if (estado) return { estado, aviso: null };
  // Pendiente keeps an unknown asset out of the "available to hand out" pool
  // until someone looks at it.
  return { estado: "pendiente", aviso: `Estado desconocido «${limpio}»: se importa como Pendiente` };
}

function fechaIso(anio: number, mes: number, dia: number): string | null {
  if (mes < 1 || mes > 12 || dia < 1) return null;
  // Day 0 of the next month is the last day of this one, so 31/02 is rejected.
  const diasDelMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  if (dia > diasDelMes) return null;
  return `${String(anio).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

function parsearFecha(texto: string): string | null {
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(texto);
  if (iso) return fechaIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const dm = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(texto);
  if (!dm) return null;
  const a = Number(dm[1]);
  const b = Number(dm[2]);
  const anio = Number(dm[3]);
  // US exports write M/D, Dominicans write D/M; a part over 12 settles it, and
  // when both could be a month the local day-first reading wins.
  if (a > 12) return fechaIso(anio, b, a);
  if (b > 12) return fechaIso(anio, a, b);
  return fechaIso(anio, b, a);
}

function parsearCosto(texto: string): number | null {
  let s = texto
    .replace(/RD\$|US\$|\$|USD|DOP/gi, "")
    .replace(/\s/g, "");
  if (!s) return null;
  const coma = s.lastIndexOf(",");
  const punto = s.lastIndexOf(".");
  if (coma >= 0 && punto >= 0) {
    // Both present: whichever comes last is the decimal separator.
    s = coma > punto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (coma >= 0) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3}){2,}$/.test(s)) {
    // "1.250.000" can only be thousands; a single dot stays decimal because
    // Snipe-IT itself exports "1250.50".
    s = s.replace(/\./g, "");
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

function parsearGarantia(texto: string): number | null {
  const m = /^(\d+)\s*(?:months?|meses|mes)?$/.exec(sinAcentos(texto));
  return m ? Number(m[1]) : null;
}

export function parsearFila(fila: string[], mapa: (CampoImport | null)[]): FilaImport {
  const valores = new Map<CampoImport, string>();
  mapa.forEach((campo, i) => {
    const v = (fila[i] ?? "").trim();
    if (campo && v) valores.set(campo, v);
  });
  const texto = (campo: CampoImport) => valores.get(campo) ?? null;
  const avisos: string[] = [];

  const fechaTexto = texto("fechaCompra");
  const fechaCompra = fechaTexto ? parsearFecha(fechaTexto) : null;
  if (fechaTexto && !fechaCompra) avisos.push(`Fecha de compra no válida: ${fechaTexto}`);

  const costoTexto = texto("costo");
  const costo = costoTexto ? parsearCosto(costoTexto) : null;
  if (costoTexto && costo === null) avisos.push(`Costo no válido: ${costoTexto}`);

  const garantiaTexto = texto("garantiaMeses");
  const garantiaMeses = garantiaTexto ? parsearGarantia(garantiaTexto) : null;
  if (garantiaTexto && garantiaMeses === null) avisos.push(`Garantía no válida: ${garantiaTexto}`);

  const asignadoA = texto("asignadoA");
  const emailAsignado = texto("emailAsignado");
  const estadoTexto = texto("estado");
  const mapeado = mapearEstado(estadoTexto);
  if (mapeado.aviso) avisos.push(mapeado.aviso);
  let estado = mapeado.estado;
  // A checked-out asset in Snipe-IT keeps its deployable label ("Ready to
  // Deploy") in report exports, so a holder plus "available" means it is out.
  if ((asignadoA || emailAsignado) && estado === "disponible") estado = "asignado";

  return {
    etiqueta: texto("etiqueta"),
    nombre: texto("nombre"),
    modelo: texto("modelo"),
    fabricante: texto("fabricante"),
    categoria: texto("categoria"),
    serie: texto("serie"),
    mac: texto("mac"),
    imei: texto("imei"),
    imei2: texto("imei2"),
    estado,
    asignadoA,
    emailAsignado,
    ubicacion: texto("ubicacion"),
    empresa: texto("empresa"),
    fechaCompra,
    costo,
    garantiaMeses,
    ordenCompra: texto("ordenCompra"),
    proveedor: texto("proveedor"),
    notas: texto("notas"),
    avisos,
  };
}

/** Among several candidates, the only active one; null when it is still ambiguous. */
function unico(candidatos: Contacto[]): Contacto | null {
  if (candidatos.length === 1) return candidatos[0];
  const activos = candidatos.filter((c) => c.activo);
  return activos.length === 1 ? activos[0] : null;
}

/** "Apellido, Nombre" → "Nombre Apellido", then claveNombre. */
function claveNombrePersona(nombre: string): string {
  const coma = nombre.indexOf(",");
  const ordenado = coma >= 0 ? `${nombre.slice(coma + 1)} ${nombre.slice(0, coma)}` : nombre;
  return claveNombre(ordenado);
}

export function emparejarContacto(
  nombre: string | null,
  email: string | null,
  contactos: Contacto[],
): Contacto | null {
  // The email is unique per person, the name is not, so it is tried first.
  const correo = email?.trim().toLowerCase();
  if (correo) {
    const porCorreo = unico(contactos.filter((c) => c.email?.trim().toLowerCase() === correo));
    if (porCorreo) return porCorreo;
  }
  const clave = nombre ? claveNombrePersona(nombre) : "";
  if (!clave) return null;
  // Ambiguous names return null on purpose: a wrong holder would end up on
  // someone's acta, an unassigned asset only needs a manual check.
  return unico(contactos.filter((c) => claveNombrePersona(c.nombre) === clave));
}

export function planImportacion(input: {
  filas: FilaImport[];
  existentes: { id: string; etiqueta: string }[];
  contactos: Contacto[];
  categorias: Categoria[];
  ubicaciones: Ubicacion[];
  empresas: Empresa[];
}): {
  filas: FilaPlan[];
  categoriasNuevas: string[];
  ubicacionesNuevas: string[];
  resumen: { nuevas: number; actualizar: number; omitidas: number; conAvisos: number };
} {
  const existentes = new Map(input.existentes.map((a) => [a.etiqueta.trim().toLowerCase(), a.id]));
  const empresas = new Map(input.empresas.map((e) => [claveNombre(e.nombre), e.id]));
  const categoriasConocidas = new Set(input.categorias.map((c) => claveNombre(c.nombre)));
  const ubicacionesConocidas = new Set(input.ubicaciones.map((u) => claveNombre(u.nombre)));
  const categoriasNuevas: string[] = [];
  const ubicacionesNuevas: string[] = [];
  const etiquetasVistas = new Set<string>();

  // Adds the name to the "to create" list once, keeping its first spelling.
  const anotarNueva = (nombre: string | null, conocidas: Set<string>, nuevas: string[]) => {
    if (!nombre) return;
    const clave = claveNombre(nombre);
    if (!clave || conocidas.has(clave)) return;
    conocidas.add(clave);
    nuevas.push(nombre);
  };

  const filas = input.filas.map((f, i): FilaPlan => {
    const plan: FilaPlan = {
      ...f,
      avisos: [...f.avisos],
      numero: i + 1,
      accion: "nueva",
      activoId: null,
      contactoId: null,
      empresaId: null,
    };
    const omitir = (aviso: string): FilaPlan => ({ ...plan, accion: "omitir", avisos: [...plan.avisos, aviso] });

    if (!f.etiqueta && !f.nombre) return omitir("Fila sin etiqueta ni nombre");
    plan.nombre = f.nombre ?? f.modelo ?? f.etiqueta;

    if (f.etiqueta) {
      const clave = f.etiqueta.trim().toLowerCase();
      if (etiquetasVistas.has(clave)) return omitir("Etiqueta repetida en el archivo");
      etiquetasVistas.add(clave);
      const id = existentes.get(clave);
      if (id) {
        plan.accion = "actualizar";
        plan.activoId = id;
      }
    }

    if (f.asignadoA || f.emailAsignado) {
      const contacto = emparejarContacto(f.asignadoA, f.emailAsignado, input.contactos);
      if (!contacto) {
        plan.avisos.push(`No se encontró a «${f.asignadoA ?? f.emailAsignado}» en la Agenda: queda sin asignar`);
        // "Asignado" with nobody to hold it would be a lie in the app.
        if (plan.estado === "asignado") plan.estado = "disponible";
      } else if (plan.estado === "asignado") {
        // Only an asset that is out has a holder; one in repair or archived
        // with a leftover "Checked Out To" stays with TI.
        plan.contactoId = contacto.id;
      }
    }

    if (f.empresa) {
      const id = empresas.get(claveNombre(f.empresa));
      if (id) plan.empresaId = id;
      else plan.avisos.push(`Empresa «${f.empresa}» no existe: queda sin empresa`);
    }

    anotarNueva(f.categoria, categoriasConocidas, categoriasNuevas);
    anotarNueva(f.ubicacion, ubicacionesConocidas, ubicacionesNuevas);
    return plan;
  });

  const cuenta = (accion: FilaPlan["accion"]) => filas.filter((f) => f.accion === accion).length;
  return {
    filas,
    categoriasNuevas,
    ubicacionesNuevas,
    resumen: {
      nuevas: cuenta("nueva"),
      actualizar: cuenta("actualizar"),
      omitidas: cuenta("omitir"),
      // Omitted rows always carry their reason, so they are counted apart.
      conAvisos: filas.filter((f) => f.accion !== "omitir" && f.avisos.length > 0).length,
    },
  };
}

export function leerCsvSnipeIt(texto: string): {
  encabezados: string[];
  mapa: (CampoImport | null)[];
  filas: FilaImport[];
} {
  // Excel saves "CSV UTF-8" with a BOM that would otherwise stick to the
  // first header and hide it from the mapping.
  const sinBom = texto.replace(/^﻿/, "");
  const lineas = parseCsv(sinBom).filter((fila) => fila.some((v) => v.trim() !== ""));
  if (lineas.length === 0) return { encabezados: [], mapa: [], filas: [] };
  const encabezados = lineas[0].map((h) => h.trim());
  const mapa = mapearEncabezados(encabezados);
  return { encabezados, mapa, filas: lineas.slice(1).map((fila) => parsearFila(fila, mapa)) };
}
