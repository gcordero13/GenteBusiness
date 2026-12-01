-- Inventario de TI: ONE delivery act per person (user, 2026-12-01).
--
-- The person's acuse de entrega always lists ALL the equipment they hold now:
-- delivering adds lines (pending signature), retiring removes them. Each line
-- remembers when it was signed, and every signature is kept in
-- inv_actas_firmas with the list it covered. Who had what and when stays in
-- inv_asignaciones (the assignment history) and the return acts.

alter table public.inv_actas add column actualizado_at timestamptz not null default now();
alter table public.inv_acta_items add column firmado_at timestamptz;
alter table public.inv_acta_items add column firma_id uuid;

create table public.inv_actas_firmas (
  id uuid primary key default gen_random_uuid(),
  acta_id uuid not null references public.inv_actas (id) on delete cascade,
  firma_path text not null,
  firmado_at timestamptz not null default now(),
  firmado_por uuid references public.app_users (id) on delete set null,
  /** What the signature covered: "GSB-01021 · Laptop Ventas 03", … */
  equipos text[] not null default '{}'
);

create index inv_actas_firmas_acta_idx on public.inv_actas_firmas (acta_id);

alter table public.inv_acta_items
  add constraint inv_acta_items_firma_id_fkey foreign key (firma_id) references public.inv_actas_firmas (id) on delete set null;

alter table public.inv_actas_firmas enable row level security;
create policy "inv_actas_firmas_select" on public.inv_actas_firmas for select using (public.inventario_puede_ver());

-- Existing signatures become signature records, and their lines are signed.
insert into public.inv_actas_firmas (acta_id, firma_path, firmado_at, equipos)
select a.id, a.firma_path, coalesce(a.firmado_at, a.fecha),
  coalesce((select array_agg(i.etiqueta || ' · ' || i.nombre order by i.orden) from public.inv_acta_items i where i.acta_id = a.id), '{}')
from public.inv_actas a
where a.tipo = 'entrega' and a.estado = 'firmado' and a.firma_path is not null;

update public.inv_acta_items i
set firmado_at = coalesce(a.firmado_at, a.fecha),
    firma_id = (select f.id from public.inv_actas_firmas f where f.acta_id = a.id order by f.firmado_at desc limit 1)
from public.inv_actas a
where a.id = i.acta_id and a.tipo = 'entrega' and a.estado = 'firmado';

-- Merge each person's delivery acts into their oldest one.
with principal as (
  select distinct on (contacto_id) contacto_id, id
  from public.inv_actas
  where tipo = 'entrega'
  order by contacto_id, fecha
), otras as (
  select a.id, p.id as principal_id
  from public.inv_actas a
  join principal p on p.contacto_id = a.contacto_id
  where a.tipo = 'entrega' and a.id <> p.id
)
, mover_items as (
  update public.inv_acta_items i set acta_id = o.principal_id from otras o where i.acta_id = o.id returning i.id
), mover_firmas as (
  update public.inv_actas_firmas f set acta_id = o.principal_id from otras o where f.acta_id = o.id returning f.id
), mover_activos as (
  update public.inv_activos a set acta_entrega_id = o.principal_id from otras o where a.acta_entrega_id = o.id returning a.id
)
update public.inv_asignaciones s set acta_entrega_id = o.principal_id from otras o where s.acta_entrega_id = o.id;

delete from public.inv_actas a
where a.tipo = 'entrega'
  and exists (select 1 from public.inv_actas b where b.tipo = 'entrega' and b.contacto_id = a.contacto_id and b.fecha < a.fecha);

-- The act lists what the person holds now: lines of equipment they no longer
-- have go away (the history keeps them).
delete from public.inv_acta_items i
using public.inv_actas a
where a.id = i.acta_id and a.tipo = 'entrega'
  and not exists (select 1 from public.inv_activos x where x.id = i.activo_id and x.contacto_id = a.contacto_id);

update public.inv_activos x
set acta_entrega_id = a.id
from public.inv_actas a
where a.tipo = 'entrega' and a.contacto_id = x.contacto_id;

-- Signed when every line is signed.
update public.inv_actas a
set estado = case when exists (select 1 from public.inv_acta_items i where i.acta_id = a.id and i.firmado_at is null) then 'pendiente' else 'firmado' end,
    firma_path = (select f.firma_path from public.inv_actas_firmas f where f.acta_id = a.id order by f.firmado_at desc limit 1),
    firmado_at = (select max(f.firmado_at) from public.inv_actas_firmas f where f.acta_id = a.id)
where a.tipo = 'entrega';

create unique index inv_actas_una_entrega_por_persona on public.inv_actas (contacto_id) where tipo = 'entrega';
