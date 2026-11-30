-- Aprende: who watched each tutorial (user, 2026-11-30).
--
-- aprendizaje_tutoriales_vistos only says who CLOSED the pop-up, and
-- "Mostrar de nuevo" deletes it. This keeps a separate record that is never
-- reset: the first and last time each person opened the tutorial (from the
-- pop-up or from Aprende's Tutoriales tab), how many times, and when they
-- watched an uploaded video to the end (video links can't report that).

create table public.aprendizaje_tutoriales_reproducciones (
  app_user_id uuid not null references public.app_users (id) on delete cascade,
  tutorial_id uuid not null references public.aprendizaje_tutoriales (id) on delete cascade,
  primera_vez timestamptz not null default now(),
  ultima_vez timestamptz not null default now(),
  veces integer not null default 1 check (veces >= 0),
  terminado_at timestamptz,
  primary key (tutorial_id, app_user_id)
);

create index aprendizaje_tutoriales_reproducciones_user_idx
  on public.aprendizaje_tutoriales_reproducciones (app_user_id);

alter table public.aprendizaje_tutoriales_reproducciones enable row level security;

-- Read your own; Aprende managers read everyone's. Nobody writes directly.
create policy "aprendizaje_tutoriales_reproducciones_select" on public.aprendizaje_tutoriales_reproducciones
  for select using (app_user_id = auth.uid() or public.aprendizaje_can_manage());

-- Records that the caller opened a tutorial (p_terminado = false) or watched
-- its video to the end (true). Only for active tutorials the caller may see.
create or replace function public.aprendizaje_registrar_tutorial(p_tutorial_id uuid, p_terminado boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;
  if not exists (
    select 1 from aprendizaje_tutoriales t
    where t.id = p_tutorial_id
      and t.active
      and (t.module_key is null or public.aprendizaje_tiene_modulo(t.module_key))
  ) then
    return;
  end if;

  insert into aprendizaje_tutoriales_reproducciones (app_user_id, tutorial_id, veces, terminado_at)
  values (auth.uid(), p_tutorial_id, case when p_terminado then 0 else 1 end, case when p_terminado then now() end)
  on conflict (tutorial_id, app_user_id) do update
    set ultima_vez = now(),
        veces = aprendizaje_tutoriales_reproducciones.veces + case when p_terminado then 0 else 1 end,
        terminado_at = coalesce(aprendizaje_tutoriales_reproducciones.terminado_at, excluded.terminado_at);
end;
$$;

revoke execute on function public.aprendizaje_registrar_tutorial(uuid, boolean) from public, anon;
grant execute on function public.aprendizaje_registrar_tutorial(uuid, boolean) to authenticated;

-- What was already known: whoever closed a pop-up saw that tutorial.
insert into public.aprendizaje_tutoriales_reproducciones (app_user_id, tutorial_id, primera_vez, ultima_vez, veces)
select v.app_user_id, v.tutorial_id, v.closed_at, v.closed_at, 1
from public.aprendizaje_tutoriales_vistos v
on conflict do nothing;
