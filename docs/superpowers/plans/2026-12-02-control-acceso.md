# Control de acceso (N3000) Implementation Plan

> **For agentic workers:** implement task-by-task; spec is
> `docs/superpowers/specs/2026-12-02-control-acceso-design.md` (read it first —
> especially "Hard rules").

**Goal:** Gestión Humana gives / looks up / withdraws door access from the
portal; an installable agent on the N3000 server applies it to the Access DB and
to the 5 office controllers.

**Architecture:** portal (Next.js 16 + Supabase) queues explicit changes in
`acc_cambios`; the agent (C# .NET 9, single-file win-x86) polls them over HTTPS
with its own bearer secret, writes N3000's `.mdb` with Jet OLE DB, pushes per-card
privileges to the controllers over WG UDP, reports back, and uploads a read-only
snapshot every 5 min.

**Tech:** Next.js 16 App Router (params/searchParams are Promises; read
`node_modules/next/dist/docs/` before writing Next code), React 19, Tailwind v4,
Bun, Vitest + Testing Library, Supabase. Agent: .NET 9 SDK, System.Data.OleDb,
xUnit.

---

## Shared contract (both halves MUST match exactly)

All JSON is camelCase-free Spanish snake_case as below. Times ISO 8601.

### GET /api/control-acceso/agente/cambios → 200
```json
{ "cambios": [
  { "id": "uuid", "tipo": "nueva" | "puertas" | "retirar",
    "creado_por": "Nombre Apellido",
    "datos": {
      "tarjeta": 7711598,
      "persona_id": 11218,            // N3000 f_ConsumerID; absent for "nueva"
      "nombre": "YIRAIDA FERMIN",      // "nueva" only
      "grupo_id": 21,                  // "nueva" only (t_b_Group.f_GroupID)
      "agregar": [ { "puerta_id": 23, "franja_id": 1 } ],
      "quitar": [ 24 ]
    } } ] }
```
### POST /api/control-acceso/agente/resultado
```json
{ "id": "uuid", "ok": true, "error": null,
  "persona": { /* Persona, see snapshot; present when ok */ } }
```
→ `{ "ok": true }`
### POST /api/control-acceso/agente/snapshot
```json
{ "version": "1.0.0",
  "controladoras": [ { "n3k_id": 10, "numero": 8, "sn": 225011114, "ip": "192.168.30.215", "zona": "OFICINAS CORPORATIVAS\\SBC", "responde": true } ],
  "puertas": [ { "n3k_id": 23, "controladora_id": 10, "numero": 1, "nombre": "Tecnologia", "habilitada": true } ],
  "franjas": [ { "n3k_id": 1, "nombre": "Cualquier hora" } ],
  "grupos": [ { "n3k_id": 21, "nombre": "COLABORADORES - TECNOLOGIA" } ],
  "personas": [ { "n3k_id": 11218, "consumer_no": "5000500050011151", "nombre": "…", "tarjeta": 7711598,
                  "grupo_id": 21, "vigente_desde": "2026-12-02", "vigente_hasta": "2099-12-31",
                  "permisos": [ { "puerta_id": 23, "franja_id": 1 } ] } ] }
```
→ `{ "ok": true, "personas": 170 }`. `permisos` only lists the 10 managed doors.
Only managed controllers/doors are sent. `franjas` always includes id 1.

Every agent route: `Authorization: Bearer ${ACCESS_AGENT_SECRET}` → else 401.

---

## Part A — Portal

### Task A1: migration `supabase/migrations/20261202220000_control_acceso.sql`
Module `control_acceso` (Super Admin only by default, same insert pattern as
`20261202210000_carnetizacion.sql`), `control_acceso_puede_ver()` security
definer, tables from the spec with RLS select-only policies, `acc_franjas` seed
(1, 'Cualquier hora'), `acc_agente` single row (id boolean PK default true).
Indexes: acc_personas(tarjeta), acc_personas(contacto_id), acc_cambios(estado, created_at).
Do NOT run it — the user pastes it into Supabase.

### Task A2: pure rules `src/lib/controlAcceso/` (+ tests)
- `reglas.ts`: `normalizarNombre`, `vincularPorNombre(personas, contactos)` (unique exact match on normalized names, only for unlinked people), `construirCambioPuertas(actuales, marcadas)` → `{agregar, quitar}` (quitar ONLY doors that were held and are now unchecked; franja changes become agregar with the new franja), `validarTarjeta(texto)` (digits, 1–10, ≤ 4294967295).
- `tipos.ts`: the contract types above.

### Task A3: agent API routes `src/app/api/control-acceso/agente/{cambios,resultado,snapshot}/route.ts`
Bearer check helper `src/app/api/control-acceso/auth.ts` (`ACCESS_AGENT_SECRET`). Service role client. Snapshot as in spec; result updates the change and upserts that person + permisos. Tests with mocked admin client.

### Task A4: server actions `src/app/(app)/control-acceso/actions.ts`
`cargarControlAcceso()` (null if no Ver), `crearTarjeta` (Agregar), `guardarPuertas` (Editar), `retirarAccesos(personaId, motivo)` (Editar), `vincularContacto` (Editar), `reintentarCambio` (Editar). Validate doors ∈ acc_puertas (managed) and card uniqueness; insert into acc_cambios with `creado_por`.

### Task A5: UI `src/app/(app)/control-acceso/` (page.tsx, ControlAccesoWorkspace.tsx, PersonaAccesoPanel.tsx, NuevaTarjetaDialog.tsx, PuertasTab.tsx, HistorialAccesoTab.tsx) + tests
Same visual language as Carnetización. Pending changes show on the person until applied. Banner when the agent is offline > 2 min and for deactivated contacts with doors.

### Task A6: sidebar group "Gestión Humana"
`Sidebar.tsx`: FlyoutNavGroup "Gestión Humana" with Carnetización and Control de acceso (`canViewControlAcceso` from layout via `get_my_module_permissions('control_acceso')`). Update Sidebar tests.

## Part B — Agent `access-agent/`

### Task B1: project skeleton
`access-agent/AccessAgent.csproj` (net9.0-windows, `RuntimeIdentifier` win-x86, `PublishSingleFile`, `SelfContained`, `System.Data.OleDb`), `access-agent/tests/AccessAgent.Tests.csproj` (xUnit), `.gitignore` (bin/obj/publish/.env/*.exe), `README.md` (install like the attendance agent), `.env.example` (no real values).

### Task B2: `Config.cs`
Reads `.env` next to the exe (`AppContext.BaseDirectory`), required keys, `CONTROLADORAS_SN` list.

### Task B3: `WgProtocol.cs` (+ tests)
Packet build/parse: 64 bytes, [0]=0x17, [1]=func, [4..7]=SN LE, data from 8, BCD dates. Functions implemented: 0x20 status, 0x5A query privilege, 0x50 add/modify privilege, 0x52 delete privilege. No 0x54/0x56. `WgClient` (UdpClient, 2 s timeout, 3 tries) refuses any SN not in the allowlist.

### Task B4: `N3000Db.cs` (+ tests on a scratch .mdb)
Jet OLE DB (`Microsoft.Jet.OLEDB.4.0`, password from config). Read snapshot (scope rule from spec), read a person's privileges, apply a change in one transaction (spec "Applying a change"), wglog line, daily backup.

### Task B5: `Planificador.cs` (+ tests)
Given the person's privileges after the DB write and the change, decide per managed controller: send 0x50 with the 4-door profile, send 0x52 (only if the change explicitly removed doors there and none remain), or nothing.

### Task B6: `PortalClient.cs`, `Program.cs`
Loop (10 s changes, 5 min snapshot), console status window "=== Agente de Control de Acceso - Sanchez Business & Corp ===", `--install-startup`, `--probar <tarjeta>` (read-only: 0x20 + 0x5A on each managed controller, prints raw bytes and parsed fields, reads the card from the DB), `--snapshot-una-vez`.

## Rollout
1. User pastes the migration; add `ACCESS_AGENT_SECRET` to Vercel prod (generate locally, never print).
2. Deploy portal (only on "publica").
3. On SVRVM: copy exe + `.env`, run `--probar <G prueba card>` (read-only), review output.
4. Enable writes; test on "G prueba" with the user; `--install-startup`.
