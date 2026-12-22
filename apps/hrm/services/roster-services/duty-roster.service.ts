'use server';

import { format, parseISO } from 'date-fns';
import { z } from 'zod';
import prisma, { Prisma } from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import { resolveAuthUsers } from '@/lib/helpers/resolve-auth-users.helper';
import { buildManageRosterFilterOptions } from '@/lib/helpers/roster/manage-roster-filter-options.helper';
import {
  approvedLeaveHitsCoverDuty,
  assertLeaveSoftWarn,
  loadApprovedLeaveHitsByStaffInRange
} from '@/lib/helpers/roster/leave-roster-soft-warn.helper';
import { assertWeeklyOffSoftWarn } from '@/lib/helpers/roster/weekly-off-soft-warn.helper';
import {
  assertStaffDayShiftLimit,
  getShiftsPerPersonPerDayLimit
} from '@/lib/helpers/roster/shifts-per-person-per-day.helper';
import { assignmentEffectiveToLowerBound } from '@/lib/helpers/attendance/attendance-timezone.helper';
import { isDutyInsideStandingWindow } from '@/lib/helpers/roster/roster-day-rules';
import { assertDutyTimeRules } from '@/lib/helpers/roster/roster-duty-time.helper';
import { getDepartmentOptions } from '@/services/organization-services/department.service';
import { getUnitOptions } from '@/services/organization-services/unit.service';
import { getDesignationOptions } from '@/services/hr-admin-services/designation.service';
import { getStaffGradeOptions } from '@/services/hr-admin-services/staff-grade.service';
import { saveRosterAllocationDraft } from '@/services/roster-services/shift-roster.service';
import { getInstitutionName } from '@/types/institution';
import type {
  DutyAttendance,
  DutyConflictPreview,
  DutyRosterFilterOptions,
  DutyRosterFormOptions,
  DutyRosterHistoryEntry,
  DutyRosterRow,
  DutyRosterStaffOption,
  DutyRosterStandingAssignmentOption,
  DutyRosterSummary,
  DutyRosterSwapCandidate,
  GetDutyRosterParams,
  ReplaceDutyPayload,
  RosterAllocationStatus,
  RosterFilterOption,
  SaveRosterAllocationDraftPayload,
  SwapDutyPayload,
  UpdateDutyAttendancePayload
} from '@/types/roster';
import { parseDutyView, dutyRangeBounds } from '@/lib/utils/duty-roster-view';
import { DUTY_ATTENDANCE_VALUES } from '@/types/roster';

function parseInstitutionId(value: string | null | undefined): number | null {
  if (!value?.trim()) return null;
  if (value === 'ruhunu_hospitals') return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 3 ? parsed : null;
}

const PUBLISHED_LOCK_MESSAGE =
  'This date is already published. Use a roster amendment before changing it.';

function toIsoString(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function isoDate(value: Date): string {
  return format(value, 'yyyy-MM-dd');
}

function startOfDay(dateStr: string): Date {
  const d = parseISO(dateStr.slice(0, 10));
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

function toOption(value: string): RosterFilterOption {
  return { id: value, name: value };
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return [
    ...new Set(values.map((v) => v?.trim()).filter(Boolean) as string[])
  ].sort((a, b) => a.localeCompare(b));
}

function todayIso(): string {
  return isoDate(new Date());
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

/**
 * Staff ids matching Designation / Staff Grade masters (id or legacy name).
 * Returns null when neither filter is set.
 */
async function resolveStaffIdsForOrgFilters(params: {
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

function publishedLockError(): {
  success: false;
  error: {
    message: string;
    issues?: Record<string, string[]>;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
} {
  return {
    success: false,
    error: {
      message: PUBLISHED_LOCK_MESSAGE,
      issues: {
        dutyDate: ['Published roster dates cannot be changed directly']
      }
    }
  };
}

type AllocationWithShift = {
  id: string;
  staffId: string;
  shiftTypeId: string;
  date: Date;
  staffCode: string;
  staffName: string;
  department: string;
  unit: string;
  roster: string;
  shiftRosterId: string;
  status: string;
  isLeave: boolean;
  dutyLocation: string;
  dutyLocationDepartmentId: string | null;
  dutyUnitId: string | null;
  allocationSource: string;
  staffShiftAssignmentId: string | null;
  supervisorId: string | null;
  supervisorName: string;
  attendance: string | null;
  comments: string;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  updatedBy: string | null;
  shiftType: {
    name: string;
    code: string;
    chipLabel: string | null;
    startTime: string;
    endTime: string;
  };
};

function compareDutyRowsByStaffThenShift(a: DutyRosterRow, b: DutyRosterRow) {
  const code = a.staffCode.localeCompare(b.staffCode, undefined, {
    sensitivity: 'base'
  });
  if (code !== 0) return code;
  const date = (a.date ?? '').localeCompare(b.date ?? '');
  if (date !== 0) return date;
  return (a.startTime ?? '').localeCompare(b.startTime ?? '');
}

function mapDutyRow(
  record: AllocationWithShift & {
    createdUser?: DutyRosterRow['createdUser'];
    updatedUser?: DutyRosterRow['updatedUser'];
  },
  publishedPeriodIds: ReadonlySet<string>
): DutyRosterRow {
  const status = record.status as RosterAllocationStatus;
  const writeLocked =
    status === 'published' ||
    status === 'amended' ||
    publishedPeriodIds.has(record.shiftRosterId);
  return {
    id: record.id,
    staffId: record.staffId,
    staffCode: record.staffCode,
    staffName: record.staffName,
    shiftTypeId: record.shiftTypeId,
    shiftName: record.shiftType.chipLabel || record.shiftType.name,
    startTime: record.shiftType.startTime,
    endTime: record.shiftType.endTime,
    dutyLocation: record.dutyLocation,
    dutyLocationDepartmentId: record.dutyLocationDepartmentId,
    dutyUnitId: record.dutyUnitId,
    wardUnit: record.unit,
    department: record.department,
    roster: record.roster,
    supervisorId: record.supervisorId,
    supervisorName: record.supervisorName,
    allocationSource: record.allocationSource || 'adhoc',
    staffShiftAssignmentId: record.staffShiftAssignmentId,
    status,
    writeLocked,
    attendance: (record.attendance as DutyAttendance | null) ?? null,
    comments: record.comments,
    isLeave: record.isLeave,
    hasApprovedLeave: false,
    holidayName: null,
    date: toIsoString(record.date),
    createdAt: toIsoString(record.createdAt),
    updatedAt: toIsoString(record.updatedAt),
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    createdUser: record.createdUser ?? null,
    updatedUser: record.updatedUser ?? null
  };
}

/** Gazetted holidays + approved-leave hits for Duty list / card / dialog badges. */
async function enrichDutyLeaveAndHoliday(
  rows: DutyRosterRow[],
  fromUtc: Date,
  toUtc: Date,
  sourceById: Map<
    string,
    { staffId: string; date: Date; startTime: string }
  >
): Promise<{ rows: DutyRosterRow[]; holidayByDay: Record<string, string> }> {
  const holidayRows = await prisma.holidayCalendar.findMany({
    where: { date: { gte: fromUtc, lte: toUtc } },
    select: { date: true, name: true }
  });
  const holidayByDay: Record<string, string> = {};
  for (const row of holidayRows) {
    holidayByDay[row.date.toISOString().slice(0, 10)] = row.name;
  }

  const staffIds = [
    ...new Set(
      [...sourceById.values()].map((row) => row.staffId).filter(Boolean)
    )
  ];
  const approvedLeaveByStaff = await loadApprovedLeaveHitsByStaffInRange({
    staffIds,
    fromDate: fromUtc,
    toDate: toUtc
  });

  const enriched = rows.map((row) => {
    const source = sourceById.get(row.id);
    const dateKey = String(row.date ?? '').slice(0, 10);
    const hasApprovedLeave = source
      ? approvedLeaveHitsCoverDuty({
          hits: approvedLeaveByStaff.get(source.staffId) ?? [],
          date: source.date,
          startTime: source.startTime
        })
      : false;
    return {
      ...row,
      hasApprovedLeave,
      holidayName: holidayByDay[dateKey] ?? null
    };
  });

  return { rows: enriched, holidayByDay };
}

/** Published Shift Roster period ids among the given allocation period FKs. */
async function loadPublishedPeriodIdSet(
  shiftRosterIds: string[]
): Promise<Set<string>> {
  const ids = [...new Set(shiftRosterIds.filter(Boolean))];
  if (ids.length === 0) return new Set();
  const rows = await prisma.shiftRoster.findMany({
    where: { id: { in: ids }, status: 'published' },
    select: { id: true }
  });
  return new Set(rows.map((row) => row.id));
}

async function assertWritableAllocation(allocation: {
  id: string;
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
  const employment = staff.employmentDetails?.employment;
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

const swapSchema = z.object({
  allocationId: z.string().optional(),
  staffId: z.string().min(1, 'Staff member is required'),
  otherStaffId: z.string().min(1, 'Swap with staff is required'),
  dutyDate: z.coerce.date(),
  acknowledgedWarnings: z.boolean().optional()
});

const replaceSchema = z.object({
  allocationId: z.string().optional(),
  staffId: z.string().min(1, 'Staff member is required'),
  replacementStaffId: z.string().min(1, 'Replacement staff is required'),
  dutyDate: z.coerce.date(),
  acknowledgedWarnings: z.boolean().optional()
});

const attendanceSchema = z.object({
  allocationId: z.string().min(1, 'Allocation is required'),
  attendance: z.enum(DUTY_ATTENDANCE_VALUES).nullable()
});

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
  shiftRosterId: true,
  status: true,
  isLeave: true,
  dutyLocation: true,
  dutyLocationDepartmentId: true,
  dutyUnitId: true,
  allocationSource: true,
  staffShiftAssignmentId: true,
  supervisorId: true,
  supervisorName: true,
  attendance: true,
  comments: true,
  createdAt: true,
  updatedAt: true,
  createdBy: true,
  updatedBy: true,
  shiftType: {
    select: {
      name: true,
      code: true,
      chipLabel: true,
      startTime: true,
      endTime: true
    }
  }
} as const;

function dutyWhere(
  params: GetDutyRosterParams,
  fromUtc: Date,
  toUtc: Date,
  staffIdsForOrgFilters?: string[] | null
): Prisma.RosterAllocationWhereInput {
  const where: Prisma.RosterAllocationWhereInput = {
    date:
      fromUtc.getTime() === toUtc.getTime()
        ? fromUtc
        : { gte: fromUtc, lte: toUtc }
  };
  if (params.department) where.department = params.department;
  if (params.unit) where.dutyUnitId = params.unit;
  if (params.roster) where.roster = params.roster;
  if (params.shiftTypeId) where.shiftTypeId = params.shiftTypeId;

  const explicitStaffId = params.staffId?.trim() || '';
  if (staffIdsForOrgFilters) {
    if (explicitStaffId) {
      where.staffId = staffIdsForOrgFilters.includes(explicitStaffId)
        ? explicitStaffId
        : '__no_match__';
    } else if (staffIdsForOrgFilters.length === 0) {
      where.staffId = '__no_match__';
    } else {
      where.staffId = { in: staffIdsForOrgFilters };
    }
  } else if (explicitStaffId) {
    where.staffId = explicitStaffId;
  }

  if (params.search?.trim()) {
    const q = params.search.trim();
    where.OR = [
      { staffCode: { contains: q, mode: 'insensitive' } },
      { staffName: { contains: q, mode: 'insensitive' } }
    ];
  }
  return where;
}

function resolveDutyUtcRange(params: GetDutyRosterParams): {
  fromUtc: Date;
  toUtc: Date;
} {
  const dutyDate = params.dutyDate || todayIso();
  const view = parseDutyView(params.view);
  const { from, to } = dutyRangeBounds(parseISO(dutyDate.slice(0, 10)), view);
  return {
    fromUtc: startOfDay(format(from, 'yyyy-MM-dd')),
    toUtc: startOfDay(format(to, 'yyyy-MM-dd'))
  };
}

export async function getDutyRoster(params: GetDutyRosterParams): Promise<{
  success: boolean;
  data?: {
    records: DutyRosterRow[];
    totalRecords: number;
    summary: DutyRosterSummary;
    holidayByDay: Record<string, string>;
  };
  message?: string;
  error?: { message?: string };
}> {
  try {
    const { fromUtc, toUtc } = resolveDutyUtcRange(params);
    const view = parseDutyView(params.view);
    const unpaged = view !== 'list';
    const pageNumber =
      Number.parseInt(params.page ?? process.env.DEFAULT_PAGE ?? '0', 10) || 1;
    const defaultLimit =
      Number.parseInt(process.env.DEFAULT_PAGE_SIZE ?? '100', 10) || 100;
    const pageSize = Math.min(
      Number.parseInt(params.limit ?? String(defaultLimit), 10) || defaultLimit,
      200
    );
    const skip = (pageNumber - 1) * pageSize;
    const orgStaffIds = await resolveStaffIdsForOrgFilters({
      designation: params.designation,
      staffGrade: params.staffGrade
    });
    const where = dutyWhere(params, fromUtc, toUtc, orgStaffIds);
    const takeLimit = view === 'months' ? 5000 : unpaged ? 2000 : pageSize;

    const assignmentWhere: Prisma.StaffShiftAssignmentWhereInput = {
      status: 'active',
      effectiveFrom: { lte: toUtc },
      OR: [
        { effectiveTo: null },
        { effectiveTo: { gte: assignmentEffectiveToLowerBound(fromUtc) } }
      ]
    };
    if (params.department) assignmentWhere.department = params.department;
    if (params.unit) assignmentWhere.unit = params.unit;

    const [totalRecords, records, assignedStaff, allocatedStaff] =
      await Promise.all([
        prisma.rosterAllocation.count({ where }),
        prisma.rosterAllocation.findMany({
          where,
          select: allocationSelect,
          orderBy: [{ staffCode: 'asc' }, { date: 'asc' }],
          take: takeLimit,
          ...(unpaged ? {} : { skip })
        }),
        prisma.staffShiftAssignment.findMany({
          where: assignmentWhere,
          select: { staffId: true },
          distinct: ['staffId']
        }),
        prisma.rosterAllocation.findMany({
          where,
          select: { staffId: true },
          distinct: ['staffId']
        })
      ]);

    const withUsers = await resolveAuthUsers(records);
    const publishedPeriodIds = await loadPublishedPeriodIdSet(
      records.map((row) => row.shiftRosterId)
    );
    const sourceById = new Map(
      withUsers.map((row) => [
        row.id,
        {
          staffId: row.staffId,
          date: row.date,
          startTime: row.shiftType.startTime
        }
      ])
    );
    const mapped = withUsers
      .map((row) => mapDutyRow(row, publishedPeriodIds))
      .sort(compareDutyRowsByStaffThenShift);
    const { rows: enriched, holidayByDay } = await enrichDutyLeaveAndHoliday(
      mapped,
      fromUtc,
      toUtc,
      sourceById
    );

    const attendanceCounts = await prisma.rosterAllocation.groupBy({
      by: ['attendance'],
      where,
      _count: { _all: true }
    });

    let present = 0;
    let lateArrivals = 0;
    for (const row of attendanceCounts) {
      if (row.attendance === 'present') present = row._count._all;
      if (row.attendance === 'late') lateArrivals = row._count._all;
    }

    const allocatedSet = new Set(allocatedStaff.map((row) => row.staffId));
    const summary: DutyRosterSummary = {
      onDutyToday: totalRecords,
      present,
      lateArrivals,
      unfilledDuties: assignedStaff.filter(
        (row) => !allocatedSet.has(row.staffId)
      ).length
    };

    return {
      success: true,
      data: {
        records: enriched,
        totalRecords,
        summary,
        holidayByDay
      },
      message: 'Duty roster loaded'
    };
  } catch (error: any) {
    console.error('getDutyRoster error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load duty roster' }
    };
  }
}

export async function getDutyRosterForExport(
  params: GetDutyRosterParams
): Promise<{
  data: DutyRosterRow[];
  totalRecords: number;
}> {
  try {
    const { fromUtc, toUtc } = resolveDutyUtcRange(params);
    const orgStaffIds = await resolveStaffIdsForOrgFilters({
      designation: params.designation,
      staffGrade: params.staffGrade
    });
    const records = await prisma.rosterAllocation.findMany({
      where: dutyWhere(params, fromUtc, toUtc, orgStaffIds),
      select: allocationSelect,
      orderBy: [{ staffCode: 'asc' }, { date: 'asc' }]
    });
    const recordsWithUsers = await resolveAuthUsers(records);
    const publishedPeriodIds = await loadPublishedPeriodIdSet(
      records.map((row) => row.shiftRosterId)
    );
    const sourceById = new Map(
      recordsWithUsers.map((row) => [
        row.id,
        {
          staffId: row.staffId,
          date: row.date,
          startTime: row.shiftType.startTime
        }
      ])
    );
    const mapped = recordsWithUsers
      .map((row) => mapDutyRow(row, publishedPeriodIds))
      .sort(compareDutyRowsByStaffThenShift);
    const { rows: data } = await enrichDutyLeaveAndHoliday(
      mapped,
      fromUtc,
      toUtc,
      sourceById
    );
    return {
      data,
      totalRecords: data.length
    };
  } catch (error) {
    console.error('getDutyRosterForExport error:', error);
    throw new Error('Error getting data');
  }
}

export async function getDutyRosterFilterOptions(): Promise<{
  success: boolean;
  data?: DutyRosterFilterOptions;
  message?: string;
  error?: { message?: string };
}> {
  try {
    const [
      departmentRes,
      unitRes,
      designationRes,
      staffGradeRes,
      allocations,
      shiftTypes,
      staff
    ] = await Promise.all([
      getDepartmentOptions(),
      getUnitOptions(),
      getDesignationOptions(),
      getStaffGradeOptions(),
      prisma.rosterAllocation.findMany({
        select: { roster: true },
        distinct: ['roster']
      }),
      prisma.shiftType.findMany({
        where: { status: 'active' },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, code: true }
      }),
      prisma.staff.findMany({
        where: { status: 1 },
        orderBy: { name: 'asc' },
        take: 500,
        select: {
          id: true,
          name: true,
          code: true,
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

    const rosterFilterOptions = await buildManageRosterFilterOptions([
      ...allocations.map((row) => row.roster),
      ...staff.map((row) => row.employmentDetails?.employment?.roster)
    ]);

    const legacyDesignations = staff.map(
      (row) =>
        row.shiftAssignments[0]?.designation ||
        (
          row.employmentDetails as {
            employment?: { staffDesignation?: string | null };
          } | null
        )?.employment?.staffDesignation
    );
    const legacyGrades = staff.map(
      (row) =>
        (
          row.employmentDetails as {
            employment?: { staffGrade?: string | null };
          } | null
        )?.employment?.staffGrade
    );

    return {
      success: true,
      data: {
        departments: departmentRes.data ?? [],
        units: unitRes.data ?? [],
        rosters: rosterFilterOptions,
        designations: mergeMasterWithLegacy(
          designationRes.data ?? [],
          legacyDesignations
        ),
        staffGrades: mergeMasterWithLegacy(
          staffGradeRes.data ?? [],
          legacyGrades
        ),
        shifts: shiftTypes.map((shift) => ({
          id: shift.id,
          name: shift.code ? `${shift.code} — ${shift.name}` : shift.name
        })),
        staff: staff.map((row) => ({
          id: row.id,
          name: row.code
            ? `${row.code} — ${row.name ?? 'Staff'}`
            : (row.name ?? 'Staff')
        }))
      },
      message: 'Duty roster filters fetched'
    };
  } catch (error: any) {
    console.error('getDutyRosterFilterOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load duty roster filters' }
    };
  }
}

export async function getDutyRosterFormOptions(): Promise<{
  success: boolean;
  data?: DutyRosterFormOptions;
  message?: string;
  error?: { message?: string };
}> {
  try {
    const [
      staffRecords,
      shiftTypes,
      departments,
      units,
      manageRosters
    ] = await Promise.all([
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
              select: {
                unit: true,
                department: true,
                manageRoster: {
                  select: { departmentId: true, code: true, name: true }
                }
              },
              take: 1,
              orderBy: { effectiveFrom: 'desc' }
            }
          }
        }),
        prisma.shiftType.findMany({
          where: { status: 'active' },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            code: true,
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
        prisma.unit.findMany({
          where: { status: 1 },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, code: true, departmentId: true }
        }),
        prisma.manageRoster.findMany({
          select: { id: true, code: true, name: true, departmentId: true }
        })
      ]);

    const departmentById = new Map(
      departments.map((d) => [d.id, d] as const)
    );
    const departmentsByNameInstitution = new Map(
      departments.map((d) => [`${d.institution}::${d.name.trim().toLowerCase()}`, d] as const)
    );
    const manageRosterByCode = new Map(
      manageRosters.map((r) => [r.code.trim().toUpperCase(), r] as const)
    );
    const manageRosterByName = new Map(
      manageRosters.map((r) => [r.name.trim().toLowerCase(), r] as const)
    );

    const staff: DutyRosterStaffOption[] = staffRecords.map((record) => {
      const employment = (
        record.employmentDetails as {
          employment?: {
            institution?: string;
            department?: string;
            roster?: string;
          };
        } | null
      )?.employment;
      const employmentInstitutionNum = parseInstitutionId(
        employment?.institution
      );
      const rawDept = employment?.department?.trim() || '';
      const byId = rawDept ? departmentById.get(rawDept) : undefined;
      const byName =
        !byId && rawDept && employmentInstitutionNum != null
          ? departmentsByNameInstitution.get(
              `${employmentInstitutionNum}::${rawDept.toLowerCase()}`
            )
          : undefined;
      const workingDept = byId || byName;

      const assignment = record.shiftAssignments[0];
      const employmentRosterKey = employment?.roster?.trim() || '';
      const employmentManageRoster = employmentRosterKey
        ? manageRosterByCode.get(employmentRosterKey.toUpperCase()) ||
          manageRosterByName.get(employmentRosterKey.toLowerCase())
        : undefined;

      const rosterDeptIdRaw =
        assignment?.manageRoster?.departmentId?.trim() ||
        assignment?.department?.trim() ||
        employmentManageRoster?.departmentId?.trim() ||
        '';
      const rosterDeptRow = rosterDeptIdRaw
        ? departmentById.get(rosterDeptIdRaw) ||
          (employmentInstitutionNum != null
            ? departmentsByNameInstitution.get(
                `${employmentInstitutionNum}::${rosterDeptIdRaw.toLowerCase()}`
              )
            : undefined)
        : undefined;

      const placeDept = rosterDeptRow || workingDept;
      const institutionNum =
        employmentInstitutionNum ??
        (placeDept != null ? placeDept.institution : null);
      const institutionId =
        institutionNum != null ? String(institutionNum) : '';
      const rosterLabel =
        assignment?.manageRoster?.code ||
        employmentManageRoster?.code ||
        employmentRosterKey ||
        '';

      return {
        id: record.id,
        name: record.code
          ? `${record.code} — ${record.name}`
          : (record.name ?? ''),
        staffCode: record.code ?? '',
        dutyLocation:
          placeDept?.name ||
          rosterDeptRow?.name ||
          workingDept?.name ||
          '',
        wardUnit: assignment?.unit?.trim() || '',
        institutionId,
        institutionName:
          institutionNum != null ? getInstitutionName(institutionNum) : '',
        workingDepartmentId: workingDept?.id || '',
        workingDepartmentName: workingDept?.name || '',
        rosterDepartmentId: rosterDeptRow?.id || '',
        rosterDepartmentName: rosterDeptRow?.name || '',
        roster: rosterLabel
      };
    });

    return {
      success: true,
      data: {
        staff,
        shiftTypes: shiftTypes.map((shift) => ({
          id: shift.id,
          name: shift.code ? `${shift.code} — ${shift.name}` : shift.name,
          startTime: shift.startTime,
          endTime: shift.endTime,
          durationHours: shift.durationHours
        })),
        supervisors: staff.map((record) => ({
          id: record.id,
          name: record.name
        })),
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
      },
      message: 'Duty roster form options fetched'
    };
  } catch (error: any) {
    console.error('getDutyRosterFormOptions error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to load duty roster form options'
      }
    };
  }
}

export async function getStaffStandingAssignmentsForDuty(
  staffId: string,
  dutyDate: Date | string
): Promise<{
  success: boolean;
  data?: DutyRosterStandingAssignmentOption[];
  message?: string;
  error?: { message?: string };
}> {
  try {
    const id = staffId?.trim();
    if (!id) {
      return { success: true, data: [] };
    }

    const raw =
      typeof dutyDate === 'string' ? parseISO(dutyDate.slice(0, 10)) : dutyDate;
    const day = new Date(
      Date.UTC(raw.getFullYear(), raw.getMonth(), raw.getDate())
    );
    const nextDay = new Date(day);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);

    const rows = await prisma.staffShiftAssignment.findMany({
      where: {
        staffId: id,
        status: { in: ['active', 'pending'] },
        effectiveFrom: { lt: nextDay },
        OR: [
          { effectiveTo: null },
          { effectiveTo: { gte: assignmentEffectiveToLowerBound(day) } }
        ]
      },
      orderBy: [{ effectiveFrom: 'desc' }],
      select: {
        id: true,
        code: true,
        department: true,
        unit: true,
        designation: true,
        rotationPattern: true,
        weeklyOffDay: true,
        status: true,
        effectiveFrom: true,
        effectiveTo: true,
        shiftType: {
          select: {
            id: true,
            name: true,
            code: true,
            startTime: true,
            endTime: true,
            status: true
          }
        },
        manageRoster: {
          select: {
            code: true,
            name: true,
            departmentId: true,
            department: { select: { id: true, name: true, institution: true } }
          }
        }
      }
    });

    const data: DutyRosterStandingAssignmentOption[] = rows
      .filter((row) => row.shiftType.status === 'active')
      .filter((row) =>
        isDutyInsideStandingWindow({
          dutyDate: day,
          effectiveFrom: row.effectiveFrom,
          effectiveTo: row.effectiveTo
        })
      )
      .map((row) => {
        const shiftLabel = row.shiftType.code
          ? `${row.shiftType.code} — ${row.shiftType.name}`
          : row.shiftType.name;
        const rosterDept = row.manageRoster?.department;
        const departmentId =
          row.department?.trim() ||
          row.manageRoster?.departmentId?.trim() ||
          rosterDept?.id ||
          '';
        const rosterDepartmentName = rosterDept?.name?.trim() || '';
        const institutionNum =
          rosterDept != null && Number.isFinite(rosterDept.institution)
            ? rosterDept.institution
            : null;
        return {
          id: row.id,
          name: row.code ? `${row.code} — ${shiftLabel}` : shiftLabel,
          shiftTypeId: row.shiftType.id,
          shiftName: shiftLabel,
          startTime: row.shiftType.startTime,
          endTime: row.shiftType.endTime,
          rosterCode: row.manageRoster?.code ?? '',
          rosterName: row.manageRoster?.name ?? '',
          department: departmentId,
          rosterDepartmentName,
          institutionId:
            institutionNum != null ? String(institutionNum) : '',
          institutionName:
            institutionNum != null ? getInstitutionName(institutionNum) : '',
          unit: row.unit,
          designation: row.designation,
          rotationPattern: row.rotationPattern,
          weeklyOffDay: row.weeklyOffDay,
          effectiveFrom: toIsoString(row.effectiveFrom),
          effectiveTo: row.effectiveTo ? toIsoString(row.effectiveTo) : null,
          status: row.status
        };
      });

    return {
      success: true,
      data,
      message: 'Standing assignments fetched'
    };
  } catch (error: any) {
    console.error('getStaffStandingAssignmentsForDuty error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to load standing assignments'
      }
    };
  }
}

export async function getDutySwapCandidates(
  dutyDate: Date | string
): Promise<{
  success: boolean;
  data?: DutyRosterSwapCandidate[];
  message?: string;
  error?: { message?: string };
}> {
  try {
    const raw =
      typeof dutyDate === 'string' ? parseISO(dutyDate.slice(0, 10)) : dutyDate;
    const day = new Date(
      Date.UTC(raw.getFullYear(), raw.getMonth(), raw.getDate())
    );

    const rows = await prisma.rosterAllocation.findMany({
      where: { date: day },
      orderBy: [{ staffName: 'asc' }],
      select: allocationSelect
    });

    const data: DutyRosterSwapCandidate[] = rows.map((row) => {
      const shiftLabel =
        row.shiftType.chipLabel ||
        (row.shiftType.code
          ? `${row.shiftType.code} — ${row.shiftType.name}`
          : row.shiftType.name);
      const staffLabel = row.staffCode
        ? `${row.staffCode} — ${row.staffName}`
        : row.staffName;
      return {
        id: row.staffId,
        allocationId: row.id,
        staffId: row.staffId,
        name: staffLabel,
        staffCode: row.staffCode,
        staffName: row.staffName,
        shiftTypeId: row.shiftTypeId,
        shiftName: shiftLabel,
        startTime: row.shiftType.startTime,
        endTime: row.shiftType.endTime,
        dutyLocation: row.dutyLocation,
        wardUnit: row.unit,
        department: row.department,
        roster: row.roster,
        supervisorName: row.supervisorName,
        status: row.status,
        allocationSource: row.allocationSource || 'adhoc',
        date: toIsoString(row.date)
      };
    });

    return {
      success: true,
      data,
      message: 'Swap candidates fetched'
    };
  } catch (error: any) {
    console.error('getDutySwapCandidates error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to load swap candidates'
      }
    };
  }
}

export async function getDutyConflictPreview(input: {
  staffId: string;
  dutyDate: Date | string;
  shiftTypeId?: string | null;
  excludeAllocationId?: string | null;
}): Promise<{
  success: boolean;
  data?: DutyConflictPreview;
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
          infoMessage: null,
          softWarnMessages: []
        }
      };
    }

    const raw =
      typeof input.dutyDate === 'string'
        ? parseISO(String(input.dutyDate).slice(0, 10))
        : input.dutyDate;
    const dutyUtc = startOfDay(format(raw, 'yyyy-MM-dd'));
    const shiftTypeId = input.shiftTypeId?.trim() || '';
    const excludeId = input.excludeAllocationId?.trim() || null;

    const snapshot = await getStaffSnapshot(staffId);
    const { limit } = await getShiftsPerPersonPerDayLimit(snapshot?.roster);
    const candidate = shiftTypeId
      ? await prisma.shiftType.findUnique({
          where: { id: shiftTypeId },
          select: { startTime: true, name: true, chipLabel: true, code: true }
        })
      : null;

    const dayLimit = await assertStaffDayShiftLimit({
      staffId,
      date: dutyUtc,
      startTime: candidate?.startTime,
      rosterCode: snapshot?.roster,
      excludeAllocationId: excludeId,
      issueField: 'dutyDate'
    });

    const rows = await prisma.rosterAllocation.findMany({
      where: {
        staffId,
        date: dutyUtc,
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
            code: true,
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
      shiftLabel:
        row.shiftType.chipLabel ||
        (row.shiftType.code
          ? `${row.shiftType.code} — ${row.shiftType.name}`
          : row.shiftType.name),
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

    if (sameShiftTypeExists) {
      blocksSave = true;
      blockReason =
        'This staff member already has this shift type on the selected date.';
    } else if (!dayLimit.ok) {
      blocksSave = true;
      blockReason = dayLimit.message;
    } else if (allocations.length > 0) {
      const labels = allocations
        .map((row) => `${row.shiftLabel} (${row.startTime}–${row.endTime})`)
        .join('; ');
      infoMessage = `Also rostered that day: ${labels}. Day limit ${limit} (currently ${allocations.length}).`;
    }

    const softWarnMessages: string[] = [];
    if (!blocksSave) {
      const leaveWarn = await assertLeaveSoftWarn({
        staffId,
        date: dutyUtc,
        startTime: candidate?.startTime,
        staffLabel: snapshot
          ? snapshot.staffCode
            ? `${snapshot.staffCode} — ${snapshot.staffName}`
            : snapshot.staffName
          : undefined,
        acknowledgedWarnings: false
      });
      if (!leaveWarn.ok) {
        softWarnMessages.push(...leaveWarn.softWarnings);
      }

      const weeklyOffWarn = await assertWeeklyOffSoftWarn({
        staffId,
        date: dutyUtc,
        startTime: candidate?.startTime,
        staffLabel: snapshot
          ? snapshot.staffCode
            ? `${snapshot.staffCode} — ${snapshot.staffName}`
            : snapshot.staffName
          : undefined,
        acknowledgedWarnings: false
      });
      if (!weeklyOffWarn.ok) {
        softWarnMessages.push(...weeklyOffWarn.softWarnings);
      }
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
        infoMessage,
        softWarnMessages
      }
    };
  } catch (error: any) {
    console.error('getDutyConflictPreview error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to check duty conflicts' }
    };
  }
}

export async function saveDutyAllocation(
  payload: SaveRosterAllocationDraftPayload,
  user?: AuditUser
) {
  if (payload.allocationId) {
    const existing = await prisma.rosterAllocation.findUnique({
      where: { id: payload.allocationId },
      select: {
        id: true,
        status: true,
        date: true,
        department: true,
        unit: true,
        roster: true,
        shiftRosterId: true
      }
    });
    if (!existing) {
      return { success: false, error: { message: 'Duty allocation not found' } };
    }
    const lock = await assertWritableAllocation(existing);
    if (!lock.ok) {
      return publishedLockError();
    }
  }

  if (!payload.dutyLocationDepartmentId?.trim()) {
    return {
      success: false,
      error: {
        message: 'Duty department is required',
        issues: {
          dutyLocationDepartmentId: ['Select a duty department']
        }
      }
    };
  }

  if (payload.staffId) {
    const snapshot = await getStaffSnapshot(payload.staffId);
    if (snapshot) {
      payload = {
        ...payload,
        // Let saveRosterAllocationDraft snapshot department from the duty department FK.
        department: undefined,
        unit: payload.unit ?? snapshot.unit,
        roster: payload.roster ?? snapshot.roster
      };
    }
  }

  return saveRosterAllocationDraft(payload, user);
}

export async function swapDutyAllocations(
  payload: SwapDutyPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  message?: string;
  error?: {
    message?: string;
    issues?: Record<string, string[]>;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  try {
    const parsed = swapSchema.safeParse(payload);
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
    if (data.staffId === data.otherStaffId) {
      return {
        success: false,
        error: {
          message: 'Select a different registered staff member',
          issues: { otherStaffId: ['Must be different from the first staff member'] }
        }
      };
    }

    const dutyUtc = new Date(
      Date.UTC(
        data.dutyDate.getFullYear(),
        data.dutyDate.getMonth(),
        data.dutyDate.getDate()
      )
    );

    const swapSelect = {
      id: true,
      staffId: true,
      staffName: true,
      staffCode: true,
      shiftTypeId: true,
      hours: true,
      status: true,
      date: true,
      department: true,
      unit: true,
      roster: true,
      shiftRosterId: true,
      shiftType: { select: { startTime: true, endTime: true } }
    } as const;

    const left = data.allocationId
      ? await prisma.rosterAllocation.findUnique({
          where: { id: data.allocationId },
          select: swapSelect
        })
      : await prisma.rosterAllocation.findFirst({
          where: { staffId: data.staffId, date: dutyUtc },
          select: swapSelect
        });

    if (!left) {
      return {
        success: false,
        error: { message: 'The selected staff member has no duty on this date' }
      };
    }

    // Prefer partner with the same shift type when staff has multiple duties that day.
    const right =
      (await prisma.rosterAllocation.findFirst({
        where: {
          staffId: data.otherStaffId,
          date: dutyUtc,
          shiftTypeId: left.shiftTypeId
        },
        select: swapSelect
      })) ??
      (await prisma.rosterAllocation.findFirst({
        where: { staffId: data.otherStaffId, date: dutyUtc },
        select: swapSelect
      }));

    if (!right) {
      return {
        success: false,
        error: {
          message:
            'Swap requires both staff members to already have a duty on this date. Use Replace to assign the duty to another staff member.'
        }
      };
    }

    const [leftLock, rightLock] = await Promise.all([
      assertWritableAllocation(left),
      assertWritableAllocation(right)
    ]);
    if (!leftLock.ok || !rightLock.ok) {
      return publishedLockError();
    }

    const staffLabel = (row: {
      staffName: string;
      staffCode: string;
    }) =>
      row.staffName
        ? row.staffCode
          ? `${row.staffName} (${row.staffCode})`
          : row.staffName
        : undefined;

    // INT-L2 + weekly-off — soft warn if either staff has leave / weekly off on swap day.
    const [leftLeave, rightLeave, leftWeeklyOff, rightWeeklyOff] =
      await Promise.all([
        assertLeaveSoftWarn({
          staffId: left.staffId,
          date: dutyUtc,
          startTime: right.shiftType.startTime,
          acknowledgedWarnings: data.acknowledgedWarnings,
          staffLabel: staffLabel(left)
        }),
        assertLeaveSoftWarn({
          staffId: right.staffId,
          date: dutyUtc,
          startTime: left.shiftType.startTime,
          acknowledgedWarnings: data.acknowledgedWarnings,
          staffLabel: staffLabel(right)
        }),
        assertWeeklyOffSoftWarn({
          staffId: left.staffId,
          date: dutyUtc,
          startTime: right.shiftType.startTime,
          acknowledgedWarnings: data.acknowledgedWarnings,
          staffLabel: staffLabel(left)
        }),
        assertWeeklyOffSoftWarn({
          staffId: right.staffId,
          date: dutyUtc,
          startTime: left.shiftType.startTime,
          acknowledgedWarnings: data.acknowledgedWarnings,
          staffLabel: staffLabel(right)
        })
      ]);
    if (
      !leftLeave.ok ||
      !rightLeave.ok ||
      !leftWeeklyOff.ok ||
      !rightWeeklyOff.ok
    ) {
      const softWarnings = [
        ...(!leftLeave.ok ? leftLeave.softWarnings : []),
        ...(!rightLeave.ok ? rightLeave.softWarnings : []),
        ...(!leftWeeklyOff.ok ? leftWeeklyOff.softWarnings : []),
        ...(!rightWeeklyOff.ok ? rightWeeklyOff.softWarnings : [])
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

    const [leftLimit, rightLimit, leftTime, rightTime] = await Promise.all([
      assertStaffDayShiftLimit({
        staffId: left.staffId,
        date: left.date,
        startTime: right.shiftType.startTime,
        rosterCode: left.roster,
        excludeAllocationId: left.id
      }),
      assertStaffDayShiftLimit({
        staffId: right.staffId,
        date: right.date,
        startTime: left.shiftType.startTime,
        rosterCode: right.roster,
        excludeAllocationId: right.id
      }),
      assertDutyTimeRules({
        staffId: left.staffId,
        civilDate: left.date,
        startTime: right.shiftType.startTime,
        endTime: right.shiftType.endTime,
        excludeAllocationId: left.id
      }),
      assertDutyTimeRules({
        staffId: right.staffId,
        civilDate: right.date,
        startTime: left.shiftType.startTime,
        endTime: left.shiftType.endTime,
        excludeAllocationId: right.id
      })
    ]);
    const swapBlocked =
      (!leftLimit.ok && leftLimit.message) ||
      (!rightLimit.ok && rightLimit.message) ||
      (!leftTime.ok && leftTime.message) ||
      (!rightTime.ok && rightTime.message);
    if (swapBlocked) {
      return { success: false, error: { message: swapBlocked } };
    }

    const auditUser = toAuditUser(user);
    await prisma.$transaction([
      prisma.rosterAllocation.update({
        where: { id: left.id },
        data: {
          shiftTypeId: right.shiftTypeId,
          hours: right.hours,
          updatedBy: auditUser?.id
        }
      }),
      prisma.rosterAllocation.update({
        where: { id: right.id },
        data: {
          shiftTypeId: left.shiftTypeId,
          hours: left.hours,
          updatedBy: auditUser?.id
        }
      })
    ]);

    return { success: true, message: 'Duty shifts swapped' };
  } catch (error: any) {
    console.error('swapDutyAllocations error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to swap duty shifts' }
    };
  }
}

export async function replaceDutyStaff(
  payload: ReplaceDutyPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  message?: string;
  error?: {
    message?: string;
    issues?: Record<string, string[]>;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  try {
    const parsed = replaceSchema.safeParse(payload);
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
    if (data.staffId === data.replacementStaffId) {
      return {
        success: false,
        error: {
          message: 'Select a different registered staff member',
          issues: {
            replacementStaffId: ['Must be different from the staff being replaced']
          }
        }
      };
    }

    const dutyUtc = new Date(
      Date.UTC(
        data.dutyDate.getFullYear(),
        data.dutyDate.getMonth(),
        data.dutyDate.getDate()
      )
    );

    const allocation = data.allocationId
      ? await prisma.rosterAllocation.findUnique({
          where: { id: data.allocationId },
          select: {
            id: true,
            staffId: true,
            shiftTypeId: true,
            status: true,
            date: true,
            department: true,
            unit: true,
            roster: true,
            shiftRosterId: true,
            shiftType: { select: { startTime: true, endTime: true, name: true } }
          }
        })
      : await prisma.rosterAllocation.findFirst({
          where: { staffId: data.staffId, date: dutyUtc },
          select: {
            id: true,
            staffId: true,
            shiftTypeId: true,
            status: true,
            date: true,
            department: true,
            unit: true,
            roster: true,
            shiftRosterId: true,
            shiftType: { select: { startTime: true, endTime: true, name: true } }
          }
        });

    if (!allocation) {
      return {
        success: false,
        error: { message: 'The selected staff member has no duty on this date' }
      };
    }

    const lock = await assertWritableAllocation(allocation);
    if (!lock.ok) {
      return publishedLockError();
    }

    const sameShift = await prisma.rosterAllocation.findFirst({
      where: {
        staffId: data.replacementStaffId,
        date: allocation.date,
        shiftTypeId: allocation.shiftTypeId,
        id: { not: allocation.id }
      },
      select: { id: true }
    });
    if (sameShift) {
      return {
        success: false,
        error: {
          message:
            'Replacement staff already has this shift type on this date'
        }
      };
    }

    const snapshot = await getStaffSnapshot(data.replacementStaffId);
    if (!snapshot) {
      return { success: false, error: { message: 'Replacement staff not found' } };
    }

    const dayLimit = await assertStaffDayShiftLimit({
      staffId: data.replacementStaffId,
      date: allocation.date,
      startTime: allocation.shiftType.startTime,
      rosterCode: snapshot.roster || allocation.roster,
      excludeAllocationId: allocation.id,
      issueField: 'replacementStaffId'
    });
    if (!dayLimit.ok) {
      return {
        success: false,
        error: { message: dayLimit.message, issues: dayLimit.issues }
      };
    }

    const timeRules = await assertDutyTimeRules({
      staffId: data.replacementStaffId,
      civilDate: allocation.date,
      startTime: allocation.shiftType.startTime,
      endTime: allocation.shiftType.endTime,
      excludeAllocationId: allocation.id
    });
    if (!timeRules.ok) {
      return {
        success: false,
        error: { message: timeRules.message }
      };
    }

    const replacementLabel = snapshot.staffName
      ? snapshot.staffCode
        ? `${snapshot.staffName} (${snapshot.staffCode})`
        : snapshot.staffName
      : undefined;

    // INT-L2 + weekly-off — soft warn for replacement staff.
    const [leaveWarn, weeklyOffWarn] = await Promise.all([
      assertLeaveSoftWarn({
        staffId: data.replacementStaffId,
        date: allocation.date,
        startTime: allocation.shiftType.startTime,
        acknowledgedWarnings: data.acknowledgedWarnings,
        staffLabel: replacementLabel
      }),
      assertWeeklyOffSoftWarn({
        staffId: data.replacementStaffId,
        date: allocation.date,
        startTime: allocation.shiftType.startTime,
        acknowledgedWarnings: data.acknowledgedWarnings,
        staffLabel: replacementLabel
      })
    ]);
    if (!leaveWarn.ok || !weeklyOffWarn.ok) {
      const softWarnings = [
        ...(!leaveWarn.ok ? leaveWarn.softWarnings : []),
        ...(!weeklyOffWarn.ok ? weeklyOffWarn.softWarnings : [])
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

    const auditUser = toAuditUser(user);
    await prisma.rosterAllocation.update({
      where: { id: allocation.id },
      data: {
        staffId: data.replacementStaffId,
        staffCode: snapshot.staffCode,
        staffName: snapshot.staffName,
        department: snapshot.department || allocation.department,
        unit: snapshot.unit || allocation.unit,
        roster: snapshot.roster || allocation.roster,
        updatedBy: auditUser?.id
      }
    });

    return { success: true, message: 'Duty staff replaced' };
  } catch (error: any) {
    console.error('replaceDutyStaff error:', error);
    if (error?.code === 'P2002') {
      return {
        success: false,
        error: {
          message:
            'Replacement staff already has this shift type on this date'
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to replace duty staff' }
    };
  }
}

export async function updateDutyAttendance(
  payload: UpdateDutyAttendancePayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = attendanceSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const allocation = await prisma.rosterAllocation.findUnique({
      where: { id: parsed.data.allocationId },
      select: {
        id: true,
        status: true,
        date: true,
        department: true,
        unit: true,
        roster: true,
        shiftRosterId: true
      }
    });
    if (!allocation) {
      return { success: false, error: { message: 'Duty allocation not found' } };
    }

    const lock = await assertWritableAllocation(allocation);
    if (!lock.ok) {
      return publishedLockError();
    }

    const auditUser = toAuditUser(user);
    await prisma.rosterAllocation.update({
      where: { id: allocation.id },
      data: {
        attendance: parsed.data.attendance,
        updatedBy: auditUser?.id
      }
    });

    return { success: true, message: 'Attendance updated' };
  } catch (error: any) {
    console.error('updateDutyAttendance error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update attendance' }
    };
  }
}

export async function deleteDutyAllocation(
  id: string,
  user?: AuditUser
): Promise<{
  success: boolean;
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid allocation ID' } };
    }

    const allocation = await prisma.rosterAllocation.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        date: true,
        department: true,
        unit: true,
        roster: true,
        shiftRosterId: true
      }
    });
    if (!allocation) {
      return { success: false, error: { message: 'Duty allocation not found' } };
    }

    const lock = await assertWritableAllocation(allocation);
    if (!lock.ok) {
      return { success: false, error: { message: PUBLISHED_LOCK_MESSAGE } };
    }

    void user;
    await prisma.rosterAllocation.delete({ where: { id } });
    return { success: true, message: 'Duty allocation deleted' };
  } catch (error: any) {
    console.error('deleteDutyAllocation error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete duty allocation' }
    };
  }
}

const HISTORY_TITLES: Record<string, string> = {
  'duty.roster.assigned': 'Duty assigned',
  'duty.roster.updated': 'Duty updated',
  'duty.roster.swapped': 'Duty shifts swapped',
  'duty.roster.replaced': 'Duty staff replaced',
  'duty.roster.attendanceUpdated': 'Attendance updated',
  'duty.roster.deleted': 'Duty allocation deleted'
};

export async function getDutyRosterHistory(id: string): Promise<{
  success: boolean;
  data?: DutyRosterHistoryEntry[];
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid allocation ID' } };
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

    return {
      success: true,
      data: withUsers.map((log) => {
        const metadata = (log.metadata ?? {}) as {
          staffName?: string;
          staffCode?: string;
        };
        const label = metadata.staffName || 'Duty allocation';
        const code = metadata.staffCode ? ` (${metadata.staffCode})` : '';
        return {
          id: log.id,
          title: HISTORY_TITLES[log.action] ?? 'Duty roster change',
          detail: `${label}${code}.`,
          userLabel: log.createdUser?.name ?? '—',
          at: toIsoString(log.createdAt)
        };
      }),
      message: 'Duty roster history fetched'
    };
  } catch (error: any) {
    console.error('getDutyRosterHistory error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch duty roster history' }
    };
  }
}
