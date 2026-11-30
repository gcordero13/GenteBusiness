-- GoServices: photos in the ticket conversation (evidence) and message
-- notices (user, 2026-11-30).
--
-- 1. goservices_comment_fotos: photos attached to a conversation message.
--    The files live in SharePoint like the request's own attachments; this
--    only keeps their drive/item ids. Whoever can see the message sees its
--    photos; only the message's author adds them.
-- 2. goservices_comment_lecturas: when each person last opened a ticket's
--    conversation (visto_at) and when they were last emailed about it
--    (correo_at). A message sends its email about 5 minutes later only to
--    those who haven't opened the conversation since it was written.

create table public.goservices_comment_fotos (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.goservices_request_comments (id) on delete cascade,
  drive_id text not null,
  item_id text not null,
  created_at timestamptz not null default now()
);

create index goservices_comment_fotos_comment_idx on public.goservices_comment_fotos (comment_id);
create index goservices_comment_fotos_item_idx on public.goservices_comment_fotos (drive_id, item_id);

alter table public.goservices_comment_fotos enable row level security;

-- The message's own policy decides (requester, assignee or gestor of the ticket).
create policy "goservices_comment_fotos_select" on public.goservices_comment_fotos
  for select using (
    exists (select 1 from public.goservices_request_comments c where c.id = comment_id)
  );

create policy "goservices_comment_fotos_insert" on public.goservices_comment_fotos
  for insert with check (
    exists (
      select 1 from public.goservices_request_comments c
      where c.id = comment_id and c.author_app_user_id = auth.uid()
    )
  );

create table public.goservices_comment_lecturas (
  request_id uuid not null references public.goservices_requests (id) on delete cascade,
  app_user_id uuid not null references public.app_users (id) on delete cascade,
  visto_at timestamptz,
  correo_at timestamptz,
  primary key (request_id, app_user_id)
);

create index goservices_comment_lecturas_user_idx on public.goservices_comment_lecturas (app_user_id);

alter table public.goservices_comment_lecturas enable row level security;

-- Each person records their own reads, only on tickets they can see. The
-- emails are sent by the server, which writes correo_at.
create policy "goservices_comment_lecturas_select" on public.goservices_comment_lecturas
  for select using (app_user_id = auth.uid());

create policy "goservices_comment_lecturas_insert" on public.goservices_comment_lecturas
  for insert with check (
    app_user_id = auth.uid()
    and exists (select 1 from public.goservices_requests gr where gr.id = request_id)
  );

create policy "goservices_comment_lecturas_update" on public.goservices_comment_lecturas
  for update using (app_user_id = auth.uid())
  with check (
    app_user_id = auth.uid()
    and exists (select 1 from public.goservices_requests gr where gr.id = request_id)
  );
