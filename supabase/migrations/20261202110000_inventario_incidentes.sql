-- Inventario de TI — Incidentes y cobros (user, 2026-12-01).
--
-- Daño, robo o pérdida of an asset, with evidence, the valuation (book value
-- or TI's estimate) and the payroll charge proposed to Recursos Humanos, who
-- approve or reject it ("Autorizar" on the module) and later mark it charged.
-- Reading needs "Ver" or "Autorizar"; writes go through server actions.

create table public.inv_incidentes (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  activo_id uuid not null references public.inv_activos (id),
  contacto_id uuid references public.contacts (id),
  tipo text not null check (tipo in ('dano', 'robo', 'perdida')),
  fecha_incidente date not null,
  descripcion text not null default '',
  base text not null default 'libros' check (base in ('libros', 'estimado')),
  valor_libros numeric(12, 2) not null default 0,
  monto_estimado numeric(12, 2) check (monto_estimado is null or monto_estimado >= 0),
  justificacion text,
  porcentaje integer not null default 100 check (porcentaje in (0, 50, 100)),
  cuotas integer not null default 1 check (cuotas in (1, 2, 3, 6)),
  total numeric(12, 2) not null default 0,
  estado text not null default 'borrador' check (estado in ('borrador', 'rrhh', 'aprobado', 'rechazado', 'cobrado')),
  creado_por uuid references public.app_users (id) on delete set null,
  enviado_at timestamptz,
  resuelto_por uuid references public.app_users (id) on delete set null,
  resuelto_at timestamptz,
  motivo_rechazo text,
  cobrado_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index inv_incidentes_activo_idx on public.inv_incidentes (activo_id);
create index inv_incidentes_estado_idx on public.inv_incidentes (estado);

create table public.inv_incidente_evidencias (
  id uuid primary key default gen_random_uuid(),
  incidente_id uuid not null references public.inv_incidentes (id) on delete cascade,
  path text not null,
  nombre text not null,
  tipo_mime text not null,
  es_denuncia boolean not null default false,
  created_at timestamptz not null default now()
);

create index inv_incidente_evidencias_incidente_idx on public.inv_incidente_evidencias (incidente_id);

-- INC-2026-0001: same per-year counter as the acts.
create or replace function public.inv_numero_incidente()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_anio integer := extract(year from (now() at time zone 'America/Santo_Domingo'))::integer;
  v_n integer;
begin
  insert into inv_actas_contador (tipo, anio, ultimo) values ('incidente', v_anio, 1)
  on conflict (tipo, anio) do update set ultimo = inv_actas_contador.ultimo + 1
  returning ultimo into v_n;
  return 'INC-' || v_anio || '-' || lpad(v_n::text, 4, '0');
end;
$$;

revoke execute on function public.inv_numero_incidente() from public, anon, authenticated;

create or replace function public.inventario_puede_autorizar()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select can_authorize from public.get_my_module_permissions('inventario_ti')), false);
$$;

alter table public.inv_incidentes enable row level security;
alter table public.inv_incidente_evidencias enable row level security;

create policy "inv_incidentes_select" on public.inv_incidentes
  for select using (public.inventario_puede_ver() or public.inventario_puede_autorizar());
create policy "inv_incidente_evidencias_select" on public.inv_incidente_evidencias
  for select using (public.inventario_puede_ver() or public.inventario_puede_autorizar());

-- Evidence (photos, police report): private, served through signed URLs.
insert into storage.buckets (id, name, public)
values ('inventario-evidencias', 'inventario-evidencias', false)
on conflict (id) do nothing;

-- The bell: also charges waiting for Recursos Humanos.
drop function if exists public.inventario_resumen_campana();
create function public.inventario_resumen_campana()
returns table (personas_por_retirar integer, mis_acuses_pendientes integer, cobros_por_aprobar integer)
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
       and lower(c.email) = lower((select email from app_users where id = auth.uid()))),
    case when coalesce((select can_authorize from public.get_my_module_permissions('inventario_ti')), false) then
      (select count(*)::integer from inv_incidentes where estado = 'rrhh')
    else 0 end;
$$;

revoke execute on function public.inventario_resumen_campana() from public, anon;
grant execute on function public.inventario_resumen_campana() to authenticated;
