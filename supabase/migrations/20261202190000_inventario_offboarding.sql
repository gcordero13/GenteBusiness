-- Inventario de TI — Tareas de offboarding (user, 2026-12-01).
--
-- When a person is deactivated in the Agenda (contacts.status), a task
-- "Respaldo PST · {nombre}" is created automatically in the Proyectos project
-- "Offboarding de usuarios" (so it also shows up in Proyectos), due 3 days
-- later and unassigned, with five steps:
--   1 Exportar el buzón a archivo PST
--   2 Verificar tamaño e integridad del PST
--   3 Guardar en \\srv-archivos\Respaldos\PST\{año}
--   4 Convertir a buzón compartido o reenviar correo al supervisor
--   5 Liberar licencia de Microsoft 365 (releases the person's Office 365
--     seats, so they stop counting in the budget)
-- Proyectos has no checklists (its sub-tasks are independent, editable tasks
-- and would let step 5 be completed without releasing the seats), so the
-- steps live in inv_offboarding_tareas and the server actions keep the
-- Proyectos task's percent (steps × 20), estado and description in sync.
-- Who may do what (superusuario = "Administrar" assigns and changes the
-- automations; técnico = "Editar" ticks steps) is checked in the server
-- actions; every write goes through the service role.
-- Reading needs "Ver" on inventario_ti.

-- 1. Settings (singleton) ------------------------------------------------------
create table public.inv_automatizaciones (
  id boolean primary key default true check (id),
  crear_tarea_pst boolean not null default true,
  alerta_diaria_retiro boolean not null default true,
  liberar_licencia_al_completar boolean not null default true,
  ruta_respaldo text not null default '\\srv-archivos\Respaldos\PST',
  -- The Proyectos project the tasks go to (found or created on first use).
  proyecto_id uuid references public.plan_proyectos (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.app_users (id) on delete set null
);
insert into public.inv_automatizaciones (id) values (true);

-- 2. One offboarding per person (a new one only after the previous is done) ----
create table public.inv_offboarding_tareas (
  id uuid primary key default gen_random_uuid(),
  contacto_id uuid not null references public.contacts (id) on delete cascade,
  plan_tarea_id uuid references public.plan_tareas (id) on delete set null,
  -- {"1": {"hecho_at": "...", "por": "<app_user id>"}, …}; a missing key = not done.
  -- Step 5 also keeps "asignaciones": the seats it released, so unticking it
  -- restores exactly those.
  pasos jsonb not null default '{}'::jsonb,
  asignado uuid references public.app_users (id) on delete set null,
  -- Backup folder of THIS task (base path + year), fixed when it's created.
  ruta_respaldo text not null,
  vence date not null,
  completada_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index inv_offboarding_tareas_abierta_uidx
  on public.inv_offboarding_tareas (contacto_id) where completada_at is null;
create index inv_offboarding_tareas_plan_idx on public.inv_offboarding_tareas (plan_tarea_id);

alter table public.inv_automatizaciones enable row level security;
alter table public.inv_offboarding_tareas enable row level security;
create policy "inv_automatizaciones_select" on public.inv_automatizaciones for select using (public.inventario_puede_ver());
create policy "inv_offboarding_tareas_select" on public.inv_offboarding_tareas for select using (public.inventario_puede_ver());

-- 3. The Proyectos project, found or created ------------------------------------
-- Owned by the first active Super Admin (else the first inventory
-- "Administrar" user), filed under the Tecnología department when there is
-- one, with the module's five default estados, and shared with everyone who
-- works the inventory: "Editar" for superusuarios (they assign), "Ver" for
-- técnicos (whoever is assigned a task also gets to work on it through the
-- module's assignee rule). The server action re-shares it with newcomers.
create or replace function public.inv_offboarding_proyecto()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_owner uuid;
  v_depto uuid;
begin
  -- Two people deactivated at the same moment must not create two projects.
  perform pg_advisory_xact_lock(hashtext('inv_offboarding_proyecto'));

  select proyecto_id into v_id from inv_automatizaciones where id;
  if v_id is not null and exists (select 1 from plan_proyectos where id = v_id) then
    return v_id;
  end if;

  -- Someone may already have created it by hand.
  select id into v_id from plan_proyectos
  where name = 'Offboarding de usuarios' and not archived
  order by created_at limit 1;

  if v_id is null then
    select au.id into v_owner
    from app_users au join role_profiles rp on rp.id = au.role_profile_id
    where rp.name = 'Super Admin' and au.status = 'active'
    order by au.created_at limit 1;
    if v_owner is null then
      select au.id into v_owner
      from app_users au
      join role_profile_permissions rpp on rpp.role_profile_id = au.role_profile_id
      join modules m on m.id = rpp.module_id
      where m.key = 'inventario_ti' and rpp.can_manage and au.status = 'active'
      order by au.created_at limit 1;
    end if;
    -- plan_proyectos.created_by is required: without anyone to own it the
    -- task can't be created (the caller logs it, the deactivation proceeds).
    if v_owner is null then
      return null;
    end if;

    select id into v_depto from departments where name ilike '%tecnolog%' order by name limit 1;

    v_id := gen_random_uuid();
    insert into plan_proyectos (id, name, description, created_by, departamento_id)
    values (
      v_id,
      'Offboarding de usuarios',
      'Tareas automáticas del Inventario de TI al inactivar a una persona en la Agenda (respaldo PST del buzón y liberación de licencias).',
      v_owner,
      v_depto
    );
    -- Same five protected estados createProyecto seeds for every project.
    insert into plan_estados (proyecto_id, name, color, kind, is_default, sort_order) values
      (v_id, 'Asignado', '#8b5cf6', 'asignado', true, 0),
      (v_id, 'En proceso', '#3b82f6', 'en_proceso', true, 1),
      (v_id, 'En espera', '#94a3b8', 'en_espera', true, 2),
      (v_id, 'Completado', '#10b981', 'completado', true, 3),
      (v_id, 'Cancelado', '#ef4444', 'cancelado', true, 4);

    insert into plan_proyecto_compartidos (proyecto_id, shared_with_app_user_id, access_level, shared_by)
    select v_id, au.id, case when rpp.can_manage then 'editar' else 'ver' end, v_owner
    from app_users au
    join role_profile_permissions rpp on rpp.role_profile_id = au.role_profile_id
    join modules m on m.id = rpp.module_id
    where m.key = 'inventario_ti' and rpp.can_edit and au.status = 'active' and au.id <> v_owner
    on conflict (proyecto_id, shared_with_app_user_id) do nothing;
  end if;

  update inv_automatizaciones set proyecto_id = v_id where id;
  return v_id;
end;
$$;

-- 4. Create the task for one deactivated person ---------------------------------
-- Returns the new inv_offboarding_tareas id, or null when nothing was created:
-- the automation is off, the person is active again, they already have an
-- open offboarding, or they never had a mailbox (no email and no Office 365
-- seat — nothing to back up).
create or replace function public.inv_offboarding_crear_tarea(p_contacto_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auto inv_automatizaciones%rowtype;
  v_contacto contacts%rowtype;
  v_proyecto uuid;
  v_owner uuid;
  v_estado uuid;
  v_hoy date := (now() at time zone 'America/Santo_Domingo')::date;
  v_nombre text;
  v_quien text;
  v_ruta text;
  v_tarea uuid := gen_random_uuid();
  v_id uuid := gen_random_uuid();
begin
  select * into v_auto from inv_automatizaciones where id;
  if not found or not v_auto.crear_tarea_pst then
    return null;
  end if;

  select * into v_contacto from contacts where id = p_contacto_id;
  if not found or v_contacto.status <> 'deactivated' then
    return null;
  end if;

  if exists (select 1 from inv_offboarding_tareas where contacto_id = p_contacto_id and completada_at is null) then
    return null;
  end if;

  if coalesce(btrim(v_contacto.email), '') = '' and not exists (
    select 1
    from inv_licencia_asignaciones la join inv_licencias l on l.id = la.licencia_id
    where la.contacto_id = p_contacto_id and l.familia = 'office365' and la.estado in ('activa', 'por_liberar')
  ) then
    return null;
  end if;

  v_proyecto := inv_offboarding_proyecto();
  if v_proyecto is null then
    raise warning 'inv_offboarding_crear_tarea: no hay un Super Admin activo para crear el proyecto';
    return null;
  end if;
  select created_by into v_owner from plan_proyectos where id = v_proyecto;
  select id into v_estado from plan_estados where proyecto_id = v_proyecto and kind = 'en_espera' limit 1;

  v_nombre := btrim(regexp_replace(v_contacto.first_name || ' ' || v_contacto.last_name, '\s+', ' ', 'g'));
  v_quien := v_nombre || coalesce(' (' || nullif(btrim(v_contacto.email), '') || ')', '');
  v_ruta := rtrim(btrim(v_auto.ruta_respaldo), '\') || '\' || extract(year from v_hoy)::integer;

  -- Same description src/lib/inventario/offboarding.ts (descripcionPlan)
  -- rewrites when a step is ticked.
  insert into plan_tareas (id, proyecto_id, title, description, estado_id, priority, labels, start_date, due_date, created_by, percent_complete)
  values (
    v_tarea,
    v_proyecto,
    'Respaldo PST · ' || v_nombre,
    'Tarea automática creada al inactivar a ' || v_quien || ' en la Agenda.' || chr(10)
      || 'Los pasos se marcan en Inventario TI › Tareas:' || chr(10)
      || '☐ 1. Exportar el buzón a archivo PST' || chr(10)
      || '☐ 2. Verificar tamaño e integridad del PST' || chr(10)
      || '☐ 3. Guardar en ' || v_ruta || chr(10)
      || '☐ 4. Convertir a buzón compartido o reenviar correo al supervisor' || chr(10)
      || '☐ 5. Liberar licencia de Microsoft 365',
    v_estado,
    'alta',
    array['Offboarding', 'Automática'],
    v_hoy,
    v_hoy + 3,
    v_owner,
    0
  );

  insert into inv_offboarding_tareas (id, contacto_id, plan_tarea_id, ruta_respaldo, vence)
  values (v_id, p_contacto_id, v_tarea, v_ruta, v_hoy + 3);
  return v_id;
end;
$$;

-- 5. Deactivating someone in the Agenda creates it -------------------------------
-- Reactivating leaves the task alone (no auto-delete: the backup may already
-- be half done). A failure here never blocks the deactivation itself.
create or replace function public.inv_offboarding_al_inactivar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'deactivated' and old.status is distinct from 'deactivated' then
    begin
      perform inv_offboarding_crear_tarea(new.id);
    exception when others then
      raise warning 'inv_offboarding_al_inactivar(%): %', new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;

create trigger contacts_offboarding_pst
  after update of status on public.contacts
  for each row execute function public.inv_offboarding_al_inactivar();

-- Trigger/internal plumbing only: never callable through the API.
revoke execute on function public.inv_offboarding_proyecto() from public, anon, authenticated;
revoke execute on function public.inv_offboarding_crear_tarea(uuid) from public, anon, authenticated;
revoke execute on function public.inv_offboarding_al_inactivar() from public, anon, authenticated;

-- 6. Backfill: people already inactive who still hold Office 365 seats ------------
-- (inv_offboarding_crear_tarea itself checks crear_tarea_pst.)
do $$
declare
  c record;
begin
  for c in
    select distinct ct.id
    from contacts ct
    join inv_licencia_asignaciones la on la.contacto_id = ct.id and la.estado in ('activa', 'por_liberar')
    join inv_licencias l on l.id = la.licencia_id and l.familia = 'office365'
    where ct.status = 'deactivated'
  loop
    perform public.inv_offboarding_crear_tarea(c.id);
  end loop;
end;
$$;
