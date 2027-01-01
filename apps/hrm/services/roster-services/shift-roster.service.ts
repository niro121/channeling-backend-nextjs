'use server';

import {
  addDays,
  eachDayOfInterval,
  format,
  parseISO,
  startOfWeek
} from 'date-fns';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import {
  assertShiftAllowedOnHoliday,
  getCalendarHolidayOnDate
} from '@/services/roster-services/holiday-duty-rule';
import { resolveAuthUsers } from '@/lib/helpers/resolve-auth-users.helper';
import { buildManageRosterFilterOptions } from '@/lib/helpers/roster/manage-roster-filter-options.helper';
import {
  approvedLeaveHitsCoverDuty,
  findApprovedLeaveForDuty,
  loadApprovedLeaveHitsByStaffInRange
} from '@/lib/helpers/roster/leave-roster-soft-warn.helper';
import {
  assignmentEffectiveToLowerBound,
  toColomboDateIso
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  classifyCopyTarget,
  COPY_PERIOD_SOURCES,
  emptyCopyCounts,
  resolveCopyWindow,
  totalSkipped
} from '@/lib/helpers/roster/copy-period';
import {
  decideFillDay,
  derivedOtHours,
  dutyOwnerModule,
  isDutyInsideStandingWindow,
  isShiftRosterDutyEditable,
  isWeeklyOffOnCivilDay,
  listPlannedAssignmentsForDay,
  pickHomeRosterCode
} from '@/lib/helpers/roster/roster-day-rules';
import {
  assertWeeklyOffSoftWarn,
  assertWeeklyOffSoftWarnForAllocations
} from '@/lib/helpers/roster/weekly-off-soft-warn.helper';
import {
  assertStaffDayShiftLimit,
  getShiftsPerPersonPerDayLimit
} from '@/lib/helpers/roster/shifts-per-person-per-day.helper';
import { assertDutyTimeRules } from '@/lib/helpers/roster/roster-duty-time.helper';
import {
  explainDutyWindow,
  rosterDayOfStart
} from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';
import { getActiveTimeframeSettings } from '@/lib/helpers/timeframe-policy/timeframe-policy-store.helper';
import {
  shiftToInterval,
  intervalsOverlap
} from '@/lib/helpers/roster/shift-time-overlap.helper';
import { generateRecordCode } from '@/lib/conventions/record-code-generator';
import { getDepartmentOptions } from '@/services/organization-services/department.service';
import { getUnitOptions } from '@/services/organization-services/unit.service';
import { getDesignationOptions } from '@/services/hr-admin-services/designation.service';
import { getStaffGradeOptions } from '@/services/hr-admin-services/staff-grade.service';
import type {
  ClearShiftRosterDraftsData,
  ClearShiftRosterDraftsRequest,
  CopyFromPreviousPeriodData,
  CopyFromPreviousPeriodRequest,
  DeleteShiftRosterStaffAllocationsPayload,
  LoadRosterParams,
  LoadRosterResult,
  PlannedDutyCell,
  ShiftRosterHistoryEntry,
  ShiftRosterPeriodAudit,
  RosterAllocationStatus,
  RosterFilterOption,
  RosterFilterOptions,
  RosterConflictItem,
  RosterGridSummary,
  RosterDayCellContext,
  RosterStaffRow,
  SaveRosterAllocationDraftPayload,
  ShiftCell,
  ShiftTypeChip
} from '@/types/roster';
import {
  DUTY_ATTENDANCE_VALUES,
  SHIFT_ROSTER_CODE_PREFIX
} from '@/types/roster';

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Master options first; append legacy snapshot values not present on the master. */
function mergeMasterWithLegacy(
  master: RosterFilterOption[],
  legacyValues: Array<string | null | undefined>,
  nameById?: Map<string, string>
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
    byId.set(id, { id, name: nameById?.get(id) ?? id });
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

function resolveOrgLabel(
  value: string | null | undefined,
  nameById: Map<string, string>
): string {
  const id = (value ?? '').trim();
  if (!id) return '';
  return nameById.get(id) ?? id;
}

function iso(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}

function startOfDay(dateStr: string): Date {
  const d = parseISO(dateStr);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

function buildWeekMeta(fromDate: string, toDate: string) {
  const from = parseISO(fromDate);
  const to = parseISO(toDate);
  const days = eachDayOfInterval({ start: from, end: to });
  const dayIsos = days.map(iso);
  return {
    dayIsos,
    weekLabel: `Week of ${format(from, 'dd MMM yyyy')} - ${format(to, 'dd MMM yyyy')}`,
    weekRangeShort: `${format(from, 'dd')}-${format(to, 'dd MMM')}`
  };
}

function currentWeekRange(): { fromDate: string; toDate: string } {
  const now = new Date();
  const weekStart = startOfWeek(now, { weekStartsOn: 0 });
  return {
    fromDate: iso(weekStart),
    toDate: iso(addDays(weekStart, 6))
  };
}

/**
 * Period header scope: Department + Roster + dates only.
 * The Shift Roster `unit` filter is an Organization Unit master id
 * (RosterAllocation.dutyUnitId) and is a grid/view filter — `ShiftRoster.unit`
 * is a legacy assignment-snapshot string and must never be matched against it.
 */
function periodScopeWhere(input: {
  department?: string;
  roster?: string;
  fromDate: Date;
  toDate: Date;
}) {
  return {
    fromDate: input.fromDate,
    toDate: input.toDate,
    ...(input.department ? { department: input.department } : {}),
    ...(input.roster ? { roster: input.roster } : {})
  };
}

async function loadPeriodAudit(input: {
  department: string;
  roster: string;
  fromDate: Date;
  toDate: Date;
}): Promise<ShiftRosterPeriodAudit | null> {
  const period = await prisma.shiftRoster.findFirst({
    where: periodScopeWhere(input),
    orderBy: { updatedAt: 'desc' },
    select: {
      createdAt: true,
      updatedAt: true,
      createdBy: true,
      updatedBy: true,
      status: true,
      publishedAt: true
    }
  });

  if (!period) return null;

  const [withUsers] = await resolveAuthUsers([period]);

  return {
    createdByLabel: withUsers.createdUser?.name ?? '—',
    createdAt: period.createdAt.toISOString(),
    updatedByLabel: withUsers.updatedUser?.name ?? '—',
    updatedAt: period.updatedAt.toISOString(),
    publishedLabel:
      period.status === 'published' && period.publishedAt
        ? `Published ${format(period.publishedAt, 'dd MMM yyyy')}`
        : null
  };
}

/**
 * Published-period lock for one staff + civil day.
 * 1) Exact dept/roster period covering the date (periods are not keyed by Org Unit), or
 * 2) the staff already belongs to a published period covering the date
 *    (any allocation linked to that period).
 * Roster Amendments are the only way to change a locked day.
 */
async function findPublishedLockPeriodId(input: {
  staffId: string;
  date: Date;
  department: string;
  roster: string;
}): Promise<string | null> {
  const exact = await prisma.shiftRoster.findFirst({
    where: {
      department: input.department,
      roster: input.roster,
      status: 'published',
      fromDate: { lte: input.date },
      toDate: { gte: input.date }
    },
    select: { id: true }
  });
  if (exact) return exact.id;

  const covering = await prisma.shiftRoster.findMany({
    where: {
      status: 'published',
      fromDate: { lte: input.date },
      toDate: { gte: input.date }
    },
    select: { id: true }
  });
  if (covering.length === 0) return null;

  const linked = await prisma.rosterAllocation.findFirst({
    where: {
      staffId: input.staffId,
      shiftRosterId: { in: covering.map((p) => p.id) }
    },
    select: { shiftRosterId: true }
  });
  return linked?.shiftRosterId ?? null;
}

/** Day ISO → true when the staff row is inside a published period (grid hint). */
async function loadPublishedLockDaysByStaff(input: {
  rows: Array<{
    staffId: string;
    department: string;
    unit: string;
    roster: string;
  }>;
  dayIsos: string[];
  fromDate: Date;
  toDate: Date;
}): Promise<Map<string, Record<string, boolean>>> {
  const result = new Map<string, Record<string, boolean>>();
  if (input.rows.length === 0) return result;

  const periods = await prisma.shiftRoster.findMany({
    where: {
      status: 'published',
      fromDate: { lte: input.toDate },
      toDate: { gte: input.fromDate }
    },
    select: {
      id: true,
      department: true,
      unit: true,
      roster: true,
      fromDate: true,
      toDate: true
    }
  });
  if (periods.length === 0) return result;

  const linkedAllocations = await prisma.rosterAllocation.findMany({
    where: {
      staffId: { in: input.rows.map((r) => r.staffId) },
      shiftRosterId: { in: periods.map((p) => p.id) }
    },
    select: { staffId: true, shiftRosterId: true }
  });
  const linkedByStaff = new Map<string, Set<string>>();
  for (const row of linkedAllocations) {
    const set = linkedByStaff.get(row.staffId) ?? new Set<string>();
    set.add(row.shiftRosterId);
    linkedByStaff.set(row.staffId, set);
  }

  const norm = (v: string) => v.trim().toLowerCase();

  for (const row of input.rows) {
    const linked = linkedByStaff.get(row.staffId);
    const matching = periods.filter((p) => {
      if (linked?.has(p.id)) return true;
      return (
        norm(p.department) === norm(row.department) &&
        norm(p.unit) === norm(row.unit) &&
        norm(p.roster) === norm(row.roster)
      );
    });
    if (matching.length === 0) continue;
    const byDay: Record<string, boolean> = {};
    for (const dayIso of input.dayIsos) {
      const day = startOfDay(dayIso);
      byDay[dayIso] = matching.some(
        (p) => p.fromDate <= day && p.toDate >= day
      );
    }
    result.set(row.staffId, byDay);
  }
  return result;
}

const saveDraftSchema = z.object({
  allocationId: z.string().optional(),
  staffId: z.string().min(1, 'Staff member is required'),
  shiftTypeId: z.string().min(1, 'Shift type is required'),
  rosterDate: z.coerce.date(),
  periodFromDate: z.coerce.date(),
  periodToDate: z.coerce.date(),
  department: z.string().optional().nullable(),
  unit: z.string().optional().nullable(),
  designation: z.string().optional().nullable(),
  roster: z.string().optional().nullable(),
  // isLeave and OT are not accepted from the client. Leave comes from approved
  // leave applications; OT is derived from extra duties (see derivedOtHours).
  comments: z.string().max(500).optional().nullable(),
  dutyLocation: z.string().optional().nullable(),
  dutyLocationDepartmentId: z.string().optional().nullable(),
  dutyUnitId: z.string().optional().nullable(),
  supervisorId: z.string().optional().nullable(),
  attendance: z.enum(DUTY_ATTENDANCE_VALUES).optional().nullable(),
  /** extra = one-off duty added from a cell "+" (counts toward the day limit, OT = hours). */
  allocationSource: z.enum(['standing', 'adhoc', 'extra']).optional().nullable(),
  staffShiftAssignmentId: z.string().optional().nullable(),
  acknowledgedWarnings: z.boolean().optional()
});

const workflowRangeSchema = z.object({
  department: z.string().optional(),
  unit: z.string().optional(),
  roster: z.string().optional(),
  fromDate: z.string().min(1, 'From date is required'),
  toDate: z.string().min(1, 'To date is required'),
  acknowledgedWarnings: z.boolean().optional(),
  /** Fill from Assignments only: include assignments whose Auto Assign flag is off. */
  includeManual: z.boolean().optional()
});

function normalizeRangeInput(input: z.infer<typeof workflowRangeSchema>) {
  const fromDate = startOfDay(input.fromDate);
  const toDate = startOfDay(input.toDate);
  if (toDate < fromDate) {
    throw new Error('To date must be on or after From date');
  }
  return {
    department: input.department?.trim() ?? '',
    unit: input.unit?.trim() ?? '',
    roster: input.roster?.trim() ?? '',
    fromDate,
    toDate
  };
}

async function getScopedStaffForRange(input: {
  department: string;
  unit: string;
  roster: string;
  fromDate: Date;
  toDate: Date;
}) {
  const staff = await prisma.staff.findMany({
    where: { status: 1 },
    select: {
      id: true,
      employmentDetails: true,
      shiftAssignments: {
        where: {
          status: 'active',
          effectiveFrom: { lte: input.toDate },
          OR: [
            { effectiveTo: null },
            {
              effectiveTo: {
                gte: assignmentEffectiveToLowerBound(input.fromDate)
              }
            }
          ]
        },
        select: {
          department: true,
          unit: true,
          designation: true,
          manageRoster: { select: { departmentId: true } }
        }
      }
    }
  });

  return staff.filter((record) => {
    const assignment = record.shiftAssignments[0];
    if (!assignment) return false;
    const assignmentDept =
      assignment.department?.trim() ||
      assignment.manageRoster?.departmentId?.trim() ||
      '';
    if (input.department && assignmentDept !== input.department) return false;
    // `input.unit` is an Org Unit master id (dutyUnitId), not the legacy
    // assignment.unit string — never compare them; the grid filters by dutyUnitId.
    const employment = (record.employmentDetails as { employment?: { roster?: string | null } } | null)?.employment;
    if (input.roster && (employment?.roster ?? '') !== input.roster) return false;
    return true;
  });
}

async function ensureDraftShiftRoster(input: {
  department: string;
  unit: string;
  roster: string;
  fromDate: Date;
  toDate: Date;
  user?: AuditUser;
}) {
  const existing = await prisma.shiftRoster.findFirst({
    where: {
      department: input.department,
      unit: input.unit,
      roster: input.roster,
      fromDate: input.fromDate,
      toDate: input.toDate,
      status: 'draft'
    },
    select: { id: true }
  });

  if (existing) return existing.id;

  const generated = await generateRecordCode(SHIFT_ROSTER_CODE_PREFIX);
  if (!generated.success) {
    throw new Error('Failed to generate roster code. Please try again.');
  }

  const auditUser = toAuditUser(input.user);
  const rangeLabel = `${format(input.fromDate, 'dd MMM yyyy')} - ${format(input.toDate, 'dd MMM yyyy')}`;

  const created = await prisma.shiftRoster.create({
    data: {
      code: generated.code,
      name: input.roster
        ? `${input.roster} (${rangeLabel})`
        : `Shift Roster (${rangeLabel})`,
      department: input.department,
      unit: input.unit,
      roster: input.roster,
      fromDate: input.fromDate,
      toDate: input.toDate,
      status: 'draft',
      createdBy: auditUser?.id,
      updatedBy: auditUser?.id
    },
    select: { id: true }
  });

  return created.id;
}

/* ------------------------------------------------------------------ */
/*  Load roster (D4 read)                                              */
/* ------------------------------------------------------------------ */

export async function loadRoster(
  params: LoadRosterParams
): Promise<{
  success: boolean;
  data?: LoadRosterResult;
  message?: string;
  error?: { message?: string };
}> {
  try {
    const timeframeSettings = await getActiveTimeframeSettings();
    const defaults = currentWeekRange();
    const fromDate = params.fromDate || defaults.fromDate;
    const toDate = params.toDate || defaults.toDate;
    const exportScope = params.exportScope;
    const pageNum = Math.max(Number.parseInt(params.page || '1', 10), 1);
    // Grid lists stay capped at 100; export may request 100 / 500 / all.
    let pageSize: number;
    if (exportScope === 'all') {
      pageSize = Number.POSITIVE_INFINITY;
    } else if (exportScope === '100' || exportScope === '500') {
      pageSize = Number.parseInt(exportScope, 10);
    } else {
      pageSize = Math.min(
        Number.parseInt(params.limit || '20', 10) || 20,
        100
      );
    }
    const skip = (pageNum - 1) * pageSize;

    const fromUtc = startOfDay(fromDate);
    const toUtc = startOfDay(toDate);

    // 1. Get active staff with active shift assignments
    const assignmentWhere: Record<string, unknown> = {
      status: 'active',
      effectiveFrom: { lte: toUtc },
      OR: [
        { effectiveTo: null },
        { effectiveTo: { gte: assignmentEffectiveToLowerBound(fromUtc) } }
      ]
    };

    // Build staff where clause
    const staffWhere: Record<string, unknown> = { status: 1 };

    // Resolve staff filters via employment details
    if (params.search) {
      const q = params.search.trim();
      staffWhere.OR = [
        { code: { contains: q, mode: 'insensitive' } },
        { name: { contains: q, mode: 'insensitive' } }
      ];
    }

    // 2. Query staff with their active assignments + master filter options
    const [
      allStaff,
      shiftTypes,
      departmentRes,
      unitRes,
      designationRes,
      staffGradeRes
    ] = await Promise.all([
      prisma.staff.findMany({
        where: staffWhere,
        select: {
          id: true,
          code: true,
          name: true,
          employmentDetails: true,
          shiftAssignments: {
            where: assignmentWhere,
            select: {
              department: true,
              unit: true,
              designation: true,
              weeklyOffDay: true,
              manageRoster: {
                select: { code: true, departmentId: true }
              }
            },
            take: 1
          }
        },
        orderBy: { code: 'asc' }
      }),
      prisma.shiftType.findMany({
        where: { status: 'active' },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          startTime: true,
          endTime: true,
          durationHours: true,
          holidayMode: true,
          holidayEligible: true
        }
      }),
      getDepartmentOptions(),
      getUnitOptions(),
      getDesignationOptions(),
      getStaffGradeOptions()
    ]);

    const departmentMaster = departmentRes.data ?? [];
    const unitMaster = unitRes.data ?? [];
    const designationMaster = designationRes.data ?? [];
    const staffGradeMaster = staffGradeRes.data ?? [];

    const departmentNameById = new Map(
      departmentMaster.map((row) => [row.id, row.name])
    );
    const unitNameById = new Map(unitMaster.map((row) => [row.id, row.name]));
    const designationNameById = new Map(
      designationMaster.map((row) => [row.id, row.name])
    );
    const staffGradeNameById = new Map(
      staffGradeMaster.map((row) => [row.id, row.name])
    );

    // Staff with active standing assignments (planning board baseline).
    let staffWithAssignments = allStaff.filter(
      (s) => s.shiftAssignments.length > 0
    );

    // Also include staff who have duties in range without a covering assignment
    // (e.g. public-holiday / ad-hoc allocate).
    const rangeAllocMeta = await prisma.rosterAllocation.findMany({
      where: { date: { gte: fromUtc, lte: toUtc } },
      select: {
        staffId: true,
        department: true,
        unit: true,
        roster: true,
        dutyUnitId: true
      }
    });
    const assignedIdSet = new Set(staffWithAssignments.map((s) => s.id));
    const allocOnlyIdSet = new Set(
      rangeAllocMeta
        .map((row) => row.staffId)
        .filter((id) => !assignedIdSet.has(id))
    );
    const orgSnapshotByStaff = new Map<
      string,
      { department: string; unit: string; roster: string }
    >();
    for (const row of rangeAllocMeta) {
      if (!allocOnlyIdSet.has(row.staffId) || orgSnapshotByStaff.has(row.staffId)) {
        continue;
      }
      orgSnapshotByStaff.set(row.staffId, {
        department: row.department ?? '',
        unit: row.unit ?? '',
        roster: row.roster ?? ''
      });
    }

    type GridStaff = (typeof allStaff)[number] & {
      shiftAssignments: Array<{
        department: string;
        unit: string;
        designation: string;
        weeklyOffDay: string;
        manageRoster: { code: string; departmentId: string } | null;
      }>;
    };

    const assignmentDepartmentId = (
      assignment:
        | {
            department?: string | null;
            manageRoster?: { departmentId?: string | null } | null;
          }
        | null
        | undefined
    ) =>
      (assignment?.department?.trim() ||
        assignment?.manageRoster?.departmentId?.trim() ||
        '') as string;

    let allocationOnlyStaff: GridStaff[] = allStaff
      .filter((s) => allocOnlyIdSet.has(s.id))
      .map((s) => {
        const snap = orgSnapshotByStaff.get(s.id);
        const employment = (s.employmentDetails as {
          employment?: {
            department?: string | null;
            unit?: string | null;
            staffDesignation?: string | null;
          };
        } | null)?.employment;
        return {
          ...s,
          shiftAssignments: [
            {
              department:
                snap?.department || employment?.department || '',
              unit: snap?.unit || employment?.unit || '',
              designation: employment?.staffDesignation || '',
              // Allocation-only staff have no standing assignment, so no weekly off or roster code here.
              weeklyOffDay: '',
              manageRoster: null
            }
          ]
        };
      });

    let gridStaff: GridStaff[] = [
      ...staffWithAssignments,
      ...allocationOnlyStaff
    ];

    // Apply department / unit / designation / grade / roster filters
    if (params.department) {
      const deptFilter = params.department.trim();
      gridStaff = gridStaff.filter((s) =>
        matchesOrgFilter(
          assignmentDepartmentId(s.shiftAssignments[0]),
          deptFilter,
          departmentNameById
        )
      );
    }
    if (params.unit) {
      const unitFilter = params.unit.trim();
      const staffOnDutyInUnit = new Set(
        rangeAllocMeta
          .filter((row) => row.dutyUnitId === unitFilter)
          .map((row) => row.staffId)
      );
      gridStaff = gridStaff.filter(
        (s) =>
          staffOnDutyInUnit.has(s.id) ||
          matchesOrgFilter(
            s.shiftAssignments[0]?.unit,
            unitFilter,
            unitNameById
          )
      );
    }
    if (params.designation) {
      const designationFilter = params.designation.trim();
      gridStaff = gridStaff.filter((s) =>
        matchesOrgFilter(
          s.shiftAssignments[0]?.designation,
          designationFilter,
          designationNameById
        )
      );
    }
    if (params.staffGrade) {
      const gradeFilter = params.staffGrade.trim();
      gridStaff = gridStaff.filter((s) => {
        const employment = (s.employmentDetails as any)?.employment;
        return matchesOrgFilter(
          employment?.staffGrade,
          gradeFilter,
          staffGradeNameById
        );
      });
    }

    // Employment roster — and allocation roster for assignment-less rows
    if (params.roster) {
      const rosterKey = params.roster.trim().toUpperCase();
      gridStaff = gridStaff.filter((s) => {
        const employment = (s.employmentDetails as any)?.employment;
        const employmentRoster = (employment?.roster ?? '')
          .trim()
          .toUpperCase();
        if (employmentRoster === rosterKey) return true;
        const snap = orgSnapshotByStaff.get(s.id);
        return (snap?.roster ?? '').trim().toUpperCase() === rosterKey;
      });
    }

    gridStaff = [...gridStaff].sort((a, b) =>
      (a.code ?? '').localeCompare(b.code ?? '')
    );

    const totalRecords = gridStaff.length;
    const pagedStaff = gridStaff.slice(skip, skip + pageSize);
    const staffIds = pagedStaff.map((s) => s.id);

    // Each staff member's own Manage Roster drives the day limit shown on "+ Extra duty".
    const homeRosterByStaff = new Map<string, string>();
    for (const staff of pagedStaff) {
      const assignment = staff.shiftAssignments[0];
      const employment = (staff.employmentDetails as {
        employment?: { roster?: string | null };
      } | null)?.employment;
      homeRosterByStaff.set(
        staff.id,
        pickHomeRosterCode({
          assignmentRoster: assignment?.manageRoster?.code,
          employmentRoster:
            employment?.roster ?? orgSnapshotByStaff.get(staff.id)?.roster
        })
      );
    }
    const rosterLimitByCode = new Map<string, number>();
    const homeRosterCodes = [...new Set(homeRosterByStaff.values())].filter(
      Boolean
    );
    if (homeRosterCodes.length) {
      const manageRosters = await prisma.manageRoster.findMany({
        where: { code: { in: homeRosterCodes } },
        select: { code: true, shiftsPerPersonPerDay: true }
      });
      for (const roster of manageRosters) {
        rosterLimitByCode.set(
          roster.code,
          Math.max(1, Math.floor(roster.shiftsPerPersonPerDay || 1))
        );
      }
    }

    // 3. Load allocations for these staff in date range
    const allocations = staffIds.length
      ? await prisma.rosterAllocation.findMany({
          where: {
            staffId: { in: staffIds },
            date: { gte: fromUtc, lte: toUtc }
          },
          select: {
            id: true,
            staffId: true,
            shiftTypeId: true,
            date: true,
            isLeave: true,
            hours: true,
            otHours: true,
            status: true,
            comments: true,
            allocationSource: true,
            staffShiftAssignmentId: true,
            holidayId: true,
            dutyLocationDepartmentId: true,
            dutyUnitId: true,
            supervisorId: true,
            createdAt: true,
            updatedAt: true,
            createdBy: true,
            updatedBy: true,
            dutyLocation: true,
            supervisorName: true,
            nightHours: true,
            startAt: true
          },
          orderBy: { date: 'asc' }
        })
      : [];

    const allocationsWithUsers = await resolveAuthUsers(allocations);
    const allocationById = new Map(
      allocationsWithUsers.map((alloc) => [alloc.id, alloc])
    );

    // Build shift type lookup
    const shiftTypeMap = new Map(
      shiftTypes.map((st) => [
        st.id,
        {
          id: st.id,
          code: st.code,
          name: st.name,
          startTime: st.startTime ?? '',
          endTime: st.endTime ?? '',
          timeRange:
            st.startTime && st.endTime
              ? `${st.startTime}-${st.endTime}`
              : '—',
          durationHours: st.durationHours ?? 0
        }
      ])
    );

    // Approved leave hits for amber chip hints (paged staff × loaded range).
    const approvedLeaveByStaff = await loadApprovedLeaveHitsByStaffInRange({
      staffIds,
      fromDate: fromUtc,
      toDate: toUtc
    });

    // Standing assignments overlapping the range: they plan duties on empty days
    // (ghost chips) until a row is filled. Nothing is written here.
    const standingAssignments = staffIds.length
      ? await prisma.staffShiftAssignment.findMany({
          where: {
            staffId: { in: staffIds },
            status: 'active',
            effectiveFrom: { lte: toUtc },
            OR: [
              { effectiveTo: null },
              { effectiveTo: { gte: assignmentEffectiveToLowerBound(fromUtc) } }
            ]
          },
          select: {
            id: true,
            code: true,
            staffId: true,
            shiftTypeId: true,
            rotationPattern: true,
            effectiveFrom: true,
            effectiveTo: true,
            weeklyOffDay: true,
            autoAssign: true,
            shiftType: {
              select: {
                code: true,
                name: true,
                startTime: true,
                endTime: true,
                status: true,
                holidayMode: true
              }
            },
            manageRoster: {
              select: {
                department: { select: { id: true, name: true, status: true } }
              }
            }
          },
          orderBy: { effectiveFrom: 'asc' }
        })
      : [];
    const planByStaff = new Map<
      string,
      Array<{
        id: string;
        code: string;
        shiftTypeId: string;
        rotationPattern: string;
        effectiveFromIso: string;
        effectiveToIso: string | null;
        weeklyOffDay: string;
        autoAssign: boolean;
        shiftActive: boolean;
        shiftCode: string;
        shiftName: string;
        timeRange: string;
        holidayMode: string | null;
        rosterDepartmentId: string;
        rosterDepartmentName: string;
      }>
    >();
    for (const sa of standingAssignments) {
      const list = planByStaff.get(sa.staffId) ?? [];
      list.push({
        id: sa.id,
        code: sa.code,
        shiftTypeId: sa.shiftTypeId,
        rotationPattern: sa.rotationPattern,
        effectiveFromIso: toColomboDateIso(sa.effectiveFrom),
        effectiveToIso: sa.effectiveTo
          ? toColomboDateIso(sa.effectiveTo)
          : null,
        weeklyOffDay: sa.weeklyOffDay,
        autoAssign: sa.autoAssign,
        shiftActive: sa.shiftType.status === 'active',
        shiftCode: sa.shiftType.code,
        shiftName: sa.shiftType.name,
        timeRange:
          sa.shiftType.startTime && sa.shiftType.endTime
            ? `${sa.shiftType.startTime}-${sa.shiftType.endTime}`
            : '—',
        holidayMode: sa.shiftType.holidayMode ?? null,
        rosterDepartmentId:
          sa.manageRoster?.department?.status === 1
            ? sa.manageRoster.department.id
            : '',
        rosterDepartmentName:
          sa.manageRoster?.department?.status === 1
            ? sa.manageRoster.department.name
            : ''
      });
      planByStaff.set(sa.staffId, list);
    }

    // 4. Build grid rows
    const weekMeta = buildWeekMeta(fromDate, toDate);
    let totalShifts = 0;
    let totalHoursSum = 0;
    let conflictCount = 0;
    const conflictItems: RosterConflictItem[] = [];
    const departmentSet = new Set<string>();

    const rows: RosterStaffRow[] = pagedStaff.map((staff) => {
      const assignment = staff.shiftAssignments[0];
      const employment = (staff.employmentDetails as {
        employment?: {
          department?: string | null;
          unit?: string | null;
          staffDesignation?: string | null;
        };
      } | null)?.employment;
      const dept = resolveOrgLabel(
        assignmentDepartmentId(assignment) || employment?.department || '',
        departmentNameById
      );
      const unit = resolveOrgLabel(
        assignment?.unit || employment?.unit || '',
        unitNameById
      );
      const designation = resolveOrgLabel(
        assignment?.designation || employment?.staffDesignation || '',
        designationNameById
      );

      if (dept) departmentSet.add(dept);

      const staffAllocations = allocations.filter(
        (a) => a.staffId === staff.id
      );

      const shifts: Record<string, ShiftCell[]> = Object.fromEntries(
        weekMeta.dayIsos.map((d) => [d, [] as ShiftCell[]])
      );
      const staffLeaveHits = approvedLeaveByStaff.get(staff.id) ?? [];
      const approvedLeaveByDay: Record<string, boolean> = Object.fromEntries(
        weekMeta.dayIsos.map((dayIso) => [
          dayIso,
          approvedLeaveHitsCoverDuty({
            hits: staffLeaveHits,
            date: parseISO(dayIso),
            settings: timeframeSettings
          })
        ])
      );
      // Duties per roster day (07:00 → 07:00), for the Manage Roster day limit.
      const rosterUsedByDay: Record<string, number> = {};
      for (const alloc of staffAllocations) {
        const st = shiftTypeMap.get(alloc.shiftTypeId);
        const rosterDay = st?.startTime
          ? rosterDayOfStart(alloc.date, st.startTime, timeframeSettings)
          : null;
        const key = (rosterDay ?? alloc.date).toISOString().slice(0, 10);
        rosterUsedByDay[key] = (rosterUsedByDay[key] ?? 0) + 1;
      }
      const rowRosterCode = homeRosterByStaff.get(staff.id) ?? '';
      const rowRosterLimit = rosterLimitByCode.get(rowRosterCode) ?? 1;

      let rowTotalHours = 0;
      let rowOtHours = 0;
      let rowStatus: RosterStaffRow['status'] = 'none';
      const dayIntervals = new Map<
        string,
        Array<{ start: number; end: number; label: string; timeRange: string }>
      >();

      for (const alloc of staffAllocations) {
        const dateKey = iso(alloc.date);

        if (shifts[dateKey] !== undefined) {
          const st = shiftTypeMap.get(alloc.shiftTypeId);
          const allocAudit = allocationById.get(alloc.id);
          const hasApprovedLeave = approvedLeaveHitsCoverDuty({
            hits: staffLeaveHits,
            date: alloc.date,
            startTime: st?.startTime,
            settings: timeframeSettings
          });
          const cell: ShiftCell = {
            allocationId: alloc.id,
            shiftTypeId: alloc.shiftTypeId,
            code: st?.code ?? '?',
            label: st?.name ?? 'Unknown',
            timeRange: st?.timeRange ?? '—',
            isLeave: alloc.isLeave,
            hasApprovedLeave,
            holidayId: alloc.holidayId ?? null,
            hours: alloc.hours,
            otHours: alloc.otHours,
            status: alloc.status as RosterAllocationStatus,
            comments: alloc.comments ?? '',
            allocationSource: alloc.allocationSource ?? 'adhoc',
            staffShiftAssignmentId: alloc.staffShiftAssignmentId ?? null,
            dutyLocationDepartmentId: alloc.dutyLocationDepartmentId ?? null,
            dutyUnitId: alloc.dutyUnitId ?? null,
            supervisorId: alloc.supervisorId ?? null,
            createdAt: alloc.createdAt.toISOString(),
            updatedAt: alloc.updatedAt.toISOString(),
            createdUser: allocAudit?.createdUser ?? null,
            updatedUser: allocAudit?.updatedUser ?? null,
            dutyLocation: alloc.dutyLocation ?? '',
            supervisorName: alloc.supervisorName ?? '',
            editableHere: isShiftRosterDutyEditable(alloc),
            ownerModule: dutyOwnerModule(alloc)
          };
          shifts[dateKey] = [...shifts[dateKey], cell];
          totalShifts++;
          // Leave duties are not hours worked.
          if (!alloc.isLeave) rowTotalHours += alloc.hours;
          rowOtHours += alloc.otHours;

          const times = st?.timeRange?.split('-');
          if (times && times.length === 2) {
            const interval = shiftToInterval(times[0], times[1]);
            if (interval) {
              const existing = dayIntervals.get(dateKey) ?? [];
              const overlaps = existing.filter((other) =>
                intervalsOverlap(interval, other)
              );
              for (const other of overlaps) {
                conflictCount++;
                conflictItems.push({
                  staffId: staff.id,
                  staffCode: staff.code ?? '',
                  staffName: staff.name ?? '',
                  dateIso: dateKey,
                  detail: `${cell.label} (${cell.timeRange}) overlaps ${other.label} (${other.timeRange})`
                });
              }
              dayIntervals.set(dateKey, [
                ...existing,
                {
                  ...interval,
                  label: cell.label,
                  timeRange: cell.timeRange
                }
              ]);
            }
          }

          // Amended wins over published so a mixed week still signals Amendments.
          if (alloc.status === 'amended') rowStatus = 'amended';
          else if (
            alloc.status === 'published' &&
            rowStatus !== 'amended'
          )
            rowStatus = 'published';
          else if (
            alloc.status === 'draft' &&
            rowStatus !== 'published' &&
            rowStatus !== 'amended'
          )
            rowStatus = 'draft';
        }
      }

      // Stable order within each day by start time label.
      for (const dayIso of weekMeta.dayIsos) {
        shifts[dayIso] = [...shifts[dayIso]].sort((a, b) =>
          a.timeRange.localeCompare(b.timeRange)
        );
      }

      totalHoursSum += rowTotalHours;

      const staffPlans = planByStaff.get(staff.id) ?? [];
      const plannedFor = (dayIso: string): PlannedDutyCell[] => {
        // A plan is done once its shift type is on the day (same staff + day + shift type is unique).
        const onDay = new Set(
          (shifts[dayIso] ?? []).map((cell) => cell.shiftTypeId)
        );
        return listPlannedAssignmentsForDay({
          dayIso,
          assignments: staffPlans
        })
          .filter((plan) => !onDay.has(plan.shiftTypeId))
          .map((plan) => ({
            assignmentId: plan.id,
            assignmentCode: plan.code,
            shiftTypeId: plan.shiftTypeId,
            shiftCode: plan.shiftCode,
            shiftName: plan.shiftName,
            timeRange: plan.timeRange,
            holidayMode: plan.holidayMode,
            autoAssign: plan.autoAssign,
            rosterDepartmentId: plan.rosterDepartmentId,
            rosterDepartmentName: plan.rosterDepartmentName
          }));
      };

      const dayContext: Record<string, RosterDayCellContext> = Object.fromEntries(
        weekMeta.dayIsos.map((dayIso) => [
          dayIso,
          {
            planned: plannedFor(dayIso),
            weeklyOff: isWeeklyOffOnCivilDay(
              assignment?.weeklyOffDay,
              new Date(`${dayIso}T00:00:00.000Z`)
            ),
            holidayName: null,
            rosterUsed: rosterUsedByDay[dayIso] ?? 0,
            rosterLimit: rowRosterLimit
          }
        ])
      );

      return {
        staffId: staff.id,
        staffCode: staff.code ?? '',
        staffName: staff.name ?? '',
        department: dept,
        unit,
        designation,
        shifts,
        approvedLeaveByDay,
        dayContext,
        assignments: staffPlans.map((plan) => ({
          id: plan.id,
          code: plan.code,
          shiftName: plan.shiftName,
          shiftCode: plan.shiftCode,
          timeRange: plan.timeRange,
          effectiveFrom: plan.effectiveFromIso,
          effectiveTo: plan.effectiveToIso,
          weeklyOffDay: plan.weeklyOffDay,
          autoAssign: plan.autoAssign,
          rotationPattern: plan.rotationPattern
        })),
        rosterCode: rowRosterCode,
        hasHomeRoster: Boolean(rowRosterCode),
        totalHours: rowTotalHours,
        otHours: rowOtHours,
        status: rowStatus
      };
    });

    // Option A — published periods are fully locked; grid hides Allocate there.
    const lockDaysByStaff = await loadPublishedLockDaysByStaff({
      rows: rows.map((row, index) => {
        const staff = pagedStaff[index];
        const employment = (staff.employmentDetails as {
          employment?: { roster?: string | null };
        } | null)?.employment;
        const snap = orgSnapshotByStaff.get(staff.id);
        const rosterRaw = (
          employment?.roster ??
          snap?.roster ??
          ''
        ).trim();
        return {
          staffId: row.staffId,
          department: row.department,
          unit: row.unit,
          roster: rosterRaw.includes('_') ? rosterRaw : rosterRaw.toUpperCase()
        };
      }),
      dayIsos: weekMeta.dayIsos,
      fromDate: fromUtc,
      toDate: toUtc
    });
    for (const row of rows) {
      const byDay = lockDaysByStaff.get(row.staffId);
      if (byDay) row.publishedLockByDay = byDay;
    }

    // 5. Build filter options — Dept/Unit/Designation/Grade from masters
    //    (+ legacy orphan dual-read); Rosters from Manage Rosters codes.
    const allDepts: string[] = [];
    const allDesignations: string[] = [];
    const allStaffGrades: string[] = [];
    const allRosters: string[] = [];

    for (const staff of allStaff) {
      if (staff.shiftAssignments.length === 0) continue;
      const a = staff.shiftAssignments[0];
      if (a.department) allDepts.push(a.department);
      if (a.designation) allDesignations.push(a.designation);
      const employment = (staff.employmentDetails as any)?.employment;
      if (employment?.roster) allRosters.push(employment.roster);
      if (employment?.staffGrade) allStaffGrades.push(employment.staffGrade);
    }

    const rosterFilterOptions =
      await buildManageRosterFilterOptions(allRosters);

    const filterOptions: RosterFilterOptions = {
      departments: mergeMasterWithLegacy(departmentMaster, allDepts),
      /** Organization Unit master (matches RosterAllocation.dutyUnitId). */
      units: unitMaster,
      rosters: rosterFilterOptions,
      designations: mergeMasterWithLegacy(designationMaster, allDesignations),
      staffGrades: mergeMasterWithLegacy(staffGradeMaster, allStaffGrades)
    };

    const summary: RosterGridSummary = {
      staffRostered: totalRecords,
      departments: departmentSet.size,
      shiftsThisWeek: totalShifts,
      totalHours: totalHoursSum,
      conflicts: conflictCount,
      conflictItems: conflictItems.slice(0, 25)
    };

    const shiftTypeChips: ShiftTypeChip[] = [...shiftTypeMap.values()];
    // Gazetted holidays in range — grid header hint (duty rule uses the same calendar).
    const holidayRows = await prisma.holidayCalendar.findMany({
      where: { date: { gte: fromUtc, lte: toUtc } },
      select: { date: true, name: true }
    });
    const holidayByDay: Record<string, string> = {};
    for (const row of holidayRows) {
      holidayByDay[row.date.toISOString().slice(0, 10)] = row.name;
    }
    for (const row of rows) {
      const dayContext = row.dayContext;
      if (!dayContext) continue;
      for (const dayIso of Object.keys(dayContext)) {
        dayContext[dayIso].holidayName = holidayByDay[dayIso] ?? null;
      }
    }

    const periodAudit = await loadPeriodAudit({
      department: params.department?.trim() ?? '',
      roster: params.roster?.trim() ?? '',
      fromDate: fromUtc,
      toDate: toUtc
    });

    return {
      success: true,
      data: {
        rows,
        totalRecords,
        summary,
        filterOptions,
        shiftTypes: shiftTypeChips,
        periodAudit,
        holidayByDay,
        ...weekMeta
      },
      message: 'Roster loaded'
    };
  } catch (error: any) {
    console.error('loadRoster error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to load roster'
      }
    };
  }
}

/**
 * Internal-only options. Never forwarded from client actions — callers on the
 * server (Public Holiday Shifts) pass `holidayDuty: true` to skip the holiday rule.
 */
/** The Manage Roster a staff member belongs to on a day (active assignment, then employment). */
async function resolveHomeRosterCode(input: {
  staffId: string;
  rosterDate: Date;
  employmentRoster?: string | null;
}): Promise<string> {
  const assignment = await prisma.staffShiftAssignment.findFirst({
    where: {
      staffId: input.staffId,
      status: 'active',
      effectiveFrom: { lte: input.rosterDate },
      OR: [
        { effectiveTo: null },
        {
          effectiveTo: {
            gte: assignmentEffectiveToLowerBound(input.rosterDate)
          }
        }
      ]
    },
    orderBy: { effectiveFrom: 'desc' },
    select: { manageRoster: { select: { code: true } } }
  });
  return pickHomeRosterCode({
    assignmentRoster: assignment?.manageRoster?.code,
    employmentRoster: input.employmentRoster
  });
}

export type SaveRosterAllocationDraftOptions = {
  /** Public Holiday Shifts saves its own holiday duties. */
  holidayDuty?: boolean;
  /**
   * Fill / Auto Assign / Copy. Writes the template chip even on approved leave
   * (flagged as leave) and skips the manual weekly-off prompt. Callers must
   * already have skipped weekly-off and holiday days.
   */
  systemFill?: boolean;
};

const LEAVE_BLOCK_HINT = 'Cancel the leave in Leave Applications to roster a duty.';

export async function saveRosterAllocationDraft(
  payload: SaveRosterAllocationDraftPayload,
  user?: AuditUser,
  options?: SaveRosterAllocationDraftOptions
): Promise<{
  success: boolean;
  data?: { id: string; shiftRosterId: string; isLeave?: boolean };
  message?: string;
  error?: {
    message?: string;
    issues?: Record<string, string[]>;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  try {
    const parsed = saveDraftSchema.safeParse(payload);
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
    const rosterDate = new Date(
      Date.UTC(
        data.rosterDate.getFullYear(),
        data.rosterDate.getMonth(),
        data.rosterDate.getDate()
      )
    );
    const periodFromDate = new Date(
      Date.UTC(
        data.periodFromDate.getFullYear(),
        data.periodFromDate.getMonth(),
        data.periodFromDate.getDate()
      )
    );
    const periodToDate = new Date(
      Date.UTC(
        data.periodToDate.getFullYear(),
        data.periodToDate.getMonth(),
        data.periodToDate.getDate()
      )
    );

    if (periodToDate < periodFromDate) {
      return {
        success: false,
        error: {
          message: 'Period end date must be on or after start date',
          issues: { periodToDate: ['Must be on or after the start date'] }
        }
      };
    }
    if (rosterDate < periodFromDate || rosterDate > periodToDate) {
      return {
        success: false,
        error: {
          message: 'Roster date must be within the selected period',
          issues: { rosterDate: ['Must be within the selected period'] }
        }
      };
    }

    const allocationSource: 'standing' | 'adhoc' | 'extra' =
      data.allocationSource === 'standing'
        ? 'standing'
        : data.allocationSource === 'extra'
          ? 'extra'
          : 'adhoc';
    const staffShiftAssignmentId =
      data.staffShiftAssignmentId?.trim() || null;

    if (allocationSource === 'standing' && !staffShiftAssignmentId) {
      return {
        success: false,
        error: {
          message: 'Select a standing shift assignment',
          issues: {
            staffShiftAssignmentId: [
              'Standing mode requires an assigned shift'
            ]
          }
        }
      };
    }
    if (allocationSource !== 'standing' && staffShiftAssignmentId) {
      return {
        success: false,
        error: {
          message: 'Only standing duties can link a standing assignment',
          issues: {
            staffShiftAssignmentId: ['Clear standing assignment for ad-hoc']
          }
        }
      };
    }

    const [staff, shiftType, standingAssignment] = await Promise.all([
      prisma.staff.findUnique({
        where: { id: data.staffId },
        select: {
          id: true,
          code: true,
          name: true,
          employmentDetails: true
        }
      }),
      prisma.shiftType.findUnique({
        where: { id: data.shiftTypeId },
        select: {
          id: true,
          name: true,
          durationHours: true,
          status: true,
          startTime: true,
          endTime: true,
          holidayMode: true,
          holidayEligible: true
        }
      }),
      staffShiftAssignmentId
        ? prisma.staffShiftAssignment.findUnique({
            where: { id: staffShiftAssignmentId },
            select: {
              id: true,
              staffId: true,
              shiftTypeId: true,
              status: true,
              effectiveFrom: true,
              effectiveTo: true,
              department: true,
              unit: true,
              manageRoster: {
                select: { code: true, departmentId: true }
              }
            }
          })
        : Promise.resolve(null)
    ]);

    if (!staff) {
      return { success: false, error: { message: 'Staff member not found' } };
    }
    if (!shiftType || shiftType.status !== 'active') {
      return {
        success: false,
        error: {
          message: 'Shift type not found or inactive',
          issues: { shiftTypeId: ['Select an active shift type'] }
        }
      };
    }

    if (allocationSource === 'standing') {
      if (!standingAssignment) {
        return {
          success: false,
          error: {
            message: 'Standing shift assignment not found',
            issues: { staffShiftAssignmentId: ['Select a valid assignment'] }
          }
        };
      }
      if (standingAssignment.staffId !== data.staffId) {
        return {
          success: false,
          error: {
            message: 'Assignment does not belong to the selected staff member',
            issues: { staffShiftAssignmentId: ['Select an assignment for this staff'] }
          }
        };
      }
      if (
        standingAssignment.status !== 'active' &&
        standingAssignment.status !== 'pending'
      ) {
        return {
          success: false,
          error: {
            message: 'Standing assignment is inactive',
            issues: { staffShiftAssignmentId: ['Select an active or pending assignment'] }
          }
        };
      }
      if (standingAssignment.shiftTypeId !== data.shiftTypeId) {
        return {
          success: false,
          error: {
            message: 'Shift type must match the standing assignment',
            issues: { shiftTypeId: ['Must match the selected assignment'] }
          }
        };
      }
      // Colombo civil day, not UTC calendar parts. A date picker stores local
      // midnight, which is 18:30 the previous day in UTC, so getUTCDate() reads
      // the assignment's last day as the day before.
      if (
        !isDutyInsideStandingWindow({
          dutyDate: rosterDate,
          effectiveFrom: standingAssignment.effectiveFrom,
          effectiveTo: standingAssignment.effectiveTo
        })
      ) {
        return {
          success: false,
          error: {
            message: 'Duty date is outside the standing assignment window',
            issues: {
              rosterDate: ['Must fall within the assignment effective dates']
            }
          }
        };
      }
    }

    const employment = (staff.employmentDetails as { employment?: { roster?: string | null } } | null)?.employment;
    // Manage Roster codes → uppercase; legacy placeholders (e.g. roster_a) unchanged.
    let rosterRaw = (
      data.roster ??
      standingAssignment?.manageRoster?.code ??
      employment?.roster ??
      ''
    ).trim();
    if (allocationSource === 'extra') {
      // Extra duty counts against the staff member's own roster, not the roster on screen.
      const homeRoster = await resolveHomeRosterCode({
        staffId: data.staffId,
        rosterDate,
        employmentRoster: employment?.roster
      });
      if (!homeRoster) {
        return {
          success: false,
          error: {
            message:
              'This staff member has no Manage Roster. Assign one before adding an extra duty.',
            issues: { staffId: ['Assign a Manage Roster to this staff member'] }
          }
        };
      }
      rosterRaw = homeRoster;
    }
    const rosterValue = rosterRaw.includes('_')
      ? rosterRaw
      : rosterRaw.toUpperCase();

    let dutyLocationName = (data.dutyLocation ?? '').trim();
    let dutyLocationDepartmentId =
      data.dutyLocationDepartmentId?.trim() || null;
    if (dutyLocationDepartmentId) {
      const dept = await prisma.department.findUnique({
        where: { id: dutyLocationDepartmentId },
        select: { id: true, name: true, status: true }
      });
      if (!dept || dept.status !== 1) {
        return {
          success: false,
          error: {
            message: 'Duty department not found or unpublished',
            issues: {
              dutyLocationDepartmentId: ['Select a published department']
            }
          }
        };
      }
      dutyLocationName = dept.name;
    }

    const dutyUnitId = data.dutyUnitId?.trim() || null;
    if (dutyUnitId) {
      const unitRow = await prisma.unit.findUnique({
        where: { id: dutyUnitId },
        select: {
          id: true,
          name: true,
          code: true,
          departmentId: true,
          status: true,
          department: { select: { id: true, name: true, status: true } }
        }
      });
      if (!unitRow || unitRow.status !== 1) {
        return {
          success: false,
          error: {
            message: 'Duty unit not found or unpublished',
            issues: { dutyUnitId: ['Select a published unit'] }
          }
        };
      }
      if (
        dutyLocationDepartmentId &&
        unitRow.departmentId !== dutyLocationDepartmentId
      ) {
        return {
          success: false,
          error: {
            message: 'Unit does not belong to the selected duty department',
            issues: { dutyUnitId: ['Select a unit in the chosen department'] }
          }
        };
      }
      // Unit implies its department — fill place department when the client omitted it.
      if (!dutyLocationDepartmentId && unitRow.departmentId) {
        if (!unitRow.department || unitRow.department.status !== 1) {
          return {
            success: false,
            error: {
              message: 'Duty unit department is not published',
              issues: { dutyUnitId: ['Select a unit in a published department'] }
            }
          };
        }
        dutyLocationDepartmentId = unitRow.departmentId;
        dutyLocationName = unitRow.department.name;
      }
    }

    const standingDepartment =
      standingAssignment?.department?.trim() ||
      standingAssignment?.manageRoster?.departmentId?.trim() ||
      '';
    const department = (
      data.department ??
      dutyLocationName ??
      standingDepartment
    ).trim();
    const unit = (data.unit ?? '').trim();

    const existingAllocation = data.allocationId
      ? await prisma.rosterAllocation.findUnique({
          where: { id: data.allocationId },
          select: {
            id: true,
            shiftRosterId: true,
            status: true,
            staffId: true,
            shiftTypeId: true,
            date: true,
            dutyLocation: true,
            dutyLocationDepartmentId: true,
            dutyUnitId: true,
            supervisorId: true,
            supervisorName: true,
            attendance: true,
            allocationSource: true,
            staffShiftAssignmentId: true,
            holidayId: true,
            nightHours: true,
            startAt: true
          }
        })
      : null;

    let supervisorName = existingAllocation?.supervisorName ?? '';
    let supervisorId =
      data.supervisorId !== undefined
        ? data.supervisorId?.trim() || null
        : (existingAllocation?.supervisorId ?? null);

    if (data.supervisorId !== undefined) {
      if (supervisorId) {
        const supervisor = await prisma.staff.findUnique({
          where: { id: supervisorId },
          select: { name: true }
        });
        supervisorName = supervisor?.name ?? '';
      } else {
        supervisorName = '';
      }
    }

    // Holiday handling — observes shift types cannot be normal duties on a gazetted holiday.
    const calendarHoliday = await getCalendarHolidayOnDate(rosterDate);
    const holidayRule = assertShiftAllowedOnHoliday({
      shiftType,
      holiday: calendarHoliday,
      holidayDuty: options?.holidayDuty === true
    });
    if (!holidayRule.ok) {
      return {
        success: false,
        error: {
          message: holidayRule.message,
          issues: { shiftTypeId: ['Holiday rule: pick a shift for this day or use Public Holiday Shifts'] }
        }
      };
    }

    const publishedPeriodId = await findPublishedLockPeriodId({
      staffId: data.staffId,
      date: rosterDate,
      department,
      roster: rosterValue
    });

    if (
      publishedPeriodId &&
      (!existingAllocation ||
        existingAllocation.status === 'published' ||
        existingAllocation.shiftRosterId === publishedPeriodId)
    ) {
      return {
        success: false,
        error: {
          message:
            'This date is already published. Use a roster amendment before changing it.',
          issues: {
            rosterDate: ['Published roster dates cannot be changed directly']
          }
        }
      };
    }

    // INT-R4 — Manage Roster shifts-per-person-per-day (roster day, 07:00 → 07:00).
    const dayLimit = await assertStaffDayShiftLimit({
      staffId: data.staffId,
      date: rosterDate,
      startTime: shiftType.startTime,
      rosterCode: rosterValue,
      excludeAllocationId: data.allocationId,
      issueField: 'rosterDate'
    });
    if (!dayLimit.ok) {
      return {
        success: false,
        error: {
          message: dayLimit.message,
          issues: dayLimit.issues
        }
      };
    }

    const staffLabel = staff.name
      ? staff.code
        ? `${staff.name} (${staff.code})`
        : staff.name
      : undefined;

    // Leave is derived, never typed. Approved leave covering the duty's roster day
    // flags the cell as leave. Pending leave is information only.
    const approvedLeave = await findApprovedLeaveForDuty({
      staffId: data.staffId,
      date: rosterDate,
      startTime: shiftType.startTime
    });
    const isLeave = approvedLeave.length > 0;

    // Approved leave is a hard rule for creating or moving a duty by hand. Fill and Copy
    // write the template chip flagged as leave instead. Editing a duty that is already
    // in place (same staff, day and shift type) stays allowed.
    // Replace / extra-duty edit: only Shift Roster's own drafts may be changed here.
    if (
      existingAllocation &&
      !isShiftRosterDutyEditable(existingAllocation)
    ) {
      return {
        success: false,
        error: {
          message:
            'This duty is managed in another module. Change it there instead.'
        }
      };
    }

    const isNewOrMoved =
      !existingAllocation ||
      existingAllocation.staffId !== data.staffId ||
      existingAllocation.shiftTypeId !== data.shiftTypeId ||
      existingAllocation.date.getTime() !== rosterDate.getTime();
    if (isLeave && isNewOrMoved && !options?.systemFill) {
      const leaveName = approvedLeave[0]?.leaveTypeName ?? 'Leave';
      const dayLabel = format(rosterDate, 'dd MMM yyyy');
      return {
        success: false,
        error: {
          message: `Approved ${leaveName} covers ${dayLabel} for this staff member. ${LEAVE_BLOCK_HINT}`,
          issues: { rosterDate: [`Approved leave covers this day (${leaveName})`] }
        }
      };
    }

    // Weekly off — soft warn for manual saves. Fill / Copy skip weekly-off days themselves.
    if (!options?.systemFill) {
      const weeklyOffWarn = await assertWeeklyOffSoftWarn({
        staffId: data.staffId,
        date: rosterDate,
        startTime: shiftType.startTime,
        acknowledgedWarnings: data.acknowledgedWarnings,
        staffLabel
      });

      if (!weeklyOffWarn.ok) {
        return {
          success: false,
          error: {
            message: weeklyOffWarn.softWarnings[0] ?? 'Acknowledge warnings to continue',
            softWarnings: weeklyOffWarn.softWarnings,
            requiresAck: true
          }
        };
      }
    }

    // Same staff + date + shift type is not allowed.
    const duplicateShift = await prisma.rosterAllocation.findFirst({
      where: {
        staffId: data.staffId,
        date: rosterDate,
        shiftTypeId: data.shiftTypeId,
        ...(data.allocationId ? { id: { not: data.allocationId } } : {})
      },
      select: { id: true }
    });

    if (duplicateShift) {
      return {
        success: false,
        error: {
          message:
            'This staff member already has this shift type on that date',
          issues: {
            shiftTypeId: ['Duplicate shift type for the same day is not allowed'],
            rosterDate: ['Pick a different shift type or date']
          }
        }
      };
    }

    const timeRules = await assertDutyTimeRules({
      staffId: data.staffId,
      civilDate: rosterDate,
      startTime: shiftType.startTime,
      endTime: shiftType.endTime,
      excludeAllocationId: data.allocationId
    });
    if (!timeRules.ok) {
      return {
        success: false,
        error: {
          message: timeRules.message,
          issues: {
            shiftTypeId: [timeRules.message]
          }
        }
      };
    }

    const shiftRosterId = await ensureDraftShiftRoster({
      department,
      unit,
      roster: rosterValue,
      fromDate: periodFromDate,
      toDate: periodToDate,
      user
    });

    const auditUser = toAuditUser(user);
    const resolvedDutyLocation =
      data.dutyLocationDepartmentId !== undefined ||
      data.dutyLocation !== undefined
        ? dutyLocationName || (data.dutyLocation?.trim() ?? '')
        : (existingAllocation?.dutyLocation ?? dutyLocationName);

    const allocationData = {
      shiftRosterId,
      staffId: data.staffId,
      shiftTypeId: data.shiftTypeId,
      date: rosterDate,
      staffCode: staff.code ?? '',
      staffName: staff.name ?? '',
      department,
      unit,
      roster: rosterValue,
      status: 'draft',
      isLeave,
      hours: shiftType.durationHours ?? 0,
      otHours: derivedOtHours({
        allocationSource,
        hours: shiftType.durationHours ?? 0
      }),
      comments: data.comments?.trim() ?? '',
      dutyLocation: resolvedDutyLocation,
      dutyLocationDepartmentId:
        data.dutyLocationDepartmentId !== undefined
          ? dutyLocationDepartmentId
          : (existingAllocation?.dutyLocationDepartmentId ??
            dutyLocationDepartmentId),
      dutyUnitId:
        data.dutyUnitId !== undefined
          ? dutyUnitId
          : (existingAllocation?.dutyUnitId ?? dutyUnitId),
      allocationSource,
      staffShiftAssignmentId:
        allocationSource === 'standing' ? staffShiftAssignmentId : null,
      supervisorId,
      supervisorName,
      attendance:
        data.attendance !== undefined
          ? data.attendance
          : (existingAllocation?.attendance ?? null),
      updatedBy: auditUser?.id
    };

    if (data.allocationId) {
      if (!existingAllocation) {
        return { success: false, error: { message: 'Roster allocation not found' } };
      }

      const updated = await prisma.rosterAllocation.update({
        where: { id: data.allocationId },
        data: allocationData,
        select: { id: true, shiftRosterId: true, isLeave: true }
      });

      return {
        success: true,
        data: {
          id: updated.id,
          shiftRosterId: updated.shiftRosterId,
          isLeave: updated.isLeave
        },
        message: 'Roster allocation updated'
      };
    }

    const created = await prisma.rosterAllocation.create({
      data: {
        ...allocationData,
        createdBy: auditUser?.id
      },
      select: { id: true, shiftRosterId: true, isLeave: true }
    });

    return {
      success: true,
      data: {
        id: created.id,
        shiftRosterId: created.shiftRosterId,
        isLeave: created.isLeave
      },
      message: 'Roster allocation created'
    };
  } catch (error: any) {
    console.error('saveRosterAllocationDraft error:', error);
    if (error?.code === 'P2002') {
      return {
        success: false,
        error: {
          message:
            'This staff member already has this shift type on that date',
          issues: {
            shiftTypeId: ['Duplicate shift type for the same day is not allowed'],
            rosterDate: ['Pick a different shift type or date']
          }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to save roster allocation draft' }
    };
  }
}

// Manual leave toggle removed. Leave is mirrored from approved leave applications
// (see roster-leave-sync.service.ts).

export async function fillNewRosterDraft(
  input: z.infer<typeof workflowRangeSchema>,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: {
    draftCount: number;
    created: number;
    skippedOccupied: number;
    skippedIneligible: number;
    skippedHardFail: number;
    skippedHoliday?: number;
    skippedWeeklyOff?: number;
    skippedNotAutoAssign?: number;
    flaggedOnLeave?: number;
  };
  message?: string;
  error?: {
    message?: string;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
}> {
  try {
    const parsed = workflowRangeSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: { message: 'Invalid roster range' } };
    }
    const range = normalizeRangeInput(parsed.data);
    const staff = await getScopedStaffForRange(range);
    const created = new Set<string>();

    for (const record of staff) {
      const assignment = record.shiftAssignments[0];
      const employment = (record.employmentDetails as { employment?: { roster?: string | null } } | null)?.employment;
      const rosterValue = range.roster || employment?.roster?.trim() || '';
      const id = await ensureDraftShiftRoster({
        department:
          assignment?.department?.trim() ||
          assignment?.manageRoster?.departmentId?.trim() ||
          '',
        unit: assignment?.unit ?? '',
        roster: rosterValue,
        fromDate: range.fromDate,
        toDate: range.toDate,
        user
      });
      created.add(id);
    }

    // Phase E1 — also write draft cells from Fixed + autoAssign standing rules.
    const { generateAutoAssignDraftCells } = await import(
      '@/services/roster-services/auto-assign-roster.service'
    );
    const generated = await generateAutoAssignDraftCells(
      {
        fromDate: format(range.fromDate, 'yyyy-MM-dd'),
        toDate: format(range.toDate, 'yyyy-MM-dd'),
        department: parsed.data.department,
        unit: parsed.data.unit,
        roster: parsed.data.roster,
        acknowledgedWarnings: parsed.data.acknowledgedWarnings,
        includeManual: parsed.data.includeManual,
        strategy: 'fixed'
      },
      user
    );

    if (!generated.success) {
      return {
        success: false,
        error: generated.error ?? { message: 'Failed to auto-assign draft cells' }
      };
    }

    return {
      success: true,
      data: {
        draftCount: created.size,
        created: generated.data?.created ?? 0,
        skippedOccupied: generated.data?.skippedOccupied ?? 0,
        skippedIneligible: generated.data?.skippedIneligible ?? 0,
        skippedHardFail: generated.data?.skippedHardFail ?? 0,
        skippedHoliday: generated.data?.skippedHoliday ?? 0,
        skippedWeeklyOff: generated.data?.skippedWeeklyOff ?? 0,
        skippedNotAutoAssign: generated.data?.skippedNotAutoAssign ?? 0,
        flaggedOnLeave: generated.data?.flaggedOnLeave ?? 0
      },
      message:
        generated.message ??
        `Draft roster prepared; created ${generated.data?.created ?? 0} cell(s).`
    };
  } catch (error: any) {
    console.error('fillNewRosterDraft error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to prepare draft roster' }
    };
  }
}

export async function countPendingHolidayDutiesForPublish(
  input: z.infer<typeof workflowRangeSchema>
): Promise<{
  success: boolean;
  data?: { pendingHolidayCount: number; hasDraftPeriod: boolean };
  error?: { message?: string };
}> {
  try {
    const parsed = workflowRangeSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: { message: 'Invalid roster range' } };
    }
    const range = normalizeRangeInput(parsed.data);
    const rosters = await prisma.shiftRoster.findMany({
      where: periodScopeWhere(range),
      select: { id: true, status: true }
    });
    const draftIds = rosters
      .filter((row) => row.status === 'draft')
      .map((row) => row.id);
    if (draftIds.length === 0) {
      return {
        success: true,
        data: { pendingHolidayCount: 0, hasDraftPeriod: false }
      };
    }
    const draftAllocations = await prisma.rosterAllocation.findMany({
      where: { shiftRosterId: { in: draftIds } },
      select: { holidayId: true, status: true }
    });
    const pendingHolidayCount = draftAllocations.filter(
      (row) =>
        Boolean(row.holidayId) &&
        (row.status === 'pending_approval' || row.status === 'draft')
    ).length;
    return {
      success: true,
      data: { pendingHolidayCount, hasDraftPeriod: true }
    };
  } catch (error: any) {
    console.error('countPendingHolidayDutiesForPublish error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to check pending holiday duties'
      }
    };
  }
}

export async function publishRoster(
  input: z.infer<typeof workflowRangeSchema>,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: { rosterCount: number; allocationCount: number };
  message?: string;
  error?: {
    message?: string;
    softWarnings?: string[];
    requiresAck?: boolean;
    issues?: Record<string, string[]>;
  };
}> {
  try {
    const parsed = workflowRangeSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: { message: 'Invalid roster range' } };
    }
    const settings = await getActiveTimeframeSettings();
    const range = normalizeRangeInput(parsed.data);
    const auditUser = toAuditUser(user);

    const rosters = await prisma.shiftRoster.findMany({
      where: periodScopeWhere(range),
      select: { id: true, status: true }
    });

    if (rosters.length === 0) {
      return {
        success: false,
        error: { message: 'No roster period found for the selected range' }
      };
    }

    const draftIds = rosters.filter((r) => r.status === 'draft').map((r) => r.id);
    if (draftIds.length > 0) {
      // Load once — filter holidayId in JS (Prisma Mongo null/ObjectId filters are unreliable).
      const draftAllocations = await prisma.rosterAllocation.findMany({
        where: { shiftRosterId: { in: draftIds } },
        select: {
          id: true,
          staffId: true,
          staffName: true,
          staffCode: true,
          date: true,
          roster: true,
          holidayId: true,
          status: true,
          shiftType: { select: { startTime: true, endTime: true, name: true } }
        }
      });

      const unapprovedHoliday = draftAllocations.filter(
        (row) =>
          Boolean(row.holidayId) &&
          (row.status === 'pending_approval' || row.status === 'draft')
      ).length;
      if (unapprovedHoliday > 0) {
        return {
          success: false,
          error: {
            message: `${unapprovedHoliday} public holiday duty(ies) are still Pending Approval. Approve them on Public Holiday Shifts before publishing this roster.`,
            issues: {
              pendingHolidayCount: [String(unapprovedHoliday)],
              pendingHolidayBlock: ['true']
            }
          }
        };
      }

      const windowViolations = draftAllocations.filter((row) => {
        const check = explainDutyWindow(
          {
            civilDateUtc: row.date,
            startTime: row.shiftType.startTime,
            endTime: row.shiftType.endTime
          },
          settings
        );
        return !check.ok;
      });
      if (windowViolations.length > 0) {
        const sample = windowViolations[0];
        return {
          success: false,
          error: {
            message: `${windowViolations.length} draft duty(ies) do not fit one roster day. Example: ${sample.staffName || 'staff'} ${sample.shiftType.startTime}–${sample.shiftType.endTime}.`
          }
        };
      }

      // INT-R4 — block publish when any staff exceeds the roster-day limit.
      const counts = new Map<
        string,
        { staffId: string; staffLabel: string; date: Date; roster: string; count: number }
      >();
      for (const row of draftAllocations) {
        const rosterDay =
          rosterDayOfStart(row.date, row.shiftType.startTime, settings) ??
          row.date;
        const key = `${row.staffId}|${rosterDay.toISOString().slice(0, 10)}|${row.roster}`;
        const existing = counts.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(key, {
            staffId: row.staffId,
            staffLabel: row.staffCode
              ? `${row.staffName} (${row.staffCode})`
              : row.staffName || row.staffId,
            date: rosterDay,
            roster: row.roster,
            count: 1
          });
        }
      }

      const limitCache = new Map<string, number>();
      for (const entry of counts.values()) {
        let limit = limitCache.get(entry.roster);
        if (limit == null) {
          const resolved = await getShiftsPerPersonPerDayLimit(entry.roster);
          limit = resolved.limit;
          limitCache.set(entry.roster, limit);
        }
        if (entry.count > limit) {
          return {
            success: false,
            error: {
              message: `${entry.staffLabel} has ${entry.count} shift(s) on ${format(entry.date, 'dd MMM yyyy')}, but roster “${entry.roster || '—'}” allows ${limit} per person per day. Fix the draft before publishing.`
            }
          };
        }
      }

      // Weekly-off soft warn before publish. Leave is no longer prompted here:
      // approved leave is already flagged on the duty, pending leave is information only.
      const publishSoftRows = draftAllocations.map((row) => ({
        staffId: row.staffId,
        date: row.date,
        startTime: row.shiftType.startTime,
        staffLabel: row.staffCode
          ? `${row.staffName} (${row.staffCode})`
          : row.staffName || row.staffId
      }));
      const weeklyOffWarn = await assertWeeklyOffSoftWarnForAllocations({
        rows: publishSoftRows,
        acknowledgedWarnings: parsed.data.acknowledgedWarnings
      });
      if (!weeklyOffWarn.ok) {
        const softWarnings = [...weeklyOffWarn.softWarnings];
        return {
          success: false,
          error: {
            message: softWarnings[0] ?? 'Acknowledge warnings to continue',
            softWarnings,
            requiresAck: true
          }
        };
      }

      await prisma.shiftRoster.updateMany({
        where: { id: { in: draftIds } },
        data: {
          status: 'published',
          publishedAt: new Date(),
          publishedBy: auditUser?.id,
          updatedBy: auditUser?.id
        }
      });

      // Split updates — avoid Mongo null/OR holidayId filters.
      const publishableIds = draftAllocations
        .filter((row) => {
          if (
            row.status === 'published' ||
            row.status === 'rejected' ||
            row.status === 'amended'
          ) {
            return false;
          }
          if (row.holidayId) return row.status === 'approved';
          return true;
        })
        .map((row) => row.id);

      if (publishableIds.length > 0) {
        await prisma.rosterAllocation.updateMany({
          where: { id: { in: publishableIds } },
          data: {
            status: 'published',
            updatedBy: auditUser?.id
          }
        });
      }
    }

    const allocationCount = await prisma.rosterAllocation.count({
      where: { shiftRosterId: { in: rosters.map((r) => r.id) }, status: 'published' }
    });

    return {
      success: true,
      data: { rosterCount: rosters.length, allocationCount },
      message: draftIds.length > 0 ? 'Roster published' : 'Roster already published'
    };
  } catch (error: any) {
    console.error('publishRoster error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to publish roster' }
    };
  }
}

/** Standing weekly-off day ids per staff (active assignments overlapping the range). */
async function loadWeeklyOffDaysByStaff(input: {
  staffIds: string[];
  fromDate: Date;
  toDate: Date;
}): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (!input.staffIds.length) return result;
  const rows = await prisma.staffShiftAssignment.findMany({
    where: {
      staffId: { in: input.staffIds },
      status: 'active',
      effectiveFrom: { lte: input.toDate },
      OR: [
        { effectiveTo: null },
        {
          effectiveTo: {
            gte: assignmentEffectiveToLowerBound(input.fromDate)
          }
        }
      ]
    },
    select: { staffId: true, weeklyOffDay: true }
  });
  for (const row of rows) {
    const list = result.get(row.staffId) ?? [];
    list.push(row.weeklyOffDay);
    result.set(row.staffId, list);
  }
  return result;
}

const copyPeriodSchema = workflowRangeSchema.extend({
  source: z.enum(COPY_PERIOD_SOURCES),
  customFrom: z.string().optional(),
  customTo: z.string().optional(),
  /** Also copy Shift Roster draft duties from the source window. Published only by default. */
  includeDrafts: z.boolean().optional()
});

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

type CopyFromPeriodResult = {
  success: boolean;
  data?: CopyFromPreviousPeriodData;
  message?: string;
  error?: { message?: string };
};

/**
 * Copy duties from a previous window onto the loaded range. The preview (dryRun) and the
 * save run the same rules, so the dialog counts match what is written.
 *
 * Only empty staff/day slots are filled: a day that already had a duty before the copy
 * started is skipped, but every shift a source day had is copied together (the day limit,
 * duplicate-shift and time rules still run on each save). Weekly-off days are skipped.
 * Approved leave does not skip: the copied duty is flagged as leave, the same as Fill.
 * It does not run the assignment fill; use Fill from Assignments for that.
 */
async function copyFromPeriod(
  input: CopyFromPreviousPeriodRequest,
  user: AuditUser | undefined,
  dryRun: boolean
): Promise<CopyFromPeriodResult> {
  const parsed = copyPeriodSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: { message: 'Invalid copy request' } };
  }

  const range = normalizeRangeInput(parsed.data);
  const window = resolveCopyWindow({
    source: parsed.data.source,
    fromDate: range.fromDate,
    toDate: range.toDate,
    customFrom: parsed.data.customFrom
      ? startOfDay(parsed.data.customFrom)
      : null,
    customTo: parsed.data.customTo ? startOfDay(parsed.data.customTo) : null
  });
  if (!window.ok) {
    return { success: false, error: { message: window.message } };
  }
  const includeDrafts = parsed.data.includeDrafts === true;

  const sourceRows = await prisma.rosterAllocation.findMany({
    where: {
      status: { in: ['published', 'amended', 'draft'] },
      // One-off extra duties are not repeated by copy; they are added by hand.
      allocationSource: { not: 'extra' },
      date: { gte: window.sourceFrom, lte: window.sourceTo },
      ...(range.department ? { department: range.department } : {}),
      ...(range.unit ? { dutyUnitId: range.unit } : {}),
      ...(range.roster ? { roster: range.roster } : {})
    },
    select: {
      staffId: true,
      shiftTypeId: true,
      date: true,
      status: true,
      holidayId: true,
      nightHours: true,
      startAt: true,
      department: true,
      unit: true,
      roster: true,
      comments: true
    },
    orderBy: [{ date: 'asc' }, { staffId: 'asc' }]
  });

  // "Published" covers published and amended duties. A draft only counts when it is
  // Shift Roster's own (Public Holiday, Night and Overnight drafts belong to their modules).
  const publishedRows = sourceRows.filter((row) => row.status !== 'draft');
  const draftRows = sourceRows.filter(
    (row) => row.status === 'draft' && isShiftRosterDutyEditable(row)
  );
  const usable = includeDrafts
    ? [...publishedRows, ...draftRows]
    : publishedRows;

  const counts = emptyCopyCounts();
  const buildData = (): CopyFromPreviousPeriodData => ({
    dryRun,
    sourceFrom: isoDay(window.sourceFrom),
    sourceTo: isoDay(window.sourceTo),
    sourcePublished: publishedRows.length,
    sourceDraft: draftRows.length,
    draftAvailable: includeDrafts ? 0 : draftRows.length,
    copied: counts.copied,
    skipped: totalSkipped(counts),
    skippedOccupied: counts.skippedOccupied,
    skippedWeeklyOff: counts.skippedWeeklyOff,
    skippedOutOfRange: counts.skippedOutOfRange,
    skippedRuleFailed: counts.skippedRuleFailed
  });

  if (usable.length === 0) {
    if (dryRun) return { success: true, data: buildData() };
    const draftHint =
      draftRows.length > 0 && !includeDrafts
        ? ` ${draftRows.length} draft duty(ies) exist there; tick "Also use draft duties" to copy them.`
        : '';
    return {
      success: false,
      error: {
        message: `No published duties found between ${isoDay(window.sourceFrom)} and ${isoDay(window.sourceTo)}.${draftHint}`
      }
    };
  }

  const staffIds = [...new Set(usable.map((row) => row.staffId))];
  const weeklyOffDaysByStaff = await loadWeeklyOffDaysByStaff({
    staffIds,
    fromDate: range.fromDate,
    toDate: range.toDate
  });

  // Days that already had a duty before the copy started. A day the copy fills itself
  // does not count, so a multi-shift source day is copied whole.
  const existing = await prisma.rosterAllocation.findMany({
    where: {
      staffId: { in: staffIds },
      date: { gte: range.fromDate, lte: range.toDate }
    },
    select: { staffId: true, date: true }
  });
  const occupied = new Set(
    existing.map((row) => `${row.staffId}|${isoDay(row.date)}`)
  );

  for (const alloc of usable) {
    const targetDate = window.toTargetDate(alloc.date);
    const weeklyOffDays = weeklyOffDaysByStaff.get(alloc.staffId) ?? [];
    const decision = classifyCopyTarget({
      targetDate,
      rangeFrom: range.fromDate,
      rangeTo: range.toDate,
      weeklyOff: weeklyOffDays.some((id) =>
        isWeeklyOffOnCivilDay(id, targetDate)
      ),
      occupied: occupied.has(`${alloc.staffId}|${isoDay(targetDate)}`)
    });

    if (decision === 'out_of_range') {
      counts.skippedOutOfRange++;
      continue;
    }
    if (decision === 'weekly_off') {
      counts.skippedWeeklyOff++;
      continue;
    }
    if (decision === 'occupied') {
      counts.skippedOccupied++;
      continue;
    }

    if (dryRun) {
      counts.copied++;
      continue;
    }

    const result = await saveRosterAllocationDraft(
      {
        staffId: alloc.staffId,
        shiftTypeId: alloc.shiftTypeId,
        rosterDate: targetDate,
        periodFromDate: range.fromDate,
        periodToDate: range.toDate,
        department: alloc.department,
        unit: alloc.unit,
        roster: alloc.roster,
        comments: alloc.comments
      },
      user,
      { systemFill: true }
    );

    if (result.success) counts.copied++;
    else counts.skippedRuleFailed++;
  }

  return {
    success: true,
    data: buildData(),
    message: dryRun ? 'Copy preview' : 'Roster pattern copied'
  };
}

/** Preview of "Copy from previous period": same rules as the save, nothing is written. */
export async function previewCopyFromPreviousPeriod(
  input: CopyFromPreviousPeriodRequest,
  user?: AuditUser
): Promise<CopyFromPeriodResult> {
  try {
    return await copyFromPeriod(input, user, true);
  } catch (error: any) {
    console.error('previewCopyFromPreviousPeriod error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to preview the copy' }
    };
  }
}

/** Copy duties from a previous window onto the loaded range (draft duties). */
export async function copyFromPreviousPeriod(
  input: CopyFromPreviousPeriodRequest,
  user?: AuditUser
): Promise<CopyFromPeriodResult> {
  try {
    return await copyFromPeriod(input, user, false);
  } catch (error: any) {
    console.error('copyFromPreviousPeriod error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to copy from the previous period' }
    };
  }
}

const clearDraftsSchema = z.object({
  department: z.string().optional(),
  unit: z.string().optional(),
  roster: z.string().optional(),
  fromDate: z.string().min(1, 'From date is required'),
  toDate: z.string().min(1, 'To date is required')
});

type ClearDraftsResult = {
  success: boolean;
  data?: ClearShiftRosterDraftsData;
  message?: string;
  error?: { message?: string };
};

/**
 * Delete Shift Roster draft duties in the loaded range (and department / unit / roster
 * when set). Published and amended duties, and Public Holiday, Night and Overnight
 * duties, are never touched. dryRun only counts.
 */
async function clearDrafts(
  input: ClearShiftRosterDraftsRequest,
  dryRun: boolean
): Promise<ClearDraftsResult> {
  const parsed = clearDraftsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: { message: 'Invalid clear request' } };
  }
  const range = normalizeRangeInput(parsed.data);

  const rows = await prisma.rosterAllocation.findMany({
    where: {
      date: { gte: range.fromDate, lte: range.toDate },
      ...(range.department ? { department: range.department } : {}),
      ...(range.unit ? { dutyUnitId: range.unit } : {}),
      ...(range.roster ? { roster: range.roster } : {})
    },
    select: {
      id: true,
      staffId: true,
      status: true,
      holidayId: true,
      nightHours: true,
      startAt: true,
      shiftRoster: { select: { status: true } }
    }
  });

  const deletable = rows.filter(
    (row) =>
      row.shiftRoster?.status !== 'published' && isShiftRosterDutyEditable(row)
  );
  const skippedLockedCount = rows.length - deletable.length;

  if (deletable.length === 0) {
    if (dryRun) {
      return {
        success: true,
        data: {
          dryRun,
          deletedCount: 0,
          staffCount: 0,
          skippedLockedCount
        }
      };
    }
    return {
      success: false,
      error: { message: 'There are no draft duties to clear in this range.' }
    };
  }

  if (!dryRun) {
    const ids = deletable.map((row) => row.id);
    for (let i = 0; i < ids.length; i += 500) {
      await prisma.rosterAllocation.deleteMany({
        where: { id: { in: ids.slice(i, i + 500) } }
      });
    }
  }

  return {
    success: true,
    data: {
      dryRun,
      deletedCount: deletable.length,
      staffCount: new Set(deletable.map((row) => row.staffId)).size,
      skippedLockedCount
    },
    message: dryRun ? 'Clear preview' : 'Draft duties cleared'
  };
}

export async function previewClearShiftRosterDrafts(
  input: ClearShiftRosterDraftsRequest
): Promise<ClearDraftsResult> {
  try {
    return await clearDrafts(input, true);
  } catch (error: any) {
    console.error('previewClearShiftRosterDrafts error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to count the draft duties' }
    };
  }
}

export async function clearShiftRosterDrafts(
  input: ClearShiftRosterDraftsRequest
): Promise<ClearDraftsResult> {
  try {
    return await clearDrafts(input, false);
  } catch (error: any) {
    console.error('clearShiftRosterDrafts error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to clear the draft duties' }
    };
  }
}

/**
 * Remove one Shift Roster draft duty (details sheet → Remove duty).
 * Refuses published, amended and other-module duties. Audit is written by the action.
 */
export async function removeRosterAllocationDraft(
  allocationId: string
): Promise<{
  success: boolean;
  data?: { id: string; shiftRosterId: string };
  error?: { message?: string };
}> {
  try {
    const row = await prisma.rosterAllocation.findUnique({
      where: { id: allocationId },
      select: {
        id: true,
        shiftRosterId: true,
        status: true,
        holidayId: true,
        nightHours: true,
        startAt: true,
        shiftRoster: { select: { status: true } }
      }
    });
    if (!row) {
      return { success: false, error: { message: 'Roster allocation not found' } };
    }
    if (
      row.shiftRoster?.status === 'published' ||
      !isShiftRosterDutyEditable(row)
    ) {
      return {
        success: false,
        error: {
          message:
            'Only draft duties can be removed here. Published, amended and other-module duties are changed in their own module.'
        }
      };
    }

    await prisma.rosterAllocation.delete({ where: { id: row.id } });
    return {
      success: true,
      data: { id: row.id, shiftRosterId: row.shiftRosterId }
    };
  } catch (error: any) {
    console.error('removeRosterAllocationDraft error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to remove roster allocation' }
    };
  }
}

const unfillRowAssignmentSchema = z.object({
  staffId: z.string().min(1, 'Staff is required'),
  assignmentId: z.string().min(1, 'Shift assignment is required'),
  fromDate: z.string().min(1, 'From date is required'),
  toDate: z.string().min(1, 'To date is required')
});

/**
 * "Allocate days for this row" → Unfill: delete the draft duties written from one
 * standing assignment for one staff member in the loaded range. Published periods,
 * amended duties and other modules' duties are left untouched.
 */
export async function unfillRosterRowAssignment(input: {
  staffId: string;
  assignmentId: string;
  fromDate: string;
  toDate: string;
}): Promise<{
  success: boolean;
  data?: { deletedCount: number; skippedLockedCount: number };
  error?: { message?: string };
}> {
  try {
    const parsed = unfillRowAssignmentSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: { message: 'Invalid unfill request' } };
    }
    const fromUtc = startOfDay(parsed.data.fromDate);
    const toUtc = startOfDay(parsed.data.toDate);
    const rows = await prisma.rosterAllocation.findMany({
      where: {
        staffId: parsed.data.staffId,
        staffShiftAssignmentId: parsed.data.assignmentId,
        date: { gte: fromUtc, lte: toUtc }
      },
      select: {
        id: true,
        status: true,
        holidayId: true,
        nightHours: true,
        startAt: true,
        shiftRoster: { select: { status: true } }
      }
    });
    const deletable = rows.filter(
      (row) =>
        row.shiftRoster?.status !== 'published' && isShiftRosterDutyEditable(row)
    );
    if (deletable.length === 0) {
      return {
        success: false,
        error: {
          message: rows.length
            ? 'These duties are published or owned by another module. Change them there.'
            : 'No draft duties from this assignment in the loaded range.'
        }
      };
    }
    await prisma.rosterAllocation.deleteMany({
      where: { id: { in: deletable.map((row) => row.id) } }
    });
    return {
      success: true,
      data: {
        deletedCount: deletable.length,
        skippedLockedCount: rows.length - deletable.length
      }
    };
  } catch (error: any) {
    console.error('unfillRosterRowAssignment error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to unfill the assignment' }
    };
  }
}

const PUBLISHED_LOCK_MESSAGE =
  'This date is already published. Use a roster amendment before changing it.';

const deleteStaffWeekSchema = z.object({
  staffId: z.string().min(1, 'Staff is required'),
  fromDate: z.string().min(1, 'From date is required'),
  toDate: z.string().min(1, 'To date is required')
});

/**
 * Delete draft allocations for one staff within the loaded week/range.
 * Published / amended cells are skipped (Amendments path).
 */
export async function deleteShiftRosterStaffAllocations(
  input: DeleteShiftRosterStaffAllocationsPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: {
    deletedIds: string[];
    deletedCount: number;
    skippedLockedCount: number;
  };
  message?: string;
  error?: { message?: string };
}> {
  try {
    const parsed = deleteStaffWeekSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: { message: 'Invalid delete payload' } };
    }

    const fromUtc = startOfDay(parsed.data.fromDate);
    const toUtc = startOfDay(parsed.data.toDate);
    const allocations = await prisma.rosterAllocation.findMany({
      where: {
        staffId: parsed.data.staffId,
        date: { gte: fromUtc, lte: toUtc }
      },
      select: {
        id: true,
        status: true,
        holidayId: true,
        nightHours: true,
        startAt: true
      }
    });

    if (allocations.length === 0) {
      return {
        success: false,
        error: {
          message:
            'No allocations found for this staff in the selected range.'
        }
      };
    }

    // Shift Roster only removes its own drafts. Published/amended duties belong to
    // Roster Amendments; Public Holiday, Night and Overnight drafts to their modules.
    const draftIds = allocations
      .filter((row) => isShiftRosterDutyEditable(row))
      .map((row) => row.id);
    const skippedLockedCount = allocations.length - draftIds.length;

    if (draftIds.length === 0) {
      const onlyOtherModules = allocations.every(
        (row) => row.status === 'draft'
      );
      return {
        success: false,
        error: {
          message: onlyOtherModules
            ? 'These duties belong to Public Holiday, Night or Overnight Shifts. Change them there.'
            : PUBLISHED_LOCK_MESSAGE
        }
      };
    }

    void user;
    await prisma.rosterAllocation.deleteMany({
      where: { id: { in: draftIds } }
    });

    return {
      success: true,
      data: {
        deletedIds: draftIds,
        deletedCount: draftIds.length,
        skippedLockedCount
      },
      message:
        skippedLockedCount > 0
          ? `Deleted ${draftIds.length} draft allocation(s). ${skippedLockedCount} cell(s) were left unchanged (published, amended, or owned by another module).`
          : `Deleted ${draftIds.length} draft allocation(s).`
    };
  } catch (error: any) {
    console.error('deleteShiftRosterStaffAllocations error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to delete roster allocations'
      }
    };
  }
}

const SHIFT_ROSTER_HISTORY_TITLES: Record<string, string> = {
  'shift.rosterAllocation.created': 'Allocation created',
  'shift.rosterAllocation.updated': 'Allocation updated',
  'shift.rosterAllocation.leaveToggled': 'Leave flag toggled',
  'shift.rosterAllocation.deleted': 'Allocation deleted',
  'duty.roster.assigned': 'Duty assigned',
  'duty.roster.updated': 'Duty updated',
  'duty.roster.swapped': 'Duty shifts swapped',
  'duty.roster.replaced': 'Duty staff replaced',
  'duty.roster.attendanceUpdated': 'Attendance updated',
  'duty.roster.deleted': 'Duty allocation deleted',
  'night.shift.created': 'Night shift created',
  'night.shift.updated': 'Night shift updated',
  'overnight.shift.created': 'Overnight shift created',
  'overnight.shift.updated': 'Overnight shift updated',
  'publicHoliday.shift.created': 'Holiday duty created',
  'publicHoliday.shift.updated': 'Holiday duty updated'
};

/** Activity-log timeline for all allocation cells on a Shift Roster staff row. */
export async function getShiftRosterStaffHistory(
  allocationIds: string[]
): Promise<{
  success: boolean;
  data?: ShiftRosterHistoryEntry[];
  message?: string;
  error?: { message?: string };
}> {
  try {
    const ids = [...new Set(allocationIds.map((id) => id.trim()).filter(Boolean))];
    if (ids.length === 0) {
      return { success: true, data: [], message: 'No allocations' };
    }

    const logs = await prisma.activityLog.findMany({
      where: {
        entityType: 'RosterAllocation',
        entityId: { in: ids }
      },
      orderBy: { createdAt: 'desc' },
      take: 100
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
          rosterDate?: string;
        };
        const label = metadata.staffName || 'Roster allocation';
        const code = metadata.staffCode ? ` (${metadata.staffCode})` : '';
        const date = metadata.rosterDate ? ` · ${metadata.rosterDate}` : '';
        return {
          id: log.id,
          title: SHIFT_ROSTER_HISTORY_TITLES[log.action] ?? 'Roster change',
          detail: `${label}${code}${date}.`,
          userLabel: log.createdUser?.name ?? '—',
          at: log.createdAt.toISOString()
        };
      }),
      message: 'Shift roster history fetched'
    };
  } catch (error: any) {
    console.error('getShiftRosterStaffHistory error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to fetch shift roster history'
      }
    };
  }
}
