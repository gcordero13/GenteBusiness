"use client";

import { useEffect, useState } from "react";
import { Cake, ChevronLeft, ChevronRight, Mail } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getInitials, type BirthdayContact } from "@/lib/contacts";
import { fechaCumpleCorta, felicitarPorCorreo, felicitarPorWhatsapp } from "@/lib/inicio";
import { BirthdayContactModal } from "../contacts/BirthdayContactModal";
import { IconoLineaFirma } from "../contacts/firmas/IconosFirma";

const CAMBIO_HOY_MS = 5000;
const CAMBIO_PROXIMOS_MS = 4000;

/**
 * Birthdays on the home page (Inicio redesign, 2026-11-28): today's, standing
 * up with its photo and the WhatsApp and email icons to congratulate, and
 * the next ones as spheres, the next birthday in the middle and larger.
 */
export function CumpleanosCard({ hoy, proximos, hoyIso }: { hoy: BirthdayContact[]; proximos: BirthdayContact[]; hoyIso: string }) {
  return (
    <section id="cumpleanos" aria-labelledby="cumpleanos-titulo" className="min-w-0 overflow-hidden rounded-2xl border bg-card p-5 shadow-xs">
      <h2 id="cumpleanos-titulo" className="mb-4 flex items-center gap-2.5 text-[17px] font-semibold">
        <span className="flex size-9 items-center justify-center rounded-full bg-[#04B1AF] text-white">
          <Cake className="size-[18px]" />
        </span>
        Cumpleaños
      </h2>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-stretch">
        {hoy.length > 0 && <HoyCumple contactos={hoy} />}
        {proximos.length > 0 && <Proximos contactos={proximos} hoy={new Date(`${hoyIso}T00:00:00Z`)} />}
      </div>
    </section>
  );
}

function HoyCumple({ contactos }: { contactos: BirthdayContact[] }) {
  const [indice, setIndice] = useState(0);
  const n = contactos.length;

  useEffect(() => {
    if (n < 2) return;
    const id = window.setInterval(() => setIndice((i) => (i + 1) % n), CAMBIO_HOY_MS);
    return () => window.clearInterval(id);
  }, [n]);

  const c = contactos[indice % n];
  const whatsapp = c.has_whatsapp && c.fleet_phone ? felicitarPorWhatsapp(c.fleet_phone, c.name) : null;
  const correo = c.email ? felicitarPorCorreo(c.email, c.name) : null;

  return (
    <div className="flex shrink-0 flex-col items-center justify-center gap-2 rounded-2xl bg-orange-50 px-4 py-5 text-center sm:w-52 dark:bg-orange-950/30">
      <span className="text-xs font-bold tracking-wide text-[#9A4A07] uppercase dark:text-orange-300">Hoy cumple</span>
      <BirthdayContactModal
        contact={c}
        trigger={
          <button type="button" aria-label={`Ver a ${c.name}`} className="relative rounded-full bg-amber-500 p-1 shadow-[0_0_0_5px_#FDE7C7] dark:shadow-[0_0_0_5px_rgba(245,158,11,0.25)]">
            <Avatar className="size-28 border-4 border-white dark:border-card">
              <AvatarImage src={c.photo_url ?? undefined} alt="" className="object-cover" />
              <AvatarFallback className="bg-orange-100 text-3xl font-bold text-[#7A3A05]">{getInitials(c.name)}</AvatarFallback>
            </Avatar>
            <span className="absolute -right-1 bottom-1 flex size-9 items-center justify-center rounded-full bg-white text-[#C2410C] shadow-md dark:bg-card">
              <Cake className="size-[18px]" />
            </span>
          </button>
        }
      />
      <span className="mt-1 text-base font-bold">{c.name}</span>
      {(c.department_name || c.position) && (
        <span className="text-sm text-muted-foreground">{c.department_name ?? c.position}</span>
      )}
      {(whatsapp || correo) && (
        <div className="mt-1 flex items-center gap-2">
          <span className="text-xs font-semibold text-[#5A3205] dark:text-orange-200">Felicitar:</span>
          {whatsapp && (
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Felicitar a ${c.name} por WhatsApp`}
              title="Felicitar por WhatsApp"
              className="flex size-11 items-center justify-center rounded-full bg-[#15803D] text-white shadow-sm transition-transform hover:scale-105"
            >
              <IconoLineaFirma icono="whatsapp" color="#ffffff" size={22} />
            </a>
          )}
          {correo && (
            <a
              href={correo}
              aria-label={`Felicitar a ${c.name} por correo`}
              title="Felicitar por correo"
              className="flex size-11 items-center justify-center rounded-full bg-[#C2410C] text-white shadow-sm transition-transform hover:scale-105"
            >
              <Mail className="size-5" />
            </a>
          )}
        </div>
      )}
      {n > 1 && (
        <div className="mt-1 flex gap-1.5">
          {contactos.map((x, i) => (
            <button
              key={x.id}
              type="button"
              aria-label={`Ver a ${x.name}`}
              onClick={() => setIndice(i)}
              className={`h-1.5 rounded-full transition-all ${i === indice % n ? "w-5 bg-[#C2410C]" : "w-1.5 bg-[#C2410C]/30"}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const TAMANOS = [
  { esfera: "size-20 sm:size-24", anillo: "bg-[#04B1AF] p-1 shadow-[0_10px_24px_rgba(4,177,175,0.28)]", texto: "text-sm font-bold", fecha: "font-semibold text-[#036E6C] dark:text-[#5FD6D4]", opacidad: "" },
  { esfera: "size-14 sm:size-[72px]", anillo: "bg-[#04B1AF]/30 p-[3px]", texto: "text-xs font-semibold", fecha: "text-muted-foreground", opacidad: "opacity-90" },
  { esfera: "size-12 sm:size-14", anillo: "bg-[#04B1AF]/20 p-[3px]", texto: "text-xs font-medium", fecha: "text-muted-foreground", opacidad: "opacity-55" },
];

function Proximos({ contactos, hoy }: { contactos: BirthdayContact[]; hoy: Date }) {
  const [activo, setActivo] = useState(0);
  const n = contactos.length;
  const a = activo % n;

  useEffect(() => {
    if (n < 2) return;
    const id = window.setInterval(() => setActivo((x) => (x + 1) % n), CAMBIO_PROXIMOS_MS);
    return () => window.clearInterval(id);
  }, [n]);

  // Up to two on each side of the next birthday, wrapping around the list.
  const visibles = contactos
    .map((c, i) => {
      let rel = i - a;
      if (rel > n / 2) rel -= n;
      if (rel < -n / 2) rel += n;
      return { c, rel };
    })
    .filter((v) => Math.abs(v.rel) <= 2)
    .sort((x, y) => x.rel - y.rel);

  return (
    <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
      <p className="text-sm font-semibold text-muted-foreground">Próximos cumpleaños</p>
      <div className="flex items-center gap-1.5">
        {n > 1 && (
          <button
            type="button"
            aria-label="Anterior"
            onClick={() => setActivo((x) => (x - 1 + n) % n)}
            className="flex size-11 shrink-0 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:bg-muted"
          >
            <ChevronLeft className="size-[18px]" />
          </button>
        )}
        <ul className="flex min-w-0 flex-1 items-end justify-evenly gap-1 overflow-hidden py-2">
          {visibles.map(({ c, rel }) => {
            const t = TAMANOS[Math.min(Math.abs(rel), 2)];
            return (
              <li key={c.id} className={`flex min-w-0 flex-col items-center gap-1.5 text-center transition-opacity ${t.opacidad} ${Math.abs(rel) === 2 ? "hidden md:flex" : ""}`}>
                <BirthdayContactModal
                  contact={c}
                  trigger={
                    <button type="button" aria-label={`Ver a ${c.name}`} className={`rounded-full ${t.anillo}`}>
                      <Avatar className={`${t.esfera} border-[3px] border-white dark:border-card`}>
                        <AvatarImage src={c.photo_url ?? undefined} alt="" className="object-cover" />
                        <AvatarFallback className="font-bold">{getInitials(c.name)}</AvatarFallback>
                      </Avatar>
                    </button>
                  }
                />
                <span className={`max-w-20 truncate sm:max-w-28 ${t.texto}`}>{c.name}</span>
                {c.birth_date && <span className={`text-xs ${t.fecha}`}>{fechaCumpleCorta(c.birth_date, hoy)}</span>}
              </li>
            );
          })}
        </ul>
        {n > 1 && (
          <button
            type="button"
            aria-label="Siguiente"
            onClick={() => setActivo((x) => (x + 1) % n)}
            className="flex size-11 shrink-0 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:bg-muted"
          >
            <ChevronRight className="size-[18px]" />
          </button>
        )}
      </div>
      {n > 1 && (
        <div className="flex justify-center gap-1.5">
          {contactos.map((c, i) => (
            <button
              key={c.id}
              type="button"
              aria-label={`Ver a ${c.name}`}
              onClick={() => setActivo(i)}
              className={`h-1.5 rounded-full transition-all ${i === a ? "w-5 bg-[#04B1AF]" : "w-1.5 bg-muted-foreground/30"}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
