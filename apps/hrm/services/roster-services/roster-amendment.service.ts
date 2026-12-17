'use server';

import { format, parseISO } from 'date-fns';
import { z } from 'zod';
import prisma, { Prisma } from '@/lib/prisma';
import { authPrisma } from '@archmage/db-auth';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import { resolveAuthUsers, type AuthUserSummary } from '@/lib/helpers/resolve-auth-users.helper';
import { generateRecordCode } from '@/lib/conventions/record-code-generator';
import {
  approvedLeaveHitsCoverDuty,
  assertLeaveSoftWarn,
  loadApprovedLeaveHitsByStaffInRange
} from '@/lib/helpers/roster/leave-roster-soft-warn.helper';
import { assertWeeklyOffSoftWarn } from '@/lib/helpers/roster/weekly-off-soft-warn.helper';
import { getDepartmentOptions } from '@/services/organization-services/department.service';
import { getUnitOptions } from '@/services/organization-services/unit.service';
import { getDesignationOptions } from '@/services/hr-admin-services/designation.service';
import { getStaffGradeOptions } from '@/services/hr-admin-services/staff-grade.service';
import {
  assertStaffDayShiftLimit,
  getShiftsPerPersonPerDayLimit
} from '@/lib/helpers/roster/shifts-per-person-per-day.helper';
import {
  assertDutyTimeRules,
  assertStaffCanTakeDuty
} from '@/lib/helpers/roster/roster-duty-time.helper';
import { derivedOtHours } from '@/lib/helpers/roster/roster-day-rules';
import {
  assertShiftAllowedOnHoliday,
  getCalendarHolidayOnDate
} from '@/services/roster-services/holiday-duty-rule';
import { getInstitutionName } from '@/types/institution';
import {
  isRosterAmendmentLocked,
  ROSTER_AMENDMENT_CODE_PREFIX,
  ROSTER_AMENDMENT_STATUS_OPTIONS,
  ROSTER_AMENDMENT_TYPE_OPTIONS,
  ROSTER_AMENDMENT_TYPES,
  type GetRosterAmendmentsParams,
  type RosterAmendmentAllocationLookup,
  type RosterAmendmentConflictPreview,
  type RosterAmendmentFilterOptions,
  type RosterAmendmentFormOptions,
  type RosterAmendmentHistoryEntry,
  type RosterAmendmentPayload,
  type RosterAmendmentPublishedDuty,
  type RosterAmendmentRecord,
  type RosterAmendmentSummary
} from '@/types/roster';

const AMENDMENT_TYPE_LABELS = Object.fromEntries(
  ROSTER_AMENDMENT_TYPE_OPTIONS.map((option) => [option.id, option.name])
) as Record<string, string>;

const amendmentPayloadSchema = z.object({
  staffId: z.string().min(1, 'Staff member is required'),
  dutyDate: z.coerce.date(),
  originalShiftTypeId: z.string().min(1, 'Original shift is required'),
  amendedShiftTypeId: z.string().optional().nullable(),
  amendmentType: z.enum(ROSTER_AMENDMENT_TYPES),
  swapStaffId: z.string().optional().nullable(),
  dutyLocation: z.string().optional().nullable(),
  dutyLocationDepartmentId: z.string().optional().nullable(),
  dutyUnitId: z.string().optional().nullable(),
  reason: z.string().min(1, 'Reason for amendment is required').max(500),
  remarks: z.string().max(500).optional().nullable(),
  requestedById: z.string().optional().nullable(),
  acknowledgedWarnings: z.boolean().optional()
});

/** Statuses a client may set through create/update. Approved/rejected come only from Approve/Reject. */
const EDITABLE_AMENDMENT_STATUSES = ['draft', 'pending_approval'] as const;
type EditableAmendmentStatus = (typeof EDITABLE_AMENDMENT_STATUSES)[number];

const DECISION_STATUS_MESSAGE =
  'Approved and rejected statuses cannot be set by editing. Use the Approve or Reject actions.';

function resolveAmendmentUpdateStatus(
  requested: unknown,
  existingStatus: string
):
  | { ok: true; status: EditableAmendmentStatus }
  | { ok: false; message: string } {
  if (requested === undefined || requested === null || requested === '') {
    return {
      ok: true,
      status: (EDITABLE_AMENDMENT_STATUSES as readonly string[]).includes(
        existingStatus
      )
        ? (existingStatus as EditableAmendmentStatus)
        : 'pending_approval'
    };
  }
  if (requested === 'approved' || requested === 'rejected') {
    return { ok: false, message: DECISION_STATUS_MESSAGE };
  }
  if (
    typeof requested === 'string' &&
    (EDITABLE_AMENDMENT_STATUSES as readonly string[]).includes(requested)
  ) {
    return { ok: true, status: requested as EditableAmendmentStatus };
  }
  return { ok: false, message: 'Invalid amendment status' };
}

const approveRejectSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'Select at least one amendment'),
  remarks: z.string().max(500).optional().nullable(),
  acknowledgedWarnings: z.boolean().optional()
});

const rejectAmendmentsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'Select at least one amendment'),
  remarks: z
    .string()
    .trim()
    .min(1, 'Remarks are required when rejecting')
    .max(500, 'Must be less than 500 characters')
});

function toIsoString(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function startOfDay(dateStr: string): Date {
  const d = parseISO(dateStr.slice(0, 10));
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

function toOption(value: string): { id: string; name: string } {
  return { id: value, name: value };
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return [
    ...new Set(values.map((v) => v?.trim()).filter(Boolean) as string[])
  ].sort((a, b) => a.localeCompare(b));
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

type AmendmentEntity = {
  id: string;
  code: string;
  staffId: string;
  dutyDate: Date;
  originalShiftTypeId: string;
  amendedShiftTypeId: string | null;
  amendmentType: string;
  staffCode: string;
  staffName: string;
  department: string;
  originalShiftLabel: string;
  amendedShiftLabel: string;
  swapStaffId: string | null;
  swapStaffName: string;
  dutyLocation: string;
  dutyLocationDepartmentId: string | null;
  dutyUnitId: string | null;
  reason: string;
  remarks: string;
  requestedById: string | null;
  requestedByName: string;
  decidedById: string | null;
  decidedAt: Date | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  updatedBy: string | null;
};

function mergeMasterWithLegacy(
  master: Array<{ id: string; name: string }>,
  legacyValues: Array<string | null | undefined>
): Array<{ id: string; name: string }> {
  const byId = new Map<string, { id: string; name: string }>();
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
async function resolveStaffIdsForAmendmentOrgFilters(params: {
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

async function enrichAmendmentsLeaveAndHoliday(
  records: RosterAmendmentRecord[]
): Promise<RosterAmendmentRecord[]> {
  if (!records.length) return records;

  const dates = records
    .map((row) => String(row.dutyDate ?? '').slice(0, 10))
    .filter(Boolean)
    .sort();
  const fromUtc = startOfDay(dates[0]!);
  const toUtc = startOfDay(dates[dates.length - 1]!);

  const holidayRows = await prisma.holidayCalendar.findMany({
    where: { date: { gte: fromUtc, lte: toUtc } },
    select: { date: true, name: true }
  });
  const holidayByDay: Record<string, string> = {};
  for (const row of holidayRows) {
    holidayByDay[row.date.toISOString().slice(0, 10)] = row.name;
  }

  const staffIds = [...new Set(records.map((row) => row.staffId).filter(Boolean))];
  const approvedLeaveByStaff = await loadApprovedLeaveHitsByStaffInRange({
    staffIds,
    fromDate: fromUtc,
    toDate: toUtc
  });

  return records.map((row) => {
    const dateKey = String(row.dutyDate ?? '').slice(0, 10);
    const dutyDate = startOfDay(dateKey || dates[0]!);
    return {
      ...row,
      hasApprovedLeave: approvedLeaveHitsCoverDuty({
        hits: approvedLeaveByStaff.get(row.staffId) ?? [],
        date: dutyDate
      }),
      holidayName: holidayByDay[dateKey] ?? null
    };
  });
}

function mapAmendmentRecord(
  record: AmendmentEntity,
  users?: {
    createdUser: AuthUserSummary | null;
    updatedUser: AuthUserSummary | null;
  }
): RosterAmendmentRecord {
  return {
    id: record.id,
    code: record.code,
    staffId: record.staffId,
    dutyDate: toIsoString(record.dutyDate),
    originalShiftTypeId: record.originalShiftTypeId,
    amendedShiftTypeId: record.amendedShiftTypeId,
    amendmentType: record.amendmentType,
    staffCode: record.staffCode,
    staffName: record.staffName,
    department: record.department,
    originalShiftLabel: record.originalShiftLabel,
    amendedShiftLabel: record.amendedShiftLabel,
    swapStaffId: record.swapStaffId,
    swapStaffName: record.swapStaffName,
    dutyLocation: record.dutyLocation,
    dutyLocationDepartmentId: record.dutyLocationDepartmentId ?? '',
    dutyUnitId: record.dutyUnitId ?? '',
    reason: record.reason,
    remarks: record.remarks,
    requestedById: record.requestedById,
    requestedByName: record.requestedByName,
    decidedById: record.decidedById,
    decidedAt: record.decidedAt ? toIsoString(record.decidedAt) : null,
    hasApprovedLeave: false,
    holidayName: null,
    status: record.status,
    createdAt: toIsoString(record.createdAt),
    updatedAt: toIsoString(record.updatedAt),
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    createdUser: users?.createdUser ?? null,
    updatedUser: users?.updatedUser ?? null
  };
}

async function isAllocationPublished(allocation: {
  status: string;
  date: Date;
  department: string;
  unit: string;
  roster: string;
  shiftRosterId: string;
}): Promise<boolean> {
  if (allocation.status === 'published' || allocation.status === 'amended') {
    return true;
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

  return Boolean(
    publishedPeriod && publishedPeriod.id === allocation.shiftRosterId
  );
}

type PublishedAllocationRow = {
  id: string;
  staffId: string;
  shiftTypeId: string;
  holidayId?: string | null;
  status: string;
  date: Date;
  department: string;
  unit: string;
  roster: string;
  shiftRosterId: string;
  dutyLocation: string;
  dutyLocationDepartmentId: string | null;
  dutyUnitId: string | null;
  hours: number;
  staffCode: string;
  staffName: string;
  supervisorName: string;
  shiftType: {
    id: string;
    name: string;
    chipLabel: string | null;
    startTime: string;
    endTime: string;
    durationHours: number;
  };
};

async function findPublishedAllocation(
  staffId: string,
  dutyDate: Date,
  shiftTypeId?: string | null
): Promise<PublishedAllocationRow | null> {
  const shiftFilter = shiftTypeId?.trim() || '';
  const allocation = await prisma.rosterAllocation.findFirst({
    where: {
      staffId,
      date: dutyDate,
      ...(shiftFilter ? { shiftTypeId: shiftFilter } : {})
    },
    include: {
      shiftType: {
        select: {
          id: true,
          name: true,
          chipLabel: true,
          startTime: true,
          endTime: true,
          durationHours: true
        }
      }
    },
    orderBy: [{ createdAt: 'asc' }]
  });

  if (!allocation) return null;
  const published = await isAllocationPublished(allocation);
  return published ? allocation : null;
}

async function listPublishedAllocations(
  staffId: string,
  dutyDate: Date
): Promise<PublishedAllocationRow[]> {
  const rows = await prisma.rosterAllocation.findMany({
    where: {
      staffId,
      date: dutyDate
    },
    include: {
      shiftType: {
        select: {
          id: true,
          name: true,
          chipLabel: true,
          startTime: true,
          endTime: true,
          durationHours: true
        }
      }
    },
    orderBy: [{ createdAt: 'asc' }]
  });

  const published: PublishedAllocationRow[] = [];
  for (const row of rows) {
    if (await isAllocationPublished(row)) {
      published.push(row);
    }
  }
  return published;
}

async function mapAllocationToLookup(
  allocation: PublishedAllocationRow
): Promise<RosterAmendmentPublishedDuty> {
  const placeNames = await resolvePlaceNames({
    dutyLocationDepartmentId: allocation.dutyLocationDepartmentId,
    dutyUnitId: allocation.dutyUnitId
  });

  return {
    allocationId: allocation.id,
    staffId: allocation.staffId,
    staffCode: allocation.staffCode,
    staffName: allocation.staffName,
    dutyDate: toIsoString(allocation.date),
    originalShiftTypeId: allocation.shiftTypeId,
    originalShiftLabel: formatShiftLabel(allocation.shiftType),
    startTime: allocation.shiftType.startTime,
    endTime: allocation.shiftType.endTime,
    department: allocation.department,
    unit: allocation.unit ?? '',
    roster: allocation.roster ?? '',
    dutyLocation: allocation.dutyLocation ?? '',
    dutyLocationDepartmentId: allocation.dutyLocationDepartmentId ?? '',
    dutyLocationDepartmentName: placeNames.dutyLocationDepartmentName,
    dutyUnitId: allocation.dutyUnitId ?? '',
    dutyUnitName: placeNames.dutyUnitName,
    supervisorName: allocation.supervisorName ?? '',
    status: allocation.status
  };
}

async function resolveRequesterName(requestedById?: string | null): Promise<string> {
  if (!requestedById) return '';
  const user = await authPrisma.user.findUnique({
    where: { id: requestedById },
    select: { name: true }
  });
  return user?.name ?? '';
}

async function resolveShiftLabel(shiftTypeId?: string | null): Promise<string> {
  if (!shiftTypeId) return '';
  const shiftType = await prisma.shiftType.findUnique({
    where: { id: shiftTypeId },
    select: {
      name: true,
      chipLabel: true,
      startTime: true,
      endTime: true
    }
  });
  if (!shiftType) return '';
  return formatShiftLabel(shiftType);
}

function amendmentRequiresAmendedShift(type: string): boolean {
  return ['shift_change', 'extra_duty'].includes(type);
}

/** Staff replacement and shift swap both store the partner in `swapStaffId`. */
function amendmentRequiresSwapStaff(type: string): boolean {
  return type === 'staff_replacement' || type === 'shift_swap';
}

function amendmentRequiresDutyLocation(type: string): boolean {
  return type === 'location_change';
}

function parseInstitutionId(value: string | null | undefined): number | null {
  if (!value?.trim()) return null;
  if (value === 'ruhunu_hospitals') return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 3 ? parsed : null;
}

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

/** Returns the department name for a department id; other values are returned unchanged. */
async function resolveRosterDepartmentName(value: string): Promise<string> {
  const trimmed = value.trim();
  if (!trimmed || !OBJECT_ID_PATTERN.test(trimmed)) return trimmed;
  const department = await prisma.department.findUnique({
    where: { id: trimmed },
    select: { name: true }
  });
  return department?.name?.trim() || trimmed;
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
      message: 'Selected duty department was not found or is unpublished',
      issues: {
        dutyLocationDepartmentId: ['Select a published department']
      }
    };
  }
  return { ok: true, id: department.id, name: department.name };
}

async function resolveDutyUnit(
  unitId: string | null | undefined,
  departmentId: string | null
): Promise<
  | { ok: true; id: string | null }
  | { ok: false; message: string; issues?: Record<string, string[]> }
> {
  const id = unitId?.trim() || '';
  if (!id) return { ok: true, id: null };

  const unit = await prisma.unit.findUnique({
    where: { id },
    select: { id: true, departmentId: true, status: true }
  });
  if (!unit || unit.status !== 1) {
    return {
      ok: false,
      message: 'Duty unit not found or unpublished',
      issues: { dutyUnitId: ['Select a published unit'] }
    };
  }
  if (departmentId && unit.departmentId !== departmentId) {
    return {
      ok: false,
      message: 'Unit does not belong to the selected duty department',
      issues: { dutyUnitId: ['Select a unit in the chosen department'] }
    };
  }
  return { ok: true, id: unit.id };
}

async function resolvePlaceNames(input: {
  dutyLocationDepartmentId?: string | null;
  dutyUnitId?: string | null;
}): Promise<{
  dutyLocationDepartmentName: string;
  dutyUnitName: string;
}> {
  const [department, unit] = await Promise.all([
    input.dutyLocationDepartmentId
      ? prisma.department.findUnique({
          where: { id: input.dutyLocationDepartmentId },
          select: { name: true }
        })
      : Promise.resolve(null),
    input.dutyUnitId
      ? prisma.unit.findUnique({
          where: { id: input.dutyUnitId },
          select: { name: true, code: true }
        })
      : Promise.resolve(null)
  ]);

  return {
    dutyLocationDepartmentName: department?.name ?? '',
    dutyUnitName: unit
      ? unit.code
        ? `${unit.code} — ${unit.name}`
        : unit.name
      : ''
  };
}

async function resolveShiftTimes(shiftTypeId?: string | null): Promise<{
  startTime: string;
  endTime: string;
}> {
  if (!shiftTypeId) return { startTime: '', endTime: '' };
  const shiftType = await prisma.shiftType.findUnique({
    where: { id: shiftTypeId },
    select: { startTime: true, endTime: true }
  });
  return {
    startTime: shiftType?.startTime ?? '',
    endTime: shiftType?.endTime ?? ''
  };
}

async function assertAmendmentSoftWarns(input: {
  staffId: string;
  swapStaffId?: string | null;
  dutyDate: Date;
  acknowledgedWarnings?: boolean;
  amendmentType: string;
  startTime?: string | null;
  endTime?: string | null;
}): Promise<
  | { ok: true }
  | {
      ok: false;
      message: string;
      softWarnings: string[];
      requiresAck: true;
    }
> {
  if (input.acknowledgedWarnings) return { ok: true };

  const softWarnings: string[] = [];
  const primaryLeave = await assertLeaveSoftWarn({
    staffId: input.staffId,
    date: input.dutyDate,
    startTime: input.startTime,
    acknowledgedWarnings: false
  });
  if (!primaryLeave.ok) softWarnings.push(...primaryLeave.softWarnings);

  const primaryWeekly = await assertWeeklyOffSoftWarn({
    staffId: input.staffId,
    date: input.dutyDate,
    startTime: input.startTime,
    acknowledgedWarnings: false
  });
  if (!primaryWeekly.ok) softWarnings.push(...primaryWeekly.softWarnings);

  if (
    input.swapStaffId &&
    (input.amendmentType === 'shift_swap' ||
      input.amendmentType === 'staff_replacement')
  ) {
    const partnerLeave = await assertLeaveSoftWarn({
      staffId: input.swapStaffId,
      date: input.dutyDate,
      startTime: input.startTime,
      acknowledgedWarnings: false,
      staffLabel: 'Partner staff'
    });
    if (!partnerLeave.ok) softWarnings.push(...partnerLeave.softWarnings);

    const partnerWeekly = await assertWeeklyOffSoftWarn({
      staffId: input.swapStaffId,
      date: input.dutyDate,
      startTime: input.startTime,
      acknowledgedWarnings: false,
      staffLabel: 'Partner staff'
    });
    if (!partnerWeekly.ok) softWarnings.push(...partnerWeekly.softWarnings);
  }

  if (softWarnings.length === 0) return { ok: true };

  return {
    ok: false,
    message: softWarnings[0] ?? 'Acknowledge warnings to continue',
    softWarnings,
    requiresAck: true
  };
}

async function resolveReplacementStaffLabel(
  staffId?: string | null
): Promise<string> {
  if (!staffId) return '';
  const staff = await prisma.staff.findUnique({
    where: { id: staffId },
    select: { name: true, code: true }
  });
  if (!staff) return '';
  return staff.code ? `${staff.name} (${staff.code})` : (staff.name ?? '');
}

async function getStaffSnapshot(staffId: string): Promise<{
  staffCode: string;
  staffName: string;
  department: string;
  unit: string;
  roster: string;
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
    employment?: { department?: string; roster?: string };
  } | null)?.employment;
  return {
    staffCode: staff.code ?? '',
    staffName: staff.name ?? '',
    department:
      staff.shiftAssignments[0]?.department?.trim() ||
      employment?.department?.trim() ||
      '',
    unit: staff.shiftAssignments[0]?.unit?.trim() || '',
    roster: employment?.roster?.trim() || ''
  };
}

function buildAmendmentWhere(
  params: GetRosterAmendmentsParams,
  orgStaffIds?: string[] | null
): Prisma.RosterAmendmentWhereInput {
  const where: Prisma.RosterAmendmentWhereInput = {};

  const amendmentNo = params.amendmentNo?.trim() || params.search?.trim();
  if (amendmentNo) {
    where.code = { contains: amendmentNo, mode: 'insensitive' };
  }

  const staffQ = params.staffSearch?.trim();
  if (staffQ) {
    where.OR = [
      { staffCode: { contains: staffQ, mode: 'insensitive' } },
      { staffName: { contains: staffQ, mode: 'insensitive' } }
    ];
  }

  if (params.staffId) {
    where.staffId = params.staffId;
  } else if (orgStaffIds) {
    where.staffId = { in: orgStaffIds };
  }
  if (params.department) where.department = params.department;
  if (params.unit) where.dutyUnitId = params.unit;
  if (params.amendmentType) where.amendmentType = params.amendmentType;
  if (params.status) where.status = params.status;
  if (params.requestedById) where.requestedById = params.requestedById;

  if (params.fromDate || params.toDate) {
    where.dutyDate = {};
    if (params.fromDate) {
      where.dutyDate.gte = startOfDay(params.fromDate);
    }
    if (params.toDate) {
      where.dutyDate.lte = startOfDay(params.toDate);
    }
  }

  return where;
}

export async function getRosterAmendments(
  params: GetRosterAmendmentsParams
): Promise<{
  success: boolean;
  data?: { records: RosterAmendmentRecord[]; totalRecords: number };
  message?: string;
  error?: { message?: string };
}> {
  try {
    const pageSize = Math.min(
      Number.parseInt(params.limit || '10', 10) || 10,
      100
    );
    const pageNum = Math.max(Number.parseInt(params.page || '1', 10), 1);
    const skip = (pageNum - 1) * pageSize;
    const orgStaffIds = await resolveStaffIdsForAmendmentOrgFilters({
      designation: params.designation,
      staffGrade: params.staffGrade
    });
    if (orgStaffIds && orgStaffIds.length === 0) {
      return {
        success: true,
        data: { records: [], totalRecords: 0 },
        message: 'Roster amendments loaded'
      };
    }
    const where = buildAmendmentWhere(params, orgStaffIds);

    const [records, totalRecords] = await Promise.all([
      prisma.rosterAmendment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize
      }),
      prisma.rosterAmendment.count({ where })
    ]);

    const withUsers = await resolveAuthUsers(records);
    const mapped = withUsers.map((record) =>
      mapAmendmentRecord(record, {
        createdUser: record.createdUser,
        updatedUser: record.updatedUser
      })
    );
    const enriched = await enrichAmendmentsLeaveAndHoliday(mapped);
    return {
      success: true,
      data: {
        records: enriched,
        totalRecords
      },
      message: 'Roster amendments loaded'
    };
  } catch (error: any) {
    console.error('getRosterAmendments error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load roster amendments' }
    };
  }
}

export async function getRosterAmendmentSummary(): Promise<{
  success: boolean;
  data?: RosterAmendmentSummary;
  error?: { message?: string };
}> {
  try {
    const [totalAmendments, pendingApproval, approved, rejected] =
      await Promise.all([
        prisma.rosterAmendment.count(),
        prisma.rosterAmendment.count({
          where: { status: { in: ['draft', 'pending_approval'] } }
        }),
        prisma.rosterAmendment.count({ where: { status: 'approved' } }),
        prisma.rosterAmendment.count({ where: { status: 'rejected' } })
      ]);

    return {
      success: true,
      data: { totalAmendments, pendingApproval, approved, rejected }
    };
  } catch (error: any) {
    console.error('getRosterAmendmentSummary error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load amendment summary' }
    };
  }
}

export async function getRosterAmendmentFilterOptions(): Promise<{
  success: boolean;
  data?: RosterAmendmentFilterOptions;
  error?: { message?: string };
}> {
  try {
    const [
      departments,
      requesterIds,
      departmentMaster,
      unitMaster,
      designationMaster,
      staffGradeMaster,
      assignmentRows,
      staffRows
    ] = await Promise.all([
      prisma.rosterAmendment.findMany({
        select: { department: true },
        distinct: ['department']
      }),
      prisma.rosterAmendment.findMany({
        where: { requestedById: { not: null } },
        select: { requestedById: true, requestedByName: true },
        distinct: ['requestedById']
      }),
      getDepartmentOptions(),
      getUnitOptions(),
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

    const users =
      requesterIds.length > 0
        ? await authPrisma.user.findMany({
            where: {
              id: {
                in: requesterIds
                  .map((row) => row.requestedById)
                  .filter(Boolean) as string[]
              }
            },
            select: { id: true, name: true }
          })
        : [];

    const requesterMap = new Map(users.map((user) => [user.id, user.name]));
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
        departments: mergeMasterWithLegacy(
          departmentMaster.data ?? [],
          departments.map((row) => row.department)
        ),
        units: unitMaster.data ?? [],
        designations: mergeMasterWithLegacy(
          designationMaster.data ?? [],
          legacyDesignations
        ),
        staffGrades: mergeMasterWithLegacy(
          staffGradeMaster.data ?? [],
          legacyGrades
        ),
        amendmentTypes: ROSTER_AMENDMENT_TYPE_OPTIONS,
        statuses: ROSTER_AMENDMENT_STATUS_OPTIONS,
        requesters: requesterIds
          .filter((row) => row.requestedById)
          .map((row) => ({
            id: row.requestedById as string,
            name:
              requesterMap.get(row.requestedById as string) ||
              row.requestedByName ||
              (row.requestedById as string)
          }))
      }
    };
  } catch (error: any) {
    console.error('getRosterAmendmentFilterOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load filter options' }
    };
  }
}

export async function getRosterAmendmentFormOptions(): Promise<{
  success: boolean;
  data?: RosterAmendmentFormOptions;
  error?: { message?: string };
}> {
  try {
    const [
      allocations,
      shiftTypes,
      users,
      replacementStaffRecords,
      departments,
      units
    ] = await Promise.all([
      prisma.rosterAllocation.findMany({
        where: { status: { in: ['published', 'amended'] } },
        select: {
          staffId: true,
          staffCode: true,
          staffName: true,
          department: true,
          shiftTypeId: true,
          shiftType: {
            select: {
              name: true,
              chipLabel: true,
              startTime: true,
              endTime: true
            }
          }
        },
        orderBy: { staffCode: 'asc' }
      }),
      prisma.shiftType.findMany({
        where: { status: 'active' },
        orderBy: { name: 'asc' },
        select: { id: true, name: true }
      }),
      authPrisma.user.findMany({
        where: { status: 1 },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
        take: 200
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
            select: { department: true },
            take: 1,
            orderBy: { effectiveFrom: 'desc' }
          }
        }
      }),
      prisma.department.findMany({
        where: { status: 1 },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, institution: true }
      }),
      prisma.unit.findMany({
        where: { status: 1 },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, code: true, departmentId: true }
      })
    ]);

    const departmentById = new Map(
      departments.map((d) => [d.id, d] as const)
    );
    const departmentsByNameInstitution = new Map(
      departments.map(
        (d) => [`${d.institution}::${d.name.trim().toLowerCase()}`, d] as const
      )
    );

    const institutionByStaffId = new Map<string, string>();
    for (const staff of replacementStaffRecords) {
      const employment = (
        staff.employmentDetails as {
          employment?: { institution?: string };
        } | null
      )?.employment;
      const institutionNum = parseInstitutionId(employment?.institution);
      institutionByStaffId.set(
        staff.id,
        institutionNum != null ? String(institutionNum) : ''
      );
    }

    const staffMap = new Map<
      string,
      {
        id: string;
        name: string;
        staffCode: string;
        department: string;
        institutionId: string;
        originalShiftTypeId: string;
        originalShiftLabel: string;
      }
    >();

    for (const allocation of allocations) {
      if (staffMap.has(allocation.staffId)) continue;
      staffMap.set(allocation.staffId, {
        id: allocation.staffId,
        name: `${allocation.staffName} (${allocation.staffCode})`,
        staffCode: allocation.staffCode,
        department: allocation.department,
        institutionId: institutionByStaffId.get(allocation.staffId) ?? '',
        originalShiftTypeId: allocation.shiftTypeId,
        originalShiftLabel: formatShiftLabel(allocation.shiftType)
      });
    }

    return {
      success: true,
      data: {
        staff: [...staffMap.values()],
        replacementStaff: replacementStaffRecords.map((record) => {
          const employment = (
            record.employmentDetails as {
              employment?: {
                institution?: string;
                department?: string;
                roster?: string;
              };
            } | null
          )?.employment;
          const institutionNum = parseInstitutionId(employment?.institution);
          const institutionId =
            institutionNum != null ? String(institutionNum) : '';
          const rawDept = employment?.department?.trim() || '';
          const byId = rawDept ? departmentById.get(rawDept) : undefined;
          const byName =
            !byId && rawDept && institutionNum != null
              ? departmentsByNameInstitution.get(
                  `${institutionNum}::${rawDept.toLowerCase()}`
                )
              : undefined;
          const workingDept = byId || byName;
          const assignmentDept =
            record.shiftAssignments[0]?.department?.trim() || '';
          const assignmentDeptRow = assignmentDept
            ? departmentById.get(assignmentDept) ||
              (institutionNum != null
                ? departmentsByNameInstitution.get(
                    `${institutionNum}::${assignmentDept.toLowerCase()}`
                  )
                : undefined)
            : undefined;

          return {
            id: record.id,
            name: record.code
              ? `${record.name} (${record.code})`
              : (record.name ?? ''),
            staffCode: record.code ?? '',
            institutionId,
            institutionName:
              institutionNum != null ? getInstitutionName(institutionNum) : '',
            workingDepartmentName:
              workingDept?.name ||
              assignmentDeptRow?.name ||
              assignmentDept ||
              '',
            roster: employment?.roster?.trim() || ''
          };
        }),
        shiftTypes: shiftTypes.map((row) => ({ id: row.id, name: row.name })),
        amendmentTypes: ROSTER_AMENDMENT_TYPE_OPTIONS,
        statuses: ROSTER_AMENDMENT_STATUS_OPTIONS,
        requesters: users.map((user) => ({ id: user.id, name: user.name })),
        departments: departments.map((d) => ({
          id: d.id,
          name: d.name,
          institutionId: String(d.institution)
        })),
        units: units.map((u) => ({
          id: u.id,
          name: u.code ? `${u.code} — ${u.name}` : u.name,
          departmentId: u.departmentId
        }))
      }
    };
  } catch (error: any) {
    console.error('getRosterAmendmentFormOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load form options' }
    };
  }
}

export async function lookupPublishedAllocationForAmendment(
  staffId: string,
  dutyDate: Date | string,
  shiftTypeId?: string | null
): Promise<{
  success: boolean;
  data?: RosterAmendmentAllocationLookup;
  error?: { message?: string };
}> {
  try {
    const date =
      dutyDate instanceof Date ? dutyDate : startOfDay(String(dutyDate));
    const allocation = await findPublishedAllocation(
      staffId,
      date,
      shiftTypeId
    );
    if (!allocation) {
      return {
        success: true,
        data: null
      };
    }

    return {
      success: true,
      data: await mapAllocationToLookup(allocation)
    };
  } catch (error: any) {
    console.error('lookupPublishedAllocationForAmendment error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to lookup allocation' }
    };
  }
}

export async function listPublishedAllocationsForAmendment(
  staffId: string,
  dutyDate: Date | string
): Promise<{
  success: boolean;
  data?: RosterAmendmentPublishedDuty[];
  error?: { message?: string };
}> {
  try {
    const date =
      dutyDate instanceof Date ? dutyDate : startOfDay(String(dutyDate));
    const rows = await listPublishedAllocations(staffId, date);
    const data = await Promise.all(rows.map((row) => mapAllocationToLookup(row)));
    return { success: true, data };
  } catch (error: any) {
    console.error('listPublishedAllocationsForAmendment error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to list published duties' }
    };
  }
}

export async function getRosterAmendmentConflictPreview(input: {
  staffId: string;
  dutyDate: Date | string;
  shiftTypeId?: string | null;
  excludeAllocationId?: string | null;
  /**
   * `mutate` (default) — hard-block same type / day limit / overlap (add or change).
   * `info` — browse-only remaining duties (Duty Cancellation); never blocks save.
   */
  mode?: 'mutate' | 'info';
}): Promise<{
  success: boolean;
  data?: RosterAmendmentConflictPreview;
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

    const dutyDate =
      input.dutyDate instanceof Date
        ? input.dutyDate
        : startOfDay(String(input.dutyDate));
    const shiftTypeId = input.shiftTypeId?.trim() || '';
    const excludeId = input.excludeAllocationId?.trim() || null;
    const mode = input.mode === 'info' ? 'info' : 'mutate';

    const snapshot = await getStaffSnapshot(staffId);
    const { limit } = await getShiftsPerPersonPerDayLimit(snapshot?.roster);
    const candidate =
      mode === 'mutate' && shiftTypeId
        ? await prisma.shiftType.findUnique({
            where: { id: shiftTypeId },
            select: { startTime: true, endTime: true }
          })
        : null;
    const dayLimit =
      mode === 'mutate'
        ? await assertStaffDayShiftLimit({
            staffId,
            date: dutyDate,
            startTime: candidate?.startTime,
            rosterCode: snapshot?.roster,
            excludeAllocationId: excludeId,
            issueField: 'dutyDate'
          })
        : { ok: true as const, message: '', limit, existingCount: 0 };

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
      shiftTypeId && allocations.some((row) => row.shiftTypeId === shiftTypeId)
    );

    let blocksSave = false;
    let blockReason: string | null = null;
    let infoMessage: string | null = null;

    if (mode === 'info') {
      if (allocations.length > 0) {
        const labels = allocations
          .map((row) => `${row.shiftLabel} (${row.startTime}–${row.endTime})`)
          .join('; ');
        infoMessage = `After cancel, still rostered that day: ${labels}.`;
      } else {
        infoMessage = 'This is the only published duty for this staff on that date.';
      }
    } else {
      let timeOverlap = false;
      let timeMessage: string | null = null;
      if (candidate?.startTime && candidate?.endTime) {
        const timeRules = await assertDutyTimeRules({
          staffId,
          civilDate: dutyDate,
          startTime: candidate.startTime,
          endTime: candidate.endTime,
          excludeAllocationId: excludeId
        });
        timeOverlap = !timeRules.ok;
        timeMessage = timeRules.ok ? null : timeRules.message;
      }

      if (sameShiftTypeExists) {
        blocksSave = true;
        blockReason =
          'This staff member already has this shift type on the selected date.';
      } else if (!dayLimit.ok) {
        blocksSave = true;
        blockReason = dayLimit.message;
      } else if (timeOverlap) {
        blocksSave = true;
        blockReason = timeMessage;
      } else if (allocations.length > 0) {
        const labels = allocations
          .map((row) => `${row.shiftLabel} (${row.startTime}–${row.endTime})`)
          .join('; ');
        infoMessage = `Also rostered that day: ${labels}. Day limit ${limit} (currently ${allocations.length}).`;
      }
    }

    return {
      success: true,
      data: {
        allocations,
        sameShiftTypeExists,
        dayLimit: limit,
        existingCount: allocations.length,
        dayLimitReached: mode === 'mutate' ? !dayLimit.ok : false,
        blocksSave,
        blockReason,
        infoMessage
      }
    };
  } catch (error: any) {
    console.error('getRosterAmendmentConflictPreview error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to check amendment conflicts' }
    };
  }
}

async function createAmendmentRecord(
  payload: RosterAmendmentPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: RosterAmendmentRecord;
  error?: {
    message?: string;
    issues?: Record<string, string[]>;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  const parsed = amendmentPayloadSchema.safeParse(payload);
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
  const dutyDate = startOfDay(format(data.dutyDate, 'yyyy-MM-dd'));
  const auditUser = toAuditUser(user);

  if (amendmentRequiresAmendedShift(data.amendmentType) && !data.amendedShiftTypeId) {
    return {
      success: false,
      error: {
        message: 'Amended shift is required for this amendment type',
        issues: { amendedShiftTypeId: ['Amended shift is required'] }
      }
    };
  }

  if (amendmentRequiresSwapStaff(data.amendmentType)) {
    if (!data.swapStaffId) {
      return {
        success: false,
        error: {
          message:
            data.amendmentType === 'shift_swap'
              ? 'Swap partner is required for shift swap'
              : 'Replacement staff is required for staff replacement',
          issues: { swapStaffId: ['This field is required'] }
        }
      };
    }
    if (data.swapStaffId === data.staffId) {
      return {
        success: false,
        error: {
          message: 'Partner staff must be different from the selected staff',
          issues: {
            swapStaffId: ['Must be different from the selected staff']
          }
        }
      };
    }
  }

  let resolvedLocationId: string | null = null;
  let resolvedLocationName = '';
  let resolvedUnitId: string | null = null;

  if (amendmentRequiresDutyLocation(data.amendmentType)) {
    if (!data.dutyLocationDepartmentId?.trim()) {
      return {
        success: false,
        error: {
          message: 'Duty department is required for location change',
          issues: {
            dutyLocationDepartmentId: ['Select a duty department']
          }
        }
      };
    }
    const location = await resolveDutyLocationDepartment(
      data.dutyLocationDepartmentId
    );
    if (!location.ok) {
      return {
        success: false,
        error: { message: location.message, issues: location.issues }
      };
    }
    const dutyUnit = await resolveDutyUnit(data.dutyUnitId, location.id);
    if (!dutyUnit.ok) {
      return {
        success: false,
        error: { message: dutyUnit.message, issues: dutyUnit.issues }
      };
    }
    resolvedLocationId = location.id;
    resolvedLocationName = location.name;
    resolvedUnitId = dutyUnit.id;
  }

  if (data.amendmentType === 'staff_replacement') {
    data.amendedShiftTypeId = data.originalShiftTypeId;
  }

  if (data.amendmentType === 'duty_cancellation' || data.amendmentType === 'location_change') {
    data.amendedShiftTypeId = null;
  }

  if (data.amendmentType === 'shift_swap') {
    if (!data.amendedShiftTypeId?.trim()) {
      return {
        success: false,
        error: {
          message: 'Select the partner duty to swap with',
          issues: { amendedShiftTypeId: ['Select the partner duty'] }
        }
      };
    }
    const partnerAllocation = await findPublishedAllocation(
      data.swapStaffId!,
      dutyDate,
      data.amendedShiftTypeId
    );
    if (!partnerAllocation) {
      return {
        success: false,
        error: {
          message: 'Partner staff has no published duty with the selected shift',
          issues: { amendedShiftTypeId: ['Select a published partner duty'] }
        }
      };
    }
  }

  const allocation = await findPublishedAllocation(
    data.staffId,
    dutyDate,
    data.amendmentType === 'extra_duty' ? null : data.originalShiftTypeId
  );
  if (!allocation && data.amendmentType !== 'extra_duty') {
    return {
      success: false,
      error: {
        message:
          data.amendmentType === 'duty_cancellation'
            ? 'Select a published duty to cancel for this staff and date'
            : 'Select a published duty for this staff and date',
        issues: {
          originalShiftTypeId:
            data.amendmentType === 'duty_cancellation'
              ? ['Select the shift to cancel']
              : ['Select the published duty']
        }
      }
    };
  }

  if (
    data.amendmentType === 'extra_duty' &&
    !allocation &&
    data.amendedShiftTypeId
  ) {
    data.originalShiftTypeId = data.amendedShiftTypeId;
  }

  if (
    allocation &&
    data.amendmentType !== 'extra_duty' &&
    allocation.shiftTypeId !== data.originalShiftTypeId
  ) {
    return {
      success: false,
      error: {
        message: 'Original shift does not match the published roster cell',
        issues: { originalShiftTypeId: ['Original shift mismatch'] }
      }
    };
  }

  const staff = await prisma.staff.findUnique({
    where: { id: data.staffId },
    select: { code: true, name: true }
  });
  if (!staff) {
    return {
      success: false,
      error: { message: 'Staff member not found' }
    };
  }

  const softWarnShiftId =
    data.amendmentType === 'extra_duty' || data.amendmentType === 'shift_change'
      ? data.amendedShiftTypeId || data.originalShiftTypeId
      : data.originalShiftTypeId;
  const softWarnTimes = await resolveShiftTimes(softWarnShiftId);
  const softWarn = await assertAmendmentSoftWarns({
    staffId: data.staffId,
    swapStaffId: data.swapStaffId,
    dutyDate,
    acknowledgedWarnings: data.acknowledgedWarnings,
    amendmentType: data.amendmentType,
    startTime: softWarnTimes.startTime,
    endTime: softWarnTimes.endTime
  });
  if (!softWarn.ok) {
    return {
      success: false,
      error: {
        message: softWarn.message,
        softWarnings: softWarn.softWarnings,
        requiresAck: true
      }
    };
  }

  const generated = await generateRecordCode(ROSTER_AMENDMENT_CODE_PREFIX);
  if (!generated.success) {
    return {
      success: false,
      error: { message: 'Failed to generate amendment code. Please try again.' }
    };
  }

  const [originalShiftLabel, amendedShiftLabel, requestedByName, swapStaffName] =
    await Promise.all([
      data.amendmentType === 'extra_duty' && !allocation
        ? Promise.resolve('—')
        : resolveShiftLabel(data.originalShiftTypeId),
      data.amendmentType === 'staff_replacement'
        ? resolveReplacementStaffLabel(data.swapStaffId)
        : data.amendmentType === 'shift_swap'
          ? resolveShiftLabel(data.amendedShiftTypeId)
          : data.amendmentType === 'duty_cancellation'
            ? Promise.resolve('—')
            : data.amendmentType === 'location_change'
              ? Promise.resolve(resolvedLocationName || '—')
              : resolveShiftLabel(data.amendedShiftTypeId),
      resolveRequesterName(data.requestedById),
      resolveReplacementStaffLabel(data.swapStaffId)
    ]);

  const created = await prisma.rosterAmendment.create({
    data: {
      code: generated.code,
      staffId: data.staffId,
      dutyDate,
      originalShiftTypeId: data.originalShiftTypeId,
      amendedShiftTypeId: data.amendedShiftTypeId ?? null,
      amendmentType: data.amendmentType,
      staffCode: staff.code ?? '',
      staffName: staff.name ?? '',
      department: allocation?.department ?? '',
      originalShiftLabel,
      amendedShiftLabel,
      swapStaffId: data.swapStaffId ?? null,
      swapStaffName,
      dutyLocation: resolvedLocationName || data.dutyLocation?.trim() || '',
      dutyLocationDepartmentId: resolvedLocationId,
      dutyUnitId: resolvedUnitId,
      reason: data.reason.trim(),
      remarks: data.remarks?.trim() ?? '',
      requestedById: data.requestedById ?? null,
      requestedByName,
      // Client status is ignored: only Approve/Reject may set decision statuses.
      status: 'pending_approval',
      createdBy: auditUser?.id,
      updatedBy: auditUser?.id
    }
  });

  const [withUsers] = await resolveAuthUsers([created]);
  return {
    success: true,
    data: mapAmendmentRecord(withUsers, {
      createdUser: withUsers.createdUser,
      updatedUser: withUsers.updatedUser
    })
  };
}

export async function createRosterAmendment(
  payload: RosterAmendmentPayload,
  user?: AuditUser
) {
  return createAmendmentRecord(payload, user);
}

export async function updateRosterAmendment(
  id: string,
  payload: Partial<RosterAmendmentPayload>,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: RosterAmendmentRecord;
  message?: string;
  error?: {
    message?: string;
    issues?: Record<string, string[]>;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  try {
    const existing = await prisma.rosterAmendment.findUnique({ where: { id } });
    if (!existing) {
      return { success: false, error: { message: 'Roster amendment not found' } };
    }
    if (isRosterAmendmentLocked(existing.status)) {
      return {
        success: false,
        error: { message: 'Approved and rejected amendments cannot be edited' }
      };
    }

    const merged: RosterAmendmentPayload = {
      staffId: payload.staffId ?? existing.staffId,
      dutyDate: payload.dutyDate ?? existing.dutyDate,
      originalShiftTypeId:
        payload.originalShiftTypeId ?? existing.originalShiftTypeId,
      amendedShiftTypeId:
        payload.amendedShiftTypeId !== undefined
          ? payload.amendedShiftTypeId
          : existing.amendedShiftTypeId,
      amendmentType: payload.amendmentType ?? existing.amendmentType,
      swapStaffId:
        payload.swapStaffId !== undefined
          ? payload.swapStaffId
          : existing.swapStaffId,
      dutyLocation:
        payload.dutyLocation !== undefined
          ? payload.dutyLocation
          : existing.dutyLocation,
      dutyLocationDepartmentId:
        payload.dutyLocationDepartmentId !== undefined
          ? payload.dutyLocationDepartmentId
          : existing.dutyLocationDepartmentId,
      dutyUnitId:
        payload.dutyUnitId !== undefined
          ? payload.dutyUnitId
          : existing.dutyUnitId,
      reason: payload.reason ?? existing.reason,
      remarks: payload.remarks !== undefined ? payload.remarks : existing.remarks,
      requestedById:
        payload.requestedById !== undefined
          ? payload.requestedById
          : existing.requestedById,
      acknowledgedWarnings: payload.acknowledgedWarnings
    };

    const nextStatus = resolveAmendmentUpdateStatus(
      payload.status,
      existing.status
    );
    if (!nextStatus.ok) {
      return {
        success: false,
        error: {
          message: nextStatus.message,
          issues: { status: [nextStatus.message] }
        }
      };
    }

    const parsed = amendmentPayloadSchema.safeParse(merged);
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
    if (amendmentRequiresAmendedShift(data.amendmentType) && !data.amendedShiftTypeId) {
      return {
        success: false,
        error: {
          message: 'Amended shift is required for this amendment type',
          issues: { amendedShiftTypeId: ['Amended shift is required'] }
        }
      };
    }
    if (amendmentRequiresSwapStaff(data.amendmentType)) {
      if (!data.swapStaffId) {
        return {
          success: false,
          error: {
            message:
              data.amendmentType === 'shift_swap'
                ? 'Swap partner is required for shift swap'
                : 'Replacement staff is required for staff replacement',
            issues: { swapStaffId: ['This field is required'] }
          }
        };
      }
      if (data.swapStaffId === data.staffId) {
        return {
          success: false,
          error: {
            message: 'Partner staff must be different from the selected staff',
            issues: {
              swapStaffId: ['Must be different from the selected staff']
            }
          }
        };
      }
    }
    let resolvedLocationId: string | null = null;
    let resolvedLocationName = '';
    let resolvedUnitId: string | null = null;

    if (amendmentRequiresDutyLocation(data.amendmentType)) {
      if (!data.dutyLocationDepartmentId?.trim()) {
        return {
          success: false,
          error: {
            message: 'Duty department is required for location change',
            issues: {
              dutyLocationDepartmentId: ['Select a duty department']
            }
          }
        };
      }
      const location = await resolveDutyLocationDepartment(
        data.dutyLocationDepartmentId
      );
      if (!location.ok) {
        return {
          success: false,
          error: { message: location.message, issues: location.issues }
        };
      }
      const dutyUnit = await resolveDutyUnit(data.dutyUnitId, location.id);
      if (!dutyUnit.ok) {
        return {
          success: false,
          error: { message: dutyUnit.message, issues: dutyUnit.issues }
        };
      }
      resolvedLocationId = location.id;
      resolvedLocationName = location.name;
      resolvedUnitId = dutyUnit.id;
    }

    if (data.amendmentType === 'staff_replacement') {
      data.amendedShiftTypeId = data.originalShiftTypeId;
    }
    if (
      data.amendmentType === 'duty_cancellation' ||
      data.amendmentType === 'location_change'
    ) {
      data.amendedShiftTypeId = null;
    }
    const dutyDate = startOfDay(format(data.dutyDate, 'yyyy-MM-dd'));
    const auditUser = toAuditUser(user);

    if (data.amendmentType === 'shift_swap') {
      if (!data.amendedShiftTypeId?.trim()) {
        return {
          success: false,
          error: {
            message: 'Select the partner duty to swap with',
            issues: { amendedShiftTypeId: ['Select the partner duty'] }
          }
        };
      }
      const partnerAllocation = await findPublishedAllocation(
        data.swapStaffId!,
        dutyDate,
        data.amendedShiftTypeId
      );
      if (!partnerAllocation) {
        return {
          success: false,
          error: {
            message:
              'Partner staff has no published duty with the selected shift',
            issues: { amendedShiftTypeId: ['Select a published partner duty'] }
          }
        };
      }
    }

    const allocation = await findPublishedAllocation(
      data.staffId,
      dutyDate,
      data.amendmentType === 'extra_duty' ? null : data.originalShiftTypeId
    );
    if (
      !allocation &&
      data.amendmentType !== 'extra_duty'
    ) {
      return {
        success: false,
        error: {
          message:
            data.amendmentType === 'duty_cancellation'
              ? 'Select a published duty to cancel for this staff and date'
              : 'Select a published duty for this staff and date',
          issues: {
            originalShiftTypeId:
              data.amendmentType === 'duty_cancellation'
                ? ['Select the shift to cancel']
                : ['Select the published duty']
          }
        }
      };
    }
    if (
      data.amendmentType === 'extra_duty' &&
      !allocation &&
      data.amendedShiftTypeId
    ) {
      data.originalShiftTypeId = data.amendedShiftTypeId;
    }

    const softWarnShiftId =
      data.amendmentType === 'extra_duty' || data.amendmentType === 'shift_change'
        ? data.amendedShiftTypeId || data.originalShiftTypeId
        : data.originalShiftTypeId;
    const softWarnTimes = await resolveShiftTimes(softWarnShiftId);
    const softWarn = await assertAmendmentSoftWarns({
      staffId: data.staffId,
      swapStaffId: data.swapStaffId,
      dutyDate,
      acknowledgedWarnings: data.acknowledgedWarnings,
      amendmentType: data.amendmentType,
      startTime: softWarnTimes.startTime,
      endTime: softWarnTimes.endTime
    });
    if (!softWarn.ok) {
      return {
        success: false,
        error: {
          message: softWarn.message,
          softWarnings: softWarn.softWarnings,
          requiresAck: true
        }
      };
    }

    const [originalShiftLabel, amendedShiftLabel, requestedByName, swapStaffName] =
      await Promise.all([
        data.amendmentType === 'extra_duty' && !allocation
          ? Promise.resolve('—')
          : resolveShiftLabel(data.originalShiftTypeId),
        data.amendmentType === 'staff_replacement'
          ? resolveReplacementStaffLabel(data.swapStaffId)
          : data.amendmentType === 'shift_swap'
            ? resolveShiftLabel(data.amendedShiftTypeId)
            : data.amendmentType === 'duty_cancellation'
              ? Promise.resolve('—')
              : data.amendmentType === 'location_change'
                ? Promise.resolve(resolvedLocationName || '—')
                : resolveShiftLabel(data.amendedShiftTypeId),
        resolveRequesterName(data.requestedById),
        resolveReplacementStaffLabel(data.swapStaffId)
      ]);

    const updated = await prisma.rosterAmendment.update({
      where: { id },
      data: {
        staffId: data.staffId,
        dutyDate,
        originalShiftTypeId: data.originalShiftTypeId,
        amendedShiftTypeId: data.amendedShiftTypeId ?? null,
        amendmentType: data.amendmentType,
        originalShiftLabel,
        amendedShiftLabel,
        swapStaffId: data.swapStaffId ?? null,
        swapStaffName,
        dutyLocation: resolvedLocationName || data.dutyLocation?.trim() || '',
        dutyLocationDepartmentId: resolvedLocationId,
        dutyUnitId: resolvedUnitId,
        reason: data.reason.trim(),
        remarks: data.remarks?.trim() ?? '',
        requestedById: data.requestedById ?? null,
        requestedByName,
        status: nextStatus.status,
        updatedBy: auditUser?.id
      }
    });

    const [withUsers] = await resolveAuthUsers([updated]);
    return {
      success: true,
      data: mapAmendmentRecord(withUsers, {
        createdUser: withUsers.createdUser,
        updatedUser: withUsers.updatedUser
      }),
      message: 'Roster amendment updated'
    };
  } catch (error: any) {
    console.error('updateRosterAmendment error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update roster amendment' }
    };
  }
}

export async function deleteRosterAmendment(
  id: string
): Promise<{
  success: boolean;
  message?: string;
  error?: { message?: string };
}> {
  try {
    const existing = await prisma.rosterAmendment.findUnique({ where: { id } });
    if (!existing) {
      return { success: false, error: { message: 'Roster amendment not found' } };
    }
    if (isRosterAmendmentLocked(existing.status)) {
      return {
        success: false,
        error: { message: 'Approved and rejected amendments cannot be deleted' }
      };
    }

    await prisma.rosterAmendment.delete({ where: { id } });
    return { success: true, message: 'Roster amendment deleted' };
  } catch (error: any) {
    console.error('deleteRosterAmendment error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete roster amendment' }
    };
  }
}

async function applyApprovedAmendment(
  amendment: AmendmentEntity,
  user: AuditUser | undefined,
  tx: Prisma.TransactionClient
): Promise<void> {
  const dutyDate = amendment.dutyDate;
  const auditUserId = user?.id;

  if (amendment.amendmentType === 'duty_cancellation') {
    const allocation = await findPublishedAllocation(
      amendment.staffId,
      dutyDate,
      amendment.originalShiftTypeId
    );
    if (!allocation) {
      throw new Error('Published allocation not found for cancellation');
    }
    await tx.rosterAllocation.delete({ where: { id: allocation.id } });
    return;
  }

  if (
    amendment.amendmentType === 'staff_replacement' &&
    amendment.swapStaffId
  ) {
    const allocation = await findPublishedAllocation(
      amendment.staffId,
      dutyDate,
      amendment.originalShiftTypeId
    );
    if (!allocation) {
      throw new Error('Published allocation not found for staff replacement');
    }

    const occupied = await tx.rosterAllocation.findFirst({
      where: {
        staffId: amendment.swapStaffId,
        date: dutyDate,
        id: { not: allocation.id }
      },
      select: { id: true }
    });
    if (occupied) {
      throw new Error(
        'Replacement staff already has a roster allocation on this date'
      );
    }

    const snapshot = await getStaffSnapshot(amendment.swapStaffId);
    if (!snapshot) {
      throw new Error('Replacement staff not found');
    }

    // The duty moves to the replacement, so check their day limit and overlap.
    const replacementFit = await assertStaffCanTakeDuty({
      staffId: amendment.swapStaffId,
      civilDate: dutyDate,
      startTime: allocation.shiftType.startTime,
      endTime: allocation.shiftType.endTime,
      rosterCode: snapshot.roster
    });
    if (!replacementFit.ok) {
      throw new Error(replacementFit.message);
    }

    await tx.rosterAllocation.update({
      where: { id: allocation.id },
      data: {
        staffId: amendment.swapStaffId,
        staffCode: snapshot.staffCode,
        staffName: snapshot.staffName,
        department: snapshot.department || allocation.department,
        unit: snapshot.unit || allocation.unit,
        roster: snapshot.roster || allocation.roster,
        status: 'amended',
        updatedBy: auditUserId
      }
    });
    return;
  }

  if (amendment.amendmentType === 'shift_swap' && amendment.swapStaffId) {
    const primary = await findPublishedAllocation(
      amendment.staffId,
      dutyDate,
      amendment.originalShiftTypeId
    );
    const secondary = await findPublishedAllocation(
      amendment.swapStaffId,
      dutyDate,
      amendment.amendedShiftTypeId
    );
    if (!primary || !secondary) {
      throw new Error('Both staff must have published allocations to swap');
    }

    // Each person takes the other's shift times, so check both for day limit and overlap.
    // Each one's own row is excluded: it is the row being changed.
    const [primarySnapshot, secondarySnapshot] = await Promise.all([
      getStaffSnapshot(amendment.staffId),
      getStaffSnapshot(amendment.swapStaffId)
    ]);
    const primaryFit = await assertStaffCanTakeDuty({
      staffId: amendment.staffId,
      civilDate: dutyDate,
      startTime: secondary.shiftType.startTime,
      endTime: secondary.shiftType.endTime,
      rosterCode: primarySnapshot?.roster,
      excludeAllocationId: primary.id
    });
    if (!primaryFit.ok) {
      throw new Error(primaryFit.message);
    }
    const secondaryFit = await assertStaffCanTakeDuty({
      staffId: amendment.swapStaffId,
      civilDate: dutyDate,
      startTime: primary.shiftType.startTime,
      endTime: primary.shiftType.endTime,
      rosterCode: secondarySnapshot?.roster,
      excludeAllocationId: secondary.id
    });
    if (!secondaryFit.ok) {
      throw new Error(secondaryFit.message);
    }

    await tx.rosterAllocation.update({
      where: { id: primary.id },
      data: {
        shiftTypeId: secondary.shiftTypeId,
        status: 'amended',
        updatedBy: auditUserId
      }
    });
    await tx.rosterAllocation.update({
      where: { id: secondary.id },
      data: {
        shiftTypeId: primary.shiftTypeId,
        status: 'amended',
        updatedBy: auditUserId
      }
    });
    return;
  }

  // Extra Duty always creates a new cell — never overwrite an existing duty.
  if (amendment.amendmentType === 'extra_duty') {
    if (!amendment.amendedShiftTypeId) {
      throw new Error('Extra duty requires an amended shift type');
    }

    const staff = await prisma.staff.findUnique({
      where: { id: amendment.staffId },
      select: { code: true, name: true, employmentDetails: true }
    });
    if (!staff) {
      throw new Error('Extra duty requires a valid staff member');
    }

    const shiftType = await prisma.shiftType.findUnique({
      where: { id: amendment.amendedShiftTypeId },
      select: {
        durationHours: true,
        startTime: true,
        endTime: true,
        name: true,
        holidayMode: true,
        holidayEligible: true
      }
    });
    if (!shiftType) {
      throw new Error('Amended shift type not found');
    }

    const extraDutyHoliday = assertShiftAllowedOnHoliday({
      shiftType,
      holiday: await getCalendarHolidayOnDate(dutyDate)
    });
    if (!extraDutyHoliday.ok) {
      throw new Error(extraDutyHoliday.message);
    }

    const duplicateShift = await tx.rosterAllocation.findFirst({
      where: {
        staffId: amendment.staffId,
        date: dutyDate,
        shiftTypeId: amendment.amendedShiftTypeId
      },
      select: { id: true }
    });
    if (duplicateShift) {
      throw new Error(
        'This staff member already has this shift type on that date'
      );
    }

    const snapshot = await getStaffSnapshot(amendment.staffId);
    const rosterCode =
      snapshot?.roster ||
      (
        staff.employmentDetails as
          | { employment?: { roster?: string } }
          | null
      )?.employment?.roster ||
      '';

    const dayLimit = await assertStaffDayShiftLimit({
      staffId: amendment.staffId,
      date: dutyDate,
      startTime: shiftType.startTime,
      rosterCode,
      issueField: 'dutyDate'
    });
    if (!dayLimit.ok) {
      throw new Error(dayLimit.message);
    }

    const timeRules = await assertDutyTimeRules({
      staffId: amendment.staffId,
      civilDate: dutyDate,
      startTime: shiftType.startTime,
      endTime: shiftType.endTime
    });
    if (!timeRules.ok) {
      throw new Error(timeRules.message);
    }

    // Staff profiles store the department as an id; published rosters store its name.
    const department = await resolveRosterDepartmentName(
      amendment.department?.trim() ||
        snapshot?.department ||
        ''
    );
    const periodWhere = {
      status: 'published',
      fromDate: { lte: dutyDate },
      toDate: { gte: dutyDate },
      ...(department ? { department } : {})
    };
    // Prefer the staff member's home roster; fall back to any published period of the department.
    const publishedPeriod =
      (rosterCode
        ? await prisma.shiftRoster.findFirst({
            where: { ...periodWhere, roster: rosterCode },
            orderBy: { updatedAt: 'desc' }
          })
        : null) ??
      (await prisma.shiftRoster.findFirst({
        where: periodWhere,
        orderBy: { updatedAt: 'desc' }
      }));
    if (!publishedPeriod) {
      throw new Error('No published roster period found for this duty date');
    }

    const hours = shiftType.durationHours ?? 0;
    const allocationSource = 'extra';

    await tx.rosterAllocation.create({
      data: {
        shiftRosterId: publishedPeriod.id,
        staffId: amendment.staffId,
        shiftTypeId: amendment.amendedShiftTypeId,
        date: dutyDate,
        staffCode: staff.code ?? '',
        staffName: staff.name ?? '',
        department: department || publishedPeriod.department,
        unit: snapshot?.unit || publishedPeriod.unit,
        roster: rosterCode || publishedPeriod.roster,
        status: 'amended',
        hours,
        otHours: derivedOtHours({ allocationSource, hours }),
        dutyLocation: amendment.dutyLocation,
        dutyLocationDepartmentId: amendment.dutyLocationDepartmentId,
        dutyUnitId: amendment.dutyUnitId,
        allocationSource,
        createdBy: auditUserId,
        updatedBy: auditUserId
      }
    });
    return;
  }

  const allocation = await findPublishedAllocation(
    amendment.staffId,
    dutyDate,
    amendment.originalShiftTypeId
  );

  if (!allocation) {
    throw new Error('Published allocation not found for this amendment');
  }

  if (amendment.amendmentType === 'location_change') {
    await tx.rosterAllocation.update({
      where: { id: allocation.id },
      data: {
        dutyLocation: amendment.dutyLocation,
        dutyLocationDepartmentId: amendment.dutyLocationDepartmentId,
        dutyUnitId: amendment.dutyUnitId,
        status: 'amended',
        updatedBy: auditUserId
      }
    });
    return;
  }

  if (!amendment.amendedShiftTypeId) {
    throw new Error('Amended shift type is required');
  }

  const shiftType = await prisma.shiftType.findUnique({
    where: { id: amendment.amendedShiftTypeId },
    select: { durationHours: true, holidayMode: true, holidayEligible: true }
  });
  if (!shiftType) {
    throw new Error('Amended shift type not found');
  }

  // Holiday handling applies to the new shift. A duty that is already a PH duty
  // keeps PH governance only when the new shift is PH eligible.
  const changeHoliday = assertShiftAllowedOnHoliday({
    shiftType,
    holiday: await getCalendarHolidayOnDate(allocation.date),
    holidayDuty: Boolean(allocation.holidayId) && shiftType.holidayEligible
  });
  if (!changeHoliday.ok) {
    throw new Error(changeHoliday.message);
  }

  await tx.rosterAllocation.update({
    where: { id: allocation.id },
    data: {
      shiftTypeId: amendment.amendedShiftTypeId,
      hours: shiftType.durationHours ?? allocation.hours,
      status: 'amended',
      updatedBy: auditUserId
    }
  });
}

export async function approveRosterAmendments(
  ids: string[],
  user?: AuditUser,
  remarks?: string | null,
  acknowledgedWarnings?: boolean
): Promise<{
  success: boolean;
  data?: { count: number };
  message?: string;
  error?: {
    message?: string;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  try {
    const parsed = approveRejectSchema.safeParse({
      ids,
      remarks,
      acknowledgedWarnings
    });
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message:
            parsed.error.flatten().fieldErrors.ids?.[0] ??
            'Select at least one amendment'
        }
      };
    }

    const auditUser = toAuditUser(user);
    const amendments = await prisma.rosterAmendment.findMany({
      where: { id: { in: parsed.data.ids } }
    });

    if (amendments.length !== parsed.data.ids.length) {
      return {
        success: false,
        error: { message: 'One or more amendments were not found' }
      };
    }

    for (const amendment of amendments) {
      if (isRosterAmendmentLocked(amendment.status)) {
        return {
          success: false,
          error: {
            message: `${amendment.code} is already ${amendment.status} and cannot be approved again`
          }
        };
      }
    }

    if (!parsed.data.acknowledgedWarnings) {
      const softWarnings: string[] = [];
      for (const amendment of amendments) {
        const softWarnShiftId =
          amendment.amendmentType === 'extra_duty' ||
          amendment.amendmentType === 'shift_change'
            ? amendment.amendedShiftTypeId || amendment.originalShiftTypeId
            : amendment.originalShiftTypeId;
        const softWarnTimes = await resolveShiftTimes(softWarnShiftId);
        const softWarn = await assertAmendmentSoftWarns({
          staffId: amendment.staffId,
          swapStaffId: amendment.swapStaffId,
          dutyDate: amendment.dutyDate,
          acknowledgedWarnings: false,
          amendmentType: amendment.amendmentType,
          startTime: softWarnTimes.startTime,
          endTime: softWarnTimes.endTime
        });
        if (!softWarn.ok) {
          softWarnings.push(
            ...softWarn.softWarnings.map(
              (warning) => `${amendment.code}: ${warning}`
            )
          );
        }
      }
      if (softWarnings.length > 0) {
        return {
          success: false,
          error: {
            message: softWarnings[0],
            softWarnings,
            requiresAck: true
          }
        };
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const amendment of amendments) {
        await applyApprovedAmendment(amendment, auditUser, tx);
        await tx.rosterAmendment.update({
          where: { id: amendment.id },
          data: {
            status: 'approved',
            decidedById: auditUser?.id ?? null,
            decidedAt: new Date(),
            remarks: parsed.data.remarks?.trim() || amendment.remarks,
            updatedBy: auditUser?.id
          }
        });
      }
    });

    return {
      success: true,
      data: { count: amendments.length },
      message: `${amendments.length} amendment(s) approved`
    };
  } catch (error: any) {
    console.error('approveRosterAmendments error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to approve amendments' }
    };
  }
}

export async function rejectRosterAmendments(
  ids: string[],
  user?: AuditUser,
  remarks?: string | null
): Promise<{
  success: boolean;
  data?: { count: number };
  message?: string;
  error?: { message?: string };
}> {
  try {
    const parsed = rejectAmendmentsSchema.safeParse({ ids, remarks });
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors;
      return {
        success: false,
        error: {
          message:
            fieldErrors.remarks?.[0] ??
            fieldErrors.ids?.[0] ??
            'Select at least one amendment'
        }
      };
    }

    const auditUser = toAuditUser(user);
    const amendments = await prisma.rosterAmendment.findMany({
      where: { id: { in: parsed.data.ids } }
    });

    if (amendments.length !== parsed.data.ids.length) {
      return {
        success: false,
        error: { message: 'One or more amendments were not found' }
      };
    }

    for (const amendment of amendments) {
      if (isRosterAmendmentLocked(amendment.status)) {
        return {
          success: false,
          error: {
            message: `${amendment.code} is already ${amendment.status} and cannot be rejected again`
          }
        };
      }
    }

    await prisma.rosterAmendment.updateMany({
      where: { id: { in: parsed.data.ids } },
      data: {
        status: 'rejected',
        decidedById: auditUser?.id ?? null,
        decidedAt: new Date(),
        remarks: parsed.data.remarks?.trim() ?? '',
        updatedBy: auditUser?.id
      }
    });

    return {
      success: true,
      data: { count: amendments.length },
      message: `${amendments.length} amendment(s) rejected`
    };
  } catch (error: any) {
    console.error('rejectRosterAmendments error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to reject amendments' }
    };
  }
}

export async function getRosterAmendmentHistory(
  id: string
): Promise<{
  success: boolean;
  data?: RosterAmendmentHistoryEntry[];
  error?: { message?: string };
}> {
  try {
    const record = await prisma.rosterAmendment.findUnique({ where: { id } });
    if (!record) {
      return { success: false, error: { message: 'Roster amendment not found' } };
    }

    const [withUsers] = await resolveAuthUsers([record]);
    const decidedUser = record.decidedById
      ? await authPrisma.user.findUnique({
          where: { id: record.decidedById },
          select: { name: true }
        })
      : null;

    const entries: RosterAmendmentHistoryEntry[] = [
      {
        id: `${record.id}-created`,
        title: 'Created',
        detail: `${record.code} raised for ${record.staffName} (${record.staffCode}).`,
        userLabel: withUsers.createdUser?.name ?? '—',
        at: toIsoString(record.createdAt)
      }
    ];

    if (record.updatedAt.getTime() !== record.createdAt.getTime()) {
      entries.unshift({
        id: `${record.id}-updated`,
        title: 'Updated',
        detail: `${AMENDMENT_TYPE_LABELS[record.amendmentType] ?? record.amendmentType} amendment updated.`,
        userLabel: withUsers.updatedUser?.name ?? '—',
        at: toIsoString(record.updatedAt)
      });
    }

    if (record.status === 'approved' && record.decidedAt) {
      entries.unshift({
        id: `${record.id}-approved`,
        title: 'Approved',
        detail: `Amendment approved and applied to the live roster.`,
        userLabel: decidedUser?.name ?? '—',
        at: toIsoString(record.decidedAt)
      });
    }

    if (record.status === 'rejected' && record.decidedAt) {
      entries.unshift({
        id: `${record.id}-rejected`,
        title: 'Rejected',
        detail: record.remarks || 'Amendment rejected. Original roster unchanged.',
        userLabel: decidedUser?.name ?? '—',
        at: toIsoString(record.decidedAt)
      });
    }

    return { success: true, data: entries };
  } catch (error: any) {
    console.error('getRosterAmendmentHistory error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load amendment history' }
    };
  }
}

export async function getRosterAmendmentsForExport(
  params: GetRosterAmendmentsParams
): Promise<{
  data: Record<string, unknown>[];
  totalRecords: number;
}> {
  try {
    const orgStaffIds = await resolveStaffIdsForAmendmentOrgFilters({
      designation: params.designation,
      staffGrade: params.staffGrade
    });
    if (orgStaffIds && orgStaffIds.length === 0) {
      return { data: [], totalRecords: 0 };
    }
    const where = buildAmendmentWhere(params, orgStaffIds);
    const records = await prisma.rosterAmendment.findMany({
      where,
      orderBy: { createdAt: 'desc' }
    });
    const withUsers = await resolveAuthUsers(records);
    const mapped = withUsers.map((record) =>
      mapAmendmentRecord(record, {
        createdUser: record.createdUser,
        updatedUser: record.updatedUser
      })
    );
    const enriched = await enrichAmendmentsLeaveAndHoliday(mapped);
    const data = enriched.map((row) => {
      return {
        amendmentNo: row.code,
        staffCode: row.staffCode,
        staffName: row.staffName,
        rosterDate: row.dutyDate.slice(0, 10),
        originalShift: row.originalShiftLabel,
        amendedShift: row.amendedShiftLabel || '—',
        amendmentType:
          AMENDMENT_TYPE_LABELS[row.amendmentType] ?? row.amendmentType,
        reason: row.reason,
        leave: row.hasApprovedLeave ? 'Approved leave' : '',
        holiday: row.holidayName || '',
        requestedBy: row.requestedByName || '—',
        status: row.status,
        updatedBy: row.updatedUser?.name ?? row.updatedBy ?? '—',
        updatedAt: row.updatedAt,
        createdBy: row.createdUser?.name ?? row.createdBy ?? '—',
        createdAt: row.createdAt
      };
    });

    return {
      data,
      totalRecords: data.length
    };
  } catch (error) {
    console.error('getRosterAmendmentsForExport error:', error);
    throw new Error('Error getting data');
  }
}
