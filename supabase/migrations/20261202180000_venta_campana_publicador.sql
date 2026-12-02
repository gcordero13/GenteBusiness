-- Venta de activos (user, 2026-12-01): whoever published an article
-- ("Agregar" on venta_activos) also sees in the bell their own publications
-- past the closing date with requests to award. TI keeps seeing all of them.
-- Same return type as 20261202140000, so a plain replace is enough.

create or replace function public.venta_resumen_campana()
returns table (por_adjudicar integer, por_aprobar integer, por_registrar integer)
language sql
stable
security definer
set search_path = public
as $$
  with p as (select * from public.get_my_module_permissions('venta_activos'))
  select
    (select count(*)::integer from venta_publicaciones pub
     where pub.estado = 'abierta'
       and pub.cierra_el <= (now() at time zone 'America/Santo_Domingo')::date
       and exists (select 1 from venta_solicitudes s where s.publicacion_id = pub.id and s.estado = 'activa')
       and (
         coalesce((select can_edit from p), false)
         or (coalesce((select can_add from p), false) and pub.publicado_por = auth.uid())
       )),
    case when coalesce((select can_authorize from p), false) then
      (select count(*)::integer from venta_ventas where estado = 'por_aprobar')
    else 0 end,
    case when coalesce((select can_authorize from public.get_my_module_permissions('inventario_ti')), false) then
      (select count(*)::integer from venta_ventas where estado = 'entregada')
    else 0 end;
$$;
revoke execute on function public.venta_resumen_campana() from public, anon;
grant execute on function public.venta_resumen_campana() to authenticated;
