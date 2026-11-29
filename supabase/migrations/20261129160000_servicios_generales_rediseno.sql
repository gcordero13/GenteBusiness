-- Servicios Generales redesign (approved by the user 2026-11-29):
--  * Plomería and Electricidad become categories of their own.
--  * Each vehicle chooses whether its odometer is in km or millas.
--  * A plan can also repeat by mileage ("cada 5,000 km o 6 meses, lo que
--    llegue primero") and remembers its vehicle check and usual vendor.
--  * Completing a maintenance records what actually happened: the date it
--    was done, notes and an invoice/photo (mileage, cost and vendor already
--    have columns).
-- Safe to run more than once.

-- 1. Categories ------------------------------------------------------------
alter table public.general_maintenance_series drop constraint if exists general_maintenance_series_category_check;
alter table public.general_maintenance_series add constraint general_maintenance_series_category_check
  check (category in (
    'aires_acondicionados', 'vehiculos', 'fumigacion', 'plomeria', 'electricidad', 'equipos_instalaciones', 'edificios_areas'
  ));

alter table public.general_maintenance_records drop constraint if exists general_maintenance_records_category_check;
alter table public.general_maintenance_records add constraint general_maintenance_records_category_check
  check (category in (
    'aires_acondicionados', 'vehiculos', 'fumigacion', 'plomeria', 'electricidad', 'equipos_instalaciones', 'edificios_areas'
  ));

alter table public.general_maintenance_assets drop constraint if exists general_maintenance_assets_category_check;
alter table public.general_maintenance_assets add constraint general_maintenance_assets_category_check
  check (category in (
    'aires_acondicionados', 'vehiculos', 'fumigacion', 'plomeria', 'electricidad', 'equipos_instalaciones', 'edificios_areas'
  ));

-- 2. Odometer unit per vehicle ---------------------------------------------
alter table public.general_maintenance_assets
  add column if not exists odometer_unit text not null default 'km';
alter table public.general_maintenance_assets drop constraint if exists general_maintenance_assets_odometer_unit_check;
alter table public.general_maintenance_assets add constraint general_maintenance_assets_odometer_unit_check
  check (odometer_unit in ('km', 'mi'));

-- 3. Plans: by mileage too, with their vehicle check and vendor --------------
alter table public.general_maintenance_series
  add column if not exists every_mileage integer,
  add column if not exists vehicle_service_type text,
  add column if not exists vendor_id uuid references public.general_maintenance_vendors(id);
alter table public.general_maintenance_series drop constraint if exists general_maintenance_series_every_mileage_check;
alter table public.general_maintenance_series add constraint general_maintenance_series_every_mileage_check
  check (every_mileage is null or every_mileage > 0);
alter table public.general_maintenance_series drop constraint if exists general_maintenance_series_vehicle_service_type_check;
alter table public.general_maintenance_series add constraint general_maintenance_series_vehicle_service_type_check
  check (vehicle_service_type is null or vehicle_service_type in (
    'aceite', 'gomas', 'bateria', 'frenos', 'filtro_aire', 'filtro_combustible', 'marbete', 'seguro', 'otro'
  ));

-- 4. What happened when it was completed -----------------------------------
alter table public.general_maintenance_records
  add column if not exists service_date date,
  add column if not exists completion_notes text,
  add column if not exists invoice_drive_id text,
  add column if not exists invoice_item_id text,
  add column if not exists invoice_file_name text;
