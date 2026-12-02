-- Carnetización (user, 2026-12-01): employee ID badges for Gestión Humana.
--
-- People are Agenda contacts. Each company picks one of 4 badge layouts;
-- Gestión Humana may adjust how a person's name / position / department read
-- on the card, prints CR80 PDFs for the PVC card printer and every printed
-- badge is logged with a snapshot of what it said (to know when a badge is
-- out of date). Reading needs "Ver" on the module; every write goes through
-- server actions that check the module's flags and use the service role (no
-- write policies).

-- 1. Module and permissions ---------------------------------------------------
-- can_view   = see people, badges and history; preview PDFs
-- can_edit   = adjust a person's badge text, print and register badges
-- can_manage = choose each company's badge design
insert into public.modules (key, label) values ('carnetizacion', 'Carnetización');

-- Only Super Admin gets it by default; Gestión Humana is granted in Perfiles de rol.
insert into public.role_profile_permissions
  (role_profile_id, module_id, can_view, can_add, can_edit, can_delete, can_deactivate, can_manage, can_authorize)
select rp.id, m.id,
  rp.name = 'Super Admin', rp.name = 'Super Admin', rp.name = 'Super Admin', rp.name = 'Super Admin',
  false, rp.name = 'Super Admin', false
from public.role_profiles rp
cross join public.modules m
where m.key = 'carnetizacion';

create or replace function public.carnetizacion_puede_ver()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select can_view from public.get_my_module_permissions('carnetizacion')), false);
$$;

-- 2. Design chosen per company (1..4, see src/lib/carnet/geometria.ts) -------
create table public.carnet_plantillas (
  company_id uuid primary key references public.companies (id) on delete cascade,
  opcion integer not null default 1 check (opcion between 1 and 4),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.app_users (id) on delete set null
);

-- 3. Per-person display overrides (null = use the Agenda's value) ------------
create table public.carnet_ajustes_persona (
  contacto_id uuid primary key references public.contacts (id) on delete cascade,
  nombre text,
  apellidos text,
  puesto text,
  departamento text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.app_users (id) on delete set null
);

-- 4. Issued badges, with a snapshot of exactly what was printed --------------
create table public.carnets (
  id uuid primary key default gen_random_uuid(),
  contacto_id uuid not null references public.contacts (id) on delete cascade,
  company_id uuid references public.companies (id) on delete set null,
  opcion integer not null check (opcion between 1 and 4),
  nombre text not null,
  apellidos text not null,
  puesto text,
  departamento text,
  -- The photo URL used, to tell when the Agenda photo changed since.
  foto_url text,
  motivo text not null check (motivo in ('nuevo', 'reposicion_perdida', 'reposicion_dano', 'cambio_datos', 'otro')),
  notas text,
  emitido_por uuid references public.app_users (id) on delete set null,
  emitido_at timestamptz not null default now()
);

create index carnets_contacto_idx on public.carnets (contacto_id, emitido_at desc);
create index carnets_emitido_at_idx on public.carnets (emitido_at desc);

-- 5. RLS: read with "Ver"; no write policies (server only) -------------------
alter table public.carnet_plantillas enable row level security;
alter table public.carnet_ajustes_persona enable row level security;
alter table public.carnets enable row level security;

create policy "carnet_plantillas_select" on public.carnet_plantillas for select using (public.carnetizacion_puede_ver());
create policy "carnet_ajustes_persona_select" on public.carnet_ajustes_persona for select using (public.carnetizacion_puede_ver());
create policy "carnets_select" on public.carnets for select using (public.carnetizacion_puede_ver());
