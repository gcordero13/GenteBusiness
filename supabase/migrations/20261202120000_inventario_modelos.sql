-- Inventario de TI: catalog of models (user, 2026-12-01).
--
-- "Quiero que los modelos se puedan crear para estandarizar y que se pueda
-- colocar una foto al modelo para que se pueda ver en el acuse."
--
-- Until now each asset carried its model as free text, so the same laptop was
-- "Latitude 5440", "Dell Latitude 5440" and "latitude 5440". A model is now a
-- catalog row (name, manufacturer, category, model number, photo) that assets
-- point to. inv_activos.modelo (text) stays: it's what lists, CSV exports and
-- older code display, and it's still the only model of assets nobody linked.

-- 1. The catalog ------------------------------------------------------------
create table public.inv_modelos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (btrim(nombre) <> ''),
  fabricante text,
  -- A category that's deleted just leaves its models uncategorised.
  categoria_id uuid references public.inv_categorias (id) on delete set null,
  numero_modelo text,
  -- Path in the private "inventario-modelos" bucket; null = no photo.
  foto_path text,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per model and manufacturer, whatever the capitalisation: "HP
-- ProBook 450" can't be created twice, but two makers may share a name.
create unique index inv_modelos_nombre_fabricante_key
  on public.inv_modelos (lower(nombre), lower(coalesce(fabricante, '')));
create index inv_modelos_categoria_idx on public.inv_modelos (categoria_id);

-- Read with "Ver" like the rest of the inventory; writes only through the
-- server (service role), which checks "Superusuario" (can_manage).
alter table public.inv_modelos enable row level security;
create policy "inv_modelos_select" on public.inv_modelos for select using (public.inventario_puede_ver());

-- 2. Assets point to their model ------------------------------------------------
-- Deleting a model is only offered while no asset uses it, but "set null"
-- keeps an asset safe if one slips through: it keeps its text model.
alter table public.inv_activos add column modelo_id uuid references public.inv_modelos (id) on delete set null;
create index inv_activos_modelo_idx on public.inv_activos (modelo_id);

-- 3. Act lines remember the photo -----------------------------------------------
-- A snapshot of the model's photo when the line was added, so a signed act
-- keeps showing the equipment the person actually signed for even if the
-- model's photo changes later (the server never deletes a photo an act uses).
alter table public.inv_acta_items add column foto_path text;

-- 4. Photos: private bucket, served through short-lived signed URLs from the
-- server, like the signatures. The client compresses photos to ~800 px JPEG,
-- so 2 MB is generous.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inventario-modelos', 'inventario-modelos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- 5. Backfill: one model per distinct text model already in use ---------------
-- Grouped by the same key as the unique index (name + manufacturer, ignoring
-- case and surrounding spaces). When the same model shows up under several
-- categories, it takes the one most of its assets use.
insert into public.inv_modelos (nombre, fabricante, categoria_id)
select
  min(btrim(a.modelo)),
  min(nullif(btrim(a.fabricante), '')),
  mode() within group (order by a.categoria_id) filter (where a.categoria_id is not null)
from public.inv_activos a
where nullif(btrim(a.modelo), '') is not null
group by lower(btrim(a.modelo)), lower(coalesce(nullif(btrim(a.fabricante), ''), ''));

update public.inv_activos a
set modelo_id = m.id
from public.inv_modelos m
where nullif(btrim(a.modelo), '') is not null
  and lower(btrim(a.modelo)) = lower(m.nombre)
  and lower(coalesce(nullif(btrim(a.fabricante), ''), '')) = lower(coalesce(m.fabricante, ''));
