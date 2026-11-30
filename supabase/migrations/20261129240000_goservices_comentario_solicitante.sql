-- GoServices: the person who made the request can also write in its
-- conversation (user, 2026-11-29). Until now only the assignee and the
-- gestores (can_authorize) could; the requester could only read it.
-- Reading is unchanged.

drop policy if exists "goservices_request_comments_insert" on public.goservices_request_comments;
create policy "goservices_request_comments_insert" on public.goservices_request_comments
  for insert
  with check (
    author_app_user_id = auth.uid()
    and exists (
      select 1 from public.goservices_requests gr
      where gr.id = request_id
        and (
          gr.requester_app_user_id = auth.uid()
          or gr.assigned_app_user_id = auth.uid()
          or coalesce((select can_authorize from public.get_my_module_permissions('goservices')), false)
        )
    )
  );
