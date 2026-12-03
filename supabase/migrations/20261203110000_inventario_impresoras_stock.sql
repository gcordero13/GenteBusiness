-- Inventario de TI — Impresoras: tóner en el almacén, salida automática al
-- detectar un cambio de cartucho, y zonas editables (user, 2026-12-03).
-- Builds on 20261203100000_inventario_impresoras.sql
-- (spec: docs/superpowers/specs/2026-12-02-impresoras-toner-design.md).
--
-- Toners are stock items (inv_stock_items, tipo 'consumible'). Each supply a
-- printer reports (inv_impresora_suministros: printer + indice) can be linked
-- to the stock item of its cartridge model. When a reading shows a toner /
-- ink / drum going from LOW to FULL (≤ 40 % before, ≥ 90 % now) the agent
-- route records a cartridge change (inv_impresora_cambios) and takes 1 unit
-- of the linked item out of the warehouse, all in one call to
-- inv_registrar_cambio_toner (service role only). With no units on hand the
-- exit is still recorded — the total never goes below 0 — and the change and
-- the movement are marked "sin existencia" so TI registers the missing entry.
-- Without a linked item only the change is kept, also "sin existencia".
--
-- Zones (inv_ubicaciones) gain an optional description ("Piso 2, junto a
-- RRHH"); the Impresoras tab creates and edits them with "Editar".
--
-- Reading needs "Ver" on inventario_ti; every write goes through server
-- actions that check the module's flags, or through the agent API after its
-- bearer check, both with the service role (no write policies).
--
-- Do NOT run from code: the user pastes it into Supabase.

-- 1. The stock item of each printer supply ---------------------------------
-- The agent route keeps the link when it replaces the supplies (same indice).
alter table public.inv_impresora_suministros
  add column if not exists stock_item_id uuid references public.inv_stock_items (id) on delete set null;
create index if not exists inv_impresora_suministros_stock_idx on public.inv_impresora_suministros (stock_item_id) where stock_item_id is not null;

-- 2. Exits recorded without units on hand -----------------------------------
-- The movement says −1 but the total stayed at 0: an entry was never
-- registered. Registering it later adds an 'entrada' without touching the total.
alter table public.inv_stock_movimientos
  add column if not exists sin_existencia boolean not null default false;

-- 3. Cartridge changes detected from the readings ---------------------------
create table public.inv_impresora_cambios (
  id uuid primary key default gen_random_uuid(),
  activo_id uuid not null references public.inv_impresoras (activo_id) on delete cascade,
  suministro_indice integer not null,
  -- As the printer reported it, e.g. "Black Toner CF226A".
  suministro text not null,
  stock_item_id uuid references public.inv_stock_items (id) on delete set null,
  porcentaje_antes integer check (porcentaje_antes is null or porcentaje_antes between 0 and 100),
  porcentaje_despues integer check (porcentaje_despues is null or porcentaje_despues between 0 and 100),
  -- The printer's page counter when the change was seen.
  contador_paginas bigint,
  -- Pages since the previous change of the same supply (null for the first one).
  paginas_rendidas bigint,
  detectado_at timestamptz not null default now(),
  -- The 'salida' of the linked stock item (null without a linked item).
  movimiento_id uuid references public.inv_stock_movimientos (id) on delete set null,
  sin_existencia boolean not null default false,
  -- When TI registered the missing entry, and that 'entrada' movement.
  regularizado_at timestamptz,
  entrada_movimiento_id uuid references public.inv_stock_movimientos (id) on delete set null,
  created_at timestamptz not null default now()
);
create index inv_impresora_cambios_activo_idx on public.inv_impresora_cambios (activo_id, suministro_indice, detectado_at desc);
create index inv_impresora_cambios_pendientes_idx on public.inv_impresora_cambios (detectado_at desc) where sin_existencia and regularizado_at is null;

alter table public.inv_impresora_cambios enable row level security;
create policy "inv_impresora_cambios_select" on public.inv_impresora_cambios for select using (public.inventario_puede_ver());

-- 4. Zones: optional description --------------------------------------------
alter table public.inv_ubicaciones add column if not exists descripcion text;

-- 5. One cartridge change, atomically ---------------------------------------
-- Called by the agent route (service role) for each LOW → FULL supply.
-- Ignores a repeat of the same printer + supply within 6 hours (a reading
-- posted again). Returns { duplicado } or { cambio_id, movimiento_id,
-- sin_existencia }.
create or replace function public.inv_registrar_cambio_toner(
  p_activo_id uuid,
  p_indice integer,
  p_suministro text,
  p_stock_item_id uuid,
  p_porcentaje_antes integer,
  p_porcentaje_despues integer,
  p_contador_paginas bigint,
  p_detectado_at timestamptz,
  p_detalle text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_detectado timestamptz := coalesce(p_detectado_at, now());
  v_total integer;
  v_item uuid;
  v_sin boolean;
  v_mov uuid;
  v_cambio uuid;
  v_anterior bigint;
  v_rendidas bigint;
begin
  -- Two posts of the same reading at once wait for each other here.
  perform pg_advisory_xact_lock(hashtext(p_activo_id::text || ':' || p_indice::text));

  if exists (
    select 1 from inv_impresora_cambios
    where activo_id = p_activo_id
      and suministro_indice = p_indice
      and detectado_at > v_detectado - interval '6 hours'
      and detectado_at < v_detectado + interval '6 hours'
  ) then
    return jsonb_build_object('duplicado', true);
  end if;

  -- Pages yielded: counter now minus the counter at the previous change.
  select contador_paginas into v_anterior
  from inv_impresora_cambios
  where activo_id = p_activo_id and suministro_indice = p_indice and contador_paginas is not null
  order by detectado_at desc
  limit 1;
  if p_contador_paginas is not null and v_anterior is not null and p_contador_paginas >= v_anterior then
    v_rendidas := p_contador_paginas - v_anterior;
  end if;

  -- The linked item, locked so two exits can't read the same total.
  if p_stock_item_id is not null then
    select id, total into v_item, v_total from inv_stock_items where id = p_stock_item_id for update;
  end if;

  if v_item is null then
    v_sin := true;
  else
    v_sin := v_total <= 0;
    update inv_stock_items
      set total = greatest(total - 1, 0), updated_at = now()
      where id = v_item;
    insert into inv_stock_movimientos (item_id, tipo, cantidad, detalle, sin_existencia, created_at)
      values (v_item, 'salida', -1, p_detalle, v_sin, v_detectado)
      returning id into v_mov;
  end if;

  insert into inv_impresora_cambios (
    activo_id, suministro_indice, suministro, stock_item_id, porcentaje_antes, porcentaje_despues,
    contador_paginas, paginas_rendidas, detectado_at, movimiento_id, sin_existencia
  ) values (
    p_activo_id, p_indice, p_suministro, v_item, p_porcentaje_antes, p_porcentaje_despues,
    p_contador_paginas, v_rendidas, v_detectado, v_mov, v_sin
  )
  returning id into v_cambio;

  return jsonb_build_object('cambio_id', v_cambio, 'movimiento_id', v_mov, 'sin_existencia', v_sin);
end;
$$;
revoke execute on function public.inv_registrar_cambio_toner(uuid, integer, text, uuid, integer, integer, bigint, timestamptz, text) from public, anon, authenticated;
grant execute on function public.inv_registrar_cambio_toner(uuid, integer, text, uuid, integer, integer, bigint, timestamptz, text) to service_role;
