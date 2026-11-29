import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listSupplyArticles } from "./articulos/actions";
import { getSupplyRequestContext, listMySupplyRequests, listPendingApprovals } from "./actions";
import { SupplyRequestForm } from "./SupplyRequestForm";
import { RequestExceptionDialog } from "./RequestExceptionDialog";
import { ApprovalsPanel } from "./ApprovalsPanel";
import { MisSolicitudes } from "./MisSolicitudes";

export default async function SupplyRequestPage() {
  const supabase = await createClient();
  const { data: flagsRows } = await supabase.rpc("get_my_module_permissions", { p_module_key: "suministros" });
  const canView = Boolean(flagsRows?.[0]?.can_view);
  const canManage = Boolean(flagsRows?.[0]?.can_manage);
  const canRequest = canView || canManage;

  // Approving a request isn't a module permission - it's whoever sits above
  // the requester in the org chart - so someone without can_view/can_manage
  // can still land here if they have something to approve; otherwise there
  // is nothing on this page for them.
  const pendingApprovals = await listPendingApprovals();
  if (!canRequest && pendingApprovals.length === 0) {
    redirect("/");
  }

  const [articles, context, recent] = canRequest
    ? await Promise.all([listSupplyArticles({ activeOnly: true }), getSupplyRequestContext(), listMySupplyRequests()])
    : ([[], null, []] as const);

  const isLocked = Boolean(context?.lockedByRequest) && !context?.approvedExceptionAvailable;

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-4 p-4 sm:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold tracking-wider text-[#036E6C] uppercase">Suministros</p>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Solicitud de suministros</h1>
          </div>
          {canRequest && context && (
            <span className="inline-flex h-9 items-center gap-2 rounded-full border bg-card px-3.5 text-[13px] text-foreground/80">
              <span className={`size-2 rounded-full ${isLocked ? "bg-amber-500" : "bg-emerald-500"}`} />
              {isLocked ? (
                <>Ya enviaste tu solicitud de {context.periodLabel}</>
              ) : (
                <>
                  {context.periodLabel}: puedes enviar <strong className="text-foreground">1 solicitud</strong>
                </>
              )}
            </span>
          )}
        </header>

        <ApprovalsPanel requests={pendingApprovals} />

        {canRequest && context && (
          <>
            {isLocked && context.lockedByRequest && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-amber-900">Ya tienes una solicitud este mes</p>
                  <p className="text-xs text-amber-800">
                    #{context.lockedByRequest.requestNumber} · Solo se permite 1 solicitud por mes ({context.periodLabel}). Si
                    necesitas algo más, pide una excepción.
                  </p>
                </div>
                {context.pendingException ? (
                  <span className="text-xs font-semibold text-amber-800">Excepción enviada, esperando respuesta</span>
                ) : (
                  <RequestExceptionDialog approvers={context.approvers} />
                )}
              </div>
            )}

            {!isLocked && <SupplyRequestForm articles={articles} approvers={context.approvers} />}

            <MisSolicitudes requests={recent} />
          </>
        )}
      </div>
    </div>
  );
}
