-- Inventario de TI — Impresoras: tóner por modelo de impresora (user,
-- 2026-12-03: "los tóner se pueden vincular a un modelo de impresora y las
-- impresoras tienen modelos, es decir que el tóner de una impresora puede
-- aplicar para otra").
-- Builds on 20261203110000_inventario_impresoras_stock.sql.
--
-- A warehouse consumable (inv_stock_items, tipo 'consumible') lists the
-- printer models it fits, as normalized keys (uppercase, no accents, only
-- letters and digits, single spaces: "RICOH IM C300",
-- "HP LASERJET PRO MFP M127FN"), plus the colorant and the type of cartridge.
-- A printer's model key comes from the model it reports over SNMP
-- (inv_impresoras.modelo_reportado), else from the inventory's model text.
-- Every cartridge of a printer of one of those models then uses the
-- consumable when its color matches (or, for a supply without color, its
-- type), so the three IM C300 share one black toner without linking each one.
-- The per-printer link (inv_impresora_suministros.stock_item_id) stays as the
-- exception and wins. The agent route resolves this before calling
-- inv_registrar_cambio_toner, so the function is unchanged.
--
-- No backfill: the hand-typed compatible_con ("RICO IM 300") is left as is
-- and the Consumibles tab flags those items with a suggested model.
--
-- Reading needs "Ver" on inventario_ti (the existing policies cover the new
-- columns); writes go through server actions that check "Editar".
--
-- Do NOT run from code: the user pastes it into Supabase.

alter table public.inv_stock_items
  add column if not exists modelos_impresora text[] not null default '{}',
  add column if not exists color_toner text null,
  add column if not exists tipo_suministro text null;

alter table public.inv_stock_items
  drop constraint if exists inv_stock_items_color_toner_check;
alter table public.inv_stock_items
  add constraint inv_stock_items_color_toner_check
  check (color_toner is null or color_toner in ('negro', 'cian', 'magenta', 'amarillo'));

alter table public.inv_stock_items
  drop constraint if exists inv_stock_items_tipo_suministro_check;
alter table public.inv_stock_items
  add constraint inv_stock_items_tipo_suministro_check
  check (tipo_suministro is null or tipo_suministro in ('toner', 'tinta', 'tambor'));

-- "Which consumables fit this model": the agent route and the tabs filter by it.
create index if not exists inv_stock_items_modelos_impresora_idx
  on public.inv_stock_items using gin (modelos_impresora)
  where tipo = 'consumible';
