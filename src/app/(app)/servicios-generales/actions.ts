"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { uploadSharePointAttachment, uploadSharePointPhoto } from "@/lib/sharepoint";
import { getBusinessToday } from "@/lib/contacts";
import {
  STATUS_LABELS,
  VEHICLE_SERVICE_TYPE_LABELS,
  type MaintenanceCategoryKey,
  type OdometerUnit,
  type VehicleServiceType,
} from "./categories";
import { nextDueAfterService, nextRecordFromCompleted, type FrequencyUnit } from "./recurrence";

interface ActionResult {
  error?: string;
}

async function callerIdentity(): Promise<{ id: string } | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { id: user.id } : null;
}

async function callerCanManage(): Promise<boolean> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;

  const { data } = await supabase.rpc("get_my_module_permissions", { p_module_key: "servicios_generales" });
  return Boolean(data?.[0]?.can_manage);
}

// ---- Assets ----------------------------------------------------------

export interface MaintenanceAssetRow {
  id: string;
  category: MaintenanceCategoryKey;
  name: string;
  brand: string | null;
  spec: string | null;
  licensePlate: string | null;
  currentMileage: number | null;
  odometerUnit: OdometerUnit;
  departmentId: string | null;
  departmentName: string | null;
  areaId: string | null;
  areaName: string | null;
  assignedAppUserId: string | null;
  assignedUserName: string | null;
  photoDriveId: string | null;
  photoItemId: string | null;
  status: "activo" | "inactivo";
}

function toAssetRow(
  r: {
    id: string;
    category: string;
    name: string;
    brand: string | null;
    spec: string | null;
    license_plate: string | null;
    current_mileage: number | null;
    odometer_unit: string | null;
    department_id: string | null;
    departments: { name: string } | { name: string }[] | null;
    area_id: string | null;
    general_maintenance_areas: { name: string } | { name: string }[] | null;
    assigned_app_user_id: string | null;
    photo_drive_id: string | null;
    photo_item_id: string | null;
    status: string;
  },
  emailByUserId: Map<string, string>,
): MaintenanceAssetRow {
  const dept = Array.isArray(r.departments) ? r.departments[0] : r.departments;
  return {
    id: r.id,
    category: r.category as MaintenanceCategoryKey,
    name: r.name,
    brand: r.brand,
    spec: r.spec,
    licensePlate: r.license_plate,
    currentMileage: r.current_mileage,
    odometerUnit: r.odometer_unit === "mi" ? "mi" : "km",
    departmentId: r.department_id,
    departmentName: dept?.name ?? null,
    areaId: r.area_id,
    areaName:
      (Array.isArray(r.general_maintenance_areas) ? r.general_maintenance_areas[0] : r.general_maintenance_areas)?.name ?? null,
    assignedAppUserId: r.assigned_app_user_id,
    assignedUserName: r.assigned_app_user_id ? (emailByUserId.get(r.assigned_app_user_id) ?? null) : null,
    photoDriveId: r.photo_drive_id,
    photoItemId: r.photo_item_id,
    status: r.status === "inactivo" ? "inactivo" : "activo",
  };
}

const ASSET_SELECT =
  "id, category, name, brand, spec, license_plate, current_mileage, odometer_unit, department_id, departments(name), area_id, general_maintenance_areas(name), assigned_app_user_id, photo_drive_id, photo_item_id, status";

// general_maintenance_assets has two FKs into app_users (assigned_app_user_id
// and created_by), which makes an embedded `app_users!assigned_app_user_id(email)`
// join ambiguous - same issue already hit in GoServices. A separate lookup
// sidesteps it entirely, and also resolves a real name via contacts
// (app_users.full_name is rarely populated - same precedent as GoServices'
// listAssignableUsers).
async function buildUserNameMap(userIds: (string | null)[]): Promise<Map<string, string>> {
  const ids = Array.from(new Set(userIds.filter((id): id is string => Boolean(id))));
  if (ids.length === 0) return new Map();

  const admin = createAdminClient();
  const { data: users } = await admin.from("app_users").select("id, email").in("id", ids);
  if (!users || users.length === 0) return new Map();

  const emails = users.map((u: { email: string }) => u.email);
  const { data: contacts } = await admin.from("contacts").select("email, first_name, last_name").in("email", emails);
  const nameByEmail = new Map((contacts ?? []).map((c) => [c.email, `${c.first_name} ${c.last_name}`]));

  return new Map(users.map((u: { id: string; email: string }) => [u.id, nameByEmail.get(u.email) ?? u.email]));
}

export interface AssignableAppUser {
  id: string;
  name: string;
}

// Assigning an asset/record is open to any platform user, not restricted
// to the Servicios Generales team - confirmed with the user ("a cualquier
// usuario de la plataforma").
export async function listAssignableAppUsers(): Promise<AssignableAppUser[]> {
  if (!(await callerCanManage())) return [];

  const admin = createAdminClient();
  const { data: users } = await admin.from("app_users").select("id, email").eq("status", "active").order("email");
  if (!users || users.length === 0) return [];

  const emailByIdMap = await buildUserNameMap(users.map((u: { id: string }) => u.id));
  return users.map((u: { id: string }) => ({ id: u.id, name: emailByIdMap.get(u.id) ?? u.id }));
}

export async function listMaintenanceAssets(options: { activeOnly?: boolean } = {}): Promise<MaintenanceAssetRow[]> {
  const supabase = await createClient();
  // Deleted assets (deleted_at) are hidden everywhere; their history stays.
  let query = supabase.from("general_maintenance_assets").select(ASSET_SELECT).is("deleted_at", null).order("name");
  if (options.activeOnly) query = query.eq("status", "activo");
  const { data } = await query;
  const rows = data ?? [];
  const nameByUserId = await buildUserNameMap(rows.map((r) => r.assigned_app_user_id));
  return rows.map((r) => toAssetRow(r, nameByUserId));
}

export interface MaintenanceAssetInput {
  category: MaintenanceCategoryKey;
  name: string;
  brand: string;
  spec: string;
  licensePlate: string;
  currentMileage: number | null;
  odometerUnit: OdometerUnit;
  departmentId: string;
  areaId: string;
  assignedAppUserId: string;
}

export async function createMaintenanceAsset(input: MaintenanceAssetInput): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  const caller = await callerIdentity();
  if (!caller) return { error: "No autorizado" };
  if (!input.name.trim()) return { error: "El nombre es obligatorio" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_assets").insert({
    category: input.category,
    name: input.name.trim(),
    brand: input.brand.trim() || null,
    spec: input.spec.trim() || null,
    license_plate: input.licensePlate.trim() || null,
    current_mileage: input.currentMileage,
    odometer_unit: input.odometerUnit === "mi" ? "mi" : "km",
    department_id: input.departmentId || null,
    area_id: input.areaId || null,
    assigned_app_user_id: input.assignedAppUserId || null,
    created_by: caller.id,
  });
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/activos");
  return {};
}

export async function updateMaintenanceAsset(id: string, input: MaintenanceAssetInput): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  if (!input.name.trim()) return { error: "El nombre es obligatorio" };

  const admin = createAdminClient();
  const { error } = await admin
    .from("general_maintenance_assets")
    .update({
      category: input.category,
      name: input.name.trim(),
      brand: input.brand.trim() || null,
      spec: input.spec.trim() || null,
      license_plate: input.licensePlate.trim() || null,
      current_mileage: input.currentMileage,
      odometer_unit: input.odometerUnit === "mi" ? "mi" : "km",
      department_id: input.departmentId || null,
      area_id: input.areaId || null,
      assigned_app_user_id: input.assignedAppUserId || null,
    })
    .eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/activos");
  return {};
}

export async function setMaintenanceAssetStatus(id: string, status: "activo" | "inactivo"): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_assets").update({ status }).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/activos");
  return {};
}

// Uploads straight to SharePoint (same mechanism GoServices uses for its
// photo attachments - see src/lib/sharepoint.ts) and persists the
// resulting webUrl/driveId/itemId, instead of a separate storage bucket.
export async function updateMaintenanceAssetPhoto(id: string, photo: File): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  if (photo.size === 0) return { error: "Selecciona una foto" };

  const uploadResult = await uploadSharePointPhoto(photo);
  if (uploadResult.error) return { error: uploadResult.error };

  const admin = createAdminClient();
  const { error } = await admin
    .from("general_maintenance_assets")
    .update({ photo_url: uploadResult.url, photo_drive_id: uploadResult.driveId, photo_item_id: uploadResult.itemId })
    .eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/activos");
  revalidatePath("/servicios-generales");
  return {};
}

// ---- Vendors -------------------------------------------------------------

export interface MaintenanceVendorRow {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  status: "activo" | "inactivo";
}

function toVendorRow(r: { id: string; name: string; phone: string | null; notes: string | null; status: string }): MaintenanceVendorRow {
  return {
    id: r.id,
    name: r.name,
    phone: r.phone,
    notes: r.notes,
    status: r.status === "inactivo" ? "inactivo" : "activo",
  };
}

export async function listMaintenanceVendors(options: { activeOnly?: boolean } = {}): Promise<MaintenanceVendorRow[]> {
  const supabase = await createClient();
  let query = supabase.from("general_maintenance_vendors").select("id, name, phone, notes, status").order("name");
  if (options.activeOnly) query = query.eq("status", "activo");
  const { data } = await query;
  return (data ?? []).map(toVendorRow);
}

export interface MaintenanceVendorInput {
  name: string;
  phone: string;
  notes: string;
}

export async function createMaintenanceVendor(input: MaintenanceVendorInput): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  const caller = await callerIdentity();
  if (!caller) return { error: "No autorizado" };
  if (!input.name.trim()) return { error: "El nombre es obligatorio" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_vendors").insert({
    name: input.name.trim(),
    phone: input.phone.trim() || null,
    notes: input.notes.trim() || null,
    created_by: caller.id,
  });
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/proveedores");
  return {};
}

export async function updateMaintenanceVendor(id: string, input: MaintenanceVendorInput): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  if (!input.name.trim()) return { error: "El nombre es obligatorio" };

  const admin = createAdminClient();
  const { error } = await admin
    .from("general_maintenance_vendors")
    .update({ name: input.name.trim(), phone: input.phone.trim() || null, notes: input.notes.trim() || null })
    .eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/proveedores");
  return {};
}

export async function setMaintenanceVendorStatus(id: string, status: "activo" | "inactivo"): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_vendors").update({ status }).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/proveedores");
  return {};
}

// ---- Plans (recurring series) -------------------------------------------

export interface MaintenancePlanRow {
  id: string;
  category: MaintenanceCategoryKey;
  assetId: string | null;
  assetName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  description: string;
  frequencyInterval: number;
  frequencyUnit: "dias" | "semanas" | "meses";
  isActive: boolean;
  createdAt: string;
}

function toPlanRow(r: {
  id: string;
  category: string;
  asset_id: string | null;
  general_maintenance_assets: { name: string } | { name: string }[] | null;
  department_id: string | null;
  departments: { name: string } | { name: string }[] | null;
  description: string;
  frequency_interval: number;
  frequency_unit: string;
  is_active: boolean;
  created_at: string;
}): MaintenancePlanRow {
  const dept = Array.isArray(r.departments) ? r.departments[0] : r.departments;
  const asset = Array.isArray(r.general_maintenance_assets) ? r.general_maintenance_assets[0] : r.general_maintenance_assets;
  return {
    id: r.id,
    category: r.category as MaintenanceCategoryKey,
    assetId: r.asset_id,
    assetName: asset?.name ?? null,
    departmentId: r.department_id,
    departmentName: dept?.name ?? null,
    description: r.description,
    frequencyInterval: r.frequency_interval,
    frequencyUnit: r.frequency_unit as MaintenancePlanRow["frequencyUnit"],
    isActive: r.is_active,
    createdAt: r.created_at,
  };
}

export async function listMaintenancePlans(): Promise<MaintenancePlanRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("general_maintenance_series")
    .select(
      "id, category, asset_id, general_maintenance_assets(name), department_id, departments(name), description, frequency_interval, frequency_unit, is_active, created_at",
    )
    .order("created_at", { ascending: false });

  return (data ?? []).map(toPlanRow);
}

export async function reactivateMaintenanceSeries(seriesId: string): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_series").update({ is_active: true }).eq("id", seriesId);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/planes");
  return {};
}

// ---- Records -----------------------------------------------------------

export interface MaintenanceRecordRow {
  id: string;
  seriesId: string | null;
  category: MaintenanceCategoryKey;
  departmentId: string | null;
  departmentName: string | null;
  areaId: string | null;
  areaName: string | null;
  description: string;
  scheduledDate: string;
  scheduledTime: string | null;
  status: "programado" | "completado" | "vencido" | "cancelado";
  assetId: string | null;
  assetName: string | null;
  /** The vehicle's odometer unit (km when there's no asset). */
  odometerUnit: OdometerUnit;
  /** The recurring plan this belongs to, if any. */
  plan: { interval: number; unit: FrequencyUnit; everyMileage: number | null; isActive: boolean } | null;
  vehicleServiceType: VehicleServiceType | null;
  mileageAtService: number | null;
  nextDueMileage: number | null;
  nextDueDate: string | null;
  cost: number | null;
  vendorId: string | null;
  vendorName: string | null;
  serviceDate: string | null;
  completionNotes: string | null;
  invoiceDriveId: string | null;
  invoiceItemId: string | null;
  invoiceFileName: string | null;
}

type Embedded<T> = T | T[] | null;
function first<T>(v: Embedded<T>): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

function toRecordRow(r: {
  id: string;
  series_id: string | null;
  category: string;
  department_id: string | null;
  departments: { name: string } | { name: string }[] | null;
  description: string;
  scheduled_date: string;
  scheduled_time: string | null;
  status: string;
  asset_id: string | null;
  general_maintenance_assets: Embedded<{ name: string; odometer_unit: string | null }>;
  area_id: string | null;
  general_maintenance_areas: Embedded<{ name: string }>;
  general_maintenance_series: Embedded<{
    frequency_interval: number;
    frequency_unit: string;
    every_mileage: number | null;
    is_active: boolean;
  }>;
  vehicle_service_type: string | null;
  mileage_at_service: number | null;
  next_due_mileage: number | null;
  next_due_date: string | null;
  cost: number | null;
  vendor_id: string | null;
  general_maintenance_vendors: { name: string } | { name: string }[] | null;
  service_date: string | null;
  completion_notes: string | null;
  invoice_drive_id: string | null;
  invoice_item_id: string | null;
  invoice_file_name: string | null;
}): MaintenanceRecordRow {
  const dept = Array.isArray(r.departments) ? r.departments[0] : r.departments;
  const asset = first(r.general_maintenance_assets);
  const series = first(r.general_maintenance_series);
  const vendor = Array.isArray(r.general_maintenance_vendors) ? r.general_maintenance_vendors[0] : r.general_maintenance_vendors;
  return {
    id: r.id,
    seriesId: r.series_id,
    category: r.category as MaintenanceCategoryKey,
    departmentId: r.department_id,
    departmentName: dept?.name ?? null,
    areaId: r.area_id,
    areaName: first(r.general_maintenance_areas)?.name ?? null,
    description: r.description,
    scheduledDate: r.scheduled_date,
    scheduledTime: r.scheduled_time,
    status: r.status as MaintenanceRecordRow["status"],
    assetId: r.asset_id,
    assetName: asset?.name ?? null,
    odometerUnit: asset?.odometer_unit === "mi" ? "mi" : "km",
    plan: series
      ? {
          interval: series.frequency_interval,
          unit: series.frequency_unit as FrequencyUnit,
          everyMileage: series.every_mileage,
          isActive: series.is_active,
        }
      : null,
    vehicleServiceType: r.vehicle_service_type as VehicleServiceType | null,
    mileageAtService: r.mileage_at_service,
    nextDueMileage: r.next_due_mileage,
    nextDueDate: r.next_due_date,
    cost: r.cost,
    vendorId: r.vendor_id,
    vendorName: vendor?.name ?? null,
    serviceDate: r.service_date,
    completionNotes: r.completion_notes,
    invoiceDriveId: r.invoice_drive_id,
    invoiceItemId: r.invoice_item_id,
    invoiceFileName: r.invoice_file_name,
  };
}

const RECORD_SELECT =
  "id, series_id, category, department_id, departments(name), description, scheduled_date, scheduled_time, status, asset_id, general_maintenance_assets(name, odometer_unit), area_id, general_maintenance_areas(name), general_maintenance_series(frequency_interval, frequency_unit, every_mileage, is_active), vehicle_service_type, mileage_at_service, next_due_mileage, next_due_date, cost, vendor_id, general_maintenance_vendors(name), service_date, completion_notes, invoice_drive_id, invoice_item_id, invoice_file_name";

// Flips any overdue 'programado' record to 'vencido' before reading, lazily
// - same precedent as the existing IT maintenance module's 'expirado'
// status, which avoids needing a cron job just to keep statuses accurate.
async function markOverdueAsVencido(): Promise<void> {
  const admin = createAdminClient();
  // Dominican calendar day: in UTC, today's jobs turned "vencido" around 8 p. m.
  const today = getBusinessToday().toISOString().slice(0, 10);
  await admin
    .from("general_maintenance_records")
    .update({ status: "vencido" })
    .eq("status", "programado")
    .lt("scheduled_date", today);
}

// Backs the Lista/Tablero views and the calendar's client-side month
// slicing - an internal tool's maintenance volume is small enough that
// fetching everything once and filtering in the browser (same pattern as
// Suministros' Tablero) is simpler than paginated server queries per view.
export async function listAllMaintenanceRecords(): Promise<MaintenanceRecordRow[]> {
  await markOverdueAsVencido();

  const supabase = await createClient();
  const { data } = await supabase
    .from("general_maintenance_records")
    .select(RECORD_SELECT)
    .order("scheduled_date", { ascending: false });

  return (data ?? []).map(toRecordRow);
}

export async function listMaintenanceRecordsForAsset(assetId: string): Promise<MaintenanceRecordRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("general_maintenance_records")
    .select(RECORD_SELECT)
    .eq("asset_id", assetId)
    .order("scheduled_date", { ascending: false });

  return (data ?? []).map(toRecordRow);
}

export interface CreateMaintenanceInput {
  category: MaintenanceCategoryKey;
  departmentId: string;
  areaId?: string;
  description: string;
  scheduledDate: string;
  scheduledTime?: string;
  recurring?: { interval: number; unit: FrequencyUnit; everyMileage?: number };
  assetId?: string;
  vehicleServiceType?: VehicleServiceType;
  mileageAtService?: number;
  nextDueMileage?: number;
  nextDueDate?: string;
  cost?: number;
  vendorId?: string;
}

export async function createMaintenanceRecord(input: CreateMaintenanceInput): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  const caller = await callerIdentity();
  if (!caller) return { error: "No autorizado" };
  if (!input.description.trim()) return { error: "La descripción es obligatoria" };
  if (!input.departmentId) return { error: "Selecciona un departamento" };
  if (!input.scheduledDate) return { error: "Selecciona una fecha" };

  const admin = createAdminClient();

  let seriesId: string | null = null;
  if (input.recurring) {
    if (input.recurring.interval <= 0) return { error: "La frecuencia debe ser mayor a 0" };
    const { data: series, error: seriesError } = await admin
      .from("general_maintenance_series")
      .insert({
        category: input.category,
        department_id: input.departmentId,
        description: input.description.trim(),
        frequency_interval: input.recurring.interval,
        frequency_unit: input.recurring.unit,
        every_mileage: input.category === "vehiculos" && input.recurring.everyMileage ? input.recurring.everyMileage : null,
        vehicle_service_type: input.vehicleServiceType ?? null,
        vendor_id: input.vendorId || null,
        asset_id: input.assetId || null,
        area_id: input.areaId || null,
        created_by: caller.id,
      })
      .select("id")
      .single();
    if (seriesError || !series) return { error: seriesError?.message ?? "No se pudo crear la serie" };
    seriesId = series.id;
  }

  const { error } = await admin.from("general_maintenance_records").insert({
    series_id: seriesId,
    category: input.category,
    department_id: input.departmentId,
    description: input.description.trim(),
    scheduled_date: input.scheduledDate,
    scheduled_time: input.scheduledTime || null,
    created_by: caller.id,
    asset_id: input.assetId || null,
    area_id: input.areaId || null,
    vehicle_service_type: input.vehicleServiceType ?? null,
    mileage_at_service: input.mileageAtService ?? null,
    next_due_mileage: input.nextDueMileage ?? null,
    next_due_date: input.nextDueDate || null,
    cost: input.cost ?? null,
    vendor_id: input.vendorId || null,
  });
  if (error) return { error: error.message };

  if (input.assetId && input.mileageAtService) {
    await bumpAssetMileage(input.assetId, input.mileageAtService);
  }

  revalidatePath("/servicios-generales");
  return {};
}

async function bumpAssetMileage(assetId: string, mileage: number): Promise<void> {
  const admin = createAdminClient();
  const { data: asset } = await admin
    .from("general_maintenance_assets")
    .select("current_mileage")
    .eq("id", assetId)
    .maybeSingle();
  if (asset && (asset.current_mileage ?? 0) < mileage) {
    await admin.from("general_maintenance_assets").update({ current_mileage: mileage }).eq("id", assetId);
  }
}

export interface CompleteMaintenanceInput {
  /** The day the work was actually done (YYYY-MM-DD). */
  serviceDate: string;
  cost?: number | null;
  vendorId?: string | null;
  /** Odometer reading, vehicles only, in the vehicle's own unit. */
  mileage?: number | null;
  notes?: string;
  /** When there's no plan to work it out from (e.g. a battery's next change). */
  nextDueMileage?: number | null;
  nextDueDate?: string | null;
}

// Completing records what actually happened (date, cost, vendor, odometer,
// notes) - approved with the user 2026-11-29; it used to be a single click
// that stored nothing. For a plan, the next occurrence is counted from the
// day the work was done, and a vehicle plan by mileage also gets the
// mileage it's due at.
export async function completeMaintenanceRecord(id: string, input: CompleteMaintenanceInput): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  const caller = await callerIdentity();
  if (!caller) return { error: "No autorizado" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.serviceDate ?? "")) return { error: "Indica la fecha en que se hizo" };
  if (input.cost != null && (Number.isNaN(input.cost) || input.cost < 0)) return { error: "El costo no es válido" };
  if (input.mileage != null && (!Number.isInteger(input.mileage) || input.mileage < 0)) {
    return { error: "La lectura del odómetro no es válida" };
  }

  const admin = createAdminClient();
  const { data: record } = await admin
    .from("general_maintenance_records")
    .select(
      "id, series_id, category, department_id, area_id, description, scheduled_date, scheduled_time, status, asset_id, vehicle_service_type, vendor_id",
    )
    .eq("id", id)
    .maybeSingle();
  if (!record) return { error: "No encontrado" };
  if (record.status === "completado" || record.status === "cancelado") {
    return { error: "Este registro ya está cerrado" };
  }

  const { data: series } = record.series_id
    ? await admin
        .from("general_maintenance_series")
        .select("id, is_active, frequency_interval, frequency_unit, every_mileage")
        .eq("id", record.series_id)
        .maybeSingle()
    : { data: null };

  const mileage = record.category === "vehiculos" ? (input.mileage ?? null) : null;
  const vendorId = input.vendorId === undefined ? record.vendor_id : input.vendorId || null;
  const planDue = series ? nextDueAfterService(series, input.serviceDate, mileage) : null;

  const { error } = await admin
    .from("general_maintenance_records")
    .update({
      status: "completado",
      completed_at: new Date().toISOString(),
      completed_by: caller.id,
      service_date: input.serviceDate,
      cost: input.cost ?? null,
      vendor_id: vendorId,
      mileage_at_service: mileage,
      completion_notes: input.notes?.trim() || null,
      next_due_mileage: planDue ? planDue.nextDueMileage : (input.nextDueMileage ?? null),
      next_due_date: planDue ? planDue.nextDueDate : input.nextDueDate || null,
    })
    .eq("id", id);
  if (error) return { error: error.message };

  if (record.asset_id && mileage != null) {
    await bumpAssetMileage(record.asset_id, mileage);
  }

  if (series?.is_active) {
    await admin
      .from("general_maintenance_records")
      .insert(nextRecordFromCompleted({ ...record, vendor_id: vendorId }, series, caller.id, input.serviceDate, mileage));
  }

  revalidatePath("/servicios-generales");
  revalidatePath("/servicios-generales/vehiculos");
  return {};
}

// The invoice or a photo of the finished job, on SharePoint like the rest
// of the module's files.
export async function attachMaintenanceInvoice(id: string, file: File): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  if (!file || file.size === 0) return { error: "Selecciona un archivo" };

  const uploadResult = await uploadSharePointAttachment(file);
  if (uploadResult.error) return { error: uploadResult.error };

  const admin = createAdminClient();
  const { error } = await admin
    .from("general_maintenance_records")
    .update({
      invoice_drive_id: uploadResult.driveId,
      invoice_item_id: uploadResult.itemId,
      invoice_file_name: file.name,
    })
    .eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales");
  revalidatePath("/servicios-generales/vehiculos");
  return {};
}

// Whether this vehicle's odometer reads km or millas. Only the label
// changes: the numbers are what the dashboard shows, so nothing is converted.
export async function setAssetOdometerUnit(assetId: string, unit: OdometerUnit): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  if (unit !== "km" && unit !== "mi") return { error: "Unidad no válida" };

  const admin = createAdminClient();
  const { error } = await admin
    .from("general_maintenance_assets")
    .update({ odometer_unit: unit })
    .eq("id", assetId)
    .eq("category", "vehiculos");
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales");
  revalidatePath("/servicios-generales/vehiculos");
  revalidatePath("/servicios-generales/activos");
  return {};
}

// "Anotar lectura": the odometer as read today - also lower than before, to
// correct a typo.
export async function updateAssetMileage(assetId: string, mileage: number): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  if (!Number.isInteger(mileage) || mileage < 0) return { error: "La lectura no es válida" };

  const admin = createAdminClient();
  const { error } = await admin
    .from("general_maintenance_assets")
    .update({ current_mileage: mileage })
    .eq("id", assetId)
    .eq("category", "vehiculos");
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales");
  revalidatePath("/servicios-generales/vehiculos");
  revalidatePath("/servicios-generales/activos");
  return {};
}

export async function cancelMaintenanceRecord(id: string): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_records").update({ status: "cancelado" }).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales");
  return {};
}

// Drag-to-reschedule on the calendar - only moves the date (keeps whatever
// time was set, if any) and only for records still open; a finished or
// cancelled ticket has nothing left to reschedule.
export async function rescheduleMaintenanceRecord(id: string, newDate: string): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };

  const admin = createAdminClient();
  const { data: record } = await admin.from("general_maintenance_records").select("status").eq("id", id).maybeSingle();
  if (!record) return { error: "No encontrado" };
  if (record.status === "completado" || record.status === "cancelado") {
    return { error: "Este registro ya está cerrado" };
  }

  const { error } = await admin
    .from("general_maintenance_records")
    .update({ status: "programado", scheduled_date: newDate })
    .eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales");
  return {};
}

// Stops future occurrences without touching history - the series row stays,
// just marked inactive, so completing the current record no longer spawns
// the next one.
export async function cancelMaintenanceSeries(seriesId: string): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_series").update({ is_active: false }).eq("id", seriesId);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales");
  revalidatePath("/servicios-generales/planes");
  return {};
}

// ---- Deleting an asset ------------------------------------------------------

// Hides the asset everywhere (deleted_at) instead of erasing the row, so its
// past maintenance and crash reports still say what they were about. Its
// plans stop, and what was still scheduled for it is cancelled.
export async function deleteMaintenanceAsset(id: string): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };

  const admin = createAdminClient();
  const { error } = await admin
    .from("general_maintenance_assets")
    .update({ deleted_at: new Date().toISOString(), status: "inactivo" })
    .eq("id", id);
  if (error) return { error: error.message };

  await admin.from("general_maintenance_series").update({ is_active: false }).eq("asset_id", id);
  await admin
    .from("general_maintenance_records")
    .update({ status: "cancelado" })
    .eq("asset_id", id)
    .in("status", ["programado", "vencido"]);

  revalidatePath("/servicios-generales");
  revalidatePath("/servicios-generales/activos");
  revalidatePath("/servicios-generales/vehiculos");
  revalidatePath("/servicios-generales/planes");
  return {};
}

// ---- Áreas --------------------------------------------------------------------

export interface MaintenanceAreaRow {
  id: string;
  name: string;
  status: "activo" | "inactivo";
}

// Places the team defines itself (Piso 2, Almacén, Recepción...) to split
// maintenance by - asked by the user 2026-11-29. The HR departments can't be
// added to from here, so they couldn't do this job.
export async function listMaintenanceAreas(options: { activeOnly?: boolean } = {}): Promise<MaintenanceAreaRow[]> {
  const supabase = await createClient();
  let query = supabase.from("general_maintenance_areas").select("id, name, status").order("name");
  if (options.activeOnly) query = query.eq("status", "activo");
  const { data } = await query;
  return (data ?? []).map((a) => ({ id: a.id, name: a.name, status: a.status === "inactivo" ? "inactivo" : "activo" }));
}

function areaError(message: string): string {
  return /duplicate|unique/i.test(message) ? "Ya existe un área con ese nombre" : message;
}

export async function createMaintenanceArea(name: string): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  const caller = await callerIdentity();
  if (!caller) return { error: "No autorizado" };
  if (!name.trim()) return { error: "El nombre es obligatorio" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_areas").insert({ name: name.trim(), created_by: caller.id });
  if (error) return { error: areaError(error.message) };

  revalidatePath("/servicios-generales/areas");
  revalidatePath("/servicios-generales");
  return {};
}

export async function updateMaintenanceArea(id: string, name: string): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  if (!name.trim()) return { error: "El nombre es obligatorio" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_areas").update({ name: name.trim() }).eq("id", id);
  if (error) return { error: areaError(error.message) };

  revalidatePath("/servicios-generales/areas");
  revalidatePath("/servicios-generales");
  return {};
}

export async function setMaintenanceAreaStatus(id: string, status: "activo" | "inactivo"): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_areas").update({ status }).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/areas");
  revalidatePath("/servicios-generales");
  return {};
}

// ---- Choques / incidentes de vehículos ----------------------------------------

export type IncidentStatus = "reportado" | "en_reparacion" | "reparado";

export interface VehicleIncidentRow {
  id: string;
  assetId: string;
  incidentDate: string;
  location: string | null;
  driverName: string | null;
  description: string;
  repairCost: number | null;
  status: IncidentStatus;
  photos: { id: string; driveId: string; itemId: string; fileName: string | null }[];
}

export async function listVehicleIncidents(): Promise<VehicleIncidentRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("general_maintenance_incidents")
    .select(
      "id, asset_id, incident_date, location, driver_name, description, repair_cost, status, general_maintenance_incident_photos(id, drive_id, item_id, file_name, created_at)",
    )
    .order("incident_date", { ascending: false });

  return (data ?? []).map((i) => ({
    id: i.id,
    assetId: i.asset_id,
    incidentDate: i.incident_date,
    location: i.location,
    driverName: i.driver_name,
    description: i.description,
    repairCost: i.repair_cost,
    status: i.status as IncidentStatus,
    photos: (
      (i.general_maintenance_incident_photos ?? []) as {
        id: string;
        drive_id: string;
        item_id: string;
        file_name: string | null;
        created_at: string;
      }[]
    )
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((f) => ({ id: f.id, driveId: f.drive_id, itemId: f.item_id, fileName: f.file_name })),
  }));
}

export interface VehicleIncidentInput {
  assetId: string;
  incidentDate: string;
  location: string;
  driverName: string;
  description: string;
  repairCost: number | null;
}

// A crash or other damage to a vehicle - asked by the user 2026-11-29. The
// photos go up one by one afterwards (addIncidentPhoto), each to SharePoint.
export async function createVehicleIncident(input: VehicleIncidentInput): Promise<ActionResult & { id?: string }> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  const caller = await callerIdentity();
  if (!caller) return { error: "No autorizado" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.incidentDate ?? "")) return { error: "Indica la fecha del choque" };
  if (!input.description.trim()) return { error: "Describe qué pasó" };
  if (input.repairCost != null && (Number.isNaN(input.repairCost) || input.repairCost < 0)) {
    return { error: "El costo no es válido" };
  }

  const admin = createAdminClient();
  const { data: asset } = await admin
    .from("general_maintenance_assets")
    .select("id")
    .eq("id", input.assetId)
    .eq("category", "vehiculos")
    .is("deleted_at", null)
    .maybeSingle();
  if (!asset) return { error: "Vehículo no encontrado" };

  const { data, error } = await admin
    .from("general_maintenance_incidents")
    .insert({
      asset_id: input.assetId,
      incident_date: input.incidentDate,
      location: input.location.trim() || null,
      driver_name: input.driverName.trim() || null,
      description: input.description.trim(),
      repair_cost: input.repairCost,
      reported_by: caller.id,
    })
    .select("id")
    .single();
  if (error || !data) return { error: error?.message ?? "No se pudo guardar el reporte" };

  revalidatePath("/servicios-generales/vehiculos");
  return { id: data.id };
}

export async function addIncidentPhoto(incidentId: string, photo: File): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  if (!photo || photo.size === 0) return { error: "Selecciona una foto" };

  const uploadResult = await uploadSharePointPhoto(photo);
  if (uploadResult.error || !uploadResult.driveId || !uploadResult.itemId) {
    return { error: uploadResult.error ?? "No se pudo subir la foto" };
  }

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_incident_photos").insert({
    incident_id: incidentId,
    drive_id: uploadResult.driveId,
    item_id: uploadResult.itemId,
    file_name: photo.name,
  });
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/vehiculos");
  return {};
}

export async function updateVehicleIncident(
  id: string,
  changes: { status?: IncidentStatus; repairCost?: number | null },
): Promise<ActionResult> {
  if (!(await callerCanManage())) return { error: "No autorizado" };
  if (changes.status && !["reportado", "en_reparacion", "reparado"].includes(changes.status)) {
    return { error: "Estado no válido" };
  }
  if (changes.repairCost != null && (Number.isNaN(changes.repairCost) || changes.repairCost < 0)) {
    return { error: "El costo no es válido" };
  }

  const update: Record<string, unknown> = {};
  if (changes.status) update.status = changes.status;
  if (changes.repairCost !== undefined) update.repair_cost = changes.repairCost;
  if (Object.keys(update).length === 0) return {};

  const admin = createAdminClient();
  const { error } = await admin.from("general_maintenance_incidents").update(update).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/servicios-generales/vehiculos");
  return {};
}

function escapeCsvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function toCsvRow(fields: string[]): string {
  return fields.map(escapeCsvField).join(",");
}

export async function exportServiciosGeneralesCsv(): Promise<ActionResult & { csv?: string }> {
  if (!(await callerCanManage())) return { error: "No autorizado" };

  await markOverdueAsVencido();
  const admin = createAdminClient();
  const { data } = await admin
    .from("general_maintenance_records")
    .select(RECORD_SELECT)
    .order("scheduled_date", { ascending: false });

  const rows = (data ?? []).map(toRecordRow);
  const lines = [
    toCsvRow([
      "fecha",
      "hora",
      "categoria",
      "activo",
      "departamento",
      "descripcion",
      "tipo_de_chequeo",
      "odometro",
      "proximo_cambio",
      "monto",
      "proveedor",
      "estado",
    ]),
  ];
  for (const r of rows) {
    lines.push(
      toCsvRow([
        r.scheduledDate,
        r.scheduledTime ?? "",
        r.category,
        r.assetName ?? "",
        r.departmentName ?? "",
        r.description,
        r.vehicleServiceType ? VEHICLE_SERVICE_TYPE_LABELS[r.vehicleServiceType] : "",
        r.mileageAtService != null ? `${r.mileageAtService} ${r.odometerUnit}` : "",
        r.nextDueMileage != null ? `${r.nextDueMileage} ${r.odometerUnit}` : (r.nextDueDate ?? ""),
        r.cost?.toString() ?? "",
        r.vendorName ?? "",
        STATUS_LABELS[r.status] ?? r.status,
      ]),
    );
  }
  return { csv: lines.join("\r\n") };
}
