# Inventario de TI — Fase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the base IT inventory (activos, personas, acuses with signature, inactive-user alerts, Snipe-IT import/export) described in `docs/superpowers/specs/2026-12-01-inventario-ti-design.md`.

**Architecture:** New module `inventario_ti`. Tables `inv_*` with RLS that only allows SELECT to `can_view` holders; every write goes through server actions that check the module flags and use the admin client (same as Servicios Generales / maintenance). People are Agenda `contacts`. Pure rules live in `src/lib/inventario/` with unit tests; UI under `src/app/(app)/inventario-ti/`; the act page under `src/app/(app)/acuses/[id]` so the person can sign without module access.

**Tech Stack:** Next.js 16 App Router (params are Promises), React 19, Tailwind v4, Supabase (RLS, Storage private bucket), pdf-lib, qrcode-generator, nodemailer, Vercel Cron (daily, Hobby), Vitest + Testing Library.

**Conventions (read before starting):**
- Read `node_modules/next/dist/docs/` for any Next API used (route handlers, `after`, segment config).
- "use server" files export only async functions; shared types go in `src/lib/inventario/tipos.ts`.
- Multi-line edits with Python run as `python -I`; no prettier (the repo has no config).
- Verify with `bun x vitest run <paths> --testTimeout 60000`, `bun x tsc --noEmit -p .`, `bun x eslint <paths>`, finally `bun --bun next build`.
- Migrations are pasted by the user in the Supabase SQL editor — never run them.
- Commit per task on branch `feat/inventario-ti`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## File structure

| File | Responsibility |
|---|---|
| `supabase/migrations/20261201100000_inventario_ti.sql` | module + permissions, tables, sequences, act numbering, contacts.deactivated_at, bucket, RLS |
| `src/lib/inventario/tipos.ts` | shared types (Activo, Contacto, Acta, Estado…) |
| `src/lib/inventario/valor.ts` | book value, warranty |
| `src/lib/inventario/estados.ts` | state labels/colors, transitions allowed on retire |
| `src/lib/inventario/lista.ts` | search, filters, KPIs, people rows |
| `src/lib/inventario/inactivos.ts` | inactive people still holding equipment |
| `src/lib/inventario/snipeit.ts` | CSV header mapping, row parsing, status mapping, contact matching |
| `src/lib/inventario/actaPdf.ts` | acta PDF (entrega / devolución) |
| `src/lib/inventario/actaTexto.ts` | verbatim conditions / observations, titles |
| `src/lib/sendInventarioEmail.ts` | act-to-sign email, daily inactive email |
| `src/app/(app)/inventario-ti/actions.ts` | permissions, reads, writes |
| `src/app/(app)/inventario-ti/page.tsx` + components | workspace, drawers, dialogs |
| `src/app/(app)/inventario-ti/importar/*` | Snipe-IT import |
| `src/app/(app)/inventario-ti/ajustes/*` | categories, locations |
| `src/app/(app)/inventario-ti/etiquetas/page.tsx` | printable labels |
| `src/app/(app)/acuses/[id]/*` | act view, signing, PDF |
| `src/app/api/inventario-ti/acta/[id]/pdf/route.ts` | PDF download |
| `src/app/api/inventario-ti/export/route.ts` | CSV export |
| `src/app/api/cron/inventario-inactivos/route.ts` + `vercel.json` | daily 8:00 email |
| `src/app/(app)/layout.tsx`, `Sidebar.tsx`, `AppShell.tsx` | menu entry |
| `src/app/(app)/inicio/pendientes.ts` | bell lines |
| `src/app/(app)/my-profile/*` | Mis equipos |
| `src/test/integration/inventarioRls.test.ts` | RLS |

---

### Task 1: Migration

**Files:** Create `supabase/migrations/20261201100000_inventario_ti.sql`

- [ ] Module row `('inventario_ti','Inventario de TI')`; `role_profile_permissions` for every profile: all flags true for `Super Admin`, false otherwise (explicit rows, like Aprende).
- [ ] `contacts.deactivated_at timestamptz`; backfill `updated_at` for deactivated contacts; trigger `contacts_set_deactivated_at` (before update of status: set now() when it becomes `deactivated`, null when `active`).
- [ ] Tables `inv_categorias`, `inv_ubicaciones` (seeded per spec), `inv_activos` (etiqueta default `'GSB-' || lpad(nextval('inv_etiqueta_seq')::text, 5, '0')`, sequence starting at 1001; estado check list; `contacto_id` and `puesto` not both set), `inv_asignaciones`, `inv_actas` (tipo check, estado check, numero unique), `inv_acta_items`, `inv_eventos`. Indexes on fks and `etiqueta`, `serie`.
- [ ] Function `inv_numero_acta(p_tipo text) returns text` (security definer): counters table `inv_actas_contador(tipo, anio, ultimo)` upsert-increment → `ACT-E-2026-0001`.
- [ ] Helper `inventario_puede_ver()` = can_view of `get_my_module_permissions('inventario_ti')`.
- [ ] RLS on all `inv_*`: select using `inventario_puede_ver()`; no insert/update/delete policies.
- [ ] Private bucket `inventario-firmas` (no object policies; admin client + signed URLs).
- [ ] Commit.

### Task 2: Pure rules — value, warranty, states

**Files:** Create `src/lib/inventario/tipos.ts`, `valor.ts`, `estados.ts` + tests.

- [ ] Tests first (`valor.test.ts`): `valorEnLibros({costo:58900, fechaCompra:"2024-03-01", vidaUtilMeses:36}, hoy 2026-12-01)` → months = days/30.44 → rounded to RD$100, never negative; `depreciado` when < 15 % of cost; no purchase date → null. `garantia("2025-01-10", 36, hoy)` → `{diasRestantes, pct, texto:"N meses"|"N días"|"Vencida", tono:"ok"|"warn"|"bad"}`; 0/null months → null.
- [ ] `estados.ts`: `ESTADOS` with label/badge tone: disponible "Disponible" ok, asignado "Asignado" info, pendiente "Pendiente" warn, en_reparacion "En reparación" bad, danado "Dañado" bad, robado "Robado / Perdido" bad, archivado "Archivado" grey; `DESTINOS_RETIRO` = disponible, en_reparacion, archivado.
- [ ] Run tests, commit.

### Task 3: Pure rules — list, KPIs, people, inactive alerts

**Files:** `src/lib/inventario/lista.ts`, `inactivos.ts` + tests.

- [ ] `buscarActivos(activos, {q, empresa, ubicacion, categoria, estado, kpi})` accent-insensitive over nombre, modelo, etiqueta, serie, mac, imei, imei2, persona, puesto.
- [ ] `kpis(activos, contactos)` → totales, costoTotal (non-archived), asignados, disponibles, porRetirar (held by inactive contacts), acusesPendientes (assets whose act is pendiente).
- [ ] `filasPersonas(contactos, activos)` → active contacts + inactive ones holding equipment; equipment list; acuse Pendiente if any.
- [ ] `inactivosConEquipos(contactos, activos, hoy)` → `{contacto, dias, equipos, telefonosIp}` sorted by days desc; `textoAlerta()` per spec wording.
- [ ] `esTelefonoIp(activo)` by category name "Teléfonos IP".
- [ ] Tests for each, commit.

### Task 4: Snipe-IT import rules

**Files:** `src/lib/inventario/snipeit.ts` + test.

- [ ] `mapearEncabezados(headers)` → field per column from English and Spanish Snipe-IT headers (Asset Tag/Etiqueta de activo, Name/Nombre del activo, Serial/Serie, Model/Modelo, Manufacturer/Fabricante, Category/Categoría, Status/Estado, Checked Out To/Asignado a, Location/Ubicación, Company/Compañía, Purchase Date/Fecha de compra, Purchase Cost/Costo de compra, Warranty/Garantía (months), Order Number/Número de orden, Supplier/Proveedor, Notes/Notas, MAC Address, IMEI, IMEI 2, Email).
- [ ] `parsearFila(row, mapa)` → normalized draft + warnings: dates `Y-m-d`, `d/m/Y`, `m/d/Y` when unambiguous; costs strip `RD$`, `$`, `,`; warranty "36 months"/"36".
- [ ] `mapearEstado(texto)` per spec; unknown → `pendiente` with warning.
- [ ] `emparejarContacto(texto, email, contactos)` email first, then accent-insensitive full name (first+last, also "Last, First").
- [ ] `planImportacion(filas, existentes, contactos, categorias, ubicaciones)` → rows with action nueva / actualizar (same etiqueta) / omitir (no tag and no name) and the categories/locations to create.
- [ ] Tests with a realistic Snipe-IT sample, commit.

### Task 5: Act texts and PDF

**Files:** `src/lib/inventario/actaTexto.ts`, `actaPdf.ts` + test.

- [ ] Verbatim 5 conditions and 3 observations from the spec / mockup, with `{Empresa}`.
- [ ] `generarActaPdf(acta, {logoPng?, firmaPersona?, firmaTecnico?})` → Uint8Array, letter size, header (logo, "Departamento de Tecnología", title, No., Fecha), party block, items table, conditions, declaration, two signature boxes, footer "{Empresa} · Departamento de Tecnología · Documento generado desde Inventario TI" + number. Wrap long text; paginate when items exceed the page.
- [ ] Test: generates a valid PDF (pdf-lib loads it, 1+ pages) for both types and with 30 items (2 pages); commit.

### Task 6: Server actions

**Files:** `src/app/(app)/inventario-ti/actions.ts`, `src/lib/sendInventarioEmail.ts`.

- [ ] `permisosInventario()` from `get_my_module_permissions('inventario_ti')`.
- [ ] `cargarInventario()` (can_view): activos with category/location/company/contact/act state, contactos (id, nombre, email, puesto, extension, departamento, empresa, status, deactivated_at), actas, categorías, ubicaciones, empresas; paged past 1000 rows.
- [ ] `guardarActivo(input)` (can_add new / can_edit existing) with validation; event log.
- [ ] `borrarActivo(id)` (can_delete, only never-assigned).
- [ ] `entregarEquipos({destino:{contactoId}|{ubicacionId, extension?}, activoIds, prestamoHasta?, notas?, firma:"pantalla"|"correo"})` (can_edit): only `disponible` assets; persona → location Kexford if the contact's company is Kexford, Oficina principal if it was in Almacén TI; creates act + items (persona only), history rows, events; correo → email + `enviado_por_correo_at`; returns `{actaId}`.
- [ ] `retirarEquipos({contactoId, activoIds, destino, generarActa})` (can_edit): assets → destino (disponible forces Almacén TI), close history with reason, act de devolución signed by TI (estado firmado: the technician receives); inactive person's unchecked IP phones → `puesto "Puesto · Ext. X"`, contacto null.
- [ ] `verActa(id)`: allowed for can_view or when the contact's email = login email; returns act + items + signed URLs.
- [ ] `firmarActa(id, pngDataUrl)`: only the person (email match) and estado pendiente; ≤ 300 KB PNG; stores in bucket; sets firmado.
- [ ] `reenviarActa(id)` (can_edit).
- [ ] `misEquipos()` for Mi perfil and bell.
- [ ] Emails: `sendActaParaFirmarEmail` (subject "Inventario TI · Acuse de entrega por firmar ACT-E-…"), `sendInactivosEmail` (subject "Inventario TI · Equipos por retirar (N)").
- [ ] Typecheck, commit.

### Task 7: Workspace UI (page, tabs, KPIs, tables)

**Files:** `page.tsx`, `InventarioWorkspace.tsx`, `ActivosTabla.tsx`, `PersonasTabla.tsx`, `ActasTabla.tsx`, `AlertasInactivos.tsx` + test.

- [ ] Page gates on can_view, loads `cargarInventario()`, passes flags.
- [ ] Tabs via `?tab=`; KPI cards toggle filters; search/filters; tables per spec; row → drawer via `?activo=` / `?persona=`.
- [ ] Test: KPI filter, search by IMEI, inactive banner text; commit.

### Task 8: Drawers

**Files:** `ActivoDrawer.tsx`, `PersonaDrawer.tsx`, `EtiquetaQr.tsx` + test.

- [ ] QR (qrcode-generator, SVG) encoding `${origin}/inventario-ti?activo=<etiqueta>`; sections per spec, book value, warranty bar, history + events; actions by flags.
- [ ] Commit.

### Task 9: Asset form

**Files:** `ActivoFormDialog.tsx` + test. Fields per data model; category select shows vida útil; commit.

### Task 10: Entregar equipo

**Files:** `EntregarDialog.tsx` + test (3 steps, warnings, disabled until valid, calls action, sign-now navigates to `/acuses/<id>`). Commit.

### Task 11: Retirar equipos

**Files:** `RetirarDialog.tsx` + test (presets, IP phone note, destino, generarActa). Commit.

### Task 12: Act page, signature, PDF route

**Files:** `src/app/(app)/acuses/[id]/page.tsx`, `ActaDocumento.tsx`, `FirmaPad.tsx`, `src/app/api/inventario-ti/acta/[id]/pdf/route.ts` + tests.

- [ ] Renders the document; pending + person → pad + Confirmar recibo; TI → Reenviar por correo; signed → Descargar PDF / Imprimir. Commit.

### Task 13: Labels, export, import, settings

**Files:** `etiquetas/page.tsx`, `api/inventario-ti/export/route.ts`, `importar/page.tsx` + `ImportarSnipeIt.tsx` + `importar/actions.ts`, `ajustes/page.tsx` + `AjustesInventario.tsx`.

- [ ] Labels: `?ids=` grid of 62×29 mm labels, print CSS.
- [ ] Export: CSV (toCsv) of every asset with all fields, book value and current holder.
- [ ] Import: upload → `planImportacion` preview table → `importarActivos(plan)` (can_manage) in batches of 200; creates missing categories/locations; history rows for assigned ones; events "importado de Snipe-IT".
- [ ] Settings: edit category vida útil / add; add/rename locations. Commit.

### Task 14: Menu, bell, Mi perfil

- [ ] Layout/AppShell/Sidebar: "Inventario de TI" (icon `Monitor`) under Mantenimientos when can_view.
- [ ] Bell: "Equipos por retirar" (can_edit) and "Acuse pendiente de firma" (the person).
- [ ] Mi perfil: "Mis equipos" card with assets and pending acts. Tests updated; commit.

### Task 15: Daily cron

- [ ] `vercel.json` `{ "crons": [{ "path": "/api/cron/inventario-inactivos", "schedule": "0 12 * * *" }] }` (12:00 UTC = 8:00 Santo Domingo).
- [ ] Route checks `Authorization: Bearer ${CRON_SECRET}`; loads with admin; emails can_edit users when there are inactive people with equipment.
- [ ] Add `CRON_SECRET` to Vercel production env with a random value generated locally and never printed. Commit.

### Task 16: Integration test + full verification

- [ ] `src/test/integration/inventarioRls.test.ts`: throwaway profiles; without permission → 0 rows from `inv_activos`; with can_view → rows; anon → none. (Run after the user applies the migration.)
- [ ] Full vitest, tsc, eslint, build; merge to main locally; ask the user to paste the migration before publishing.
