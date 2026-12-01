-- Inventario de TI — Líneas, Licencias, Servicios y costos fijos (user, 2026-12-01).
--
-- * Líneas (SIM) are their own record, not GSB assets: number, ICCID,
--   operator and plan; held by a person or a seat and INSTALLED in a phone
--   from the inventory. Plan changes and moves are kept in a history.
-- * Licencias: Office 365 and any other product (Typeform, Claude, Adobe…),
--   with seats assigned to people or devices. When a person is deactivated
--   in the Agenda their seats become "por liberar".
-- * Servicios: domains, hosting, internet, cloud, support…
-- Each has its FIXED cost (amount, currency, monthly / annual / one-time) so
-- the spending is contemplated; the budget is computed from them. No payment
-- transactions are recorded (user's choice).
-- Reading needs "Ver" on inventario_ti; writes go through server actions.

-- Settings for costs: USD → RD$ rate and next year's adjustment.
create table public.inv_costos_ajustes (
  id boolean primary key default true check (id),
  tasa_usd numeric(10, 4) not null default 63.5 check (tasa_usd > 0),
  ajuste_pct numeric(5, 2) not null default 5,
  updated_at timestamptz not null default now()
);
insert into public.inv_costos_ajustes (id) values (true);

-- 1. Lines ------------------------------------------------------------------
create table public.inv_planes_linea (
  id uuid primary key default gen_random_uuid(),
  operador text not null,
  nombre text not null,
  datos_gb numeric(8, 2),
  -- null = unknown, -1 = unlimited, 0 = data only
  minutos integer,
  precio numeric(12, 2) not null check (precio >= 0),
  moneda text not null default 'DOP' check (moneda in ('DOP', 'USD')),
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (operador, nombre)
);

create table public.inv_lineas (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  iccid text unique,
  operador text not null,
  plan_id uuid references public.inv_planes_linea (id) on delete set null,
  estado text not null default 'disponible' check (estado in ('activa', 'disponible', 'suspendida', 'cancelada')),
  contacto_id uuid references public.contacts (id),
  puesto text,
  company_id uuid references public.companies (id),
  -- The phone / tablet / GPS from the inventory the SIM is in.
  instalada_en_activo_id uuid references public.inv_activos (id) on delete set null,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (contacto_id is null or puesto is null)
);
create index inv_lineas_contacto_idx on public.inv_lineas (contacto_id);
create index inv_lineas_activo_idx on public.inv_lineas (instalada_en_activo_id);

create table public.inv_lineas_historial (
  id uuid primary key default gen_random_uuid(),
  linea_id uuid not null references public.inv_lineas (id) on delete cascade,
  tipo text not null,
  detalle text,
  app_user_id uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index inv_lineas_historial_linea_idx on public.inv_lineas_historial (linea_id);

-- 2. Licenses ---------------------------------------------------------------
create table public.inv_licencias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  fabricante text,
  -- office365 shows the account and the "liberar" flow; otra = any other product
  familia text not null default 'otra' check (familia in ('office365', 'otra')),
  tipo text not null default 'por_usuario' check (tipo in ('por_usuario', 'por_equipo', 'global')),
  -- Seats bought (null = unlimited / not counted).
  puestos integer check (puestos is null or puestos >= 0),
  costo numeric(12, 2) not null default 0 check (costo >= 0),
  -- por_puesto: cost × seats bought; total: one amount for the whole license
  costo_base text not null default 'por_puesto' check (costo_base in ('por_puesto', 'total')),
  moneda text not null default 'USD' check (moneda in ('DOP', 'USD')),
  frecuencia text not null default 'mensual' check (frecuencia in ('mensual', 'anual', 'unico')),
  renovacion date,
  proveedor text,
  company_id uuid references public.companies (id),
  notas text,
  activa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.inv_licencia_asignaciones (
  id uuid primary key default gen_random_uuid(),
  licencia_id uuid not null references public.inv_licencias (id) on delete cascade,
  contacto_id uuid references public.contacts (id),
  activo_id uuid references public.inv_activos (id) on delete set null,
  -- e.g. the Microsoft 365 account
  cuenta text,
  estado text not null default 'activa' check (estado in ('activa', 'por_liberar', 'liberada')),
  asignada_at timestamptz not null default now(),
  liberada_at timestamptz,
  notas text,
  created_at timestamptz not null default now()
);
create index inv_licencia_asignaciones_licencia_idx on public.inv_licencia_asignaciones (licencia_id);
create index inv_licencia_asignaciones_contacto_idx on public.inv_licencia_asignaciones (contacto_id);

-- 3. Services ---------------------------------------------------------------
create table public.inv_servicios (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo text not null default 'otro'
    check (tipo in ('dominio', 'hosting', 'correo', 'internet', 'nube', 'soporte', 'telefonia', 'seguridad', 'otro')),
  proveedor text,
  company_id uuid references public.companies (id),
  department_id uuid references public.departments (id),
  responsable_contacto_id uuid references public.contacts (id),
  costo numeric(12, 2) not null default 0 check (costo >= 0),
  moneda text not null default 'DOP' check (moneda in ('DOP', 'USD')),
  frecuencia text not null default 'mensual' check (frecuencia in ('mensual', 'anual', 'unico')),
  renovacion date,
  renovacion_automatica boolean not null default true,
  referencia text,
  notas text,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. RLS: read with "Ver"; writes only through the server --------------------
alter table public.inv_costos_ajustes enable row level security;
alter table public.inv_planes_linea enable row level security;
alter table public.inv_lineas enable row level security;
alter table public.inv_lineas_historial enable row level security;
alter table public.inv_licencias enable row level security;
alter table public.inv_licencia_asignaciones enable row level security;
alter table public.inv_servicios enable row level security;

create policy "inv_costos_ajustes_select" on public.inv_costos_ajustes for select using (public.inventario_puede_ver());
create policy "inv_planes_linea_select" on public.inv_planes_linea for select using (public.inventario_puede_ver());
create policy "inv_lineas_select" on public.inv_lineas for select using (public.inventario_puede_ver());
create policy "inv_lineas_historial_select" on public.inv_lineas_historial for select using (public.inventario_puede_ver());
create policy "inv_licencias_select" on public.inv_licencias for select using (public.inventario_puede_ver());
create policy "inv_licencia_asignaciones_select" on public.inv_licencia_asignaciones for select using (public.inventario_puede_ver());
create policy "inv_servicios_select" on public.inv_servicios for select using (public.inventario_puede_ver());

-- 5. Deactivating someone in the Agenda marks their seats "por liberar" ------
create or replace function public.inv_licencias_por_liberar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'deactivated' and old.status is distinct from 'deactivated' then
    update inv_licencia_asignaciones set estado = 'por_liberar'
    where contacto_id = new.id and estado = 'activa';
  end if;
  return new;
end;
$$;

create trigger contacts_licencias_por_liberar
  after update of status on public.contacts
  for each row execute function public.inv_licencias_por_liberar();

-- 6. The bell: also seats to release and renewals within 15 days -------------
drop function if exists public.inventario_resumen_campana();
create function public.inventario_resumen_campana()
returns table (
  personas_por_retirar integer,
  mis_acuses_pendientes integer,
  cobros_por_aprobar integer,
  licencias_por_liberar integer,
  renovaciones_proximas integer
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
       -- Within 15 days, or already past and not renewed (same rule as the
       -- Servicios KPI and the daily email).
       where r.renovacion <= (now() at time zone 'America/Santo_Domingo')::date + 15)
    else 0 end;
$$;
revoke execute on function public.inventario_resumen_campana() from public, anon;
grant execute on function public.inventario_resumen_campana() to authenticated;
