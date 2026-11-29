"use client";

import { useState, useTransition } from "react";
import { Copy, Pencil } from "lucide-react";
import { mostrarGuardado } from "@/components/Guardado";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { saveRoleProfile, type ModulePermissionInput, type RoleProfileInput } from "./actions";

interface Module {
  id: string;
  key: string;
  label: string;
}

const PERMISSION_COLUMNS: { key: keyof Omit<ModulePermissionInput, "module_id">; label: string }[] = [
  { key: "can_view", label: "Ver" },
  { key: "can_add", label: "Agregar" },
  { key: "can_edit", label: "Editar" },
  { key: "can_delete", label: "Eliminar" },
  { key: "can_deactivate", label: "Anular" },
  { key: "can_manage", label: "Gestionar" },
  { key: "can_authorize", label: "Autorizar" },
];

function emptyPermissions(modules: Module[]): Record<string, ModulePermissionInput> {
  return Object.fromEntries(
    modules.map((m) => [
      m.id,
      {
        module_id: m.id,
        can_view: false,
        can_add: false,
        can_edit: false,
        can_delete: false,
        can_deactivate: false,
        can_manage: false,
        can_authorize: false,
      },
    ]),
  );
}

// "duplicate" (asked by the user 2026-11-29): the same form pre-filled with
// another profile's permissions and "Copia de …" as name; saving creates a
// new profile and leaves the original untouched.
export function RoleProfileForm({
  modules,
  initial,
  mode = initial ? "edit" : "create",
}: {
  modules: Module[];
  initial?: RoleProfileInput;
  mode?: "create" | "edit" | "duplicate";
}) {
  const isDuplicate = mode === "duplicate";
  const nombreInicial = isDuplicate ? `Copia de ${initial?.name ?? ""}`.trim() : (initial?.name ?? "");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(nombreInicial);
  const [permissions, setPermissions] = useState<Record<string, ModulePermissionInput>>(() => {
    const base = emptyPermissions(modules);
    for (const p of initial?.permissions ?? []) {
      base[p.module_id] = { ...base[p.module_id], ...p };
    }
    return base;
  });
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggle(moduleId: string, key: keyof Omit<ModulePermissionInput, "module_id">, value: boolean) {
    setPermissions((prev) => ({ ...prev, [moduleId]: { ...prev[moduleId], [key]: value } }));
  }

  // A whole module on or off at once ("Todo").
  function toggleModule(moduleId: string, value: boolean) {
    setPermissions((prev) => ({
      ...prev,
      [moduleId]: Object.fromEntries(
        Object.entries(prev[moduleId]).map(([k, v]) => [k, k === "module_id" ? v : value]),
      ) as unknown as ModulePermissionInput,
    }));
  }

  function submit() {
    startTransition(async () => {
      const result = await saveRoleProfile({
        id: isDuplicate ? undefined : initial?.id,
        name: name.trim(),
        permissions: Object.values(permissions),
      });
      setError(result.error ?? null);
      if (!result.error) {
        if (mode === "create") setName("");
        if (isDuplicate) setName(nombreInicial);
        setOpen(false);
        mostrarGuardado(isDuplicate ? "Perfil duplicado" : "Perfil guardado");
      }
    });
  }

  const conAcceso = Object.values(permissions).filter((p) =>
    PERMISSION_COLUMNS.some((c) => p[c.key]),
  ).length;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          isDuplicate ? (
            <Button variant="ghost" size="icon-sm" title="Duplicar" aria-label={`Duplicar ${initial?.name ?? ""}`}>
              <Copy className="size-4" />
            </Button>
          ) : initial ? (
            <Button variant="ghost" size="icon-sm" title="Editar" aria-label={`Editar ${initial.name}`}>
              <Pencil className="size-4" />
            </Button>
          ) : (
            <Button>Nuevo perfil</Button>
          )
        }
      />
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isDuplicate ? `Duplicar "${initial?.name}"` : initial ? "Editar perfil de rol" : "Nuevo perfil de rol"}
          </DialogTitle>
          {isDuplicate && (
            <p className="text-sm text-muted-foreground">
              Ya trae los mismos permisos. Cambia el nombre y ajusta lo que sea distinto; el perfil original no cambia.
            </p>
          )}
        </DialogHeader>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="space-y-1">
          <Label>Nombre</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Módulo</TableHead>
                <TableHead className="text-center">Todo</TableHead>
                {PERMISSION_COLUMNS.map((col) => (
                  <TableHead key={col.key} className="text-center">
                    {col.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {modules.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.label}</TableCell>
                  <TableCell className="text-center">
                    <input
                      type="checkbox"
                      aria-label={`Todos los permisos de ${m.label}`}
                      checked={PERMISSION_COLUMNS.every((col) => permissions[m.id]?.[col.key])}
                      onChange={(e) => toggleModule(m.id, e.target.checked)}
                    />
                  </TableCell>
                  {PERMISSION_COLUMNS.map((col) => (
                    <TableCell key={col.key} className="text-center">
                      <input
                        type="checkbox"
                        checked={permissions[m.id]?.[col.key] ?? false}
                        onChange={(e) => toggle(m.id, col.key, e.target.checked)}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <DialogFooter>
          <span className="mr-auto self-center text-xs text-muted-foreground">
            Acceso a {conAcceso} de {modules.length} módulos
          </span>
          <Button onClick={submit} disabled={isPending || !name.trim()}>
            {isDuplicate ? "Crear copia" : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
