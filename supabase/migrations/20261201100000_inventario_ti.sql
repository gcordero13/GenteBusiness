-- Inventario de TI — Fase 1 (user, 2026-12-01).
-- Spec: docs/superpowers/specs/2026-12-01-inventario-ti-design.md
--
-- Activos with a GSB-##### tag, their assignment history, delivery/return
-- acts signed by the person, and an audit log. People are Agenda contacts.
-- Reading needs "Ver" on the module; every write goes through server actions
-- that check the module's flags and use the service role (no write policies).

-- 1. Module and permissions ---------------------------------------------------
-- can_view   = see the inventory and acts
-- can_add    = create assets
-- can_edit   = edit, entregar / retirar ("Técnico")
-- can_delete = delete never-assigned assets
-- can_manage = categories, locations, Snipe-IT import ("Superusuario")
insert into public.modules (key, label) values ('inventario_ti', 'Inventario de TI');

insert into public.role_profile_permissions
  (role_profile_id, module_id, can_view, can_add, can_edit, can_delete, can_deactivate, can_manage, can_authorize)
select rp.id, m.id,
  rp.name = 'Super Admin', rp.name = 'Super Admin', rp.name = 'Super Admin', rp.name = 'Super Admin',
  false, rp.name = 'Super Admin', false
from public.role_profiles rp
cross join public.modules m
where m.key = 'inventario_ti';

create or replace function public.inventario_puede_ver()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select can_view from public.get_my_module_permissions('inventario_ti')), false);
$$;

-- 2. When a contact was deactivated ("inactivo hace N días") -------------------
alter table public.contacts add column deactivated_at timestamptz;

-- Best guess for people deactivated before this column existed. The
-- permission trigger on contacts rejects updates without a logged-in app
-- user (as in the SQL editor), so it's paused just for this backfill.
alter table public.contacts disable trigger contacts_update_permission_check;
update public.contacts set deactivated_at = updated_at where status = 'deactivated';
alter table public.contacts enable trigger contacts_update_permission_check;

create or replace function public.contacts_set_deactivated_at()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'deactivated' and (old.status is distinct from 'deactivated') then
    new.deactivated_at := now();
  elsif new.status = 'active' then
    new.deactivated_at := null;
  end if;
  return new;
end;
$$;

create trigger contacts_set_deactivated_at
  before update of status on public.contacts
  for each row execute function public.contacts_set_deactivated_at();

-- 3. Catalogs ---------------------------------------------------------------
create table public.inv_categorias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  vida_util_meses integer not null default 36 check (vida_util_meses >= 0),
  icono text not null default 'otro',
  orden integer not null default 100,
  created_at timestamptz not null default now()
);

insert into public.inv_categorias (nombre, vida_util_meses, icono, orden) values
  ('Laptops', 36, 'laptop', 1),
  ('Desktops', 48, 'desktop', 2),
  ('Monitores', 48, 'monitor', 3),
  ('Teléfonos IP', 60, 'telefono', 4),
  ('Celulares', 24, 'celular', 5),
  ('Tablets', 36, 'tablet', 6),
  ('Impresoras', 36, 'impresora', 7),
  ('Redes', 48, 'red', 8),
  ('Energía', 60, 'energia', 9),
  ('GPS / Rastreo', 36, 'gps', 10),
  ('Otros', 36, 'otro', 99);

create table public.inv_ubicaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  es_almacen boolean not null default false,
  created_at timestamptz not null default now()
);

insert into public.inv_ubicaciones (nombre, es_almacen) values
  ('Oficina principal', false),
  ('Ferretería', false),
  ('Kexford', false),
  ('Ruta comercial', false),
  ('Cuarto de servidores', false),
  ('Almacén TI', true),
  ('Flota vehicular', false);

-- 4. Acts (acuses de entrega / devolución) ----------------------------------
create table public.inv_actas (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  tipo text not null check (tipo in ('entrega', 'devolucion')),
  contacto_id uuid not null references public.contacts (id),
  company_id uuid references public.companies (id),
  fecha timestamptz not null default now(),
  tecnico_app_user_id uuid references public.app_users (id) on delete set null,
  tecnico_nombre text not null,
  firma_tecnico_path text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'firmado')),
  firmado_at timestamptz,
  firma_path text,
  notas text,
  enviado_por_correo_at timestamptz,
  created_at timestamptz not null default now()
);

create index inv_actas_contacto_idx on public.inv_actas (contacto_id);

-- ACT-E-2026-0001 / ACT-D-2026-0001: one counter per type and year.
create table public.inv_actas_contador (
  tipo text not null,
  anio integer not null,
  ultimo integer not null,
  primary key (tipo, anio)
);

create or replace function public.inv_numero_acta(p_tipo text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_anio integer := extract(year from (now() at time zone 'America/Santo_Domingo'))::integer;
  v_n integer;
begin
  insert into inv_actas_contador (tipo, anio, ultimo) values (p_tipo, v_anio, 1)
  on conflict (tipo, anio) do update set ultimo = inv_actas_contador.ultimo + 1
  returning ultimo into v_n;
  return 'ACT-' || case when p_tipo = 'entrega' then 'E' else 'D' end || '-' || v_anio || '-' || lpad(v_n::text, 4, '0');
end;
$$;

revoke execute on function public.inv_numero_acta(text) from public, anon, authenticated;

-- 5. Assets ------------------------------------------------------------------
create sequence public.inv_etiqueta_seq start 1001;

create table public.inv_activos (
  id uuid primary key default gen_random_uuid(),
  etiqueta text not null unique default ('GSB-' || lpad(nextval('public.inv_etiqueta_seq')::text, 5, '0')),
  nombre text not null,
  modelo text,
  fabricante text,
  categoria_id uuid references public.inv_categorias (id),
  serie text,
  mac text,
  imei text,
  imei2 text,
  company_id uuid references public.companies (id),
  ubicacion_id uuid references public.inv_ubicaciones (id),
  estado text not null default 'disponible'
    check (estado in ('disponible', 'asignado', 'pendiente', 'en_reparacion', 'danado', 'robado', 'archivado')),
  contacto_id uuid references public.contacts (id),
  puesto text,
  asignado_at timestamptz,
  prestamo_hasta date,
  acta_entrega_id uuid references public.inv_actas (id) on delete set null,
  fecha_compra date,
  costo numeric(12, 2) check (costo is null or costo >= 0),
  garantia_meses integer check (garantia_meses is null or garantia_meses >= 0),
  orden_compra text,
  proveedor text,
  notas text,
  created_by uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (contacto_id is null or puesto is null)
);

create index inv_activos_contacto_idx on public.inv_activos (contacto_id);
create index inv_activos_categoria_idx on public.inv_activos (categoria_id);
create index inv_activos_serie_idx on public.inv_activos (serie);

create table public.inv_acta_items (
  id uuid primary key default gen_random_uuid(),
  acta_id uuid not null references public.inv_actas (id) on delete cascade,
  activo_id uuid references public.inv_activos (id) on delete set null,
  etiqueta text not null,
  nombre text not null,
  modelo text,
  categoria text,
  identificacion text,
  asignado_at timestamptz,
  orden integer not null default 0
);

create index inv_acta_items_acta_idx on public.inv_acta_items (acta_id);
create index inv_acta_items_activo_idx on public.inv_acta_items (activo_id);

-- Assignment history: who (or which seat) had each asset and until when.
create table public.inv_asignaciones (
  id uuid primary key default gen_random_uuid(),
  activo_id uuid not null references public.inv_activos (id) on delete cascade,
  contacto_id uuid references public.contacts (id),
  puesto text,
  desde timestamptz not null default now(),
  hasta timestamptz,
  motivo_salida text,
  acta_entrega_id uuid references public.inv_actas (id) on delete set null,
  acta_devolucion_id uuid references public.inv_actas (id) on delete set null,
  registrado_por uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index inv_asignaciones_activo_idx on public.inv_asignaciones (activo_id);

-- Audit log per asset.
create table public.inv_eventos (
  id uuid primary key default gen_random_uuid(),
  activo_id uuid not null references public.inv_activos (id) on delete cascade,
  tipo text not null,
  detalle text,
  app_user_id uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index inv_eventos_activo_idx on public.inv_eventos (activo_id);

-- 6. RLS: read with "Ver"; writes only through the server -----------------------
alter table public.inv_categorias enable row level security;
alter table public.inv_ubicaciones enable row level security;
alter table public.inv_actas enable row level security;
alter table public.inv_actas_contador enable row level security;
alter table public.inv_activos enable row level security;
alter table public.inv_acta_items enable row level security;
alter table public.inv_asignaciones enable row level security;
alter table public.inv_eventos enable row level security;

create policy "inv_categorias_select" on public.inv_categorias for select using (public.inventario_puede_ver());
create policy "inv_ubicaciones_select" on public.inv_ubicaciones for select using (public.inventario_puede_ver());
create policy "inv_actas_select" on public.inv_actas for select using (public.inventario_puede_ver());
create policy "inv_activos_select" on public.inv_activos for select using (public.inventario_puede_ver());
create policy "inv_acta_items_select" on public.inv_acta_items for select using (public.inventario_puede_ver());
create policy "inv_asignaciones_select" on public.inv_asignaciones for select using (public.inventario_puede_ver());
create policy "inv_eventos_select" on public.inv_eventos for select using (public.inventario_puede_ver());

-- 7. Signatures: private bucket, read through signed URLs from the server.
insert into storage.buckets (id, name, public)
values ('inventario-firmas', 'inventario-firmas', false)
on conflict (id) do nothing;

-- 8. The bell on the home page: inactive people still holding equipment
-- (for whoever can retire it) and my own acts waiting for my signature.
create or replace function public.inventario_resumen_campana()
returns table (personas_por_retirar integer, mis_acuses_pendientes integer)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when coalesce((select can_edit from public.get_my_module_permissions('inventario_ti')), false) then
      (select count(distinct a.contacto_id)::integer
       from inv_activos a join contacts c on c.id = a.contacto_id
       where c.status = 'deactivated')
    else 0 end,
    (select count(*)::integer
     from inv_actas ac join contacts c on c.id = ac.contacto_id
     where ac.estado = 'pendiente' and ac.tipo = 'entrega'
       and lower(c.email) = lower((select email from app_users where id = auth.uid())));
$$;

revoke execute on function public.inventario_resumen_campana() from public, anon;
grant execute on function public.inventario_resumen_campana() to authenticated;
