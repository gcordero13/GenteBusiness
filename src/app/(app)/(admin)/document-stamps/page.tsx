import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SellosWorkspace } from "./SellosWorkspace";
import { listSealHolders } from "./asignaciones";

export interface SealWithUrl {
  id: string;
  name: string;
  storagePath: string;
  companyName: string;
  url: string;
}

export interface SignatureWithUrl {
  id: string;
  storagePath: string;
  url: string;
}

export default async function DocumentStampsPage() {
  const supabase = await createClient();
  const { data: flagsRows } = await supabase.rpc("get_my_module_permissions", {
    p_module_key: "document_stamps",
  });
  // can_add = uses the seals assigned to them; can_manage = uploads seals
  // and assigns them to people (sees all of them).
  const manages = Boolean(flagsRows?.[0]?.can_manage);
  if (!flagsRows?.[0]?.can_add && !manages) {
    redirect("/");
  }

  const { data: companies } = await supabase.from("companies").select("id, name").order("name");

  const { data: seals } = await supabase
    .from("company_seals")
    .select("id, name, storage_path, companies(name)")
    .order("name");

  const sealsWithUrls: SealWithUrl[] = await Promise.all(
    (seals ?? []).map(async (s) => {
      const { data, error } = await supabase.storage
        .from("company-seals")
        .createSignedUrl(s.storage_path, 14400);
      if (error) console.error(`Failed to sign URL for seal ${s.id} (${s.storage_path}):`, error.message);
      return {
        id: s.id,
        name: s.name,
        storagePath: s.storage_path,
        companyName: (s.companies as unknown as { name: string } | null)?.name ?? "",
        url: data?.signedUrl ?? "",
      };
    }),
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: signatures } = await supabase
    .from("user_signatures")
    .select("id, storage_path")
    .eq("user_id", user!.id)
    .order("created_at", { ascending: false });

  const signaturesWithUrls: SignatureWithUrl[] = await Promise.all(
    (signatures ?? []).map(async (s) => {
      const { data, error } = await supabase.storage
        .from("user-signatures")
        .createSignedUrl(s.storage_path, 14400);
      if (error) console.error(`Failed to sign URL for signature ${s.id} (${s.storage_path}):`, error.message);
      return { id: s.id, storagePath: s.storage_path, url: data?.signedUrl ?? "" };
    }),
  );

  const holders = manages ? await listSealHolders() : [];

  return (
    <div className="min-h-full bg-gradient-to-b from-[#04B1AF]/[0.06] via-transparent to-transparent">
      <div className="w-full min-w-0 space-y-4 p-4 sm:p-6">
        <header className="space-y-0.5">
          <p className="text-xs font-semibold tracking-wider text-[#036E6C] uppercase">Documentos</p>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Sellos y firmas</h1>
          <p className="text-sm text-muted-foreground">
            Carga un PDF, agrégale sellos, tu firma o texto, y descárgalo. El documento nunca se sube a la plataforma: se
            procesa en tu navegador.
          </p>
        </header>
        <SellosWorkspace
          manages={manages}
          companies={companies ?? []}
          seals={sealsWithUrls}
          signatures={signaturesWithUrls}
          holders={holders}
        />
      </div>
    </div>
  );
}
