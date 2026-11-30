import { listAssignedGoservicesRequests } from "../actions";
import { GoservicesTicketExplorer } from "../GoservicesTicketExplorer";
import { GoservicesRefreshButton } from "../GoservicesRefreshButton";
import { GoservicesPageHeader } from "../GoservicesPageHeader";

// The conversation's email notice waits ~5 minutes after a message is sent
// (after() in addGoservicesComment); 300 s is the free Vercel plan's limit.
export const maxDuration = 300;

export default async function GoservicesAssignedPage() {
  const requests = await listAssignedGoservicesRequests();

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent md:flex md:h-dvh md:flex-col">
      <div className="flex w-full min-w-0 flex-col gap-4 p-4 sm:p-6 md:min-h-0 md:flex-1 md:pb-4">
        <GoservicesPageHeader title="Mis tareas asignadas">
          <GoservicesRefreshButton />
        </GoservicesPageHeader>
        <GoservicesTicketExplorer requests={requests} mode={{ kind: "ejecutor" }} />
      </div>
    </div>
  );
}
