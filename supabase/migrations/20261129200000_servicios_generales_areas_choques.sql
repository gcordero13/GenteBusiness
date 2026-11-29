-- Servicios Generales (asked by the user 2026-11-29):
--  * Áreas: places the team defines itself (Piso 2, Almacén, Recepción...)
--    to split maintenance by; assets, plans and maintenance get an área.
--  * Deleting an asset hides it everywhere but keeps its history
--    (deleted_at), so past maintenance still says what it was done on.
--  * Choques: crash/incident reports of a vehicle, with photos on SharePoint.
-- Safe to run more than once.

-- 1. Áreas -------------------------------------------------------------------
create table if not exists public.general_maintenance_areas (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'activo' check (status in ('activo', 'inactivo')),
  created_by uuid not null references public.app_users(id),
  created_at timestamptz not null default now()
);
create unique index if not exists general_maintenance_areas_name_key
  on public.general_maintenance_areas (lower(name));

alter table public.general_maintenance_areas enable row level security;

drop policy if exists "general_maintenance_areas_select" on public.general_maintenance_areas;
create policy "general_maintenance_areas_select" on public.general_maintenance_areas
  for select
  using (
    coalesce((select can_view from public.get_my_module_permissions('servicios_generales')), false)
    or coalesce((select can_manage from public.get_my_module_permissions('servicios_generales')), false)
  );

drop policy if exists "general_maintenance_areas_write_managers" on public.general_maintenance_areas;
create policy "general_maintenance_areas_write_managers" on public.general_maintenance_areas
  for all
  using (coalesce((select can_manage from public.get_my_module_permissions('servicios_generales')), false))
  with check (coalesce((select can_manage from public.get_my_module_permissions('servicios_generales')), false));

alter table public.general_maintenance_assets
  add column if not exists area_id uuid references public.general_maintenance_areas(id) on delete set null;
alter table public.general_maintenance_series
  add column if not exists area_id uuid references public.general_maintenance_areas(id) on delete set null;
alter table public.general_maintenance_records
  add column if not exists area_id uuid references public.general_maintenance_areas(id) on delete set null;

create index if not exists general_maintenance_records_area_idx on public.general_maintenance_records(area_id);

-- 2. Deleting an asset keeps its history --------------------------------------
alter table public.general_maintenance_assets
  add column if not exists deleted_at timestamptz;

-- 3. Choques / incidentes de vehículos -----------------------------------------
create table if not exists public.general_maintenance_incidents (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.general_maintenance_assets(id),
  incident_date date not null,
  location text,
  driver_name text,
  description text not null,
  repair_cost numeric(12, 2) check (repair_cost is null or repair_cost >= 0),
  status text not null default 'reportado' check (status in ('reportado', 'en_reparacion', 'reparado')),
  reported_by uuid not null references public.app_users(id),
  created_at timestamptz not null default now()
);
create index if not exists general_maintenance_incidents_asset_idx on public.general_maintenance_incidents(asset_id);

create table if not exists public.general_maintenance_incident_photos (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.general_maintenance_incidents(id) on delete cascade,
  drive_id text not null,
  item_id text not null,
  file_name text,
  created_at timestamptz not null default now()
);
create index if not exists general_maintenance_incident_photos_incident_idx
  on public.general_maintenance_incident_photos(incident_id);

alter table public.general_maintenance_incidents enable row level security;
alter table public.general_maintenance_incident_photos enable row level security;

drop policy if exists "general_maintenance_incidents_select" on public.general_maintenance_incidents;
create policy "general_maintenance_incidents_select" on public.general_maintenance_incidents
  for select
  using (
    coalesce((select can_view from public.get_my_module_permissions('servicios_generales')), false)
    or coalesce((select can_manage from public.get_my_module_permissions('servicios_generales')), false)
  );

drop policy if exists "general_maintenance_incidents_write_managers" on public.general_maintenance_incidents;
create policy "general_maintenance_incidents_write_managers" on public.general_maintenance_incidents
  for all
  using (coalesce((select can_manage from public.get_my_module_permissions('servicios_generales')), false))
  with check (coalesce((select can_manage from public.get_my_module_permissions('servicios_generales')), false));

drop policy if exists "general_maintenance_incident_photos_select" on public.general_maintenance_incident_photos;
create policy "general_maintenance_incident_photos_select" on public.general_maintenance_incident_photos
  for select
  using (
    coalesce((select can_view from public.get_my_module_permissions('servicios_generales')), false)
    or coalesce((select can_manage from public.get_my_module_permissions('servicios_generales')), false)
  );

drop policy if exists "general_maintenance_incident_photos_write_managers" on public.general_maintenance_incident_photos;
create policy "general_maintenance_incident_photos_write_managers" on public.general_maintenance_incident_photos
  for all
  using (coalesce((select can_manage from public.get_my_module_permissions('servicios_generales')), false))
  with check (coalesce((select can_manage from public.get_my_module_permissions('servicios_generales')), false));
