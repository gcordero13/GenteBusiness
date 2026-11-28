import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getBusinessToday, getUpcomingBirthdays, splitTodayBirthdays, type BirthdayContact } from "@/lib/contacts";
import { getEffectiveSchedule, resolveScheduleLine } from "@/lib/schedules";
import { getScheduleTemplatesContext } from "@/lib/scheduleTemplates";
import {
  deriveDailyArrivals,
  averageArrivalMinutes,
  formatArrivalTime,
  attachScheduleComparison,
  averageMinutesEarly,
  classifyArrivalTier,
  pickMotivationalPhrase,
  rankEarlyArrivals,
  scheduleTimeToMinutes,
  type EarlyArrivalCandidate,
} from "@/lib/attendance";
import { pickDailyMotivationalPhrase } from "@/lib/motivationalPhrases";
import { fechaLarga, primerNombre, saludoSegunHora, semanaAsistencia, type AvisoInicio } from "@/lib/inicio";
import { cargarPendientes } from "./inicio/pendientes";
import { InicioEncabezado } from "./inicio/InicioEncabezado";
import { FraseDelDiaCard, MiTiempoCard, TopLlegadasCard, type LlegadaTop, type MiTiempoData } from "./inicio/TarjetasMedio";
import { CumpleanosCard } from "./inicio/CumpleanosCard";
import { NoticiasCard } from "./inicio/NoticiasCard";

/**
 * Inicio (redesign approved by the user, 2026-11-28): one strip with the
 * photo, greeting and the notifications bell; "Mi tiempo", the Top 5 of the
 * day and the phrase of the day; then birthdays and news. Independent
 * queries run in parallel.
 */
export default async function Home() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const today = getBusinessToday();
  const todayIso = today.toISOString().slice(0, 10);
  const admin = createAdminClient();

  const cargarMiContacto = async () => {
    if (!user?.email) return null;
    const { data } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, position, photo_url, schedule_id, department_id, hikvision_employee_no")
      .eq("email", user.email)
      .maybeSingle();
    return data;
  };

  // Bypasses RLS deliberately: time_clock_punches has no SELECT policy at
  // all, and the "Top 5 de hoy" candidate list is intentionally company-wide
  // with no permission gate - see the "time_clock_punches access" notes in
  // docs/superpowers/specs/2026-08-11-attendance-summary-cards-design.md.
  const cargarCandidatos = async () => {
    if (!user) return [];
    const { data } = await admin
      .from("contacts")
      .select("id, first_name, last_name, photo_url, schedule_id, department_id, hikvision_employee_no")
      .eq("status", "active")
      .not("hikvision_employee_no", "is", null);
    return data ?? [];
  };

  const cargarTutoriales = async () => {
    if (!user) return [];
    const { data } = await supabase.rpc("aprendizaje_tutoriales_pendientes");
    return (data ?? []) as { tutorial_id: string; title: string }[];
  };

  const [
    { data: flagsRows },
    { data: upcomingEvents },
    { data: activeNews },
    { schedulesById, defaultSchedule },
    { data: departments },
    myContact,
    candidateContacts,
    tutoriales,
    pendientes,
  ] = await Promise.all([
    supabase.rpc("get_my_module_permissions", { p_module_key: "contacts" }),
    supabase.from("company_events").select("id, name, event_date").gte("event_date", todayIso).order("event_date").limit(3),
    supabase
      .from("company_news")
      .select("id, title, description, image_url, link_url, start_date, end_date")
      .lte("start_date", todayIso)
      .gte("end_date", todayIso)
      .order("start_date")
      .limit(5),
    getScheduleTemplatesContext(),
    supabase.from("departments").select("id, default_schedule_id"),
    cargarMiContacto(),
    cargarCandidatos(),
    cargarTutoriales(),
    user ? cargarPendientes(supabase, user.id, todayIso) : Promise.resolve([]),
  ]);

  const departmentDefaultById = new Map((departments ?? []).map((d) => [d.id, d.default_schedule_id]));
  const scheduleOf = (scheduleId: string | null, departmentId: string | null) =>
    getEffectiveSchedule(scheduleId, departmentId ? departmentDefaultById.get(departmentId) : null, schedulesById, defaultSchedule);

  const windowStartIso = new Date(today.getTime() - 40 * 24 * 60 * 60 * 1000).toISOString();
  // Scoped to just today (with a 24h buffer for the business-timezone
  // offset) rather than 40 days: a company-wide query over 40 days can
  // exceed Supabase's default 1000-row cap and drop exactly the rows the
  // leaderboard needs.
  const todayWindowStartIso = new Date(today.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const employeeNumbers = candidateContacts.map((c) => c.hikvision_employee_no).filter((no): no is string => Boolean(no));

  const cargarPonchesDeHoy = async () => {
    if (employeeNumbers.length === 0) return [];
    const { data } = await admin
      .from("time_clock_punches")
      .select("employee_no_string, punched_at")
      .in("employee_no_string", employeeNumbers)
      .gte("punched_at", todayWindowStartIso)
      .order("punched_at", { ascending: false });
    return data ?? [];
  };
  const cargarMisPonches = async () => {
    if (!myContact?.hikvision_employee_no) return null;
    const { data } = await admin
      .from("time_clock_punches")
      .select("punched_at")
      .eq("employee_no_string", myContact.hikvision_employee_no)
      .gte("punched_at", windowStartIso);
    return data ?? [];
  };
  const cargarCumpleanos = async () => {
    if (!flagsRows?.[0]?.can_view) return null;
    const { data } = await supabase
      .from("contacts")
      .select(
        "id, first_name, last_name, birth_date, photo_url, position, email, extension, fleet_phone, has_whatsapp, hire_date, schedule_id, department_id, companies(name), departments(name)",
      )
      .eq("status", "active");
    return data ?? [];
  };

  const [allPunches, myPunches, birthdayRows] = await Promise.all([cargarPonchesDeHoy(), cargarMisPonches(), cargarCumpleanos()]);

  // Top 5 de hoy.
  const punchesByEmployeeNo = new Map<string, string[]>();
  for (const punch of allPunches) {
    const list = punchesByEmployeeNo.get(punch.employee_no_string) ?? [];
    list.push(punch.punched_at);
    punchesByEmployeeNo.set(punch.employee_no_string, list);
  }
  const todayDayOfWeek = today.getUTCDay();
  const candidates: EarlyArrivalCandidate[] = [];
  for (const c of candidateContacts) {
    const arrivals = deriveDailyArrivals(punchesByEmployeeNo.get(c.hikvision_employee_no as string) ?? []);
    const todayArrival = arrivals.find((a) => a.dateIso === todayIso);
    if (!todayArrival) continue;
    const scheduledDay = scheduleOf(c.schedule_id, c.department_id).days.find((d) => d.day_of_week === todayDayOfWeek);
    if (!scheduledDay) continue;
    candidates.push({
      contactId: c.id,
      name: `${c.first_name} ${c.last_name}`,
      photoUrl: c.photo_url,
      arrivalMinutes: todayArrival.arrivalMinutes,
      scheduledStartMinutes: scheduleTimeToMinutes(scheduledDay.start_time),
    });
  }
  const topArrivals: LlegadaTop[] = rankEarlyArrivals(candidates, 5).map((r) => ({
    contactId: r.contactId,
    name: r.name,
    photoUrl: r.photoUrl,
    arrivalLabel: formatArrivalTime(r.arrivalMinutes),
    minutesEarly: r.minutesEarly,
  }));

  // Mi tiempo.
  let miTiempo: MiTiempoData | null = null;
  if (myContact && myPunches) {
    const schedule = scheduleOf(myContact.schedule_id, myContact.department_id);
    const arrivals = attachScheduleComparison(deriveDailyArrivals(myPunches.map((p) => p.punched_at)), schedule);
    const monthStartIso = `${todayIso.slice(0, 7)}-01`;
    const monthly = arrivals.filter((a) => a.dateIso >= monthStartIso);
    const avgArrival = averageArrivalMinutes(monthly);
    const avgEarly = averageMinutesEarly(monthly);
    const todayArrival = arrivals.find((a) => a.dateIso === todayIso) ?? null;
    miTiempo = {
      llegadaHoy: todayArrival ? formatArrivalTime(todayArrival.arrivalMinutes) : null,
      minutosAntes: todayArrival?.minutesEarly ?? null,
      promedio: avgArrival === null ? null : formatArrivalTime(avgArrival),
      promedioMinutosAntes: avgEarly,
      frase:
        avgEarly === null
          ? null
          : pickMotivationalPhrase(classifyArrivalTier(avgEarly, schedule.tolerance_minutes), myContact.first_name, today.getUTCDate()),
      horario: resolveScheduleLine(
        myContact.schedule_id,
        myContact.department_id ? departmentDefaultById.get(myContact.department_id) : null,
        schedulesById,
        defaultSchedule,
      ),
      semana: semanaAsistencia(
        arrivals,
        today,
        schedule.days.map((d) => d.day_of_week),
        schedule.tolerance_minutes,
      ),
    };
  }

  // Cumpleaños (only for who can see the Agenda, as before).
  let todayBirthdays: BirthdayContact[] = [];
  let upcomingBirthdays: BirthdayContact[] = [];
  if (birthdayRows) {
    const all: BirthdayContact[] = birthdayRows.map((c) => ({
      id: c.id,
      name: `${c.first_name} ${c.last_name}`,
      birth_date: c.birth_date,
      photo_url: c.photo_url,
      position: c.position,
      email: c.email,
      extension: c.extension,
      fleet_phone: c.fleet_phone,
      has_whatsapp: c.has_whatsapp,
      hire_date: c.hire_date,
      schedule_line: resolveScheduleLine(
        c.schedule_id,
        c.department_id ? departmentDefaultById.get(c.department_id) : null,
        schedulesById,
        defaultSchedule,
      ),
      company_name: (c.companies as unknown as { name: string } | null)?.name ?? null,
      department_name: (c.departments as unknown as { name: string } | null)?.name ?? null,
    }));
    const split = splitTodayBirthdays(all, today);
    todayBirthdays = split.todayBirthdays;
    upcomingBirthdays = getUpcomingBirthdays(split.rest, today, 7);
  }

  const avisos: AvisoInicio[] = [
    ...todayBirthdays.map((c) => ({ clave: `cumple-${c.id}`, texto: `${c.name} cumple años hoy`, href: "#cumpleanos" })),
    ...tutoriales.map((t) => ({ clave: `tutorial-${t.tutorial_id}`, texto: `Nuevo tutorial: ${t.title}`, href: "/aprendizaje?categoria=tutorial" })),
  ];

  const nombre = myContact ? `${myContact.first_name} ${myContact.last_name}` : null;
  const noticias = activeNews ?? [];
  const eventos = upcomingEvents ?? [];
  const hayCumpleanos = todayBirthdays.length > 0 || upcomingBirthdays.length > 0;
  const hayNoticias = noticias.length > 0 || eventos.length > 0;

  return (
    <div className="space-y-4 p-4">
      <InicioEncabezado
        fecha={fechaLarga(today)}
        saludo={saludoSegunHora()}
        nombre={nombre}
        primerNombre={nombre ? primerNombre(myContact!.first_name) : null}
        puesto={myContact?.position ?? null}
        fotoUrl={myContact?.photo_url ?? null}
        email={user?.email ?? null}
        pendientes={pendientes}
        avisos={avisos}
      />

      <div className="flex flex-wrap gap-4">
        {miTiempo && (
          <div className="flex min-w-0 flex-[2.1_1_400px] *:flex-1">
            <MiTiempoCard data={miTiempo} />
          </div>
        )}
        <div className="flex min-w-0 flex-[1.7_1_360px] *:flex-1">
          <TopLlegadasCard llegadas={topArrivals} miContactoId={myContact?.id ?? null} />
        </div>
        <div className="flex min-w-0 flex-[1_1_240px] *:flex-1">
          <FraseDelDiaCard frase={pickDailyMotivationalPhrase()} />
        </div>
      </div>

      {(hayCumpleanos || hayNoticias) && (
        <div className="flex flex-wrap gap-4">
          {hayCumpleanos && (
            <div className="flex min-w-0 flex-[2.2_1_560px] *:flex-1">
              <CumpleanosCard hoy={todayBirthdays} proximos={upcomingBirthdays} hoyIso={todayIso} />
            </div>
          )}
          {hayNoticias && (
            <div className="flex min-w-0 flex-[1_1_300px] *:flex-1">
              <NoticiasCard noticias={noticias} eventos={eventos} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
