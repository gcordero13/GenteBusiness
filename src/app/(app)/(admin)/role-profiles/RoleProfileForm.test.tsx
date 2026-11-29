import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const saveRoleProfile = vi.fn<(input: unknown) => Promise<{ error?: string }>>(async () => ({}));
vi.mock("./actions", () => ({ saveRoleProfile: (input: unknown) => saveRoleProfile(input) }));

import { RoleProfileForm } from "./RoleProfileForm";

const modules = [
  { id: "m1", key: "goservices", label: "GoServices" },
  { id: "m2", key: "suministros", label: "Suministros" },
];

const permiso = (module_id: string, over: Record<string, boolean> = {}) => ({
  module_id,
  can_view: false,
  can_add: false,
  can_edit: false,
  can_delete: false,
  can_deactivate: false,
  can_manage: false,
  can_authorize: false,
  ...over,
});

describe("RoleProfileForm duplicate", () => {
  it("creates a new profile named 'Copia de …' with the same permissions", async () => {
    render(
      <RoleProfileForm
        mode="duplicate"
        modules={modules}
        initial={{ id: "p1", name: "Contabilidad", permissions: [permiso("m1", { can_view: true, can_add: true })] }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Duplicar Contabilidad" }));
    expect(screen.getByDisplayValue("Copia de Contabilidad")).toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue("Copia de Contabilidad"), { target: { value: "Contabilidad Santiago" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear copia" }));

    await waitFor(() => expect(saveRoleProfile).toHaveBeenCalledTimes(1));
    const input = saveRoleProfile.mock.calls[0][0] as { id?: string; name: string; permissions: ReturnType<typeof permiso>[] };
    expect(input.id).toBeUndefined();
    expect(input.name).toBe("Contabilidad Santiago");
    expect(input.permissions.find((p) => p.module_id === "m1")).toMatchObject({ can_view: true, can_add: true, can_edit: false });
    expect(input.permissions.find((p) => p.module_id === "m2")).toMatchObject({ can_view: false });
  });

  it("turns a whole module on with 'Todo'", async () => {
    saveRoleProfile.mockClear();
    render(<RoleProfileForm modules={modules} />);
    fireEvent.click(screen.getByRole("button", { name: "Nuevo perfil" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Mensajería" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Todos los permisos de Suministros" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(saveRoleProfile).toHaveBeenCalledTimes(1));
    const input = saveRoleProfile.mock.calls[0][0] as { permissions: ReturnType<typeof permiso>[] };
    expect(Object.values(input.permissions.find((p) => p.module_id === "m2")!).filter((v) => v === true)).toHaveLength(7);
  });
});
