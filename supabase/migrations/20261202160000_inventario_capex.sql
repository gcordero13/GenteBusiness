-- Inventario de TI — CAPEX of the IT budget (user, 2026-12-01).
--
-- "El presupuesto se separa por el opex y el capex … el capex se manejará en
-- base a los equipos que se tienen que comprar en el próximo año."
--
-- OPEX (lines, licenses, services) is computed from what's already recorded.
-- CAPEX for a year is (a) replacing the equipment that reaches its useful life
-- by Dec 31 of that year — computed from inv_activos, so it only needs a row
-- here when TI adjusts it (another estimated cost, or leaves it out) — and
-- (b) purchases TI plans on top of that (new hires, new projects…).
-- Reading needs "Ver" on inventario_ti; writes go through server actions.

create table public.inv_capex_items (
  id uuid primary key default gen_random_uuid(),
  -- The budget year the item belongs to (a replacement may be adjusted
  -- differently in each year's budget).
  anio integer not null check (anio between 2000 and 2100),
  origen text not null check (origen in ('reposicion', 'planificada')),
  -- reposicion: the asset whose replacement is being adjusted. Deleting the
  -- asset drops its adjustment too.
  activo_id uuid references public.inv_activos (id) on delete cascade,
  descripcion text,
  categoria_id uuid references public.inv_categorias (id) on delete set null,
  modelo_id uuid references public.inv_modelos (id) on delete set null,
  cantidad integer not null default 1 check (cantidad > 0),
  -- null on a replacement = use the computed cost (the asset's purchase cost).
  costo_unitario numeric(12, 2) check (costo_unitario is null or costo_unitario >= 0),
  moneda text not null default 'DOP' check (moneda in ('DOP', 'USD')),
  company_id uuid references public.companies (id),
  department_id uuid references public.departments (id),
  -- Month the purchase is expected (1-12); null = not decided (counted in January).
  mes integer check (mes is null or mes between 1 and 12),
  -- false = listed but not counted (e.g. a replacement TI decided to postpone).
  incluir boolean not null default true,
  notas text,
  created_by uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A replacement points to its asset; a planned purchase describes itself.
  check (origen <> 'reposicion' or activo_id is not null),
  check (origen <> 'planificada' or (activo_id is null and btrim(coalesce(descripcion, '')) <> '')),
  -- One adjustment per asset and year. A plain unique constraint (not a
  -- partial index) so the server can upsert on it; planned purchases have a
  -- null activo_id and nulls never collide, so they're unaffected.
  constraint inv_capex_items_anio_activo_key unique (anio, activo_id)
);
create index inv_capex_items_anio_idx on public.inv_capex_items (anio);

alter table public.inv_capex_items enable row level security;
create policy "inv_capex_items_select" on public.inv_capex_items for select using (public.inventario_puede_ver());
