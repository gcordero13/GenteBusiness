import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listAllGoservicesRequests, listAssignableUsers } from "../solicitudes/goservices/actions";
import { NewGoservicesRequestDialog } from "../solicitudes/goservices/NewGoservicesRequestDialog";
import { GoservicesRefreshButton } from "../solicitudes/goservices/GoservicesRefreshButton";
import { GoservicesTicketExplorer } from "../solicitudes/goservices/GoservicesTicketExplorer";
import { GoservicesPageHeader } from "../solicitudes/goservices/GoservicesPageHeader";
import { GoservicesExportButton } from "./GoservicesExportButton";

// The conversation's email notice waits ~5 minutes after a message is sent
// (after() in addGoservicesComment); 300 s is the free Vercel plan's limit.
export const maxDuration = 300;

export default async function GoservicesDashboardPage() {
  const supabase = await createClient();
  const { data: flagsRows } = await supabase.rpc("get_my_module_permissions", {
    p_module_key: "goservices",
  });
  if (!flagsRows?.[0]?.can_authorize) {
    redirect("/");
  }
  // This page is gated by can_authorize, but creating a request is gated (in
  // the goservices_requests INSERT policy) by can_view/can_add - a gestor
  // without those would get "new row violates row-level security policy".
  const canCreateRequest = Boolean(flagsRows?.[0]?.can_view || flagsRows?.[0]?.can_add);

  // Type, status and search are filtered in the browser now, so every
  // request is loaded once (it used to be twice: filtered and unfiltered).
  const [requests, assignableUsers] = await Promise.all([listAllGoservicesRequests({}), listAssignableUsers()]);

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent md:flex md:h-dvh md:flex-col">
      <div className="flex w-full min-w-0 flex-col gap-4 p-4 sm:p-6 md:min-h-0 md:flex-1 md:pb-4">
        <GoservicesPageHeader title="Gestión de solicitudes">
          <GoservicesRefreshButton />
          <GoservicesExportButton rows={requests} />
          {canCreateRequest && <NewGoservicesRequestDialog />}
        </GoservicesPageHeader>
        <GoservicesTicketExplorer requests={requests} mode={{ kind: "gestor", assignableUsers }} />
      </div>
    </div>
  );
}
