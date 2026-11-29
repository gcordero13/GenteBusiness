import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSharePointDownloadUrl } from "@/lib/sharepoint";

// A photo of a vehicle crash report. Same checks as the asset-photo route:
// the module's view permission, and the driveId/itemId must belong to a
// crash report photo (never just trust the URL).
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ driveId: string; itemId: string }> },
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { data: flagsRows } = await supabase.rpc("get_my_module_permissions", { p_module_key: "servicios_generales" });
  if (!flagsRows?.[0]?.can_view && !flagsRows?.[0]?.can_manage) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  const { driveId, itemId } = await params;
  const { data: match } = await supabase
    .from("general_maintenance_incident_photos")
    .select("id")
    .eq("drive_id", driveId)
    .eq("item_id", itemId)
    .maybeSingle();
  if (!match) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }

  try {
    const downloadUrl = await getSharePointDownloadUrl(driveId, itemId);
    return NextResponse.redirect(downloadUrl);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "No se pudo obtener el archivo" },
      { status: 502 },
    );
  }
}
