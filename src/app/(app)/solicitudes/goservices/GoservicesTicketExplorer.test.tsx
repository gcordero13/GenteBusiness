import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import type { GoservicesRequestRow } from "./actions";

let searchParams = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParams,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("./actions", () => ({
  listGoservicesComments: vi.fn(async () => []),
  addGoservicesComment: vi.fn(async () => ({})),
  updateGoservicesRequestStatus: vi.fn(async () => ({})),
  assignGoservicesRequest: vi.fn(async () => ({})),
}));
vi.mock("party-js", () => ({ default: { confetti: vi.fn(), variation: { range: () => 1 } } }));

import { GoservicesTicketExplorer } from "./GoservicesTicketExplorer";

const fila = (over: Partial<GoservicesRequestRow>): GoservicesRequestRow => ({
  id: "t",
  requestNumber: 1,
  createdAtLabel: "29 nov 2026",
  createdAtIso: "2026-11-29T13:00:00Z",
  requestType: "mantenimiento",
  typeLabel: "Plomería",
  requesterName: "Laura Santos",
  departmentName: "Contabilidad",
  detalle: "Fuga en el lavamanos",
  status: "recibido",
  statusLabel: "Recibido",
  assignedAppUserId: null,
  assignedAppUserEmail: null,
  assignedName: null,
  ubicacion: "oficina",
  subcategoria: null,
  contactoNombre: null,
  contactoTelefono: null,
  contactoDireccion: null,
  fotoUrl: null,
  fotoDriveId: null,
  fotoItemId: null,
  documentoUrl: null,
  documentoDriveId: null,
  documentoItemId: null,
  ...over,
});

const filas = [
  fila({ id: "a", requestNumber: 1048 }),
  fila({
    id: "b",
    requestNumber: 1047,
    requestType: "mensajeria",
    typeLabel: "Envío",
    requesterName: "Carlos Méndez",
    detalle: "Llevar contrato a Piantini",
  }),
  fila({
    id: "c",
    requestNumber: 1046,
    assignedAppUserId: "u1",
    assignedAppUserEmail: "rdiaz@example.com",
    assignedName: "Rafael Díaz",
  }),
  fila({ id: "d", requestNumber: 1040, status: "completado", statusLabel: "Completado", assignedAppUserId: "u1" }),
];

const lista = () => screen.getByRole("region", { name: "Solicitudes" });
const numerosEnLista = () =>
  within(lista())
    .queryAllByText(/^#\d+$/)
    .map((n) => n.textContent);

describe("GoservicesTicketExplorer", () => {
  beforeEach(() => {
    searchParams = new URLSearchParams();
  });

  it("starts a gestor on Recibido, with the counts on the chips", () => {
    render(<GoservicesTicketExplorer requests={filas} mode={{ kind: "gestor", assignableUsers: [] }} />);
    expect(screen.getByRole("button", { name: /Recibido\s*3/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Todas\s*4/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Completado\s*1/ })).toBeInTheDocument();
    expect(numerosEnLista()).toEqual(["#1048", "#1047", "#1046"]);
  });

  it("filters by Sin asignar, type and search", () => {
    render(<GoservicesTicketExplorer requests={filas} mode={{ kind: "gestor", assignableUsers: [] }} />);
    fireEvent.click(screen.getByRole("button", { name: /Sin asignar\s*2/ }));
    expect(numerosEnLista()).toEqual(["#1048", "#1047"]);

    fireEvent.click(screen.getByRole("button", { name: /Mensajería/ }));
    expect(numerosEnLista()).toEqual(["#1047"]);
    // The chips now count only unassigned mensajería tickets.
    expect(screen.getByRole("button", { name: /Recibido\s*1/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Todos/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Sin asignar\s*\d+$/ }));
    fireEvent.change(screen.getByPlaceholderText("Buscar #ticket, persona o detalle"), { target: { value: "rafael" } });
    expect(numerosEnLista()).toEqual(["#1046"]);
  });

  it("shows the assignee by name and the unassigned ones in the list", () => {
    render(<GoservicesTicketExplorer requests={filas} mode={{ kind: "gestor", assignableUsers: [] }} />);
    expect(within(lista()).getAllByText("Sin asignar")).toHaveLength(2);
    expect(within(lista()).getByText("Rafael")).toBeInTheDocument();
  });

  it("gives a requester everything, without Sin asignar or the board", () => {
    render(<GoservicesTicketExplorer requests={filas} mode={{ kind: "readonly" }} />);
    expect(screen.getByRole("button", { name: /Todas\s*4/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /^Sin asignar\s*\d+$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tablero/ })).not.toBeInTheDocument();
  });

  it("opens a deep-linked ticket on its own status", () => {
    searchParams = new URLSearchParams("ticket=d");
    render(<GoservicesTicketExplorer requests={filas} mode={{ kind: "gestor", assignableUsers: [] }} />);
    expect(screen.getByRole("button", { name: /Completado\s*1/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { name: "#1040 · Plomería" })).toBeInTheDocument();
  });
});
