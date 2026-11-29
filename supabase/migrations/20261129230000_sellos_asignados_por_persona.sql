-- Sellos y firmas (asked by the user 2026-11-29): company seals are
-- assigned to each person. Whoever has "Gestionar" (can_manage) on
-- Sellos y Firmas uploads seals and assigns them; everyone else with the
-- module's permission (can_add) only sees and uses the seals assigned to
-- them. Before, everyone with can_add saw every company's seals.
-- Safe to run more than once.

create table if not exists public.company_seal_assignments (
  seal_id uuid not null references public.company_seals(id) on delete cascade,
  app_user_id uuid not null references public.app_users(id) on delete cascade,
  assigned_by uuid references public.app_users(id),
  created_at timestamptz not null default now(),
  primary key (seal_id, app_user_id)
);
create index if not exists company_seal_assignments_user_idx on public.company_seal_assignments(app_user_id);

alter table public.company_seal_assignments enable row level security;

drop policy if exists "company_seal_assignments_select" on public.company_seal_assignments;
create policy "company_seal_assignments_select" on public.company_seal_assignments
  for select
  using (
    app_user_id = auth.uid()
    or coalesce((select can_manage from public.get_my_module_permissions('document_stamps')), false)
  );

drop policy if exists "company_seal_assignments_write_managers" on public.company_seal_assignments;
create policy "company_seal_assignments_write_managers" on public.company_seal_assignments
  for all
  using (coalesce((select can_manage from public.get_my_module_permissions('document_stamps')), false))
  with check (coalesce((select can_manage from public.get_my_module_permissions('document_stamps')), false));

-- Seals: managers see and change all of them; the others only see theirs.
drop policy if exists "company_seals_all_can_add" on public.company_seals;
drop policy if exists "company_seals_select" on public.company_seals;
create policy "company_seals_select" on public.company_seals
  for select
  using (
    coalesce((select can_manage from public.get_my_module_permissions('document_stamps')), false)
    or (
      coalesce((select can_add from public.get_my_module_permissions('document_stamps')), false)
      and exists (
        select 1 from public.company_seal_assignments a
        where a.seal_id = company_seals.id and a.app_user_id = auth.uid()
      )
    )
  );

drop policy if exists "company_seals_write_managers" on public.company_seals;
create policy "company_seals_write_managers" on public.company_seals
  for all
  using (coalesce((select can_manage from public.get_my_module_permissions('document_stamps')), false))
  with check (coalesce((select can_manage from public.get_my_module_permissions('document_stamps')), false));

-- The seal images in storage follow the same rule.
drop policy if exists "company_seals_storage_can_add" on storage.objects;
drop policy if exists "company_seals_storage_read" on storage.objects;
create policy "company_seals_storage_read" on storage.objects
  for select
  using (
    bucket_id = 'company-seals'
    and (
      coalesce((select can_manage from public.get_my_module_permissions('document_stamps')), false)
      or (
        coalesce((select can_add from public.get_my_module_permissions('document_stamps')), false)
        and exists (
          select 1
          from public.company_seals s
          join public.company_seal_assignments a on a.seal_id = s.id
          where s.storage_path = storage.objects.name and a.app_user_id = auth.uid()
        )
      )
    )
  );

drop policy if exists "company_seals_storage_write_managers" on storage.objects;
create policy "company_seals_storage_write_managers" on storage.objects
  for all
  using (
    bucket_id = 'company-seals'
    and coalesce((select can_manage from public.get_my_module_permissions('document_stamps')), false)
  )
  with check (
    bucket_id = 'company-seals'
    and coalesce((select can_manage from public.get_my_module_permissions('document_stamps')), false)
  );

-- Super Admin manages seals (and keeps using the tool).
update public.role_profile_permissions rpp
set can_manage = true, can_add = true
from public.role_profiles rp, public.modules m
where rpp.role_profile_id = rp.id
  and rpp.module_id = m.id
  and rp.name = 'Super Admin'
  and m.key = 'document_stamps';

-- OPTIONAL - uncomment to keep everyone who already has the permission
-- seeing every current seal (then remove what doesn't belong to them from
-- "Asignar a personas"). Left as is, they see no seals until assigned.
-- insert into public.company_seal_assignments (seal_id, app_user_id)
-- select s.id, au.id
-- from public.company_seals s
-- cross join public.app_users au
-- join public.role_profile_permissions rpp on rpp.role_profile_id = au.role_profile_id
-- join public.modules m on m.id = rpp.module_id and m.key = 'document_stamps'
-- where rpp.can_add and not rpp.can_manage
-- on conflict do nothing;
