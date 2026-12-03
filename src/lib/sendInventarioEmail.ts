import "server-only";
import nodemailer from "nodemailer";
import { lookup } from "node:dns/promises";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildBrandedEmailHtml } from "@/lib/emailTemplates";

// Emails of the IT inventory (user, 2026-12-01): an act waiting for the
// person's signature, and the daily list of inactive people who still hold
// equipment. Same SMTP setup as the other notification emails.

interface EmailSettings {
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_pass: string;
  smtp_sender_name: string | null;
  smtp_admin_email: string | null;
}

async function getEmailSettings(): Promise<EmailSettings> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("email_settings").select("*").eq("id", true).single();
  if (error || !data || !data.smtp_host) {
    throw new Error("Configuración SMTP incompleta");
  }
  return data as EmailSettings;
}

// Office365's SMTP host can resolve to an IPv6 address this host can't
// route to; connect to its IPv4 address while validating the real name.
async function resolveConnectHost(host: string): Promise<string> {
  try {
    const { address } = await lookup(host, { family: 4 });
    return address;
  } catch {
    return host;
  }
}

async function buildTransport(settings: EmailSettings) {
  const connectHost = await resolveConnectHost(settings.smtp_host);
  return nodemailer.createTransport({
    host: connectHost,
    port: settings.smtp_port,
    secure: settings.smtp_port === 465,
    auth: { user: settings.smtp_user, pass: settings.smtp_pass },
    tls: { servername: settings.smtp_host },
  });
}

function fromAddress(settings: EmailSettings): string {
  const name = settings.smtp_sender_name ?? "Gente Sánchez Business";
  const address = settings.smtp_admin_email ?? settings.smtp_user;
  return `${name} <${address}>`;
}

async function fetchPlatformLogoUrl(): Promise<string | null> {
  try {
    const admin = createAdminClient();
    const { data } = await admin.from("platform_settings").select("logo_url").eq("id", true).maybeSingle();
    return data?.logo_url ?? null;
  } catch {
    return null;
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const PIE = "Correo generado automáticamente por Gente Sánchez Business · Inventario de TI.";

export async function sendActaParaFirmarEmail(input: {
  to: string;
  nombre: string;
  numero: string;
  tecnico: string;
  equipos: { etiqueta: string; nombre: string }[];
  url: string;
}): Promise<void> {
  const settings = await getEmailSettings();
  const [transport, logoUrl] = await Promise.all([buildTransport(settings), fetchPlatformLogoUrl()]);
  const lista = input.equipos
    .map((e) => `<li style="margin:0 0 4px;"><strong>${escapeHtml(e.nombre)}</strong> · ${escapeHtml(e.etiqueta)}</li>`)
    .join("");

  const html = buildBrandedEmailHtml({
    title: "Tienes un acuse de entrega por firmar",
    bodyHtml: `
      <p style="margin:0 0 12px;">Hola, ${escapeHtml(input.nombre)}. ${escapeHtml(input.tecnico)}, del Departamento de Tecnología, te entregó estos equipos:</p>
      <ul style="margin:0 0 14px;padding-left:20px;">${lista}</ul>
      <p style="margin:0;">Revisa el acuse <strong>${escapeHtml(input.numero)}</strong> y fírmalo desde la plataforma para confirmar que los recibiste.</p>
    `,
    ctaText: "Ver y firmar el acuse",
    ctaUrl: input.url,
    logoUrl,
    footerText: PIE,
  });

  await transport.sendMail({
    from: fromAddress(settings),
    to: input.to,
    subject: `Inventario TI · Acuse de entrega por firmar ${input.numero}`,
    text: `Hola, ${input.nombre}. ${input.tecnico} te entregó: ${input.equipos.map((e) => `${e.nombre} (${e.etiqueta})`).join(", ")}.\nFirma el acuse ${input.numero}: ${input.url}`,
    html,
  });
}

export async function sendInactivosEmail(input: {
  to: string[];
  personas: { texto: string; equipos: string[] }[];
  url: string;
}): Promise<void> {
  if (input.to.length === 0 || input.personas.length === 0) return;
  const settings = await getEmailSettings();
  const [transport, logoUrl] = await Promise.all([buildTransport(settings), fetchPlatformLogoUrl()]);
  const bloques = input.personas
    .map(
      (p) => `
      <div style="margin:0 0 12px;padding:10px 14px;background:#fdf3e3;border-radius:10px;">
        <p style="margin:0 0 4px;font-weight:bold;color:#18181b;">${escapeHtml(p.texto)}</p>
        <p style="margin:0;font-size:13px;color:#52525b;">${p.equipos.map(escapeHtml).join(" · ")}</p>
      </div>`,
    )
    .join("");

  const html = buildBrandedEmailHtml({
    title: "Equipos por retirar de usuarios inactivos",
    bodyHtml: `
      ${bloques}
      <p style="margin:12px 0 0;font-size:13px;color:#52525b;">Este recordatorio llega cada día a las 8:00 a. m. hasta que los equipos se retiren.</p>
    `,
    ctaText: "Abrir Inventario de TI",
    ctaUrl: input.url,
    logoUrl,
    footerText: PIE,
  });

  await Promise.all(
    input.to.map((to) =>
      transport.sendMail({
        from: fromAddress(settings),
        to,
        subject: `Inventario TI · Equipos por retirar (${input.personas.length})`,
        text: `${input.personas.map((p) => `${p.texto}: ${p.equipos.join(", ")}`).join("\n")}\n\n${input.url}`,
        html,
      }),
    ),
  );
}

// A payroll charge for a damaged, stolen or lost asset waiting for Recursos
// Humanos (Incidentes y cobros, 2026-12-01).
export async function sendCobroPorAprobarEmail(input: {
  to: string[];
  numero: string;
  tipo: string;
  /** Formatted total, or null when nothing is charged (report only). */
  total: string | null;
  cuotas: number;
  url: string;
}): Promise<void> {
  if (input.to.length === 0) return;
  const settings = await getEmailSettings();
  const [transport, logoUrl] = await Promise.all([buildTransport(settings), fetchPlatformLogoUrl()]);
  const detalle = input.total
    ? `Se propone un cobro de <strong>${escapeHtml(input.total)}</strong> en ${input.cuotas} ${input.cuotas === 1 ? "descuento" : "cuotas"} por nómina.`
    : "No se propone cobro: es solo para conocimiento.";
  const html = buildBrandedEmailHtml({
    title: `Solicitud de cobro por ${input.tipo.toLowerCase()} de equipo`,
    bodyHtml: `
      <p style="margin:0 0 12px;">El Departamento de Tecnología reportó el incidente <strong>${escapeHtml(input.numero)}</strong>.</p>
      <p style="margin:0;">${detalle} Revisa la evidencia y apruébalo o recházalo.</p>
    `,
    ctaText: "Revisar solicitud",
    ctaUrl: input.url,
    logoUrl,
    footerText: PIE,
  });
  await Promise.all(
    input.to.map((to) =>
      transport.sendMail({
        from: fromAddress(settings),
        to,
        subject: `Inventario TI · Solicitud de cobro ${input.numero} por aprobar`,
        text: `Incidente ${input.numero} (${input.tipo}). ${input.total ? `Cobro propuesto: ${input.total} en ${input.cuotas} cuota(s).` : "Sin cobro."}\n${input.url}`,
        html,
      }),
    ),
  );
}

// Venta de activos (2026-12-01): one generic notice (request received,
// awarded or not, installments changed, publications at their closing date…)
// with the same branded template. Plain-text paragraphs, escaped here.
export async function sendVentaEmail(input: {
  to: string | string[];
  /** Appended to "Venta de activos · ". */
  asunto: string;
  titulo: string;
  parrafos: string[];
  ctaTexto: string;
  url: string;
}): Promise<void> {
  const destinos = (Array.isArray(input.to) ? input.to : [input.to]).filter((d) => !!d && d.includes("@"));
  if (destinos.length === 0) return;
  const settings = await getEmailSettings();
  const [transport, logoUrl] = await Promise.all([buildTransport(settings), fetchPlatformLogoUrl()]);
  const html = buildBrandedEmailHtml({
    title: input.titulo,
    bodyHtml: input.parrafos
      .map((p, i) => `<p style="margin:0 0 ${i === input.parrafos.length - 1 ? 0 : 12}px;">${escapeHtml(p)}</p>`)
      .join(""),
    ctaText: input.ctaTexto,
    ctaUrl: input.url,
    logoUrl,
    footerText: "Correo generado automáticamente por Gente Sánchez Business · Venta de activos.",
  });
  await Promise.all(
    destinos.map((to) =>
      transport.sendMail({
        from: fromAddress(settings),
        to,
        subject: `Venta de activos · ${input.asunto}`,
        text: `${input.parrafos.join("\n\n")}\n\n${input.url}`,
        html,
      }),
    ),
  );
}

// Daily reminder to TI (Servicios y licencias, 2026-12-01): licenses and
// services whose renewal is within 15 days or already past without a new date.
// Since Impresoras (2026-12-02) the same email also lists low toner / ink
// and printers without an answer for more than 24 h.
export async function sendRenovacionesEmail(input: {
  to: string[];
  items: { nombre: string; detalle: string; cuando: string; vencida: boolean }[];
  url: string;
  impresoras?: { nombre: string; detalle: string; cuando: string; vencida: boolean }[];
  urlImpresoras?: string;
}): Promise<void> {
  const destinos = input.to.filter((d) => !!d && d.includes("@"));
  const impresoras = input.impresoras ?? [];
  if (destinos.length === 0 || input.items.length + impresoras.length === 0) return;
  const settings = await getEmailSettings();
  const [transport, logoUrl] = await Promise.all([buildTransport(settings), fetchPlatformLogoUrl()]);
  const bloque = (i: { nombre: string; detalle: string; cuando: string; vencida: boolean }) => `
      <div style="margin:0 0 10px;padding:10px 14px;background:${i.vencida ? "#fdecec" : "#fdf3e3"};border-radius:10px;">
        <p style="margin:0 0 2px;font-weight:bold;color:#18181b;">${escapeHtml(i.nombre)} · <span style="color:${i.vencida ? "#b91c1c" : "#92400e"};">${escapeHtml(i.cuando)}</span></p>
        <p style="margin:0;font-size:13px;color:#52525b;">${escapeHtml(i.detalle)}</p>
      </div>`;
  const subtitulo = (t: string) => `<p style="margin:16px 0 8px;font-size:13px;font-weight:bold;color:#3f3f46;text-transform:uppercase;letter-spacing:.04em;">${escapeHtml(t)}</p>`;
  const ambos = input.items.length > 0 && impresoras.length > 0;
  const renovaciones = input.items.length
    ? `${ambos ? subtitulo("Renovaciones") : ""}${input.items.map(bloque).join("")}
      <p style="margin:12px 0 0;font-size:13px;color:#52525b;">Cuando renueves, actualiza la fecha de renovación en el Inventario de TI para dejar de recibir este aviso.</p>`
    : "";
  const deImpresoras = impresoras.length
    ? `${ambos ? subtitulo("Impresoras") : ""}${impresoras.map(bloque).join("")}
      ${input.urlImpresoras ? `<p style="margin:12px 0 0;font-size:13px;color:#52525b;">Envía el tóner a cotizar desde <a href="${escapeHtml(input.urlImpresoras)}" style="color:#036E6C;">Inventario de TI › Impresoras</a>.</p>` : ""}`
    : "";

  const titulo = ambos
    ? "Avisos diarios de TI: renovaciones e impresoras"
    : impresoras.length
      ? "Impresoras: tóner bajo o sin respuesta"
      : "Renovaciones próximas de licencias y servicios";
  const html = buildBrandedEmailHtml({
    title: titulo,
    bodyHtml: `${renovaciones}${deImpresoras}`,
    ctaText: "Abrir Inventario de TI",
    ctaUrl: input.items.length ? input.url : (input.urlImpresoras ?? input.url),
    logoUrl,
    footerText: PIE,
  });
  const asunto = [
    input.items.length && `Renovaciones próximas (${input.items.length})`,
    impresoras.length && `Impresoras (${impresoras.length})`,
  ]
    .filter(Boolean)
    .join(" · ");

  await Promise.all(
    destinos.map((to) =>
      transport.sendMail({
        from: fromAddress(settings),
        to,
        subject: `Inventario TI · ${asunto}`,
        text: `${[...input.items, ...impresoras].map((i) => `${i.nombre} (${i.cuando}): ${i.detalle}`).join("\n")}\n\n${input.items.length ? input.url : (input.urlImpresoras ?? input.url)}`,
        html,
      }),
    ),
  );
}

// Impresoras (2026-12-02): a toner / ink quote request to the printer's
// supplier, sent as the editable message TI wrote in the portal. The reply
// goes to whoever sent it (reply-to), not to the platform's mailbox.
export async function sendCotizacionEmail(input: {
  to: string;
  replyTo: string | null;
  proveedor: string;
  solicitante: string;
  mensaje: string;
}): Promise<void> {
  const settings = await getEmailSettings();
  const [transport, logoUrl] = await Promise.all([buildTransport(settings), fetchPlatformLogoUrl()]);
  const parrafos = input.mensaje
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const logo = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="" width="36" height="36" style="border-radius:8px;display:block;margin:0 0 14px;" />`
    : "";
  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px 16px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#27272a;font-size:15px;line-height:1.55;">
    <div style="max-width:560px;">
      ${logo}
      ${parrafos}
      <p style="margin:18px 0 0;font-size:12px;color:#71717a;">Enviado desde Gente Sánchez Business · Inventario de TI. Para responder, contesta este correo.</p>
    </div>
  </body>
</html>`;
  await transport.sendMail({
    from: fromAddress(settings),
    to: input.to,
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    subject: `Solicitud de cotización de suministros de impresora · ${input.solicitante}`,
    text: input.mensaje,
    html,
  });
}
