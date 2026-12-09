'use server';

import { addDays, format, parseISO } from 'date-fns';
import { z } from 'zod';
import prisma, { Prisma } from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import {
  resolveAuthUsers,
  type AuthUserSummary
} from '@/lib/helpers/resolve-auth-users.helper';
import {
  HOLIDAY_TYPE_LABELS,
  holidayTypeLabel
} from '@/lib/helpers/holiday-type.helper';
import {
  approvedLeaveHitsCoverDuty,
  assertLeaveSoftWarnForAllocations,
  loadApprovedLeaveHitsByStaffInRange
} from '@/lib/helpers/roster/leave-roster-soft-warn.helper';
import {
  assertStaffDayShiftLimit,
  getShiftsPerPersonPerDayLimit
} from '@/lib/helpers/roster/shifts-per-person-per-day.helper';
import { assertWeeklyOffSoftWarnForAllocations } from '@/lib/helpers/roster/weekly-off-soft-warn.helper';
import { formatHolidayMoney } from '@/lib/utils/public-holiday-shift';
import { syncLieuLeaveGrantForAllocation } from '@/services/leave-services/lieu-leave-grant.service';
import { saveRosterAllocationDraft } from '@/services/roster-services/shift-roster.service';
import { getDepartmentOptions } from '@/services/organization-services/department.service';
import { getRoomOptions } from '@/services/organization-services/room.service';
import { getDesignationOptions } from '@/services/hr-admin-services/designation.service';
import { getStaffGradeOptions } from '@/services/hr-admin-services/staff-grade.service';
import { HOLIDAY_TYPES } from '@/types/holiday-calendar';
import { getInstitutionName } from '@/types/institution';
import {
  DEFAULT_HOLIDAY_PAY_RATE,
  HOLIDAY_PAY_RATES,
  PUBLIC_HOLIDAY_SHIFT_EDITABLE_STATUSES,
  PUBLIC_HOLIDAY_SHIFT_EDITABLE_STATUS_OPTIONS,
  PUBLIC_HOLIDAY_SHIFT_STATUSES,
  PUBLIC_HOLIDAY_SHIFT_STATUS_OPTIONS,
  type GetPublicHolidayShiftsParams,
  type HolidayPayRate,
  type PublicHolidayBulkCreateResult,
  type PublicHolidayBulkShiftPayload,
  type PublicHolidayShiftConflictPreview,
  type PublicHolidayShiftEditableStatus,
  type PublicHolidayShiftFilterOptions,
  type PublicHolidayShiftFormOptions,
  type PublicHolidayShiftHistoryEntry,
  type PublicHolidayShiftPayload,
  type PublicHolidayShiftRecord,
  type PublicHolidayShiftSummary,
  type RosterFilterOption
} from '@/types/roster';

const holidayPayRateSchema = z.enum(
  HOLIDAY_PAY_RATES as unknown as [HolidayPayRate, ...HolidayPayRate[]]
);

/** Includes system + legacy draft so edit-locked forms can round-trip. */
const phStatusSchema = z.enum([
  ...PUBLIC_HOLIDAY_SHIFT_STATUSES,
  'draft'
] as unknown as [string, ...string[]]);

function normalizePhEditableStatus(
  value: string | null | undefined
): PublicHolidayShiftEditableStatus {
  if (
    value &&
    (PUBLIC_HOLIDAY_SHIFT_EDITABLE_STATUSES as readonly string[]).includes(
      value
    )
  ) {
    return value as PublicHolidayShiftEditableStatus;
  }
  // Legacy draft / unknown → pending
  return 'pending_approval';
}

/**
 * Soft warn when other roster duties already exist on the holiday date
 * (Fill may have left a standing cell). User must Continue via acknowledgedWarnings.
 */
async function assertOtherDutiesSoftWarn(input: {
  staffId: string;
  dutyDate: Date;
  excludeAllocationId?: string | null;
  acknowledgedWarnings?: boolean;
}): Promise<
  | { ok: true }
  | { ok: false; softWarnings: string[]; requiresAck: true }
> {
  if (input.acknowledgedWarnings) return { ok: true };

  const excludeId = input.excludeAllocationId?.trim() || null;
  const others = await prisma.rosterAllocation.findMany({
    where: {
      staffId: input.staffId,
      date: input.dutyDate,
      ...(excludeId ? { id: { not: excludeId } } : {})
    },
    select: {
      shiftType: {
        select: { name: true, chipLabel: true, startTime: true, endTime: true }
      }
    },
    take: 5
  });

  if (others.length === 0) return { ok: true };

  const labels = others
    .map((row) => {
      const name =
        row.shiftType.chipLabel?.trim() ||
        row.shiftType.name ||
        'Shift';
      return `${name} (${row.shiftType.startTime}–${row.shiftType.endTime})`;
    })
    .join('; ');

  return {
    ok: false,
    softWarnings: [
      `This staff already has duty that day: ${labels}. Continue to add a public holiday shift as well (day limits and time overlap still apply).`
    ],
    requiresAck: true
  };
}

const PUBLISHED_LOCK_MESSAGE =
  'This date is already published. Use a roster amendment before changing it.';

const allocationSelect = {
  id: true,
  staffId: true,
  shiftTypeId: true,
  date: true,
  staffCode: true,
  staffName: true,
  department: true,
  unit: true,
  roster: true,
  status: true,
  shiftRosterId: true,
  hours: true,
  dutyLocation: true,
  dutyLocationDepartmentId: true,
  dutyZoneId: true,
  dutyRoomId: true,
  holidayId: true,
  payRate: true,
  holidayAllowance: true,
  grantLieuLeave: true,
  sendToPayroll: true,
  comments: true,
  createdAt: true,
  updatedAt: true,
  createdBy: true,
  updatedBy: true,
  shiftType: {
    select: {
      name: true,
      chipLabel: true,
      startTime: true,
      endTime: true,
      durationHours: true
    }
  },
  holiday: {
    select: {
      id: true,
      name: true,
      typeId: true,
      date: true
    }
  },
  dutyLocationDepartment: {
    select: {
      id: true,
      name: true,
      institution: true
    }
  }
} as const;

type AllocationEntity = Prisma.RosterAllocationGetPayload<{
  select: typeof allocationSelect;
}>;

const holidayShiftPayloadSchema = z.object({
  holidayId: z.string().min(1, 'Public holiday is required'),
  staffId: z.string().min(1, 'Staff member is required'),
  shiftTypeId: z.string().min(1, 'Shift is required'),
  /** Ignored — duty date is always taken from HolidayCalendar.date. */
  dutyDate: z.coerce.date().optional().nullable(),
  workedHours: z.number().min(0).optional().nullable(),
  payRate: holidayPayRateSchema,
  holidayAllowance: z.number().min(0).optional().nullable(),
  dutyLocationDepartmentId: z.string().optional().nullable(),
  dutyZoneId: z.string().optional().nullable(),
  dutyRoomId: z.string().optional().nullable(),
  grantLieuLeave: z.boolean().optional().default(false),
  sendToPayroll: z.boolean().optional().default(false),
  status: phStatusSchema.optional().default('pending_approval'),
  remarks: z.string().max(500).optional().nullable(),
  acknowledgedWarnings: z.boolean().optional()
});

const holidayBulkShiftPayloadSchema = holidayShiftPayloadSchema
  .omit({ staffId: true })
  .extend({
    staffIds: z
      .array(z.string().min(1))
      .min(1, 'Select at least one staff member'),
    useWorkingDepartment: z.boolean().optional().default(true)
  });

function toIsoString(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function startOfDayUtc(dateStr: string): Date {
  const d = parseISO(dateStr.slice(0, 10));
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

function dutyDateFromHoliday(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function parseInstitutionId(value: string | null | undefined): number | null {
  if (!value?.trim()) return null;
  if (value === 'ruhunu_hospitals') return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 3 ? parsed : null;
}

async function resolveDutyLocationDepartment(
  departmentId: string | null | undefined
): Promise<
  | { ok: true; id: string | null; name: string }
  | { ok: false; message: string; issues?: Record<string, string[]> }
> {
  const id = departmentId?.trim() || '';
  if (!id) return { ok: true, id: null, name: '' };

  const department = await prisma.department.findUnique({
    where: { id },
    select: { id: true, name: true, status: true }
  });
  if (!department || department.status !== 1) {
    return {
      ok: false,
      message: 'Selected duty location department was not found or is unpublished',
      issues: {
        dutyLocationDepartmentId: ['Select a published department']
      }
    };
  }
  return { ok: true, id: department.id, name: department.name };
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return [
    ...new Set(values.map((v) => v?.trim()).filter(Boolean) as string[])
  ].sort((a, b) => a.localeCompare(b));
}

function mergeMasterWithLegacy(
  master: RosterFilterOption[],
  legacyValues: Array<string | null | undefined>
): RosterFilterOption[] {
  const byId = new Map<string, RosterFilterOption>();
  for (const row of master) {
    const id = row.id.trim();
    if (!id) continue;
    byId.set(id, { id, name: row.name });
  }
  for (const raw of legacyValues) {
    const id = (raw ?? '').trim();
    if (!id || byId.has(id)) continue;
    byId.set(id, { id, name: id });
  }
  return [...byId.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
}

function matchesOrgFilter(
  stored: string | null | undefined,
  filterValue: string,
  nameById: Map<string, string>
): boolean {
  const value = (stored ?? '').trim();
  if (!value) return false;
  if (value === filterValue) return true;
  const filterName = nameById.get(filterValue)?.trim();
  if (filterName && value === filterName) return true;
  return false;
}

/** Staff ids matching Designation / Staff Grade (id or legacy name). */
async function resolveStaffIdsForHolidayOrgFilters(params: {
  designation?: string;
  staffGrade?: string;
}): Promise<string[] | null> {
  const designation = params.designation?.trim() || '';
  const staffGrade = params.staffGrade?.trim() || '';
  if (!designation && !staffGrade) return null;

  const [designationRes, staffGradeRes, staff] = await Promise.all([
    getDesignationOptions(),
    getStaffGradeOptions(),
    prisma.staff.findMany({
      where: { status: 1 },
      select: {
        id: true,
        employmentDetails: true,
        shiftAssignments: {
          where: { status: 'active' },
          take: 1,
          orderBy: { effectiveFrom: 'desc' },
          select: { designation: true }
        }
      }
    })
  ]);

  const designationNameById = new Map(
    (designationRes.data ?? []).map((row) => [row.id, row.name])
  );
  const staffGradeNameById = new Map(
    (staffGradeRes.data ?? []).map((row) => [row.id, row.name])
  );

  return staff
    .filter((row) => {
      const employment = (
        row.employmentDetails as {
          employment?: {
            staffDesignation?: string | null;
            staffGrade?: string | null;
          };
        } | null
      )?.employment;
      if (designation) {
        const stored =
          row.shiftAssignments[0]?.designation?.trim() ||
          employment?.staffDesignation?.trim() ||
          '';
        if (!matchesOrgFilter(stored, designation, designationNameById)) {
          return false;
        }
      }
      if (staffGrade) {
        const stored = employment?.staffGrade?.trim() || '';
        if (!matchesOrgFilter(stored, staffGrade, staffGradeNameById)) {
          return false;
        }
      }
      return true;
    })
    .map((row) => row.id);
}

/** Accept master id or legacy name on allocation department/unit snapshots. */
async function resolveDeptUnitMatchValues(input: {
  department?: string;
  unit?: string;
}): Promise<{ departments: string[] | null; units: string[] | null }> {
  const department = input.department?.trim() || '';
  const unit = input.unit?.trim() || '';
  let departments: string[] | null = null;
  let units: string[] | null = null;

  if (department) {
    const dept = await prisma.department.findUnique({
      where: { id: department },
      select: { name: true }
    });
    departments = uniqueStrings([department, dept?.name]);
  }
  if (unit) {
    const room = await prisma.room.findUnique({
      where: { id: unit },
      select: { number: true, code: true }
    });
    const roomLabel = room
      ? room.code
        ? `${room.number} (${room.code})`
        : room.number
      : null;
    units = uniqueStrings([unit, room?.number, roomLabel]);
  }

  return { departments, units };
}

/** Browse hint: approved leave covering the holiday duty day. */
async function enrichPublicHolidayLeave(
  records: PublicHolidayShiftRecord[],
  startTimeById: Map<string, string>
): Promise<PublicHolidayShiftRecord[]> {
  if (!records.length) return records;

  const dates = records
    .map((row) => String(row.dutyDate ?? '').slice(0, 10))
    .filter(Boolean)
    .sort();
  const fromUtc = startOfDayUtc(dates[0]!);
  const toUtc = startOfDayUtc(dates[dates.length - 1]!);

  const staffIds = [
    ...new Set(records.map((row) => row.staffId).filter(Boolean))
  ];
  const approvedLeaveByStaff = await loadApprovedLeaveHitsByStaffInRange({
    staffIds,
    fromDate: fromUtc,
    toDate: toUtc
  });

  return records.map((row) => {
    const dateKey = String(row.dutyDate ?? '').slice(0, 10);
    const dutyDate = startOfDayUtc(dateKey || dates[0]!);
    return {
      ...row,
      hasApprovedLeave: approvedLeaveHitsCoverDuty({
        hits: approvedLeaveByStaff.get(row.staffId) ?? [],
        date: dutyDate,
        startTime: startTimeById.get(row.id)
      })
    };
  });
}

function formatShiftLabel(input: {
  name: string;
  chipLabel?: string | null;
  startTime?: string;
  endTime?: string;
}): string {
  const name = input.chipLabel || input.name;
  if (input.startTime && input.endTime) {
    return `${name} (${input.startTime}–${input.endTime})`;
  }
  return name;
}

const HOLIDAY_ELIGIBLE_REQUIRED_MESSAGE =
  'Selected shift type is not Public Holiday Eligible. Enable that rule on Shift Types, or pick an eligible shift.';

type HolidayEligibleShiftType = {
  id: string;
  durationHours: number | null;
  holidayEligible: boolean;
  startTime: string;
  endTime: string;
};

/**
 * PH duties must use Shift Types with holidayEligible (same pattern as Night /
 * Overnight flags). On edit, the current shift may be kept even if the flag
 * was later turned off — changing to another non-eligible type is rejected.
 */
async function requireHolidayEligibleShiftType(
  shiftTypeId: string,
  options?: { allowIfUnchangedFrom?: string | null }
): Promise<
  | { ok: true; shiftType: HolidayEligibleShiftType }
  | { ok: false; message: string }
> {
  const shiftType = await prisma.shiftType.findUnique({
    where: { id: shiftTypeId },
    select: {
      id: true,
      durationHours: true,
      holidayEligible: true,
      startTime: true,
      endTime: true
    }
  });
  if (!shiftType) {
    return { ok: false, message: 'Selected shift type not found' };
  }

  const unchanged =
    Boolean(options?.allowIfUnchangedFrom) &&
    options?.allowIfUnchangedFrom === shiftTypeId;

  if (!shiftType.holidayEligible && !unchanged) {
    return { ok: false, message: HOLIDAY_ELIGIBLE_REQUIRED_MESSAGE };
  }

  return { ok: true, shiftType };
}

function mapRecord(
  record: AllocationEntity,
  users?: {
    createdUser: AuthUserSummary | null;
    updatedUser: AuthUserSummary | null;
  }
): PublicHolidayShiftRecord {
  return {
    id: record.id,
    holidayId: record.holidayId ?? '',
    holidayName: record.holiday?.name ?? '',
    holidayTypeId: record.holiday?.typeId ?? '',
    holidayType: holidayTypeLabel(record.holiday?.typeId) || record.holiday?.typeId || '',
    dutyDate: toIsoString(record.date),
    staffId: record.staffId,
    staffCode: record.staffCode,
    staffName: record.staffName,
    department: record.department,
    unit: record.unit,
    shiftTypeId: record.shiftTypeId,
    shiftLabel: formatShiftLabel(record.shiftType),
    workedHours: record.hours ?? 0,
    payRate: record.payRate ?? DEFAULT_HOLIDAY_PAY_RATE,
    holidayAllowance: record.holidayAllowance ?? 0,
    dutyLocation:
      record.dutyLocationDepartment?.name?.trim() ||
      record.dutyLocation?.trim() ||
      '',
    dutyLocationDepartmentId: record.dutyLocationDepartmentId ?? '',
    dutyZoneId: record.dutyZoneId ?? '',
    dutyRoomId: record.dutyRoomId ?? '',
    lieuLeave: record.grantLieuLeave,
    sendToPayroll: record.sendToPayroll,
    status: record.status as PublicHolidayShiftRecord['status'],
    remarks: record.comments,
    createdAt: toIsoString(record.createdAt),
    updatedAt: toIsoString(record.updatedAt),
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    createdUser: users?.createdUser ?? null,
    updatedUser: users?.updatedUser ?? null
  };
}

function cycleLabel(params: GetPublicHolidayShiftsParams): string {
  if (params.fromDate && params.toDate) {
    return `${params.fromDate} – ${params.toDate}`;
  }
  return `${format(new Date(), 'MMM yyyy')} cycle`;
}

function buildWhere(
  params: GetPublicHolidayShiftsParams,
  options?: {
    orgStaffIds?: string[] | null;
    departmentValues?: string[] | null;
    unitValues?: string[] | null;
  }
): Prisma.RosterAllocationWhereInput {
  const where: Prisma.RosterAllocationWhereInput = {
    holidayId: { not: null }
  };

  if (params.fromDate || params.toDate) {
    where.date = {};
    if (params.fromDate) where.date.gte = startOfDayUtc(params.fromDate);
    if (params.toDate) where.date.lte = startOfDayUtc(params.toDate);
  }

  if (params.holidayId) where.holidayId = params.holidayId;
  if (params.holidayTypeId) where.holiday = { typeId: params.holidayTypeId };

  const departmentValues = options?.departmentValues;
  if (departmentValues?.length) {
    where.department = { in: departmentValues };
  } else if (params.department) {
    where.department = params.department;
  }

  const unitValues = options?.unitValues;
  if (unitValues?.length) {
    where.unit = { in: unitValues };
  } else if (params.unit) {
    where.unit = params.unit;
  }

  if (params.payRate) where.payRate = params.payRate;
  if (params.status) where.status = params.status;

  if (options?.orgStaffIds) {
    where.staffId = { in: options.orgStaffIds };
  }

  const staffQ = params.search?.trim();
  if (staffQ) {
    where.OR = [
      { staffCode: { contains: staffQ, mode: 'insensitive' } },
      { staffName: { contains: staffQ, mode: 'insensitive' } }
    ];
  }

  return where;
}

async function resolveHolidayListFilters(
  params: GetPublicHolidayShiftsParams
): Promise<{
  where: Prisma.RosterAllocationWhereInput;
  empty: boolean;
}> {
  const [orgStaffIds, deptUnit] = await Promise.all([
    resolveStaffIdsForHolidayOrgFilters({
      designation: params.designation,
      staffGrade: params.staffGrade
    }),
    resolveDeptUnitMatchValues({
      department: params.department,
      unit: params.unit
    })
  ]);

  if (orgStaffIds && orgStaffIds.length === 0) {
    return { where: { id: { in: [] } }, empty: true };
  }

  return {
    empty: false,
    where: buildWhere(params, {
      orgStaffIds,
      departmentValues: deptUnit.departments,
      unitValues: deptUnit.units
    })
  };
}

async function assertWritableAllocation(allocation: {
  status: string;
  date: Date;
  department: string;
  unit: string;
  roster: string;
  shiftRosterId: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  if (allocation.status === 'published' || allocation.status === 'amended') {
    return { ok: false, message: PUBLISHED_LOCK_MESSAGE };
  }

  const publishedPeriod = await prisma.shiftRoster.findFirst({
    where: {
      department: allocation.department,
      unit: allocation.unit,
      roster: allocation.roster,
      status: 'published',
      fromDate: { lte: allocation.date },
      toDate: { gte: allocation.date }
    },
    select: { id: true }
  });

  if (publishedPeriod && allocation.shiftRosterId === publishedPeriod.id) {
    return { ok: false, message: PUBLISHED_LOCK_MESSAGE };
  }

  return { ok: true };
}

async function getStaffSnapshot(staffId: string): Promise<{
  staffCode: string;
  staffName: string;
  department: string;
  departmentId: string;
  unit: string;
  roster: string;
  institutionId: string;
  institutionName: string;
} | null> {
  const staff = await prisma.staff.findUnique({
    where: { id: staffId },
    select: {
      code: true,
      name: true,
      employmentDetails: true,
      shiftAssignments: {
        where: { status: 'active' },
        select: { department: true, unit: true },
        take: 1,
        orderBy: { effectiveFrom: 'desc' }
      }
    }
  });
  if (!staff) return null;
  const employment = (staff.employmentDetails as {
    employment?: {
      institution?: string;
      department?: string;
      roster?: string;
    };
  } | null)?.employment;
  const departmentId =
    employment?.department?.trim() ||
    staff.shiftAssignments[0]?.department?.trim() ||
    '';
  let departmentName = '';
  if (departmentId) {
    const dept = await prisma.department.findUnique({
      where: { id: departmentId },
      select: { name: true }
    });
    departmentName = dept?.name?.trim() || departmentId;
  }
  const institutionNum = parseInstitutionId(employment?.institution);
  const institutionId =
    institutionNum != null ? String(institutionNum) : '';
  const unit = staff.shiftAssignments[0]?.unit?.trim() || '';
  return {
    staffCode: staff.code ?? '',
    staffName: staff.name ?? '',
    department: departmentName,
    departmentId,
    unit,
    roster: employment?.roster?.trim() || '',
    institutionId,
    institutionName:
      institutionNum != null ? getInstitutionName(institutionNum) : ''
  };
}

/* ────────────────────── READ ────────────────────── */

export async function getPublicHolidayShifts(params: GetPublicHolidayShiftsParams): Promise<{
  success: boolean;
  data?: { records: PublicHolidayShiftRecord[]; totalRecords: number; summary: PublicHolidayShiftSummary };
  error?: { message?: string };
}> {
  try {
    const pageNumber =
      Number.parseInt(params.page ?? process.env.DEFAULT_PAGE ?? '1', 10) || 1;
    const pageSize = Math.min(
      Number.parseInt(params.limit ?? process.env.DEFAULT_PER_PAGE ?? '10', 10) || 10,
      200
    );
    const skip = (pageNumber - 1) * pageSize;
    const { where, empty } = await resolveHolidayListFilters(params);
    const emptySummary: PublicHolidayShiftSummary = {
      holidayDuties: 0,
      cycleLabel: cycleLabel(params),
      staffOnHolidayDuty: 0,
      holidayPayPayableLabel: 'LKR 0.00',
      lieuDaysGranted: 0
    };

    if (empty) {
      return {
        success: true,
        data: { records: [], totalRecords: 0, summary: emptySummary }
      };
    }

    const [totalRecords, records] = await Promise.all([
      prisma.rosterAllocation.count({ where }),
      prisma.rosterAllocation.findMany({
        where,
        select: allocationSelect,
        orderBy: [{ date: 'desc' }, { staffCode: 'asc' }],
        skip,
        take: pageSize
      })
    ]);

    const withUsers = await resolveAuthUsers(records);
    const mapped = withUsers.map((record) =>
      mapRecord(record, {
        createdUser: record.createdUser,
        updatedUser: record.updatedUser
      })
    );
    const startTimeById = new Map(
      withUsers.map((record) => [record.id, record.shiftType.startTime])
    );
    const enriched = await enrichPublicHolidayLeave(mapped, startTimeById);

    const summaryResult = await getPublicHolidayShiftSummary(params);
    const summary = summaryResult.data ?? emptySummary;

    return { success: true, data: { records: enriched, totalRecords, summary } };
  } catch (error: any) {
    console.error('getPublicHolidayShifts error:', error);
    return { success: false, error: { message: error.message || 'Failed to load public holiday shifts' } };
  }
}

export async function getPublicHolidayShiftSummary(
  params: GetPublicHolidayShiftsParams = {}
): Promise<{
  success: boolean;
  data?: PublicHolidayShiftSummary;
  error?: { message?: string };
}> {
  try {
    const { where, empty } = await resolveHolidayListFilters(params);
    if (empty) {
      return {
        success: true,
        data: {
          holidayDuties: 0,
          cycleLabel: cycleLabel(params),
          staffOnHolidayDuty: 0,
          holidayPayPayableLabel: 'LKR 0.00',
          lieuDaysGranted: 0
        }
      };
    }
    const records = await prisma.rosterAllocation.findMany({
      where,
      select: {
        id: true,
        staffId: true,
        holidayAllowance: true,
        grantLieuLeave: true
      }
    });

    const staffIds = new Set(records.map((r) => r.staffId));
    let totalAllowance = 0;
    let lieuDays = 0;

    for (const r of records) {
      totalAllowance += r.holidayAllowance ?? 0;
      if (r.grantLieuLeave) lieuDays += 1;
    }

    const payLabel =
      totalAllowance >= 1_000_000
        ? `LKR ${(totalAllowance / 1_000_000).toFixed(2)} M`
        : `LKR ${formatHolidayMoney(totalAllowance)}`;

    return {
      success: true,
      data: {
        holidayDuties: records.length,
        cycleLabel: cycleLabel(params),
        staffOnHolidayDuty: staffIds.size,
        holidayPayPayableLabel: payLabel,
        lieuDaysGranted: lieuDays
      }
    };
  } catch (error: any) {
    console.error('getPublicHolidayShiftSummary error:', error);
    return { success: false, error: { message: error.message || 'Failed to load summary' } };
  }
}

export async function getPublicHolidayShiftFilterOptions(): Promise<{
  success: boolean;
  data?: PublicHolidayShiftFilterOptions;
  error?: { message?: string };
}> {
  try {
    const [
      allocations,
      holidays,
      departmentMaster,
      roomMaster,
      designationMaster,
      staffGradeMaster,
      assignmentRows,
      staffRows
    ] = await Promise.all([
      prisma.rosterAllocation.findMany({
        where: { holidayId: { not: null } },
        select: { department: true, unit: true, payRate: true },
        distinct: ['department', 'unit', 'payRate']
      }),
      prisma.holidayCalendar.findMany({
        orderBy: { date: 'desc' },
        select: { id: true, name: true, typeId: true }
      }),
      getDepartmentOptions(),
      getRoomOptions(),
      getDesignationOptions(),
      getStaffGradeOptions(),
      prisma.staffShiftAssignment.findMany({
        where: { status: 'active' },
        select: { designation: true }
      }),
      prisma.staff.findMany({
        where: { status: 1 },
        select: { employmentDetails: true }
      })
    ]);

    const legacyDesignations = assignmentRows.map((row) => row.designation);
    const legacyGrades = staffRows.map((row) => {
      const employment = (
        row.employmentDetails as {
          employment?: { staffGrade?: string | null };
        } | null
      )?.employment;
      return employment?.staffGrade ?? '';
    });

    return {
      success: true,
      data: {
        holidays: holidays.map((h) => ({ id: h.id, name: h.name })),
        holidayTypes: HOLIDAY_TYPES.map((t) => ({
          id: t,
          name: HOLIDAY_TYPE_LABELS[t]
        })),
        departments: mergeMasterWithLegacy(
          departmentMaster.data ?? [],
          allocations.map((r) => r.department)
        ),
        units: mergeMasterWithLegacy(
          roomMaster.data ?? [],
          allocations.map((r) => r.unit)
        ),
        designations: mergeMasterWithLegacy(
          designationMaster.data ?? [],
          legacyDesignations
        ),
        staffGrades: mergeMasterWithLegacy(
          staffGradeMaster.data ?? [],
          legacyGrades
        ),
        payRates: uniqueStrings(allocations.map((r) => r.payRate)).map((id) => ({
          id,
          name: `${id}x`
        })),
        statuses: PUBLIC_HOLIDAY_SHIFT_STATUS_OPTIONS
      }
    };
  } catch (error: any) {
    console.error('getPublicHolidayShiftFilterOptions error:', error);
    return { success: false, error: { message: error.message || 'Failed to load filter options' } };
  }
}

export async function getPublicHolidayShiftFormOptions(): Promise<{
  success: boolean;
  data?: PublicHolidayShiftFormOptions;
  error?: { message?: string };
}> {
  try {
    const [
      holidays,
      staffRecords,
      shiftTypes,
      departments,
      locations,
      zones,
      rooms
    ] = await Promise.all([
        prisma.holidayCalendar.findMany({
          orderBy: { date: 'desc' },
          select: { id: true, name: true, typeId: true, date: true }
        }),
        prisma.staff.findMany({
          where: { status: 1 },
          orderBy: { name: 'asc' },
          take:
            Number.parseInt(process.env.DEFAULT_PAGE_SIZE ?? '100', 10) || 100,
          select: {
            id: true,
            name: true,
            code: true,
            employmentDetails: true,
            shiftAssignments: {
              where: { status: 'active' },
              select: { department: true, unit: true },
              take: 1,
              orderBy: { effectiveFrom: 'desc' }
            }
          }
        }),
        prisma.shiftType.findMany({
          where: { status: 'active', holidayEligible: true },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            chipLabel: true,
            startTime: true,
            endTime: true,
            durationHours: true
          }
        }),
        prisma.department.findMany({
          where: { status: 1 },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, institution: true }
        }),
        prisma.location.findMany({
          where: { status: 1 },
          orderBy: [{ order: 'asc' }, { name: 'asc' }],
          select: { id: true, name: true, code: true }
        }),
        prisma.zone.findMany({
          where: { status: 1 },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, code: true, locationId: true }
        }),
        prisma.room.findMany({
          where: { status: 1 },
          orderBy: { number: 'asc' },
          select: {
            id: true,
            number: true,
            code: true,
            zoneId: true,
            locationId: true
          }
        })
      ]);

    const departmentNameById = new Map(
      departments.map((d) => [d.id, d.name] as const)
    );

    return {
      success: true,
      data: {
        holidays: holidays.map((h) => ({
          id: h.id,
          name: h.name,
          typeId: h.typeId,
          date: format(h.date, 'yyyy-MM-dd')
        })),
        holidayTypes: HOLIDAY_TYPES.map((t) => ({
          id: t,
          name: HOLIDAY_TYPE_LABELS[t]
        })),
        shifts: shiftTypes.map((s) => ({
          id: s.id,
          name: formatShiftLabel(s),
          workedHours: (s.durationHours ?? 0).toFixed(2)
        })),
        staff: staffRecords.map((s) => {
          const employment = (
            s.employmentDetails as {
              employment?: { institution?: string; department?: string };
            } | null
          )?.employment;
          const departmentId =
            employment?.department?.trim() ||
            s.shiftAssignments[0]?.department?.trim() ||
            '';
          const institutionNum = parseInstitutionId(employment?.institution);
          const institutionId =
            institutionNum != null ? String(institutionNum) : '';
          const unit = s.shiftAssignments[0]?.unit?.trim() || '';
          return {
            id: s.id,
            name: s.code ? `${s.name} (${s.code})` : (s.name ?? ''),
            staffCode: s.code ?? '',
            departmentId,
            department:
              departmentNameById.get(departmentId) || departmentId || '',
            unit,
            institutionId,
            institutionName:
              institutionNum != null ? getInstitutionName(institutionNum) : ''
          };
        }),
        departments: departments.map((d) => ({
          id: d.id,
          name: d.name,
          institutionId: String(d.institution)
        })),
        locations: locations.map((loc) => ({
          id: loc.id,
          name: loc.code ? `${loc.code} — ${loc.name}` : loc.name
        })),
        zones: zones.map((z) => ({
          id: z.id,
          name: z.code ? `${z.code} — ${z.name}` : z.name,
          locationId: z.locationId
        })),
        rooms: rooms.map((r) => ({
          id: r.id,
          name: r.code ? `${r.number} (${r.code})` : r.number,
          zoneId: r.zoneId,
          locationId: r.locationId
        })),
        payRates: HOLIDAY_PAY_RATES.map((id) => ({ id, name: `${id}x` })),
        statuses: PUBLIC_HOLIDAY_SHIFT_EDITABLE_STATUS_OPTIONS
      }
    };
  } catch (error: any) {
    console.error('getPublicHolidayShiftFormOptions error:', error);
    return { success: false, error: { message: error.message || 'Failed to load form options' } };
  }
}

export async function getPublicHolidayShiftConflictPreview(input: {
  staffId: string;
  dutyDate: Date | string;
  shiftTypeId?: string | null;
  excludeAllocationId?: string | null;
}): Promise<{
  success: boolean;
  data?: PublicHolidayShiftConflictPreview;
  error?: { message?: string };
}> {
  try {
    const staffId = input.staffId?.trim();
    if (!staffId || !input.dutyDate) {
      return {
        success: true,
        data: {
          allocations: [],
          sameShiftTypeExists: false,
          dayLimit: 1,
          existingCount: 0,
          dayLimitReached: false,
          blocksSave: false,
          blockReason: null,
          infoMessage: null
        }
      };
    }

    const raw =
      typeof input.dutyDate === 'string'
        ? parseISO(String(input.dutyDate).slice(0, 10))
        : input.dutyDate;
    const dutyDate = dutyDateFromHoliday(raw);
    const shiftTypeId = input.shiftTypeId?.trim() || '';
    const excludeId = input.excludeAllocationId?.trim() || null;

    const snapshot = await getStaffSnapshot(staffId);
    const { limit } = await getShiftsPerPersonPerDayLimit(snapshot?.roster);
    const candidate = shiftTypeId
      ? await prisma.shiftType.findUnique({
          where: { id: shiftTypeId },
          select: { startTime: true }
        })
      : null;
    const dayLimit = await assertStaffDayShiftLimit({
      staffId,
      date: dutyDate,
      startTime: candidate?.startTime,
      rosterCode: snapshot?.roster,
      excludeAllocationId: excludeId,
      issueField: 'dutyDate'
    });

    const rows = await prisma.rosterAllocation.findMany({
      where: {
        staffId,
        date: dutyDate,
        ...(excludeId ? { id: { not: excludeId } } : {})
      },
      select: {
        id: true,
        shiftTypeId: true,
        status: true,
        shiftType: {
          select: {
            name: true,
            chipLabel: true,
            startTime: true,
            endTime: true
          }
        }
      },
      orderBy: { createdAt: 'asc' }
    });

    const allocations = rows.map((row) => ({
      id: row.id,
      shiftTypeId: row.shiftTypeId,
      shiftLabel: formatShiftLabel(row.shiftType),
      startTime: row.shiftType.startTime,
      endTime: row.shiftType.endTime,
      status: row.status
    }));

    const sameShiftTypeExists = Boolean(
      shiftTypeId &&
        allocations.some((row) => row.shiftTypeId === shiftTypeId)
    );

    let blocksSave = false;
    let blockReason: string | null = null;
    let infoMessage: string | null = null;

    if (sameShiftTypeExists) {
      blocksSave = true;
      blockReason =
        'This staff member already has this shift type on the selected holiday date.';
    } else if (!dayLimit.ok) {
      blocksSave = true;
      blockReason = dayLimit.message;
    } else if (allocations.length > 0) {
      const labels = allocations
        .map((row) => `${row.shiftLabel} (${row.startTime}–${row.endTime})`)
        .join('; ');
      infoMessage = `Also rostered that day: ${labels}. Day limit ${limit} (currently ${allocations.length}). Saving will ask you to Continue.`;
    }

    return {
      success: true,
      data: {
        allocations,
        sameShiftTypeExists,
        dayLimit: limit,
        existingCount: allocations.length,
        dayLimitReached: !dayLimit.ok,
        blocksSave,
        blockReason,
        infoMessage
      }
    };
  } catch (error: any) {
    console.error('getPublicHolidayShiftConflictPreview error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to check holiday shift conflicts'
      }
    };
  }
}

/* ────────────────────── CREATE ────────────────────── */

export async function createPublicHolidayShift(
  payload: PublicHolidayShiftPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: PublicHolidayShiftRecord;
  error?: {
    message?: string;
    issues?: Record<string, string[]>;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  try {
    const parsed = holidayShiftPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const data = parsed.data;

    const holiday = await prisma.holidayCalendar.findUnique({
      where: { id: data.holidayId },
      select: { id: true, date: true }
    });
    if (!holiday) {
      return { success: false, error: { message: 'Selected holiday not found in Holiday Calendar' } };
    }

    const dutyDate = dutyDateFromHoliday(holiday.date);

    const sameType = await prisma.rosterAllocation.findFirst({
      where: {
        staffId: data.staffId,
        date: dutyDate,
        shiftTypeId: data.shiftTypeId
      },
      select: { id: true }
    });
    if (sameType) {
      return {
        success: false,
        error: {
          message:
            'This staff member already has this shift type on that holiday date',
          issues: {
            dutyDate: [
              'Duplicate shift type for the same staff/date is not allowed'
            ]
          }
        }
      };
    }

    const shiftTypeResult = await requireHolidayEligibleShiftType(
      data.shiftTypeId
    );
    if (!shiftTypeResult.ok) {
      return {
        success: false,
        error: {
          message: shiftTypeResult.message,
          issues: { shiftTypeId: [shiftTypeResult.message] }
        }
      };
    }
    const shiftType = shiftTypeResult.shiftType;

    const snapshot = await getStaffSnapshot(data.staffId);
    if (!snapshot) {
      return { success: false, error: { message: 'Staff member not found' } };
    }

    const location = await resolveDutyLocationDepartment(
      data.dutyLocationDepartmentId || snapshot.departmentId
    );
    if (!location.ok) {
      return {
        success: false,
        error: { message: location.message, issues: location.issues }
      };
    }

    const otherDutiesWarn = await assertOtherDutiesSoftWarn({
      staffId: data.staffId,
      dutyDate,
      acknowledgedWarnings: data.acknowledgedWarnings
    });
    if (!otherDutiesWarn.ok) {
      return {
        success: false,
        error: {
          message: otherDutiesWarn.softWarnings[0],
          softWarnings: otherDutiesWarn.softWarnings,
          requiresAck: true
        }
      };
    }

    const periodFrom = addDays(dutyDate, -dutyDate.getUTCDay());
    const periodTo = addDays(periodFrom, 6);

    const draftResult = await saveRosterAllocationDraft(
      {
        staffId: data.staffId,
        shiftTypeId: data.shiftTypeId,
        rosterDate: dutyDate,
        periodFromDate: periodFrom,
        periodToDate: periodTo,
        department: snapshot.department,
        unit: snapshot.unit,
        roster: snapshot.roster,
        comments: data.remarks?.trim() ?? '',
        acknowledgedWarnings: data.acknowledgedWarnings
      },
      user,
      { holidayDuty: true }
    );

    if (!draftResult.success || !draftResult.data?.id) {
      return {
        success: false,
        error: {
          message: draftResult.error?.message ?? 'Could not create holiday shift allocation',
          issues: draftResult.error?.issues,
          softWarnings: draftResult.error?.softWarnings,
          requiresAck: draftResult.error?.requiresAck
        }
      };
    }

    const auditUser = toAuditUser(user);
    const nextStatus = normalizePhEditableStatus(data.status);
    await prisma.rosterAllocation.update({
      where: { id: draftResult.data.id },
      data: {
        holidayId: data.holidayId,
        hours: data.workedHours ?? shiftType.durationHours ?? 0,
        payRate: data.payRate,
        holidayAllowance: data.holidayAllowance ?? 0,
        dutyLocation: location.name || snapshot.department,
        dutyLocationDepartmentId: location.id,
        dutyZoneId: data.dutyZoneId?.trim() || null,
        dutyRoomId: data.dutyRoomId?.trim() || null,
        grantLieuLeave: data.grantLieuLeave ?? false,
        sendToPayroll: data.sendToPayroll ?? false,
        status: nextStatus,
        updatedBy: auditUser?.id
      }
    });

    const lieuSync = await syncLieuLeaveGrantForAllocation(
      draftResult.data.id,
      user
    );
    if (!lieuSync.success) {
      return {
        success: false,
        error: {
          message:
            lieuSync.error?.message ??
            'Holiday shift saved but lieu leave grant failed'
        }
      };
    }

    return loadRecord(draftResult.data.id);
  } catch (error: any) {
    console.error('createPublicHolidayShift error:', error);
    return { success: false, error: { message: error.message || 'Failed to create holiday shift' } };
  }
}

/* ────────────────────── BULK CREATE ────────────────────── */

export async function bulkCreatePublicHolidayShifts(
  payload: PublicHolidayBulkShiftPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: PublicHolidayBulkCreateResult;
  message?: string;
  error?: {
    message?: string;
    issues?: Record<string, string[]>;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  try {
    const parsed = holidayBulkShiftPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const data = parsed.data;
    const staffIds = [...new Set(data.staffIds.map((id) => id.trim()).filter(Boolean))];
    if (staffIds.length === 0) {
      return {
        success: false,
        error: { message: 'Select at least one staff member' }
      };
    }

    const holiday = await prisma.holidayCalendar.findUnique({
      where: { id: data.holidayId },
      select: { id: true, date: true }
    });
    if (!holiday) {
      return {
        success: false,
        error: { message: 'Selected holiday not found in Holiday Calendar' }
      };
    }

    const dutyDate = dutyDateFromHoliday(holiday.date);

    const shiftTypeResult = await requireHolidayEligibleShiftType(
      data.shiftTypeId
    );
    if (!shiftTypeResult.ok) {
      return {
        success: false,
        error: {
          message: shiftTypeResult.message,
          issues: { shiftTypeId: [shiftTypeResult.message] }
        }
      };
    }
    const shiftType = shiftTypeResult.shiftType;

    const softRows = staffIds.map((staffId) => ({
      staffId,
      date: dutyDate,
      startTime: shiftType.startTime,
      endTime: shiftType.endTime
    }));

    const leaveWarn = await assertLeaveSoftWarnForAllocations({
      rows: softRows,
      acknowledgedWarnings: data.acknowledgedWarnings
    });
    const weeklyOffWarn = await assertWeeklyOffSoftWarnForAllocations({
      rows: softRows,
      acknowledgedWarnings: data.acknowledgedWarnings
    });

    const otherDutyWarnings: string[] = [];
    if (!data.acknowledgedWarnings) {
      for (const staffId of staffIds) {
        const other = await assertOtherDutiesSoftWarn({
          staffId,
          dutyDate,
          acknowledgedWarnings: false
        });
        if (!other.ok) otherDutyWarnings.push(...other.softWarnings);
      }
    }

    if (!leaveWarn.ok || !weeklyOffWarn.ok || otherDutyWarnings.length > 0) {
      const softWarnings = [
        ...(!leaveWarn.ok ? leaveWarn.softWarnings : []),
        ...(!weeklyOffWarn.ok ? weeklyOffWarn.softWarnings : []),
        ...otherDutyWarnings
      ];
      return {
        success: false,
        error: {
          message: softWarnings[0] ?? 'Acknowledge warnings to continue',
          softWarnings,
          requiresAck: true
        }
      };
    }

    const useWorkingDepartment = data.useWorkingDepartment !== false;
    const createdIds: string[] = [];
    const skipped: PublicHolidayBulkCreateResult['skipped'] = [];

    for (const staffId of staffIds) {
      const result = await createPublicHolidayShift(
        {
          holidayId: data.holidayId,
          staffId,
          shiftTypeId: data.shiftTypeId,
          workedHours: data.workedHours,
          payRate: data.payRate,
          holidayAllowance: data.holidayAllowance,
          dutyLocationDepartmentId: useWorkingDepartment
            ? null
            : data.dutyLocationDepartmentId,
          dutyZoneId: data.dutyZoneId,
          dutyRoomId: data.dutyRoomId,
          grantLieuLeave: data.grantLieuLeave ?? false,
          sendToPayroll: data.sendToPayroll ?? false,
          status: data.status || 'pending_approval',
          remarks: data.remarks,
          acknowledgedWarnings: true
        },
        user
      );

      if (!result.success || !result.data?.id) {
        skipped.push({
          staffId,
          reason:
            result.error?.message ??
            'Could not create holiday shift for this staff member'
        });
        continue;
      }

      createdIds.push(result.data.id);
    }

    if (createdIds.length === 0) {
      const firstReason = skipped[0]?.reason;
      return {
        success: false,
        error: {
          message:
            firstReason ??
            'No holiday shifts created. Selected staff may already have this shift type or hit the day limit.'
        },
        data: { count: 0, ids: [], skipped }
      };
    }

    const skippedNote =
      skipped.length > 0
        ? ` ${skipped.length} skipped (already rostered or day limit).`
        : '';

    return {
      success: true,
      data: { count: createdIds.length, ids: createdIds, skipped },
      message: `${createdIds.length} holiday shift(s) created successfully.${skippedNote}`
    };
  } catch (error: any) {
    console.error('bulkCreatePublicHolidayShifts error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to bulk create holiday shifts'
      }
    };
  }
}

/* ────────────────────── UPDATE ────────────────────── */

export async function updatePublicHolidayShift(
  id: string,
  payload: PublicHolidayShiftPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: PublicHolidayShiftRecord;
  error?: {
    message?: string;
    issues?: Record<string, string[]>;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  try {
    const parsed = holidayShiftPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const existing = await prisma.rosterAllocation.findUnique({
      where: { id },
      select: {
        ...allocationSelect,
        roster: true
      }
    });
    if (!existing || !existing.holidayId) {
      return { success: false, error: { message: 'Public holiday shift record not found' } };
    }

    const data = parsed.data;

    const holiday = await prisma.holidayCalendar.findUnique({
      where: { id: data.holidayId },
      select: { id: true, date: true }
    });
    if (!holiday) {
      return { success: false, error: { message: 'Selected holiday not found in Holiday Calendar' } };
    }

    const dutyDate = dutyDateFromHoliday(holiday.date);

    const structuralChanged =
      data.staffId !== existing.staffId ||
      data.shiftTypeId !== existing.shiftTypeId ||
      data.holidayId !== existing.holidayId ||
      dutyDate.getTime() !== existing.date.getTime();

    if (structuralChanged) {
      const lock = await assertWritableAllocation(existing);
      if (!lock.ok) {
        return {
          success: false,
          error: {
            message: PUBLISHED_LOCK_MESSAGE,
            issues: { dutyDate: ['Published roster dates cannot be changed directly'] }
          }
        };
      }

      const duplicate = await prisma.rosterAllocation.findFirst({
        where: {
          staffId: data.staffId,
          date: dutyDate,
          shiftTypeId: data.shiftTypeId,
          id: { not: id }
        },
        select: { id: true }
      });
      if (duplicate) {
        return {
          success: false,
          error: {
            message:
              'This staff member already has this shift type on that holiday date',
            issues: {
              dutyDate: [
                'Duplicate shift type for the same staff/date is not allowed'
              ]
            }
          }
        };
      }

      const otherDutiesWarn = await assertOtherDutiesSoftWarn({
        staffId: data.staffId,
        dutyDate,
        excludeAllocationId: id,
        acknowledgedWarnings: data.acknowledgedWarnings
      });
      if (!otherDutiesWarn.ok) {
        return {
          success: false,
          error: {
            message: otherDutiesWarn.softWarnings[0],
            softWarnings: otherDutiesWarn.softWarnings,
            requiresAck: true
          }
        };
      }

      const snapshot = await getStaffSnapshot(data.staffId);
      if (!snapshot) return { success: false, error: { message: 'Staff member not found' } };

      const periodFrom = addDays(dutyDate, -dutyDate.getUTCDay());
      const periodTo = addDays(periodFrom, 6);

      const draftResult = await saveRosterAllocationDraft(
        {
          allocationId: id,
          staffId: data.staffId,
          shiftTypeId: data.shiftTypeId,
          rosterDate: dutyDate,
          periodFromDate: periodFrom,
          periodToDate: periodTo,
          department: snapshot.department,
          unit: snapshot.unit,
          roster: snapshot.roster,
          comments: data.remarks?.trim() ?? '',
          acknowledgedWarnings: data.acknowledgedWarnings
        },
        user,
        { holidayDuty: true }
      );
      if (!draftResult.success) {
        return {
          success: false,
          error: {
            message: draftResult.error?.message ?? 'Could not update holiday shift allocation',
            issues: draftResult.error?.issues,
            softWarnings: draftResult.error?.softWarnings,
            requiresAck: draftResult.error?.requiresAck
          }
        };
      }
    }

    const shiftTypeResult = await requireHolidayEligibleShiftType(
      data.shiftTypeId,
      { allowIfUnchangedFrom: existing.shiftTypeId }
    );
    if (!shiftTypeResult.ok) {
      return {
        success: false,
        error: {
          message: shiftTypeResult.message,
          issues: { shiftTypeId: [shiftTypeResult.message] }
        }
      };
    }
    const shiftType = shiftTypeResult.shiftType;

    const location = await resolveDutyLocationDepartment(
      data.dutyLocationDepartmentId
    );
    if (!location.ok) {
      return {
        success: false,
        error: { message: location.message, issues: location.issues }
      };
    }

    const systemLockedStatus =
      existing.status === 'published' || existing.status === 'amended';
    const nextStatus = systemLockedStatus
      ? existing.status
      : normalizePhEditableStatus(data.status);

    const auditUser = toAuditUser(user);
    await prisma.rosterAllocation.update({
      where: { id },
      data: {
        holidayId: data.holidayId,
        hours: data.workedHours ?? shiftType.durationHours ?? 0,
        payRate: data.payRate,
        holidayAllowance: data.holidayAllowance ?? 0,
        dutyLocation: location.name,
        dutyLocationDepartmentId: location.id,
        dutyZoneId: data.dutyZoneId?.trim() || null,
        dutyRoomId: data.dutyRoomId?.trim() || null,
        grantLieuLeave: data.grantLieuLeave ?? false,
        sendToPayroll: data.sendToPayroll ?? false,
        status: nextStatus,
        comments: data.remarks?.trim() ?? '',
        updatedBy: auditUser?.id
      }
    });

    const lieuSync = await syncLieuLeaveGrantForAllocation(id, user);
    if (!lieuSync.success) {
      return {
        success: false,
        error: {
          message:
            lieuSync.error?.message ??
            'Holiday shift updated but lieu leave grant failed'
        }
      };
    }

    return loadRecord(id);
  } catch (error: any) {
    console.error('updatePublicHolidayShift error:', error);
    return { success: false, error: { message: error.message || 'Failed to update holiday shift' } };
  }
}

/* ────────────────────── DELETE ────────────────────── */

export async function deletePublicHolidayShift(
  id: string,
  user?: AuditUser
): Promise<{
  success: boolean;
  message?: string;
  error?: { message?: string };
}> {
  try {
    void user;
    const allocation = await prisma.rosterAllocation.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        date: true,
        department: true,
        unit: true,
        roster: true,
        shiftRosterId: true,
        holidayId: true
      }
    });
    if (!allocation?.holidayId) {
      return { success: false, error: { message: 'Public holiday shift record not found' } };
    }

    const lock = await assertWritableAllocation(allocation);
    if (!lock.ok) {
      return { success: false, error: { message: PUBLISHED_LOCK_MESSAGE } };
    }

    await prisma.rosterAllocation.update({
      where: { id },
      data: { grantLieuLeave: false }
    });
    const lieuSync = await syncLieuLeaveGrantForAllocation(id, user);
    if (!lieuSync.success) {
      return {
        success: false,
        error: {
          message:
            lieuSync.error?.message ??
            'Cannot delete while lieu grant cannot be reversed'
        }
      };
    }

    await prisma.rosterAllocation.delete({ where: { id } });
    return { success: true, message: 'Holiday shift deleted' };
  } catch (error: any) {
    console.error('deletePublicHolidayShift error:', error);
    return { success: false, error: { message: error.message || 'Failed to delete holiday shift' } };
  }
}

export async function deletePublicHolidayShifts(
  ids: string[],
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: { deleted: number; locked: number; failed: number };
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!ids?.length) {
      return {
        success: false,
        error: { message: 'No holiday shift IDs provided' }
      };
    }

    let deleted = 0;
    let locked = 0;
    let failed = 0;

    for (const id of ids) {
      const result = await deletePublicHolidayShift(id, user);
      if (result.success) {
        deleted += 1;
        continue;
      }
      const message = result.error?.message ?? '';
      if (message === PUBLISHED_LOCK_MESSAGE || /published/i.test(message)) {
        locked += 1;
      } else {
        failed += 1;
      }
    }

    if (deleted === 0) {
      if (locked > 0 && failed === 0) {
        return {
          success: false,
          data: { deleted, locked, failed },
          error: {
            message:
              'Selected holiday shifts are published or amended. Use Roster Amendments before removing them.'
          }
        };
      }
      return {
        success: false,
        data: { deleted, locked, failed },
        error: {
          message:
            locked > 0
              ? `${locked} published/amended (use Roster Amendments); ${failed} could not be deleted.`
              : 'No holiday shifts could be deleted.'
        }
      };
    }

    if (locked > 0 || failed > 0) {
      const parts = [`${deleted} deleted`];
      if (locked > 0) {
        parts.push(
          `${locked} published/amended (use Roster Amendments)`
        );
      }
      if (failed > 0) {
        parts.push(`${failed} failed`);
      }
      return {
        success: false,
        data: { deleted, locked, failed },
        error: { message: parts.join('. ') + '.' }
      };
    }

    return {
      success: true,
      data: { deleted, locked, failed },
      message: `${deleted} holiday shift${deleted === 1 ? '' : 's'} deleted successfully`
    };
  } catch (error: any) {
    console.error('deletePublicHolidayShifts error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to delete holiday shifts'
      }
    };
  }
}

/* ────────────────────── HISTORY ────────────────────── */

const HISTORY_TITLES: Record<string, string> = {
  'shift.holiday.created': 'Holiday shift created',
  'shift.holiday.updated': 'Holiday shift updated',
  'shift.holiday.deleted': 'Holiday shift deleted'
};

export async function getPublicHolidayShiftHistory(id: string): Promise<{
  success: boolean;
  data?: PublicHolidayShiftHistoryEntry[];
  error?: { message?: string };
}> {
  try {
    const record = await prisma.rosterAllocation.findUnique({
      where: { id },
      select: { id: true, staffName: true, staffCode: true, comments: true }
    });
    if (!record) {
      return { success: false, error: { message: 'Holiday shift record not found' } };
    }

    const logs = await prisma.activityLog.findMany({
      where: { entityType: 'RosterAllocation', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 50
    });

    const withUsers = await resolveAuthUsers(
      logs.map((log) => ({
        ...log,
        createdBy: log.userId,
        updatedBy: null
      }))
    );

    const entries: PublicHolidayShiftHistoryEntry[] = withUsers.map((log) => {
      const metadata = (log.metadata ?? {}) as {
        staffName?: string;
        staffCode?: string;
      };
      const label = metadata.staffName || record.staffName;
      return {
        id: log.id,
        title: HISTORY_TITLES[log.action] ?? log.action,
        detail: `${label} (${metadata.staffCode || record.staffCode})`,
        userLabel: log.createdUser?.name || '',
        at: toIsoString(log.createdAt)
      };
    });

    return { success: true, data: entries };
  } catch (error: any) {
    console.error('getPublicHolidayShiftHistory error:', error);
    return { success: false, error: { message: error.message || 'Failed to load history' } };
  }
}

/* ────────────────────── EXPORT ────────────────────── */

export async function getPublicHolidayShiftsForExport(
  params: Omit<GetPublicHolidayShiftsParams, 'page' | 'limit'>
): Promise<{
  data: PublicHolidayShiftRecord[];
  totalRecords: number;
}> {
  try {
    const { where, empty } = await resolveHolidayListFilters(params);
    if (empty) {
      return { data: [], totalRecords: 0 };
    }
    const records = await prisma.rosterAllocation.findMany({
      where,
      select: allocationSelect,
      orderBy: [{ date: 'desc' }, { staffCode: 'asc' }]
    });

    const withUsers = await resolveAuthUsers(records);
    const mapped = withUsers.map((record) =>
      mapRecord(record, {
        createdUser: record.createdUser,
        updatedUser: record.updatedUser
      })
    );
    const startTimeById = new Map(
      withUsers.map((record) => [record.id, record.shiftType.startTime])
    );
    const data = await enrichPublicHolidayLeave(mapped, startTimeById);

    return {
      data,
      totalRecords: data.length
    };
  } catch (error) {
    console.error('getPublicHolidayShiftsForExport error:', error);
    throw new Error('Error getting data');
  }
}

/* ────────────────────── HELPERS ────────────────────── */

async function loadRecord(id: string): Promise<{
  success: boolean;
  data?: PublicHolidayShiftRecord;
  error?: { message?: string };
}> {
  const record = await prisma.rosterAllocation.findUnique({
    where: { id },
    select: allocationSelect
  });
  if (!record || !record.holidayId) {
    return { success: false, error: { message: 'Holiday shift record not found' } };
  }
  const [withUsers] = await resolveAuthUsers([record]);
  return {
    success: true,
    data: mapRecord(withUsers, {
      createdUser: withUsers.createdUser,
      updatedUser: withUsers.updatedUser
    })
  };
}
