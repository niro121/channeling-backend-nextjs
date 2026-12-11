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
vi.mock('@/services/leave-services/lieu-leave-grant.service', () => ({
  syncLieuLeaveGrantForAllocation: vi.fn().mockResolvedValue({ ok: true })
}));
vi.mock('@/lib/helpers/resolve-auth-users.helper', () => ({
  resolveAuthUsers: vi.fn(async (rows: unknown[]) => rows)
}));
vi.mock('@/lib/helpers/roster/leave-roster-soft-warn.helper', () => ({
  assertLeaveSoftWarnForAllocations: vi.fn().mockResolvedValue({ ok: true, hits: [] }),
  loadApprovedLeaveHitsByStaffInRange: vi.fn().mockResolvedValue(new Map()),
  approvedLeaveHitsCoverDuty: vi.fn().mockReturnValue(false)
}));
vi.mock('@/lib/helpers/roster/weekly-off-soft-warn.helper', () => ({
  assertWeeklyOffSoftWarnForAllocations: vi.fn().mockResolvedValue({ ok: true, hits: [] })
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
import { syncLieuLeaveGrantForAllocation } from '@/services/leave-services/lieu-leave-grant.service';
import { saveRosterAllocationDraft } from '@/services/roster-services/shift-roster.service';
import {
  createPublicHolidayShift,
  getPublicHolidayShiftFilterOptions,
  getPublicHolidayShifts,
  updatePublicHolidayShift
} from '@/services/roster-services/public-holiday-shift.service';

const dutyDate = new Date('2026-12-25T00:00:00.000Z');

const holidayAllocation = {
  id: 'alloc-ph1',
  staffId: 's1',
  shiftTypeId: 'st-ph',
  date: dutyDate,
  staffCode: 'ST-1',
  staffName: 'Nimal',
  department: 'ENT Department',
  unit: 'Ward A',
  roster: 'ENT',
  status: 'pending_approval',
  shiftRosterId: null,
  hours: 8,
  dutyLocation: 'ENT',
  dutyLocationDepartmentId: 'dept1',
  dutyUnitId: null,
  holidayId: 'hol1',
  payRate: '1.50',
  holidayAllowance: 1000,
  grantLieuLeave: false,
  sendToPayroll: false,
  comments: '',
  createdAt: dutyDate,
  updatedAt: dutyDate,
  createdBy: null,
  updatedBy: null,
  shiftType: {
    name: 'Holiday Day',
    chipLabel: 'HD',
    startTime: '07:00',
    endTime: '15:00',
    durationHours: 8
  },
  holiday: {
    id: 'hol1',
    name: 'Christmas Day',
    typeId: 'public',
    date: dutyDate
  },
  dutyLocationDepartment: {
    id: 'dept1',
    name: 'ENT Department',
    institution: 0
  }
};

describe('public-holiday-shift leave browse', () => {
  beforeEach(() => {
    resetAll();
    vi.mocked(loadApprovedLeaveHitsByStaffInRange).mockReset();
    vi.mocked(approvedLeaveHitsCoverDuty).mockReset();
    vi.mocked(loadApprovedLeaveHitsByStaffInRange).mockResolvedValue(new Map());
    vi.mocked(approvedLeaveHitsCoverDuty).mockReturnValue(false);
  });

  it('attaches approved-leave hint to list rows', async () => {
    fn('rosterAllocation.count').mockResolvedValue(1);
    fn('rosterAllocation.findMany').mockResolvedValue([holidayAllocation]);
    vi.mocked(approvedLeaveHitsCoverDuty).mockReturnValue(true);

    const result = await getPublicHolidayShifts({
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

    const result = await getPublicHolidayShifts({
      designation: 'des1'
    });

    expect(result.success).toBe(true);
    expect(result.data?.records).toEqual([]);
    expect(result.data?.totalRecords).toBe(0);
    expect(fn('rosterAllocation.findMany')).not.toHaveBeenCalled();
  });
});

describe('public-holiday-shift filter options', () => {
  beforeEach(() => {
    resetAll();
  });

  it('merges master departments/units/designations/grades with legacy values', async () => {
    fn('rosterAllocation.findMany').mockResolvedValue([
      {
        department: 'Legacy Dept',
        unit: 'Legacy Unit',
        payRate: '2.00'
      }
    ]);
    fn('holidayCalendar.findMany').mockResolvedValue([
      { id: 'hol1', name: 'Christmas Day', typeId: 'public' }
    ]);
    fn('staffShiftAssignment.findMany').mockResolvedValue([
      { designation: 'Legacy Nurse' }
    ]);
    fn('staff.findMany').mockResolvedValue([
      {
        employmentDetails: { employment: { staffGrade: 'Legacy Grade' } }
      }
    ]);

    const result = await getPublicHolidayShiftFilterOptions();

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

describe('public-holiday-shift status handling', () => {
  const basePayload = {
    holidayId: 'hol1',
    staffId: 's1',
    shiftTypeId: 'st-ph',
    payRate: '1.50',
    holidayAllowance: 1000,
    dutyLocationDepartmentId: 'dept1',
    grantLieuLeave: false,
    sendToPayroll: false,
    status: 'pending_approval' as string,
    acknowledgedWarnings: true
  };

  const arrangeWritePath = () => {
    fn('holidayCalendar.findUnique').mockResolvedValue({
      id: 'hol1',
      date: dutyDate
    });
    fn('rosterAllocation.findFirst').mockResolvedValue(null);
    fn('shiftType.findUnique').mockResolvedValue({
      id: 'st-ph',
      durationHours: 8,
      holidayEligible: true,
      startTime: '07:00',
      endTime: '15:00'
    });
    fn('staff.findUnique').mockResolvedValue({
      code: 'ST-1',
      name: 'Nimal',
      employmentDetails: {
        employment: { department: 'dept1', roster: 'ENT', institution: '0' }
      },
      shiftAssignments: []
    });
    fn('department.findUnique').mockResolvedValue({
      id: 'dept1',
      name: 'ENT Department',
      status: 1,
      institution: 0
    });
    fn('rosterAllocation.update').mockResolvedValue({});
    fn('rosterAllocation.findUnique').mockResolvedValue(holidayAllocation);
    vi.mocked(saveRosterAllocationDraft).mockResolvedValue({
      success: true,
      data: { id: 'alloc-ph1' }
    } as never);
    vi.mocked(syncLieuLeaveGrantForAllocation).mockResolvedValue({
      success: true
    } as never);
  };

  const lastUpdateStatus = () => {
    const calls = fn('rosterAllocation.update').mock.calls;
    return (calls[calls.length - 1]?.[0] as { data: { status: string } }).data
      .status;
  };

  beforeEach(() => {
    resetAll();
    arrangeWritePath();
  });

  it.each(['pending_approval', 'approved', 'rejected'] as const)(
    'create allows editable status %s (lieu leave sync workflow)',
    async (status) => {
      const result = await createPublicHolidayShift({ ...basePayload, status });

      expect(result.success).toBe(true);
      expect(lastUpdateStatus()).toBe(status);
    }
  );

  it.each(['published', 'amended'] as const)(
    'create coerces system status %s to pending_approval',
    async (status) => {
      const result = await createPublicHolidayShift({ ...basePayload, status });

      expect(result.success).toBe(true);
      expect(lastUpdateStatus()).toBe('pending_approval');
    }
  );

  it('create defaults to pending_approval when status is omitted', async () => {
    const result = await createPublicHolidayShift({
      ...basePayload,
      status: undefined as unknown as string
    });

    expect(result.success).toBe(true);
    expect(lastUpdateStatus()).toBe('pending_approval');
  });

  it.each(['approved', 'rejected'] as const)(
    'update allows editable status %s',
    async (status) => {
      const result = await updatePublicHolidayShift('alloc-ph1', {
        ...basePayload,
        status
      });

      expect(result.success).toBe(true);
      expect(lastUpdateStatus()).toBe(status);
    }
  );

  it.each(['published', 'amended'] as const)(
    'update never persists client system status %s',
    async (status) => {
      const result = await updatePublicHolidayShift('alloc-ph1', {
        ...basePayload,
        status
      });

      expect(result.success).toBe(true);
      expect(lastUpdateStatus()).toBe('pending_approval');
    }
  );

  it('update keeps system status on already published rows', async () => {
    fn('rosterAllocation.findUnique').mockResolvedValue({
      ...holidayAllocation,
      status: 'published'
    });

    const result = await updatePublicHolidayShift('alloc-ph1', {
      ...basePayload,
      status: 'approved'
    });

    expect(result.success).toBe(true);
    expect(lastUpdateStatus()).toBe('published');
  });
});
