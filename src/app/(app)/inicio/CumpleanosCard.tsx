"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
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
 * the next ones in a 3D coverflow of spheres.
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

// The 3D coverflow the user liked (restored 2026-11-28): the big sphere
// slides to the side shrinking into depth, the outer ones blur, and the
// edges fade out.
const GEOMETRIA = {
  ancho: { perspective: 1300, scaleStep: 0.17, maxVisible: 2, depth: 90, stepX: 160, tilt: 12 },
  angosto: { perspective: 900, scaleStep: 0.24, maxVisible: 1, depth: 70, stepX: 112, tilt: 12 },
};
const TRANSICION = "transform 0.6s cubic-bezier(0.22, 1, 0.36, 1), filter 0.6s ease, opacity 0.6s ease";
const CONSULTA_ANCHO = "(min-width: 640px)";

function suscribirAncho(avisar: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(CONSULTA_ANCHO);
  mq.addEventListener("change", avisar);
  return () => mq.removeEventListener("change", avisar);
}
const esAncho = () => (typeof window.matchMedia === "function" ? window.matchMedia(CONSULTA_ANCHO).matches : true);

function Proximos({ contactos, hoy }: { contactos: BirthdayContact[]; hoy: Date }) {
  const [activo, setActivo] = useState(0);
  const ancho = useSyncExternalStore(suscribirAncho, esAncho, () => true);
  const g = ancho ? GEOMETRIA.ancho : GEOMETRIA.angosto;
  const n = contactos.length;
  const a = activo % n;
  const actual = contactos[a];

  useEffect(() => {
    if (n < 2) return;
    const id = window.setInterval(() => setActivo((x) => (x + 1) % n), CAMBIO_PROXIMOS_MS);
    return () => window.clearInterval(id);
  }, [n]);

  return (
    <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
      <p className="text-sm font-semibold text-muted-foreground">Próximos cumpleaños</p>
      <div className="flex items-center gap-1.5">
        {n > 1 && (
          <button
            type="button"
            aria-label="Anterior"
            onClick={() => setActivo((x) => (x - 1 + n) % n)}
            className="z-10 flex size-11 shrink-0 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:bg-muted"
          >
            <ChevronLeft className="size-[18px]" />
          </button>
        )}
        <div
          className="relative h-[230px] min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent)] sm:h-[280px]"
          style={{ perspective: `${g.perspective}px` }}
        >
          <div className="relative size-full" style={{ transformStyle: "preserve-3d" }}>
            {contactos.map((c, i) => {
              let rel = i - a;
              if (rel > n / 2) rel -= n;
              if (rel < -n / 2) rel += n;
              const ax = Math.abs(rel);
              const visible = ax <= g.maxVisible;
              const centro = rel === 0;
              return (
                <BirthdayContactModal
                  key={c.id}
                  contact={c}
                  trigger={
                    <button
                      type="button"
                      aria-label={`Ver a ${c.name}`}
                      aria-hidden={!visible}
                      tabIndex={visible ? 0 : -1}
                      className={`absolute top-1/2 left-1/2 rounded-full ${centro ? "bg-[#04B1AF] p-1 shadow-[0_12px_28px_rgba(4,177,175,0.32)]" : "bg-[#04B1AF]/25 p-[3px]"}`}
                      style={{
                        transform: `translate(-50%, -50%) translateX(${rel * g.stepX}px) translateZ(${-ax * g.depth}px) rotateY(${-rel * g.tilt}deg) scale(${Math.max(0.45, 1 - ax * g.scaleStep)})`,
                        filter: `blur(${ax >= 2 ? 3 : ax === 1 ? 0.5 : 0}px)`,
                        opacity: visible ? 1 - ax * 0.2 : 0,
                        zIndex: 10 - ax,
                        transition: TRANSICION,
                        pointerEvents: visible ? "auto" : "none",
                      }}
                    >
                      <Avatar className="size-36 border-4 border-white sm:size-44 dark:border-card">
                        <AvatarImage src={c.photo_url ?? undefined} alt="" className="object-cover" />
                        <AvatarFallback className="text-4xl font-bold sm:text-5xl">{getInitials(c.name)}</AvatarFallback>
                      </Avatar>
                    </button>
                  }
                />
              );
            })}
          </div>
        </div>
        {n > 1 && (
          <button
            type="button"
            aria-label="Siguiente"
            onClick={() => setActivo((x) => (x + 1) % n)}
            className="z-10 flex size-11 shrink-0 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:bg-muted"
          >
            <ChevronRight className="size-[18px]" />
          </button>
        )}
      </div>
      <div key={actual.id} className="animate-in fade-in-0 text-center duration-500" aria-live="polite">
        <p className="text-lg font-bold">{actual.name}</p>
        {actual.birth_date && (
          <p className="text-sm font-semibold text-[#036E6C] dark:text-[#5FD6D4]">{fechaCumpleCorta(actual.birth_date, hoy)}</p>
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
