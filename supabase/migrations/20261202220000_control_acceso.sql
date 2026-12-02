-- Control de acceso (user, 2026-12-02): office door access from the portal.
--
-- The doors are run by the vendor's N3000 program on SVRVM. An agent installed
-- there (access-agent/) uploads a read-only snapshot of the 5 managed office
-- controllers, their doors and the people in scope every 5 minutes, and
-- applies the changes Gestión Humana queues here (new card, doors added or
-- removed, all doors withdrawn). Changes are explicit "agregar" / "quitar"
-- lists: nothing is removed from a door unless a user withdrew it.
--
-- Reading needs "Ver" on the module; every write goes through server actions
-- that check the module's flags, or through the agent API after its bearer
-- check, both with the service role (no write policies).
--
-- Do NOT run from code: the user pastes it into Supabase.

-- 1. Module and permissions ---------------------------------------------------
-- can_view = look up cards, doors and history
-- can_add  = give a new card
-- can_edit = change or withdraw a person's doors, link people to the Agenda,
--            retry failed changes
insert into public.modules (key, label) values ('control_acceso', 'Control de acceso');

-- Only Super Admin gets it by default; Gestión Humana is granted in Perfiles de rol.
insert into public.role_profile_permissions
  (role_profile_id, module_id, can_view, can_add, can_edit, can_delete, can_deactivate, can_manage, can_authorize)
select rp.id, m.id,
  rp.name = 'Super Admin', rp.name = 'Super Admin', rp.name = 'Super Admin',
  false, false, false, false
from public.role_profiles rp
cross join public.modules m
where m.key = 'control_acceso';

create or replace function public.control_acceso_puede_ver()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select can_view from public.get_my_module_permissions('control_acceso')), false);
$$;

-- 2. N3000 catalogs (ids are N3000's own) ------------------------------------
-- Only the 5 managed controllers and their doors are ever sent by the agent.
create table public.acc_controladoras (
  n3k_id integer primary key,         -- t_b_Controller id
  numero integer,                     -- controller NO shown in N3000
  sn bigint not null,
  ip text,
  zona text,
  ultima_respuesta_at timestamptz,    -- last time it answered the agent
  estado text                         -- 'responde' | 'sin_respuesta'
);

create table public.acc_puertas (
  n3k_id integer primary key,         -- t_b_Door.f_DoorID
  controladora_id integer not null references public.acc_controladoras (n3k_id) on delete cascade,
  numero integer not null check (numero between 1 and 4),
  nombre text not null,
  habilitada boolean not null default true
);

-- Time profiles (t_b_ControlSeg). 1 = all day, implicit in N3000.
create table public.acc_franjas (
  n3k_id integer primary key,
  nombre text not null
);
insert into public.acc_franjas (n3k_id, nombre) values (1, 'Cualquier hora');

-- N3000 groups (departments); the portal offers the "COLABORADORES - …" ones.
create table public.acc_grupos (
  n3k_id integer primary key,
  nombre text not null
);

-- 3. People in scope (group "COLABORADORES…" or a privilege on a managed door)
create table public.acc_personas (
  n3k_id integer primary key,         -- t_b_Consumer.f_ConsumerID
  consumer_no text,
  nombre text not null,
  tarjeta bigint,
  grupo_id integer,                   -- acc_grupos.n3k_id (no FK: catalogs arrive in the same snapshot)
  vigente_desde date,
  vigente_hasta date,
  -- Agenda person. vinculo: 'auto' = exact name match, 'manual' = chosen by a
  -- user (also a deliberate "no contact": manual with contacto_id null, so the
  -- automatic match never links it again).
  contacto_id uuid references public.contacts (id) on delete set null,
  vinculo text check (vinculo in ('auto', 'manual')),
  sincronizado_at timestamptz not null default now()
);

create index acc_personas_tarjeta_idx on public.acc_personas (tarjeta);
create index acc_personas_contacto_idx on public.acc_personas (contacto_id);

-- One row per person per managed door, as in N3000 right now.
create table public.acc_permisos (
  persona_id integer not null references public.acc_personas (n3k_id) on delete cascade,
  puerta_id integer not null references public.acc_puertas (n3k_id) on delete cascade,
  franja_id integer not null default 1 references public.acc_franjas (n3k_id),
  primary key (persona_id, puerta_id)
);

create index acc_permisos_puerta_idx on public.acc_permisos (puerta_id);

-- 4. Changes queued for the agent --------------------------------------------
-- datos:
--   nueva:   { tarjeta, nombre, grupo_id, contacto_id?, agregar: [{puerta_id, franja_id}] }
--   puertas: { tarjeta, agregar: [{puerta_id, franja_id}], quitar: [puerta_id] }
--   retirar: { tarjeta, quitar: [every managed puerta_id the person held] }
create table public.acc_cambios (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('nueva', 'puertas', 'retirar')),
  -- null for 'nueva' until the agent reports the person it created.
  persona_id integer references public.acc_personas (n3k_id) on delete set null,
  datos jsonb not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aplicando', 'aplicado', 'error')),
  error text,
  intentos integer not null default 0,
  motivo text,
  creado_por uuid references public.app_users (id) on delete set null,
  created_at timestamptz not null default now(),
  tomado_at timestamptz,
  aplicado_at timestamptz
);

create index acc_cambios_estado_idx on public.acc_cambios (estado, created_at);
create index acc_cambios_persona_idx on public.acc_cambios (persona_id, created_at desc);
create index acc_cambios_created_at_idx on public.acc_cambios (created_at desc);

-- 5. The agent's heartbeat (single row) ---------------------------------------
create table public.acc_agente (
  id boolean primary key default true check (id),
  ultima_conexion_at timestamptz,
  version text,
  ultimo_snapshot_at timestamptz
);
insert into public.acc_agente (id) values (true);

-- 6. RLS: read with "Ver"; no write policies (server only) -------------------
alter table public.acc_controladoras enable row level security;
alter table public.acc_puertas enable row level security;
alter table public.acc_franjas enable row level security;
alter table public.acc_grupos enable row level security;
alter table public.acc_personas enable row level security;
alter table public.acc_permisos enable row level security;
alter table public.acc_cambios enable row level security;
alter table public.acc_agente enable row level security;

create policy "acc_controladoras_select" on public.acc_controladoras for select using (public.control_acceso_puede_ver());
create policy "acc_puertas_select" on public.acc_puertas for select using (public.control_acceso_puede_ver());
create policy "acc_franjas_select" on public.acc_franjas for select using (public.control_acceso_puede_ver());
create policy "acc_grupos_select" on public.acc_grupos for select using (public.control_acceso_puede_ver());
create policy "acc_personas_select" on public.acc_personas for select using (public.control_acceso_puede_ver());
create policy "acc_permisos_select" on public.acc_permisos for select using (public.control_acceso_puede_ver());
create policy "acc_cambios_select" on public.acc_cambios for select using (public.control_acceso_puede_ver());
create policy "acc_agente_select" on public.acc_agente for select using (public.control_acceso_puede_ver());
