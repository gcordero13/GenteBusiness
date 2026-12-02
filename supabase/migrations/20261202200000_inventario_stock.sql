-- Inventario de TI — Accesorios y Consumibles (user, 2026-12-01).
--
-- Small items kept by QUANTITY instead of one record per unit:
-- * Accesorios (mouse, teclados, headsets, docks…): TI owns `total` units and
--   hands some to people (inv_stock_asignaciones) who give them back later.
--   Available = total − units still held.
-- * Consumibles (tóner, tinta, papel térmico, etiquetas…): `total` is what's on
--   hand; using one is a "salida" that lowers it.
-- Each item has a minimum so TI knows what to buy before running out. Every
-- change is written to inv_stock_movimientos so the stock can be audited.
-- Reading needs "Ver" on inventario_ti; writes go through server actions
-- (service role) after checking the module's flags.

create table public.inv_stock_items (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('accesorio', 'consumible')),
  nombre text not null,
  categoria text,
  modelo text,
  -- What a consumable fits, e.g. "HP LaserJet M404".
  compatible_con text,
  unidad text not null default 'unidad',
  -- Accessories: units owned (assigned ones included). Consumables: on hand.
  total integer not null default 0 check (total >= 0),
  minimo integer not null default 0 check (minimo >= 0),
  costo_unitario numeric(12, 2) check (costo_unitario is null or costo_unitario >= 0),
  moneda text not null default 'DOP' check (moneda in ('DOP', 'USD')),
  ubicacion_id uuid references public.inv_ubicaciones (id) on delete set null,
  proveedor text,
  notas text,
  -- Items with history are deactivated instead of deleted.
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index inv_stock_items_tipo_idx on public.inv_stock_items (tipo);

-- Accessories handed to people; returned ones keep devuelto_at.
create table public.inv_stock_asignaciones (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inv_stock_items (id) on delete cascade,
  contacto_id uuid not null references public.contacts (id),
  cantidad integer not null check (cantidad > 0),
  entregado_at timestamptz not null default now(),
  devuelto_at timestamptz,
  notas text,
  registrado_por uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index inv_stock_asignaciones_item_idx on public.inv_stock_asignaciones (item_id) where devuelto_at is null;
create index inv_stock_asignaciones_contacto_idx on public.inv_stock_asignaciones (contacto_id);

-- Audit trail. `cantidad` is signed by its effect on what's available:
-- + entrada / devolucion, − salida / asignacion, ajuste = new total − old.
create table public.inv_stock_movimientos (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inv_stock_items (id) on delete cascade,
  tipo text not null check (tipo in ('entrada', 'salida', 'ajuste', 'asignacion', 'devolucion')),
  cantidad integer not null,
  detalle text,
  contacto_id uuid references public.contacts (id),
  app_user_id uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index inv_stock_movimientos_item_idx on public.inv_stock_movimientos (item_id, created_at desc);

-- RLS: read with "Ver"; writes only through the server.
alter table public.inv_stock_items enable row level security;
alter table public.inv_stock_asignaciones enable row level security;
alter table public.inv_stock_movimientos enable row level security;

create policy "inv_stock_items_select" on public.inv_stock_items for select using (public.inventario_puede_ver());
create policy "inv_stock_asignaciones_select" on public.inv_stock_asignaciones for select using (public.inventario_puede_ver());
create policy "inv_stock_movimientos_select" on public.inv_stock_movimientos for select using (public.inventario_puede_ver());
