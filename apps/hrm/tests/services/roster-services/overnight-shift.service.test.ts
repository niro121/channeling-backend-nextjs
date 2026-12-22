import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fn, prismaMock, resetAll } = vi.hoisted(() => {
  const fns = new Map<string, ReturnType<typeof vi.fn>>();
  const get = (path: string) => {
    let existing = fns.get(path);
    if (!existing) {
      existing = vi.fn().mockResolvedValue([]);
      fns.set(path, existing);
    }
    return existing;
  };
  const prismaMock = new Proxy(
    {},
    {
      get: (_target, model) =>
        typeof model === 'string'
          ? new Proxy(
              {},
              {
                get: (_inner, method) =>
                  typeof method === 'string' ? get(`${model}.${method}`) : undefined
              }
            )
          : undefined
    }
  );
  const resetAll = () => {
    for (const mock of fns.values()) mock.mockReset().mockResolvedValue([]);
  };
  return { fn: get, prismaMock, resetAll };
});

vi.mock('@/lib/prisma', () => ({ default: prismaMock, Prisma: {} }));
vi.mock('@/lib/session', () => ({ getSession: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/services/roster-services/shift-roster.service', () => ({
  saveRosterAllocationDraft: vi.fn()
}));
vi.mock('@/lib/helpers/resolve-auth-users.helper', () => ({
  resolveAuthUsers: vi.fn(async (rows: unknown[]) => rows)
}));
vi.mock('@/lib/helpers/roster/leave-roster-soft-warn.helper', () => ({
  assertLeaveSoftWarn: vi.fn().mockResolvedValue({ ok: true, hits: [] }),
  loadApprovedLeaveHitsByStaffInRange: vi.fn().mockResolvedValue(new Map()),
  approvedLeaveHitsCoverDuty: vi.fn().mockReturnValue(false)
}));
vi.mock('@/lib/helpers/roster/weekly-off-soft-warn.helper', () => ({
  assertWeeklyOffSoftWarn: vi.fn().mockResolvedValue({ ok: true, hits: [] })
}));
vi.mock('@/lib/helpers/roster/shifts-per-person-per-day.helper', () => ({
  getShiftsPerPersonPerDayLimit: vi.fn().mockResolvedValue({
    limit: 1,
    rosterCode: 'ENT'
  }),
  assertStaffDayShiftLimit: vi.fn().mockResolvedValue({
    ok: true,
    limit: 1,
    existingCount: 0,
    rosterCode: 'ENT'
  })
}));
vi.mock('@/services/organization-services/department.service', () => ({
  getDepartmentOptions: vi.fn().mockResolvedValue({
    data: [{ id: 'dept1', name: 'ENT Department' }]
  })
}));
vi.mock('@/services/organization-services/unit.service', () => ({
  getUnitOptions: vi.fn().mockResolvedValue({
    data: [{ id: 'unit1', name: 'Ward A (WA)' }]
  })
}));
vi.mock('@/services/hr-admin-services/designation.service', () => ({
  getDesignationOptions: vi.fn().mockResolvedValue({
    data: [{ id: 'des1', name: 'Nurse' }]
  })
}));
vi.mock('@/services/hr-admin-services/staff-grade.service', () => ({
  getStaffGradeOptions: vi.fn().mockResolvedValue({
    data: [{ id: 'grade1', name: 'Grade A' }]
  })
}));

import {
  approvedLeaveHitsCoverDuty,
  loadApprovedLeaveHitsByStaffInRange
} from '@/lib/helpers/roster/leave-roster-soft-warn.helper';
import {
  getOvernightShiftFilterOptions,
  getOvernightShifts
} from '@/services/roster-services/overnight-shift.service';

const overnightDate = new Date('2026-12-25T00:00:00.000Z');
const overnightEnd = new Date('2026-12-26T00:00:00.000Z');

const overnightAllocation = {
  id: 'alloc-o1',
  staffId: 's1',
  shiftTypeId: 'st-overnight',
  date: overnightDate,
  staffCode: 'ST-1',
  staffName: 'Nimal',
  department: 'ENT Department',
  unit: 'Ward A',
  roster: 'ENT',
  dutyLocation: 'ENT Department',
  dutyLocationDepartmentId: 'dept-ent',
  dutyUnitId: null,
  dutyUnit: null,
  status: 'draft',
  shiftRosterId: null,
  startAt: overnightDate,
  endAt: overnightEnd,
  day1Hours: 5,
  day2Hours: 7,
  totalHours: 12,
  attendanceAllocation: 'shift_start',
  otHours: 0,
  nightAllowance: 500,
  sendToPayroll: false,
  comments: '',
  createdAt: overnightDate,
  updatedAt: overnightDate,
  createdBy: null,
  updatedBy: null,
  shiftType: {
    name: 'Overnight',
    chipLabel: 'ON',
    startTime: '19:00',
    endTime: '07:00',
    durationHours: 12,
    isOvernight: true
  }
};

describe('overnight-shift leave and holiday browse', () => {
  beforeEach(() => {
    resetAll();
    vi.mocked(loadApprovedLeaveHitsByStaffInRange).mockReset();
    vi.mocked(approvedLeaveHitsCoverDuty).mockReset();
    vi.mocked(loadApprovedLeaveHitsByStaffInRange).mockResolvedValue(new Map());
    vi.mocked(approvedLeaveHitsCoverDuty).mockReturnValue(false);
  });

  it('attaches approved-leave and holiday hints to list rows', async () => {
    fn('rosterAllocation.count').mockResolvedValue(1);
    fn('rosterAllocation.findMany').mockResolvedValue([overnightAllocation]);
    fn('holidayCalendar.findMany').mockResolvedValue([
      { date: overnightDate, name: 'Christmas Day' }
    ]);
    vi.mocked(approvedLeaveHitsCoverDuty).mockReturnValue(true);

    const result = await getOvernightShifts({
      fromDate: '2026-12-25',
      toDate: '2026-12-25'
    });

    expect(result.success).toBe(true);
    expect(result.data?.records?.[0]?.holidayName).toBe('Christmas Day');
    expect(result.data?.records?.[0]?.hasApprovedLeave).toBe(true);
    expect(loadApprovedLeaveHitsByStaffInRange).toHaveBeenCalled();
  });

  it('returns empty when designation filter matches no staff', async () => {
    fn('staff.findMany').mockResolvedValue([]);

    const result = await getOvernightShifts({
      designation: 'des1'
    });

    expect(result.success).toBe(true);
    expect(result.data?.records).toEqual([]);
    expect(result.data?.totalRecords).toBe(0);
    expect(fn('rosterAllocation.findMany')).not.toHaveBeenCalled();
  });
});

describe('overnight-shift filter options', () => {
  beforeEach(() => {
    resetAll();
  });

  it('merges master departments/units/designations/grades with legacy values', async () => {
    fn('rosterAllocation.findMany').mockResolvedValue([
      {
        department: 'Legacy Dept',
        unit: 'Legacy Unit',
        shiftTypeId: 'st-overnight'
      }
    ]);
    fn('shiftType.findMany').mockResolvedValue([
      {
        id: 'st-overnight',
        name: 'Overnight',
        chipLabel: 'ON',
        startTime: '19:00',
        endTime: '07:00'
      }
    ]);
    fn('staffShiftAssignment.findMany').mockResolvedValue([
      { designation: 'Legacy Nurse' }
    ]);
    fn('staff.findMany').mockResolvedValue([
      {
        employmentDetails: { employment: { staffGrade: 'Legacy Grade' } }
      }
    ]);

    const result = await getOvernightShiftFilterOptions();

    expect(result.success).toBe(true);
    expect(result.data?.departments.some((row) => row.id === 'dept1')).toBe(
      true
    );
    expect(
      result.data?.departments.some((row) => row.id === 'Legacy Dept')
    ).toBe(true);
    expect(result.data?.units.some((row) => row.id === 'unit1')).toBe(true);
    expect(result.data?.designations.some((row) => row.id === 'des1')).toBe(
      true
    );
    expect(
      result.data?.designations.some((row) => row.id === 'Legacy Nurse')
    ).toBe(true);
    expect(result.data?.staffGrades.some((row) => row.id === 'grade1')).toBe(
      true
    );
    expect(
      result.data?.staffGrades.some((row) => row.id === 'Legacy Grade')
    ).toBe(true);
  });
});
