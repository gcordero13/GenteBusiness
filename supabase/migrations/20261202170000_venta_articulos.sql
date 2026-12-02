-- Venta de activos — Fase C: artículos libres y publicadores (user, 2026-12-01).
-- Requirements: docs/superpowers/specs/2026-12-01-venta-activos-requisitos.md
--
-- Until now only IT inventory equipment could be published. The user decided
-- that ANY company article can be sold to employees (furniture, vehicles,
-- anything else), and that people with "Agregar" (can_add) on venta_activos
-- may upload and publish those articles themselves. The superuser still
-- approves every sale and TI (can_edit) keeps managing everything; a
-- publisher manages only what they published (enforced by the server
-- actions, which write with the service role).

-- 1. Publications of an article have no inventory asset behind them: the
-- seller types its title, category, year, company and where to pick it up.
alter table public.venta_publicaciones alter column activo_id drop not null;

alter table public.venta_publicaciones
  add column origen text not null default 'inventario' check (origen in ('inventario', 'articulo')),
  add column titulo text,
  -- Free text on purpose: articles aren't tied to the inventory categories
  -- (the form suggests the ones already used so they stay consistent).
  add column categoria text,
  add column anio integer check (anio between 1900 and 2100),
  -- The seller company on the acuse (for inventory items it comes from the asset).
  add column company_id uuid references public.companies (id),
  -- Where the article is / where the buyer picks it up.
  add column ubicacion text;

-- An inventory publication always points at its asset; an article never does
-- and always has a title, so a half-filled row can't reach the catalog.
alter table public.venta_publicaciones add constraint venta_publicaciones_origen_coherente check (
  (origen = 'inventario' and activo_id is not null)
  or (origen = 'articulo' and activo_id is null and btrim(coalesce(titulo, '')) <> '')
);

-- A sale of an article has no asset either (delivering it changes no inventory).
alter table public.venta_ventas alter column activo_id drop not null;

-- 2. Real photos of what is being sold (articles, and optionally inventory
-- items, whose catalog otherwise shows the model's photo). Ordered: the
-- first one is the catalog card's cover.
create table public.venta_fotos (
  id uuid primary key default gen_random_uuid(),
  publicacion_id uuid not null references public.venta_publicaciones (id) on delete cascade,
  path text not null,
  orden integer not null default 0,
  created_at timestamptz not null default now()
);
create index venta_fotos_publicacion_idx on public.venta_fotos (publicacion_id, orden);

alter table public.venta_fotos enable row level security;
-- Same rule as the other venta_* tables: only managers read directly; the
-- catalog gets signed URLs from the server.
create policy "venta_fotos_select" on public.venta_fotos for select using (public.venta_es_gestor());

-- Private bucket served through short-lived signed URLs. The browser
-- compresses photos to 1600 px JPEG before uploading, so 2 MB is generous.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('venta-fotos', 'venta-fotos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- 3. "Agregar" on venta_activos = may publish articles. Super Admin gets it so
-- the feature can be tried right away; other profiles are granted from the
-- permissions screen.
update public.role_profile_permissions rpp
set can_add = true
from public.role_profiles rp, public.modules m
where rpp.role_profile_id = rp.id
  and rpp.module_id = m.id
  and m.key = 'venta_activos'
  and rp.name = 'Super Admin';

-- 4. Publishers read their own publications and photos too (the server still
-- filters what each one sees; this only keeps direct reads consistent).
create or replace function public.venta_es_gestor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select can_edit or can_authorize or can_add from public.get_my_module_permissions('venta_activos')), false);
$$;
