# Control de acceso (N3000) — Design

**Status:** approved by the user 2026-12-02.

## Context

The office doors are run by WG (Wiegand) controllers managed with the vendor's
desktop program **N3000 — "Professional Door Control Management" 8.87.10120.11228**,
installed on the server `SVRVM` (`\\192.168.30.254\c$\N3000`). Its data lives in a
password-protected Jet 4 database `iCCard3000.mdb` (~670 MB, open by N3000 while it
runs). Today someone opens N3000, adds the person ("Add Users") and then pushes the
person's door permissions to each controller ("Confirm And Upload").

The user wants Gestión Humana to do this from the portal: type a card code, mark
the doors, and have it applied in N3000 and on the doors — plus look up existing
cards, see their doors, and withdraw permissions.

The same N3000 also holds ~4,400 **residents** of Ciudad del Sol / CDS and 7
residential controllers that are now run on another network. They are out of
scope: they never reach the portal.

## Hard rules (user, 2026-12-02)

1. **Only these 5 controllers are managed** (allowlist by serial number, enforced
   by the agent, not only by the portal):

   | N3000 controller | NO | SN | IP | Zone | Doors |
   |---|---|---|---|---|---|
   | 6  | 4  | 223181630 | 192.168.30.211 | OFICINAS CORPORATIVAS\SBC | 1 AdmPrincipal · 2 AdmPasillo |
   | 5  | 5  | 223181853 | 192.168.30.212 | OFICINAS CORPORATIVAS\SBC | 1 Presidencia - Parqueo · 2 Contabilidad |
   | 9  | 7  | 223303476 | 192.168.30.214 | OFICINAS CORPORATIVAS\ASI | 1 COMEDOR-Contenedor · 2 ASI |
   | 10 | 8  | 225011114 | 192.168.30.215 | OFICINAS CORPORATIVAS\SBC | 1 Tecnologia · 2 RRHH |
   | 17 | 13 | 223206462 | 192.168.30.220 | OFICINAS CORPORATIVAS\PMO-CONTENEDOR | 1 PMO-Contenedor · 2 m013-2 (disabled) |

2. **Nothing on those controllers/doors is ever deleted unless a user
   intentionally withdraws it** from the portal — tests included. Concretely:
   - the agent never sends "clear all privileges" nor any bulk/replace upload;
   - the WG add/modify command sets all 4 doors of a controller for a card at
     once, so the agent always **merges** with the card's current privileges
     (read from N3000) before sending;
   - a portal change carries explicit `agregar` / `quitar` door lists; the agent
     never infers a removal from a difference between snapshots;
   - the snapshot (N3000 → portal) is read-only toward N3000.
3. When a person is saved from the portal, the agent may remove **that
   person's** privileges on the other 7 (residential) controllers, which no
   longer answer and make N3000's upload fail. People not touched from the portal
   are left as they are.
4. Tests: read-only first (query a card on the Tecnologia controller); the first
   write test only on the existing **"G prueba"** card.
5. The N3000 database password never goes into the repository, the portal or
   memory — only into the agent's `.env` on the server.

## N3000 data model (read from a copy, 2026-12-02)

- `t_b_Consumer`: `f_ConsumerID` (autonumber PK), `f_ConsumerNO` (text, unique;
  16 digits, sequence `5000500050011151` = max), `f_ConsumerName`, `f_CardNO`
  (decimal, 7–8 digits, indexed, no duplicates today), `f_GroupID`,
  `f_AttendEnabled` (default 1), `f_ShiftEnabled` (0), `f_DoorEnabled` (1),
  `f_BeginYMD`, `f_EndYMD` (people today: begin = day added, end =
  2099-12-31 23:59:00), `f_PIN` (345678 everywhere), `f_PrivilegeTypeID` (0).
- `t_b_Consumer_Other`: one row per consumer (`f_ConsumerID` + optional fields).
- `t_b_Group`: departments; ours are "COLABORADORES - …".
- `t_b_Controller`, `t_b_Door` (`f_DoorID`, `f_ControllerID`, `f_DoorNO` 1–4,
  `f_DoorName`, `f_DoorEnabled`), `t_b_ControlSeg` (time profiles; id 1 =
  all day is implicit; only id 2 06:00–18:00 exists, unused).
- `t_d_Privilege`: (`f_ControllerID`, `f_PrivilegeRecID` autonumber) PK,
  `f_DoorID`, `f_ControlSegID`, `f_ConsumerID`, `f_DoorNO`. One row per person
  per door. All 96k rows use segment 1.
- `t_s_wglog`: operation log (`f_EventType`, `f_EventDesc`, `f_UserID`,
  `f_UserName`, `f_LogDateTime`).

## Portal

Sidebar: a new **"Gestión Humana"** flyout group holding **Carnetización**
(moved there) and **Control de acceso** (`/control-acceso`), ready for future HR
functions.

Module `control_acceso` in Perfiles de rol: **Ver** = look up cards, doors,
history; **Agregar** = new card; **Editar** = change or withdraw doors and link
people. Only Super Admin by default.

### Tabs

- **Tarjetas** — people in scope (see Scope) with card number, N3000 group,
  linked Agenda person, doors (chips). Search by card or name; filter "sin
  vincular". Clicking opens a panel: doors of the 5 controllers as checkboxes
  with the time profile per door ("Cualquier hora" by default), *Guardar
  cambios* (sends only what changed), *Retirar todos los accesos* (confirm
  dialog, typed reason), link/unlink to an Agenda contact, pending/applied state.
- **Nueva tarjeta** (dialog) — card number (digits only, unique among cards in
  scope and rejected if the agent reports it in N3000), Agenda person (or free
  name for contractors), N3000 group (COLABORADORES groups), doors + profile.
  Validity: today → 2099-12-31 23:59.
- **Puertas** — the 5 controllers and their doors, last answer from each, the
  agent's last connection and version.
- **Historial** — every change: who, when, what (card, doors added/removed),
  state *Pendiente / Aplicando / Aplicado / Error* with the reason; *Reintentar*
  on errors.
- **Aviso** — people deactivated in Agenda who still hold a card with doors:
  banner with *Retirar acceso* (never automatic).

Automatic linking to Agenda: exact name match (accent/case-insensitive) against
active contacts, only when unique; otherwise manual.

### Scope (who reaches the portal)

Consumers whose group name starts with "COLABORADORES" **or** who hold at least
one privilege on the 10 managed doors. Nothing else is uploaded by the agent.

## Data model (Supabase)

All tables RLS-enabled, SELECT with `control_acceso` "Ver", no write policies;
writes via server actions (admin client after checking permissions) or the
agent API (service role after the bearer check).

- `acc_controladoras` (`n3k_id` int PK, `sn` bigint, `ip`, `zona`, `numero`,
  `ultima_respuesta_at`, `estado` text)
- `acc_puertas` (`n3k_id` int PK, `controladora_id` → acc_controladoras,
  `numero` 1–4, `nombre`, `habilitada`)
- `acc_franjas` (`n3k_id` int PK, `nombre`) — id 1 "Cualquier hora" seeded
- `acc_grupos` (`n3k_id` int PK, `nombre`)
- `acc_personas` (`n3k_id` int PK, `consumer_no`, `nombre`, `tarjeta` bigint,
  `grupo_id`, `vigente_desde`, `vigente_hasta`, `contacto_id` → contacts null,
  `vinculo` 'auto' | 'manual' | null, `sincronizado_at`)
- `acc_permisos` (`persona_id`, `puerta_id`, `franja_id`) PK (persona, puerta)
- `acc_cambios` (`id` uuid, `tipo` 'nueva' | 'puertas' | 'retirar',
  `persona_id` null for 'nueva' until applied, `datos` jsonb, `estado`,
  `error`, `intentos`, `motivo`, `creado_por`, `created_at`,
  `tomado_at`, `aplicado_at`)
- `acc_agente` (single row: `ultima_conexion_at`, `version`,
  `ultimo_snapshot_at`)

`datos` shapes:
- nueva: `{ tarjeta, nombre, grupo_id, contacto_id?, agregar: [{puerta_id, franja_id}] }`
- puertas: `{ tarjeta, agregar: [{puerta_id, franja_id}], quitar: [puerta_id] }`
- retirar: `{ tarjeta, quitar: [all managed puerta_id the person holds] }`

## Agent API (`Authorization: Bearer $ACCESS_AGENT_SECRET`, separate from the attendance secret)

- `GET /api/control-acceso/agente/cambios` → pending changes (oldest first, max
  20), marks them `aplicando` with `tomado_at`; changes stuck in `aplicando` > 10
  min are offered again. Updates `acc_agente.ultima_conexion_at`.
- `POST /api/control-acceso/agente/resultado` `{ id, ok, error?, persona? }` →
  `aplicado` / `error`; on success the agent sends the person's current state so
  the portal reflects it at once.
- `POST /api/control-acceso/agente/snapshot` `{ version, controladoras, puertas,
  franjas, grupos, personas: [{…, permisos}] }` → upserts catalogs and people in
  scope, replaces `acc_permisos` of the people sent, removes `acc_personas` rows
  no longer present in N3000 (portal-side only), runs auto-linking.

## Agent (`access-agent/`)

"Agente de Control de Acceso - Sanchez Business & Corp". C# on .NET 9,
published as a **single self-contained win-x86 exe** (32-bit because the Jet
4.0 OLE DB provider only exists in 32-bit; self-contained so the server needs no
.NET install). Installed like the attendance agent: `.env` next to the exe,
`--install-startup` (shortcut in the Windows Startup folder), console status
window.

`.env`: `PORTAL_URL`, `ACCESS_AGENT_SECRET`, `N3K_MDB` (path to
iCCard3000.mdb), `N3K_DB_PASSWORD`, `CONTROLADORAS_SN` (the 5 serials).

Loop:
- every 10 s: fetch changes → apply each → report the result;
- every 5 min: snapshot (read-only) → POST.

Applying a change (one at a time):
1. Before the first write of the day, copy the .mdb to
   `BACKUP\agente-YYYYMMDD.mdb` (keep the last 3).
2. In one Jet transaction:
   - nueva: refuse if the card already exists in N3000; insert `t_b_Consumer`
     (`f_ConsumerNO` = max 16-digit + 1, name, card, group, begin today, end
     2099-12-31 23:59:00, PIN 345678) and `t_b_Consumer_Other`; insert the
     `agregar` privileges.
   - puertas: insert/update `agregar`, delete exactly `quitar` (managed doors only).
   - retirar: delete exactly `quitar` (managed doors only). The consumer row
     stays.
   - all three: delete this consumer's privileges on non-managed controllers.
   - write a `t_s_wglog` line "Agente Portal: …" (who, card, doors).
3. For each managed controller touched: build the 4-door profile from the
   person's privileges now in N3000 and send add/modify; if the person has no
   door left there **and** the change explicitly removed doors there, send
   delete-privilege for that card. Unreachable controller → error "guardado en
   N3000, no se pudo subir a <puerta>"; the retry re-sends.

WG UDP protocol (port 60000, 64-byte packets, `0x17` type, SN little-endian at
4–7): 0x20 status (read), 0x5A query one card's privilege (read), 0x50
add/modify privilege (card, begin/end date BCD, 4 door profiles), 0x52 delete
one card's privilege. The read-only probe (`--probar <tarjeta>`) runs 0x20 and
0x5A against the managed controllers and prints the raw answer, which confirms
the exact field layout N3000 uses before any write is enabled. The agent
contains no code path for clear-all (0x54) or bulk upload (0x56).

## Error handling

- Card already in N3000 (nueva) → error "La tarjeta ya existe en N3000 (nombre)".
- Jet lock/timeout → change returns to `pendiente`, retried next cycle.
- Agent offline > 2 min → banner in the module ("El agente no responde").
- Every portal action validates permissions server-side; doors outside the
  allowlist are rejected by the server action and by the agent.

## Testing

- Portal: unit tests for pure rules (scope, change building/diff, name
  matching), server actions with mocked Supabase, workspace component tests.
- Agent: xUnit tests for packet building/parsing (BCD dates, SN, door profile
  merge), change planning (never removes what was not asked), allowlist; DB
  tests against a scratch .mdb created on the fly.
- Production: read-only probe, then "G prueba" write test with the user.
