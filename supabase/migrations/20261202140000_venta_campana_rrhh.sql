-- Venta de activos, Fase B (user, 2026-12-01): the bell also tells RRHH
-- ("Autorizar" on Inventario de TI) about delivered sales whose payroll
-- deduction they still have to register. The other two counts are unchanged.
-- The return type changes, so the function is dropped and recreated.

drop function if exists public.venta_resumen_campana();

create function public.venta_resumen_campana()
returns table (por_adjudicar integer, por_aprobar integer, por_registrar integer)
language sql
stable
security definer
set search_path = public
as $$
  select
    case when coalesce((select can_edit from public.get_my_module_permissions('venta_activos')), false) then
      (select count(*)::integer from venta_publicaciones p
       where p.estado = 'abierta'
         and p.cierra_el <= (now() at time zone 'America/Santo_Domingo')::date
         and exists (select 1 from venta_solicitudes s where s.publicacion_id = p.id and s.estado = 'activa'))
    else 0 end,
    case when coalesce((select can_authorize from public.get_my_module_permissions('venta_activos')), false) then
      (select count(*)::integer from venta_ventas where estado = 'por_aprobar')
    else 0 end,
    case when coalesce((select can_authorize from public.get_my_module_permissions('inventario_ti')), false) then
      (select count(*)::integer from venta_ventas where estado = 'entregada')
    else 0 end;
$$;
revoke execute on function public.venta_resumen_campana() from public, anon;
grant execute on function public.venta_resumen_campana() to authenticated;
