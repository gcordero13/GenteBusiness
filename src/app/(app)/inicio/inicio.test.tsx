import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BirthdayContact } from "@/lib/contacts";
import { NotificacionesCampana } from "./NotificacionesCampana";
import { CumpleanosCard } from "./CumpleanosCard";
import { MiTiempoCard, TopLlegadasCard } from "./TarjetasMedio";

const contacto = (over: Partial<BirthdayContact>): BirthdayContact => ({
  id: "c1",
  name: "Laura Santos",
  birth_date: "1990-11-28",
  photo_url: null,
  position: "Contadora",
  email: "laura@example.com",
  extension: null,
  fleet_phone: "8095551234",
  has_whatsapp: true,
  hire_date: null,
  schedule_line: "L–V",
  company_name: null,
  department_name: "Contabilidad",
  ...over,
});

describe("NotificacionesCampana", () => {
  const pendientes = [
    { clave: "tareas", titulo: "Tareas asignadas en Proyectos", n: 6, nota: "2 vencidas", alerta: true, href: "/planificacion" },
    { clave: "vacaciones", titulo: "Vacaciones por autorizar", n: 3, nota: "Esperan tu autorización", alerta: false, href: "/solicitudes/vacaciones" },
  ];
  const avisos = [{ clave: "cumple-c1", texto: "Laura Santos cumple años hoy", href: "#cumpleanos" }];

  it("counts everything waiting and opens the panel with links to each module", () => {
    render(<NotificacionesCampana pendientes={pendientes} avisos={avisos} />);
    const campana = screen.getByRole("button", { name: "Notificaciones: 10 pendientes" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(campana);
    expect(screen.getByRole("dialog", { name: "Notificaciones" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Tareas asignadas en Proyectos/ }).getAttribute("href")).toBe("/planificacion");
    expect(screen.getByText("2 vencidas")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Laura Santos cumple años hoy" })).toBeTruthy();
  });

  it("closes with Escape", () => {
    render(<NotificacionesCampana pendientes={pendientes} avisos={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Notificaciones/ }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says you're up to date when nothing is waiting", () => {
    render(<NotificacionesCampana pendientes={[]} avisos={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Notificaciones" }));
    expect(screen.getByText("Estás al día: no tienes pendientes.")).toBeTruthy();
  });
});

describe("CumpleanosCard", () => {
  it("congratulates today's birthday by WhatsApp or email, with icons only", () => {
    render(<CumpleanosCard hoy={[contacto({})]} proximos={[]} hoyIso="2026-11-28" />);
    expect(screen.getByText("Hoy cumple")).toBeTruthy();
    const whatsapp = screen.getByRole("link", { name: "Felicitar a Laura Santos por WhatsApp" });
    expect(whatsapp.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/18095551234\?text=/);
    expect(whatsapp.textContent).toBe("");
    const correo = screen.getByRole("link", { name: "Felicitar a Laura Santos por correo" });
    expect(correo.getAttribute("href")).toMatch(/^mailto:laura@example\.com\?subject=/);
  });

  it("hides WhatsApp when the person doesn't have it", () => {
    render(<CumpleanosCard hoy={[contacto({ has_whatsapp: false })]} proximos={[]} hoyIso="2026-11-28" />);
    expect(screen.queryByRole("link", { name: /por WhatsApp/ })).toBeNull();
    expect(screen.getByRole("link", { name: /por correo/ })).toBeTruthy();
  });

  it("shows the next birthdays as spheres with their date and moves with the arrows", () => {
    const proximos = [
      contacto({ id: "p1", name: "Carmen Díaz", birth_date: "1990-12-01" }),
      contacto({ id: "p2", name: "Pedro Reyes", birth_date: "1990-12-02" }),
    ];
    render(<CumpleanosCard hoy={[]} proximos={proximos} hoyIso="2026-11-28" />);
    expect(screen.getByText("Próximos cumpleaños")).toBeTruthy();
    expect(screen.getByText("Mar 1 dic")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Siguiente" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(screen.getAllByRole("button", { name: /Ver a Pedro Reyes/ }).length).toBeGreaterThan(0);
  });
});

describe("TarjetasMedio", () => {
  it("marks my row in the Top 5 and gives medals to the first three", () => {
    render(
      <TopLlegadasCard
        llegadas={[
          { contactId: "a", name: "María Pérez", photoUrl: null, arrivalLabel: "7:12 a. m.", minutesEarly: 48 },
          { contactId: "yo", name: "Gerónimo Cordero", photoUrl: null, arrivalLabel: "7:42 a. m.", minutesEarly: 18 },
        ]}
        miContactoId="yo"
      />,
    );
    expect(screen.getByText("(tú)")).toBeTruthy();
    expect(screen.getByText("48 min antes")).toBeTruthy();
  });

  it("Mi tiempo: before punching in, and late days of the week", () => {
    render(
      <MiTiempoCard
        data={{
          llegadaHoy: null,
          minutosAntes: null,
          promedio: "7:51 a. m.",
          promedioMinutosAntes: 9,
          frase: "Vas muy bien.",
          horario: "L–V 8:00 a. m. – 5:00 p. m.",
          semana: [
            { dateIso: "2026-11-25", etiqueta: "Mié", hora: "8:06", estado: "tarde", minutosTarde: 6 },
            { dateIso: "2026-11-27", etiqueta: "Hoy", hora: null, estado: "sin_registro", minutosTarde: null },
          ],
        }}
      />,
    );
    expect(screen.getByText("Aún no has ponchado hoy")).toBeTruthy();
    expect(screen.getByText("9 min antes, en promedio")).toBeTruthy();
    expect(screen.getByText("6 min tarde")).toBeTruthy();
    expect(screen.getByText("sin ponche")).toBeTruthy();
    expect(screen.getByText("Vas muy bien.")).toBeTruthy();
  });
});
