# Impresoras: nivel de tóner/tinta, alertas y cotización — Design

**Status:** approved by the user 2026-12-02.

## Requirements (user)

- Create the printers in the portal with their **IP**, assign them to a **zone** or a **person**.
- Know the **ink/toner level** of each; see the toners and **alerts when they are running out**.
- **Send to quote** the toner to the printer's **supplier** with a button, **by WhatsApp or by email**.
- Several suppliers, one per printer.
- The reading is done by **the same agent as Control de acceso** (access-agent/ on SVRVM). The user installs the updated exe on 2026-12-03.

## Portal (Inventario de TI › tab "Impresoras")

Permissions: `inventario_ti` — Ver = see printers, levels, alerts, quotes;
Editar = create/edit printers and suppliers, send quotes, change quote state.

- A printer IS an inventory asset (category "Impresoras") plus one
  `inv_impresoras` row. Creating a printer from the tab creates the asset too
  (name, model, maker, serial optional) — it then also shows in the inventory.
  An existing printer asset can be "monitored" by adding its IP.
- Fields: IP (IPv4, unique among printers), zone = `inv_ubicaciones` (optional),
  responsible person = Agenda contact (optional, no acuse needed), supplier
  (optional), alert threshold % (default 15), SNMP community (default "public"),
  active flag.
- Printer card: name, model, zone/person, IP, online/offline dot, last reading,
  page counter, one bar per supply (color swatch for black/cyan/magenta/yellow,
  % with the bar red when ≤ threshold, "Nivel desconocido" when the printer
  does not report a %), printer status/alert text reported by SNMP.
- Suppliers catalog `inv_proveedores`: name, contact person, WhatsApp phone
  (digits with country code, e.g. 18095551234), email, notes, active.
- Alerts (in the existing Inventario "Alertas" panel, the bell and the daily
  TI email): a supply ≤ threshold; a printer with no successful reading for
  more than 24 h ("Sin respuesta").
- "Enviar a cotizar": from the alerts (multi-select low supplies) or from a
  printer card. Items are grouped by supplier; per supplier a dialog shows the
  pre-written message (Spanish): company/zone, printer name + model, supply
  name as reported (e.g. "Black Toner CF226A"), level %, quantity (editable,
  default 1), requester name. Buttons:
  - **WhatsApp**: opens `https://wa.me/<phone>?text=<urlencoded message>` in a
    new tab (no API); the quote is recorded with channel 'whatsapp'.
  - **Correo**: the server sends it with the existing SMTP helper to the
    supplier email (reply-to = the requester's email); recorded with channel
    'correo'.
  - A supplier without phone/email disables that button; a supply without a
    supplier asks to assign one.
- Quotes list (`inv_cotizaciones`): date, supplier, items, channel, state
  enviada → cotizada (amount + currency optional) → comprada / cancelada,
  notes, who sent it. A supply with an open quote (enviada/cotizada) shows
  "En cotización" in alerts so it is not asked twice.

## Data model (migration 20261203100000_inventario_impresoras.sql)

All RLS select with `inventario_puede_ver()` (existing helper), no write
policies (server actions with the admin client after the permission check;
agent routes with the service role after the bearer check).

- `inv_proveedores` (id uuid, nombre, contacto, whatsapp, correo, notas, activo, created_at)
- `inv_impresoras` (activo_id uuid PK → inv_activos on delete cascade, ip text unique,
  comunidad text default 'public', ubicacion_id → inv_ubicaciones, contacto_id → contacts,
  proveedor_id → inv_proveedores, umbral integer default 15 check 1..90, activa bool default true,
  ultima_lectura_at, ultima_respuesta_at, en_linea bool, estado text, alertas text[],
  modelo_reportado text, serie_reportada text, contador_paginas bigint, error text, created_at)
- `inv_impresora_suministros` (activo_id → inv_impresoras on delete cascade, indice int,
  nombre text, tipo text check in ('toner','tinta','tambor','residuos','otro'),
  color text null check in ('negro','cian','magenta','amarillo'), porcentaje int null,
  nivel int null, capacidad int null, actualizado_at; PK (activo_id, indice))
- `inv_impresora_lecturas` (activo_id, fecha date, contador_paginas, niveles jsonb; PK (activo_id, fecha)) — one row per printer per day (latest of the day), for trends later.
- `inv_cotizaciones` (id uuid, proveedor_id, canal 'whatsapp'|'correo', estado
  'enviada'|'cotizada'|'comprada'|'cancelada', items jsonb
  [{activo_id, impresora, modelo, suministro_indice, suministro, porcentaje, cantidad}],
  mensaje text, monto numeric null, moneda 'DOP'|'USD' null, notas, creado_por → app_users,
  created_at, actualizado_at)
- The inventory bell summary function gains `toner_bajo` (count of supplies ≤ threshold on
  active printers, without an open quote) and `impresoras_sin_respuesta`.

## Agent API (same bearer as Control de acceso: `ACCESS_AGENT_SECRET`)

- `GET /api/inventario-ti/agente/impresoras` →
  `{ "intervalo_min": 30, "impresoras": [ { "id": "uuid", "ip": "192.168.30.50", "comunidad": "public", "leer_ya": true } ] }`
  (`leer_ya` = never read yet or edited since the last reading). Only active printers.
- `POST /api/inventario-ti/agente/impresoras/lecturas` →
  ```json
  { "lecturas": [ {
      "id": "uuid", "ok": true, "error": null, "leida_at": "2026-12-03T14:00:00Z",
      "modelo": "HP LaserJet Pro M402dn", "serie": "PHB...", "contador_paginas": 123456,
      "estado": "lista" | "imprimiendo" | "calentando" | "advertencia" | "error" | "desconocido",
      "alertas": ["Poco tóner"],
      "suministros": [ { "indice": 1, "nombre": "Black Cartridge HP CF226A", "tipo": "toner",
                         "color": "negro", "nivel": 1800, "capacidad": 9000, "porcentaje": 20 } ]
  } ] }
  ```
  → `{ "ok": true }`. `ok:false` updates only `ultima_lectura_at`, `en_linea=false`, `error`.
  On ok: replace the printer's supplies, update the printer fields, upsert today's
  `inv_impresora_lecturas`.

## Agent (access-agent/, C#)

- New loop: every 5 min GET the list; read printers with `leer_ya` at once and
  the rest every `intervalo_min`; POST the readings in one batch.
- SNMP v2c GET/GETNEXT (walk), READ-ONLY, community from the list, timeout 2 s,
  2 retries, UDP 161. Standard Printer-MIB (RFC 3805) + Host-Resources:
  - sysDescr 1.3.6.1.2.1.1.1.0; hrDeviceDescr 1.3.6.1.2.1.25.3.2.1.3.1 (model);
    prtGeneralSerialNumber 1.3.6.1.2.1.43.5.1.1.17.1;
  - prtMarkerLifeCount 1.3.6.1.2.1.43.10.2.1.4.1.1 (pages);
  - prtMarkerSuppliesDescription .43.11.1.1.6.1.i, Type .43.11.1.1.5.1.i,
    MaxCapacity .43.11.1.1.8.1.i, Level .43.11.1.1.9.1.i, ColorantIndex .43.11.1.1.3.1.i;
    prtMarkerColorantValue .43.12.1.1.4.1.c (color name);
  - hrPrinterStatus 1.3.6.1.2.1.25.3.5.1.1.1, hrPrinterDetectedErrorState 1.3.6.1.2.1.25.3.5.1.2.1 (bit flags → alertas: poco papel, sin papel, poco tóner, sin tóner, puerta abierta, atasco, fuera de línea, servicio requerido).
  - porcentaje = level*100/max when both > 0; level −3 ("some remaining") → null with
    nivel −3; −1/−2 unknown → null. Type: toner(3)/ink(4, inkCartridge 5? see RFC) → map
    to toner/tinta/tambor(opc 9 opc)/residuos(wasteToner 4… per RFC 3805 PrtMarkerSuppliesTypeTC); unknown → otro. Color from colorant name or description words
    (black/negro/K, cyan/C, magenta/M, yellow/amarillo/Y).
- Nothing is ever written to a printer (no SET). Hard rule, with a test.
- Independent of `ESCRITURA_HABILITADA` (reading printers is read-only).
- `--probar-impresora <ip> [comunidad]`: read-only, prints the raw values and the parsed result.
- The Control de acceso loop is untouched.
