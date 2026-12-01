# Inventario de TI — Fase 1 (inventario base)

Approved by the user on 2026-12-01. Source: the user's mockup
https://claude.ai/artifact/CDZa8CTEEux8iNoNGip9yp (Snipe-IT-like "Inventario de TI").

## Roadmap (user's order)

1. **Fase 1 — this spec:** activos, personas, acuses (entrega/devolución with signature), inactive-user alerts, Snipe-IT CSV import, CSV export.
2. **Fase 2 — Venta de Activos:** sell IT equipment from this inventory to employees. Price = book value (straight-line), adjustable with a justification (market price when depreciated). Paid by payroll deduction (1/2/3/6 cuotas), approved by Recursos Humanos. Signed sale act; the asset ends "Vendido".
3. **Fase 3:** incidents (daño / robo / pérdida) with payroll charge approved by HR.
4. **Fase 4:** líneas (SIM plans), Office 365 licences, 2027 budget.
5. **Fase 5:** accesorios, consumibles, offboarding tasks (PST backup) on user inactivation.

Each later phase gets its own spec.

## Decisions

- **People are Agenda contacts** (`contacts`): name, position, department, company, extension, status. They already exist for everyone; app users are matched by email when needed (signing, "Mis equipos").
- `contacts.deactivated_at` is added and kept by a trigger (set when status becomes `deactivated`, cleared when it returns to `active`), so "inactivo hace N días" is real. Existing deactivated contacts get `updated_at` as a best guess.
- **"Entregado por" / "Recibido por TI" on every act is whoever is logged in doing the action** (user's answer), with their contact name (fallback: email).
- Money is RD$; dates in Dominican time; tags `GSB-#####`.
- Phone lines, Office 365, budget, incidents, accessories and consumables are out of Fase 1.

## Permissions — module `inventario_ti` ("Inventario de TI")

| Flag | Meaning |
|---|---|
| `can_view` | See the inventory, people's equipment and acts. |
| `can_add` | Create assets. |
| `can_edit` | Edit assets, entregar / retirar equipment, generate and sign acts as TI. ("Técnico") |
| `can_delete` | Delete assets that were never assigned (otherwise archive them). |
| `can_manage` | Categories and locations, Snipe-IT import. ("Superusuario") |

Seeded: Super Admin gets everything. The user grants the rest in Perfiles de rol.
Everyone (no permission needed) can see **their own** equipment and sign **their own** pending acts (matched contact email = login email).

## Data model

- `inv_categorias` (id, nombre unique, vida_util_meses, icono, orden). Seed (months): Laptops 36, Desktops 48, Monitores 48, Teléfonos IP 60, Celulares 24, Impresoras 36, Energía 60, Redes 48, GPS / Rastreo 36, Tablets 36, Otros 36.
- `inv_ubicaciones` (id, nombre unique, es_almacen). Seed: Oficina principal, Ferretería, Kexford, Ruta comercial, Cuarto de servidores, Almacén TI (almacén), Flota vehicular.
- `inv_activos`:
  - `etiqueta` unique, default `GSB-` + 5-digit sequence (imports keep their own tag);
  - `nombre`, `modelo`, `fabricante`, `categoria_id`, `serie`, `mac`, `imei`, `imei2`;
  - `company_id` (companies), `ubicacion_id`;
  - `estado`: `disponible`, `asignado`, `pendiente`, `en_reparacion`, `danado`, `robado`, `archivado` (Fase 2 adds `vendido`);
  - `contacto_id` (person) **or** `puesto` (text, e.g. "Puesto · Ext. 128") when assigned to a place;
  - `asignado_at`, `prestamo_hasta` (loan due date);
  - `acta_entrega_id` (the act that delivered it to its current holder; its state is the asset's "Acuse": Firmado / Pendiente / — for imported);
  - `fecha_compra`, `costo`, `garantia_meses`, `orden_compra`, `proveedor`, `notas`;
  - `created_by`, timestamps.
- `inv_asignaciones` — history: activo, contacto or puesto, `desde`, `hasta` (null = current), `motivo_salida` (Devuelto a TI, En reparación, Archivado, Dañado, …), acta de entrega / devolución, registrado_por.
- `inv_actas`:
  - `numero` unique: `ACT-E-2026-0001` (entrega) / `ACT-D-2026-0001` (devolución), per type and year;
  - `tipo`, `contacto_id`, `company_id` (the person's company, shown on the document), `fecha`;
  - `tecnico_app_user_id` + `tecnico_nombre` (snapshot), optional `firma_tecnico_path`;
  - `estado` `pendiente` / `firmado`, `firmado_at`, `firma_path` (the person's signature PNG);
  - `notas`, `enviado_por_correo_at`.
- `inv_acta_items` — snapshot per asset (etiqueta, nombre, modelo, categoría, identificación, asignado date) so the act never changes when the asset does.
- `inv_eventos` — audit log per asset (creado, editado, estado, entrega, retiro, importado) with who and when; shown in the asset's history.
- Signatures in a private Storage bucket `inventario-firmas`; served through signed URLs / the PDF.

RLS: everything readable with `can_view`; writes through server actions checked against the flags; a person reads their own assets / acts by contact email; signing goes through a `security definer` RPC that checks the contact's email is the caller's.

## Screens

`/inventario-ti` — header with **Exportar CSV**, **Importar CSV** (can_manage), **Nuevo activo** (can_add), **Entregar equipo** (can_edit, primary).

- **Red banners**: inactive people who still hold equipment ("El usuario de X se inactivó hace N días y aún tiene N equipos asignados") with **Retirar equipos**. IP phones left on the person count separately ("solo le queda el teléfono IP de la ext. X").
- **Tabs**:
  - **Activos** — KPIs (clickable filters): Activos totales (+ RD$ cost of non-archived), Asignados, Disponibles, Por retirar, Acuses pendientes. Search (name, model, tag, serial, MAC, IMEI, person, seat), filters empresa / ubicación / categoría / estado. Columns: Activo (icon, name, model · MAC · IMEI), Etiqueta, Estado, Asignado a (+ "Inactivo"), Acuse, Ubicación (+ empresa), Garantía (bar + text).
  - **Personas** — contacts that hold equipment or are active: Persona (+ puesto), Departamento (+ empresa), Extensión, Estado ("Inactivo hace N días"), Equipos asignados, Acuse; **Retirar** when inactive with equipment.
  - **Acuses** — every act: Acta, Tipo, Persona, Equipos, Fecha, Estado (Firmado / Pendiente de firma), **Ver acta**.
- **Asset drawer** (`?activo=<id>`; the QR opens it): label card with QR and tag, status; actions Entregar / Recibir, Editar, Imprimir etiqueta; sections Asignación (+ "Ver acta de entrega"), Acuse, Identificación, Detalles (empresa, ubicación, préstamo, compra, costo, **valor en libros** "RD$ · vida útil N meses", garantía), Histórico de asignación and events.
- **Person drawer**: puesto · departamento · empresa · ext.; inactive banner; their equipment with acuse state; Entregar equipo / Retirar equipos / Acta de entrega.
- **Entregar equipo** (3 steps, as the mockup): 1) a person (active contacts only, search by name/department, shows their current equipment) or a puesto/ubicación (+ extensión); 2) available assets (search / scan tag), multi-select, warranty hint, warnings for a duplicate category and an IP phone to a person; 3) permanent or loan (+ return date), delivery notes, and for a person: **Firmar ahora en pantalla** or **Enviar por correo para firma**. Result: assets Asignado, history opened, act created.
- **Retirar equipos / Recibir**: presets "Todo excepto teléfonos IP" (default), "Todos", manual; destination Disponible · Almacén TI / En reparación / Archivado; "Generar acta de devolución" (on by default). For inactive people, unchecked IP phones stay on the seat ("Puesto · Ext. X").
- **Acuse** page `/acuses/<id>` (outside the module gate: TI and the person): the document as in the mockup (logo of the company, number, date, party block, equipment table, the 5 conditions verbatim, declaration, signatures "Entregado por · Departamento de Tecnología" = the technician, "Recibido por · Colaborador"). Pending: signature pad + **Confirmar recibo**, **Reenviar por correo**. Signed: **Descargar PDF** (pdf-lib), **Imprimir**. Devolución variant with its 3 observations.
- **Nuevo / Editar activo** dialog.
- **Imprimir etiqueta**: printable label (QR + tag + name + S/N) for one or several assets.
- `/inventario-ti/importar` (can_manage): upload a Snipe-IT CSV → columns auto-mapped from English/Spanish Snipe-IT headers (adjustable) → preview with the result per row (new, update by tag, warnings: unknown person, unknown category/location → created, bad date/cost) → import. Assigned rows match a contact by email, then by accent-insensitive full name; unmatched stay unassigned with a warning. Imported assignments get no act ("—").
- `/inventario-ti/ajustes` (can_manage): categories (vida útil) and locations.
- **Mi perfil › Mis equipos**: the person's assets and pending acts to sign.

## Notifications

- Act "enviar por correo": email to the contact's email with the act summary and a button to `/acuses/<id>`; bell "Acuse pendiente de firma" for the person; reminder button on the act.
- Inactive users holding equipment: banner + bell line "Equipos por retirar" for can_edit users, and a **daily email at 8:00** to can_edit users listing them (Vercel Cron, daily — allowed on the Hobby plan; Hobby may fire any time within that hour). The cron route is protected with `CRON_SECRET`.

## Pure logic (unit-tested in `src/lib/inventario/`)

- `valorEnLibros(costo, fechaCompra, vidaUtilMeses, hoy)`: months = days / 30.44; `max(0, round(costo × (1 − meses / vida) / 100) × 100)`; `depreciado` when < 15 % of cost.
- `garantia(fechaCompra, meses, hoy)`: days left, % left, label (Vencida / N días / N meses).
- `siguienteNumeroActa`, label/state helpers, KPI counts, search/filter.
- `inactivosConEquipos(contactos, activos, hoy)` (banner + cron).
- Snipe-IT import: header mapping, row parsing (dates d/m/Y or Y-m-d, RD$/US$ costs), status mapping (Ready to Deploy → disponible, Deployed → asignado, Pending → pendiente, Archived → archivado, Broken/Out for Repair → en_reparacion / danado, Lost/Stolen → robado), contact matching.
- Act PDF builder.

## Testing

Unit tests for the pure logic and the importer; component tests for the dialogs (entregar, retirar, firma); an integration test for RLS (person sees only their own acts, signing RPC rejects others) run against production after the migration, with throwaway profiles like Aprende's.

## Out of scope (Fase 1)

Lines/SIMs, Office 365, budget, incidents and charges, sales, accessories, consumables, offboarding tasks, camera scanning inside the app (the QR is opened by the phone's camera; tag search accepts a USB scanner).
