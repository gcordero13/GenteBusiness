-- Inventario de TI — Impresoras: nivel de tóner/tinta, alertas y cotización
-- (user, 2026-12-02).
-- Spec: docs/superpowers/specs/2026-12-02-impresoras-toner-design.md
--
-- A printer IS an inventory asset (category "Impresoras") plus one
-- inv_impresoras row with its IP, zone or responsible person, supplier and
-- alert threshold. The agent on SVRVM (access-agent/, same bearer as Control
-- de acceso) reads each printer over SNMP — read-only — and posts the levels
-- here; the supplies of a printer are replaced on every successful reading
-- and one row per printer per day is kept for trends. Low supplies are sent
-- to the printer's supplier to quote, by WhatsApp or email (inv_cotizaciones).
--
-- Reading needs "Ver" on inventario_ti; every write goes through server
-- actions that check the module's flags, or through the agent API after its
-- bearer check, both with the service role (no write policies).
--
-- Do NOT run from code: the user pastes it into Supabase.

-- 1. Suppliers ---------------------------------------------------------------
create table public.inv_proveedores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  contacto text,
  -- Digits with the country code, e.g. 18095551234 (opens wa.me).
  whatsapp text check (whatsapp is null or whatsapp ~ '^[0-9]{8,15}$'),
  correo text,
  notas text,
  -- Suppliers with quotes are deactivated instead of deleted.
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Monitored printers -----------------------------------------------------
create table public.inv_impresoras (
  activo_id uuid primary key references public.inv_activos (id) on delete cascade,
  ip text not null unique check (ip ~ '^([0-9]{1,3}\.){3}[0-9]{1,3}$'),
  comunidad text not null default 'public',
  ubicacion_id uuid references public.inv_ubicaciones (id) on delete set null,
  contacto_id uuid references public.contacts (id) on delete set null,
  proveedor_id uuid references public.inv_proveedores (id) on delete set null,
  umbral integer not null default 15 check (umbral between 1 and 90),
  activa boolean not null default true,
  -- Last time the agent tried (ok or not) and last time the printer answered.
  ultima_lectura_at timestamptz,
  ultima_respuesta_at timestamptz,
  en_linea boolean,
  estado text,
  alertas text[] not null default '{}',
  modelo_reportado text,
  serie_reportada text,
  contador_paginas bigint,
  error text,
  -- Set by the portal when the IP or the community change: the agent reads
  -- the printer again at once ("leer_ya") when this is after the last reading.
  actualizado_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index inv_impresoras_activa_idx on public.inv_impresoras (activa);
create index inv_impresoras_proveedor_idx on public.inv_impresoras (proveedor_id);
create index inv_impresoras_ubicacion_idx on public.inv_impresoras (ubicacion_id);
create index inv_impresoras_contacto_idx on public.inv_impresoras (contacto_id);

-- 3. Supplies as last reported (replaced on every successful reading) --------
create table public.inv_impresora_suministros (
  activo_id uuid not null references public.inv_impresoras (activo_id) on delete cascade,
  indice integer not null,
  -- As the printer reports it, e.g. "Black Toner CF226A".
  nombre text not null,
  tipo text not null default 'otro' check (tipo in ('toner', 'tinta', 'tambor', 'residuos', 'otro')),
  color text check (color is null or color in ('negro', 'cian', 'magenta', 'amarillo')),
  -- null = the printer doesn't report a percentage ("Nivel desconocido").
  porcentaje integer check (porcentaje is null or porcentaje between 0 and 100),
  nivel integer,
  capacidad integer,
  actualizado_at timestamptz not null default now(),
  primary key (activo_id, indice)
);

-- 4. One reading per printer per day (the latest of the day), for trends ----
create table public.inv_impresora_lecturas (
  activo_id uuid not null references public.inv_impresoras (activo_id) on delete cascade,
  -- Dominican date of the reading.
  fecha date not null,
  contador_paginas bigint,
  niveles jsonb not null default '[]',
  primary key (activo_id, fecha)
);

-- 5. Quotes sent to suppliers -------------------------------------------------
create table public.inv_cotizaciones (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references public.inv_proveedores (id),
  canal text not null check (canal in ('whatsapp', 'correo')),
  estado text not null default 'enviada' check (estado in ('enviada', 'cotizada', 'comprada', 'cancelada')),
  -- [{activo_id, impresora, modelo, suministro_indice, suministro, porcentaje, cantidad}]
  items jsonb not null default '[]',
  mensaje text not null,
  monto numeric(12, 2) check (monto is null or monto >= 0),
  moneda text check (moneda is null or moneda in ('DOP', 'USD')),
  notas text,
  creado_por uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now(),
  actualizado_at timestamptz not null default now()
);
create index inv_cotizaciones_estado_idx on public.inv_cotizaciones (estado);
create index inv_cotizaciones_proveedor_idx on public.inv_cotizaciones (proveedor_id);
create index inv_cotizaciones_created_idx on public.inv_cotizaciones (created_at desc);

-- 6. RLS: read with "Ver"; writes only through the server -------------------
alter table public.inv_proveedores enable row level security;
alter table public.inv_impresoras enable row level security;
alter table public.inv_impresora_suministros enable row level security;
alter table public.inv_impresora_lecturas enable row level security;
alter table public.inv_cotizaciones enable row level security;

create policy "inv_proveedores_select" on public.inv_proveedores for select using (public.inventario_puede_ver());
create policy "inv_impresoras_select" on public.inv_impresoras for select using (public.inventario_puede_ver());
create policy "inv_impresora_suministros_select" on public.inv_impresora_suministros for select using (public.inventario_puede_ver());
create policy "inv_impresora_lecturas_select" on public.inv_impresora_lecturas for select using (public.inventario_puede_ver());
create policy "inv_cotizaciones_select" on public.inv_cotizaciones for select using (public.inventario_puede_ver());

-- 7. The bell: also low toner and printers without an answer ----------------
-- New columns change the return type, so the function is dropped and created
-- again (same as the previous inventory migrations). Callers read the new
-- columns as optional, so the bell keeps working before this runs.
drop function if exists public.inventario_resumen_campana();
create function public.inventario_resumen_campana()
returns table (
  personas_por_retirar integer,
  mis_acuses_pendientes integer,
  cobros_por_aprobar integer,
  licencias_por_liberar integer,
  renovaciones_proximas integer,
  toner_bajo integer,
  impresoras_sin_respuesta integer
)
language sql
stable
security definer
set search_path = public
as $$
  with p as (select * from public.get_my_module_permissions('inventario_ti'))
  select
    case when coalesce((select can_edit from p), false) then
      (select count(distinct a.contacto_id)::integer
       from inv_activos a join contacts c on c.id = a.contacto_id
       where c.status = 'deactivated')
    else 0 end,
    (select count(*)::integer
     from inv_actas ac join contacts c on c.id = ac.contacto_id
     where ac.estado = 'pendiente' and ac.tipo = 'entrega'
       and lower(c.email) = lower((select email from app_users where id = auth.uid()))),
    case when coalesce((select can_authorize from p), false) then
      (select count(*)::integer from inv_incidentes where estado = 'rrhh')
    else 0 end,
    case when coalesce((select can_edit from p), false) then
      (select count(*)::integer from inv_licencia_asignaciones where estado = 'por_liberar')
    else 0 end,
    case when coalesce((select can_edit from p), false) then
      (select count(*)::integer from (
        select renovacion from inv_licencias where activa and renovacion is not null
        union all
        select renovacion from inv_servicios where activo and renovacion is not null
      ) r
       where r.renovacion <= (now() at time zone 'America/Santo_Domingo')::date + 15)
    else 0 end,
    -- Supplies at or under the printer's threshold on active printers, not
    -- already in an open quote (enviada / cotizada).
    case when coalesce((select can_edit from p), false) then
      (select count(*)::integer
       from inv_impresora_suministros s
       join inv_impresoras i on i.activo_id = s.activo_id
       where i.activa
         and s.porcentaje is not null
         and s.porcentaje <= i.umbral
         and not exists (
           select 1 from inv_cotizaciones q
           where q.estado in ('enviada', 'cotizada')
             and q.items @> jsonb_build_array(jsonb_build_object('activo_id', s.activo_id::text, 'suministro_indice', s.indice))
         ))
    else 0 end,
    -- Active printers without a successful reading for more than 24 h (a new
    -- printer counts from when it was added).
    case when coalesce((select can_edit from p), false) then
      (select count(*)::integer from inv_impresoras
       where activa and coalesce(ultima_respuesta_at, created_at) < now() - interval '24 hours')
    else 0 end;
$$;
revoke execute on function public.inventario_resumen_campana() from public, anon;
grant execute on function public.inventario_resumen_campana() to authenticated;
