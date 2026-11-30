import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listMyGoservicesRequests } from "./actions";
import { NewGoservicesRequestDialog } from "./NewGoservicesRequestDialog";
import { GoservicesRefreshButton } from "./GoservicesRefreshButton";
import { GoservicesTicketExplorer } from "./GoservicesTicketExplorer";
import { GoservicesPageHeader } from "./GoservicesPageHeader";

// The conversation's email notice waits ~5 minutes after a message is sent
// (after() in addGoservicesComment); 300 s is the free Vercel plan's limit.
export const maxDuration = 300;

export default async function GoservicesRequestsPage() {
  const supabase = await createClient();
  const { data: flagsRows } = await supabase.rpc("get_my_module_permissions", { p_module_key: "goservices" });
  if (!flagsRows?.[0]?.can_view && !flagsRows?.[0]?.can_add) {
    redirect("/");
  }

  const requests = await listMyGoservicesRequests();

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent md:flex md:h-dvh md:flex-col">
      <div className="flex w-full min-w-0 flex-col gap-4 p-4 sm:p-6 md:min-h-0 md:flex-1 md:pb-4">
        <GoservicesPageHeader title="Mis solicitudes">
          <GoservicesRefreshButton />
          <NewGoservicesRequestDialog />
        </GoservicesPageHeader>
        <GoservicesTicketExplorer requests={requests} mode={{ kind: "readonly" }} />
      </div>
    </div>
  );
}
