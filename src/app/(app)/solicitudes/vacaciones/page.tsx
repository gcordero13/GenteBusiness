import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatTenure, getBusinessToday } from "@/lib/contacts";
import { saldoVacaciones } from "@/lib/vacationEntitlement";
import { NewVacationRequestDialog } from "./NewVacationRequestDialog";
import { PermisosEncabezado, PermisosResumen } from "./PermisosResumen";
import { SolicitudesTicketExplorer } from "./SolicitudesTicketExplorer";
import { resolveSupervisorChain } from "@/lib/resolveVacationSupervisor";
import type { SignatureWithUrl } from "@/app/(app)/(admin)/document-stamps/page";
import {
  countOwnRequestsInProgress,
  findNextApprovedVacation,
  summarizeAwaitingMyApproval,
} from "@/lib/vacationRequestSummary";

export default async function VacationRequestsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: flagsRows } = await supabase.rpc("get_my_module_permissions", {
    p_module_key: "solicitudes_vacaciones",
  });
  const canAuthorize = flagsRows?.[0]?.can_authorize ?? false;

  const { data: requests } = await supabase
    .from("vacation_requests")
    .select("*")
    .order("created_at", { ascending: false });

  // Same email-join pattern already used for the home page's "my profile"
  // card (src/app/(app)/page.tsx) - deliberately without the schedule_id
  // join, since this page has no use for "Horario".
  let myContact: {
    first_name: string;
    last_name: string;
    position: string | null;
    photo_url: string | null;
    hire_date: string | null;
    reports_to_id: string | null;
  } | null = null;
  if (user?.email) {
    const { data } = await supabase
      .from("contacts")
      .select("first_name, last_name, position, photo_url, hire_date, reports_to_id")
      .eq("email", user.email)
      .maybeSingle();
    myContact = data;
  }

  const admin = createAdminClient();
  const supervisorOptions = myContact ? await resolveSupervisorChain(admin, myContact.reports_to_id) : [];

  const { data: signatureRows } = await supabase
    .from("user_signatures")
    .select("id, storage_path")
    .eq("user_id", user!.id)
    .order("created_at", { ascending: false });

  const signatures: SignatureWithUrl[] = await Promise.all(
    (signatureRows ?? []).map(async (s) => {
      const { data, error } = await supabase.storage.from("user-signatures").createSignedUrl(s.storage_path, 14400);
      if (error) console.error(`Failed to sign URL for signature ${s.id} (${s.storage_path}):`, error.message);
      return { id: s.id, storagePath: s.storage_path, url: data?.signedUrl ?? "" };
    }),
  );

  const attachmentUrlByRequestId = new Map<string, string>();
  await Promise.all(
    (requests ?? [])
      .filter((r) => r.attachment_path)
      .map(async (r) => {
        const { data, error } = await admin.storage
          .from("vacation-request-attachments")
          .createSignedUrl(r.attachment_path, 14400);
        if (error) {
          console.error(`Failed to sign URL for attachment on request ${r.id}:`, error.message);
          return;
        }
        if (data?.signedUrl) attachmentUrlByRequestId.set(r.id, data.signedUrl);
      }),
  );

  const today = new Date();
  // Dominican calendar day (the server runs in UTC).
  const todayIso = getBusinessToday().toISOString().slice(0, 10);

  const allRequests = requests ?? [];
  const ownRequests = allRequests.filter((r) => r.requester_app_user_id === user!.id);
  const inProgressCount = countOwnRequestsInProgress(allRequests, user!.id);
  const approval = summarizeAwaitingMyApproval(allRequests, user!.id, canAuthorize);
  const nextVacation = findNextApprovedVacation(allRequests, user!.id, todayIso);
  // Vacation days under the company rule: 14 working days from 1 to 4 years
  // of service, 18 from 5, renewed on each hire anniversary.
  const saldo = myContact?.hire_date ? saldoVacaciones(myContact.hire_date, todayIso, ownRequests) : null;

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-4 p-4 sm:p-6">
        <PermisosEncabezado
          name={myContact ? `${myContact.first_name} ${myContact.last_name}` : null}
          position={myContact?.position ?? null}
          photoUrl={myContact?.photo_url ?? null}
          tenure={myContact?.hire_date ? formatTenure(myContact.hire_date, today) : null}
        >
          <NewVacationRequestDialog
            triggerClassName="bg-[#036E6C] text-white hover:bg-[#036E6C]/90"
            supervisorOptions={supervisorOptions}
            saldo={saldo}
          />
        </PermisosEncabezado>
        <PermisosResumen
          saldo={saldo}
          hoyIso={todayIso}
          inProgressCount={inProgressCount}
          approval={approval}
          nextVacation={nextVacation}
        />
        <SolicitudesTicketExplorer
          requests={allRequests}
          attachmentUrlByRequestId={Object.fromEntries(attachmentUrlByRequestId)}
          signatures={signatures}
          userId={user!.id}
          canAuthorize={canAuthorize}
        />
      </div>
    </div>
  );
}
