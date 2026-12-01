-- Venta de activos (user, 2026-12-01).
-- Requirements: docs/superpowers/specs/2026-12-01-venta-activos-requisitos.md
--
-- IT equipment from the inventory is published for sale to active employees,
-- who ask for it ("Me interesa", choosing how many payroll installments);
-- TI awards it by hand or by an auditable raffle; a superuser approves; TI
-- prepares the unit (checklist) and delivers it with a signed sale act; RRHH
-- registers the payroll deduction. The portal is the source of truth.
--
-- Permissions (module "venta_activos"):
--   can_view      = see the catalog and ask to buy (every profile)
--   can_edit      = publish, award, raffle, withdraw, prepare and deliver (TI)
--   can_authorize = approve or reject sales ("superusuario")
-- RRHH registers the deduction with "Autorizar" on Inventario de TI (same
-- people who approve incident charges).
-- Reads and writes go through server actions (service role); RLS only lets
-- TI and approvers read the tables directly.

insert into public.modules (key, label) values ('venta_activos', 'Venta de activos');

insert into public.role_profile_permissions
  (role_profile_id, module_id, can_view, can_add, can_edit, can_delete, can_deactivate, can_manage, can_authorize)
select rp.id, m.id, true, false, rp.name = 'Super Admin', false, false, rp.name = 'Super Admin', rp.name = 'Super Admin'
from public.role_profiles rp
cross join public.modules m
where m.key = 'venta_activos';

-- Two new asset states: on sale (can't be delivered) and sold.
alter table public.inv_activos drop constraint inv_activos_estado_check;
alter table public.inv_activos add constraint inv_activos_estado_check
  check (estado in ('disponible', 'asignado', 'pendiente', 'en_reparacion', 'danado', 'robado', 'archivado', 'publicado', 'vendido'));

-- Settings: the price floor as % of cost and the default closing window.
create table public.venta_ajustes (
  id boolean primary key default true check (id),
  porcentaje_minimo integer not null default 10 check (porcentaje_minimo between 0 and 100),
  dias_cierre integer not null default 10 check (dias_cierre between 1 and 90),
  updated_at timestamptz not null default now()
);
insert into public.venta_ajustes (id) values (true);

create table public.venta_publicaciones (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  activo_id uuid not null references public.inv_activos (id),
  precio numeric(12, 2) not null check (precio > 0),
  cuotas_max integer not null check (cuotas_max between 1 and 12),
  condicion text not null check (condicion in ('muy_bueno', 'bueno', 'con_detalles')),
  nota text,
  cierra_el date not null,
  estado text not null default 'abierta' check (estado in ('abierta', 'adjudicada', 'retirada')),
  -- The asset's state before publishing (informative; withdrawing archives it).
  estado_previo text,
  publicado_por uuid references public.app_users (id) on delete set null,
  adjudicada_at timestamptz,
  cierre_avisado_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index venta_publicaciones_una_abierta_por_activo on public.venta_publicaciones (activo_id) where estado = 'abierta';
create index venta_publicaciones_estado_idx on public.venta_publicaciones (estado);

create table public.venta_solicitudes (
  id uuid primary key default gen_random_uuid(),
  publicacion_id uuid not null references public.venta_publicaciones (id) on delete cascade,
  contacto_id uuid not null references public.contacts (id),
  app_user_id uuid not null references public.app_users (id),
  cuotas integer not null check (cuotas between 1 and 12),
  acepto_condiciones_at timestamptz not null,
  estado text not null default 'activa' check (estado in ('activa', 'retirada', 'ganadora', 'no_adjudicada', 'rechazada')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index venta_solicitudes_una_activa on public.venta_solicitudes (publicacion_id, contacto_id) where estado = 'activa';
create index venta_solicitudes_publicacion_idx on public.venta_solicitudes (publicacion_id);
create index venta_solicitudes_contacto_idx on public.venta_solicitudes (contacto_id);

-- Auditable raffle: the random seed, when, who ran it and the exact ordered
-- list of participants, so anyone can recompute the winner later.
create table public.venta_sorteos (
  id uuid primary key default gen_random_uuid(),
  publicacion_id uuid not null references public.venta_publicaciones (id) on delete cascade,
  semilla text not null,
  algoritmo text not null,
  participantes jsonb not null,
  ganador_solicitud_id uuid not null references public.venta_solicitudes (id),
  realizado_por uuid references public.app_users (id) on delete set null,
  realizado_at timestamptz not null default now()
);

create table public.venta_ventas (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  publicacion_id uuid not null references public.venta_publicaciones (id),
  solicitud_id uuid not null references public.venta_solicitudes (id),
  activo_id uuid not null references public.inv_activos (id),
  contacto_id uuid not null references public.contacts (id),
  app_user_id uuid not null references public.app_users (id),
  precio numeric(12, 2) not null,
  cuotas integer not null check (cuotas between 1 and 12),
  forma text not null check (forma in ('adjudicacion', 'sorteo')),
  sorteo_id uuid references public.venta_sorteos (id),
  estado text not null default 'por_aprobar'
    check (estado in ('por_aprobar', 'aprobada', 'rechazada', 'entregada', 'en_descuento')),
  adjudicada_por uuid references public.app_users (id) on delete set null,
  aprobada_por uuid references public.app_users (id) on delete set null,
  aprobada_at timestamptz,
  motivo_rechazo text,
  -- Preparation checklist (Fase B): { paso: { hecho_at, por } }
  checklist jsonb not null default '{}'::jsonb,
  certificado_path text,
  entregada_por uuid references public.app_users (id) on delete set null,
  entregada_at timestamptz,
  firma_path text,
  tecnico_nombre text,
  rrhh_registrado_por uuid references public.app_users (id) on delete set null,
  rrhh_registrado_at timestamptz,
  rrhh_nombre text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index venta_ventas_estado_idx on public.venta_ventas (estado);
create index venta_ventas_contacto_idx on public.venta_ventas (contacto_id);

-- Audit log of every action.
create table public.venta_eventos (
  id uuid primary key default gen_random_uuid(),
  publicacion_id uuid references public.venta_publicaciones (id) on delete cascade,
  venta_id uuid references public.venta_ventas (id) on delete cascade,
  tipo text not null,
  detalle text,
  app_user_id uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index venta_eventos_publicacion_idx on public.venta_eventos (publicacion_id);
create index venta_eventos_venta_idx on public.venta_eventos (venta_id);

-- PUB-2026-0001 / VTA-2026-0001 (same per-year counter table as the acts).
create or replace function public.venta_numero(p_tipo text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_anio integer := extract(year from (now() at time zone 'America/Santo_Domingo'))::integer;
  v_n integer;
begin
  if p_tipo not in ('publicacion', 'venta') then
    raise exception 'tipo no válido';
  end if;
  insert into inv_actas_contador (tipo, anio, ultimo) values (p_tipo, v_anio, 1)
  on conflict (tipo, anio) do update set ultimo = inv_actas_contador.ultimo + 1
  returning ultimo into v_n;
  return case when p_tipo = 'publicacion' then 'PUB-' else 'VTA-' end || v_anio || '-' || lpad(v_n::text, 4, '0');
end;
$$;
revoke execute on function public.venta_numero(text) from public, anon, authenticated;

create or replace function public.venta_es_gestor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select can_edit or can_authorize from public.get_my_module_permissions('venta_activos')), false);
$$;

alter table public.venta_ajustes enable row level security;
alter table public.venta_publicaciones enable row level security;
alter table public.venta_solicitudes enable row level security;
alter table public.venta_sorteos enable row level security;
alter table public.venta_ventas enable row level security;
alter table public.venta_eventos enable row level security;

create policy "venta_ajustes_select" on public.venta_ajustes for select using (public.venta_es_gestor());
create policy "venta_publicaciones_select" on public.venta_publicaciones for select using (public.venta_es_gestor());
create policy "venta_solicitudes_select" on public.venta_solicitudes for select using (public.venta_es_gestor());
create policy "venta_sorteos_select" on public.venta_sorteos for select using (public.venta_es_gestor());
create policy "venta_ventas_select" on public.venta_ventas for select using (public.venta_es_gestor());
create policy "venta_eventos_select" on public.venta_eventos for select using (public.venta_es_gestor());

-- Certificates of secure erasure and the buyer's signature (Fase B).
insert into storage.buckets (id, name, public)
values ('venta-documentos', 'venta-documentos', false)
on conflict (id) do nothing;

-- The bell: TI sees publications past their closing date with requests to
-- award; approvers see sales waiting for approval.
create or replace function public.venta_resumen_campana()
returns table (por_adjudicar integer, por_aprobar integer)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when coalesce((select can_edit from public.get_my_module_permissions('venta_activos')), false) then
      (select count(*)::integer from venta_publicaciones p
       where p.estado = 'abierta'
         and p.cierra_el <= (now() at time zone 'America/Santo_Domingo')::date
         and exists (select 1 from venta_solicitudes s where s.publicacion_id = p.id and s.estado = 'activa'))
    else 0 end,
    case when coalesce((select can_authorize from public.get_my_module_permissions('venta_activos')), false) then
      (select count(*)::integer from venta_ventas where estado = 'por_aprobar')
    else 0 end;
$$;
revoke execute on function public.venta_resumen_campana() from public, anon;
grant execute on function public.venta_resumen_campana() to authenticated;
