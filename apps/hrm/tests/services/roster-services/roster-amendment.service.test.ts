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
  const prismaMock: object = new Proxy(
    {},
    {
      get: (_target, model) => {
        if (model === '$transaction') {
          return (work: unknown) =>
            typeof work === 'function' ? work(prismaMock) : work;
        }
        return typeof model === 'string'
          ? new Proxy(
              {},
              {
                get: (_inner, method) =>
                  typeof method === 'string' ? get(`${model}.${method}`) : undefined
              }
            )
          : undefined;
      }
    }
  );
  const resetAll = () => {
    for (const mock of fns.values()) mock.mockReset().mockResolvedValue([]);
  };
  return { fn: get, prismaMock, resetAll };
});

vi.mock('@/lib/prisma', () => ({ default: prismaMock, Prisma: {} }));
vi.mock('@archmage/db-auth', () => ({
  authPrisma: {
    user: { findMany: vi.fn().mockResolvedValue([]) }
  }
}));
vi.mock('@/lib/session', () => ({ getSession: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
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
  getDepartmentOptions: vi.fn().mockResolvedValue({ data: [] })
}));
vi.mock('@/services/organization-services/unit.service', () => ({
  getUnitOptions: vi.fn().mockResolvedValue({ data: [] })
}));
vi.mock('@/services/hr-admin-services/designation.service', () => ({
  getDesignationOptions: vi.fn().mockResolvedValue({ data: [] })
}));
vi.mock('@/services/hr-admin-services/staff-grade.service', () => ({
  getStaffGradeOptions: vi.fn().mockResolvedValue({ data: [] })
}));

vi.mock('@/lib/conventions/record-code-generator', () => ({
  generateRecordCode: vi.fn().mockResolvedValue({ success: true, code: 'RA-0001' })
}));

import {
  approveRosterAmendments,
  createRosterAmendment,
  getRosterAmendmentConflictPreview,
  rejectRosterAmendments,
  updateRosterAmendment
} from '@/services/roster-services/roster-amendment.service';

describe('roster-amendment reject remarks', () => {
  beforeEach(() => {
    resetAll();
  });

  it('requires remarks when rejecting', async () => {
    const result = await rejectRosterAmendments(['amd1'], undefined, '   ');

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/remarks/i);
    expect(fn('rosterAmendment.findMany')).not.toHaveBeenCalled();
  });

  it('rejects draft rows when remarks are provided', async () => {
    fn('rosterAmendment.findMany').mockResolvedValue([
      {
        id: 'amd1',
        code: 'RA-1',
        status: 'pending_approval',
        remarks: ''
      }
    ]);
    fn('rosterAmendment.updateMany').mockResolvedValue({ count: 1 });

    const result = await rejectRosterAmendments(
      ['amd1'],
      { id: 'u1', name: 'Admin' } as never,
      'Coverage conflict'
    );

    expect(result.success).toBe(true);
    expect(result.data?.count).toBe(1);
    expect(fn('rosterAmendment.updateMany')).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'rejected',
          remarks: 'Coverage conflict'
        })
      })
    );
  });
});

describe('roster-amendment conflict preview', () => {
  beforeEach(() => {
    resetAll();
  });

  it('info mode never blocks and describes remaining duties after cancel', async () => {
    fn('staff.findUnique').mockResolvedValue({
      code: 'ST-1',
      name: 'Nimal',
      employmentDetails: { employment: { roster: 'ENT', department: 'ENT' } },
      shiftAssignments: []
    });
    fn('rosterAllocation.findMany').mockResolvedValue([
      {
        id: 'other',
        shiftTypeId: 'st2',
        status: 'published',
        shiftType: {
          name: 'Evening',
          chipLabel: 'E',
          startTime: '13:00',
          endTime: '19:00'
        }
      }
    ]);

    const result = await getRosterAmendmentConflictPreview({
      staffId: 's1',
      dutyDate: '2026-12-02',
      excludeAllocationId: 'cancel-me',
      mode: 'info'
    });

    expect(result.success).toBe(true);
    expect(result.data?.blocksSave).toBe(false);
    expect(result.data?.infoMessage).toMatch(/still rostered/i);
    expect(result.data?.allocations).toHaveLength(1);
  });
});

describe('roster-amendment status hardening', () => {
  const dutyDate = new Date('2026-12-02T00:00:00.000Z');

  const publishedAllocation = {
    id: 'alloc1',
    staffId: 's1',
    shiftTypeId: 'st1',
    status: 'published',
    date: dutyDate,
    department: 'ENT',
    unit: 'Ward A',
    roster: 'ENT',
    shiftRosterId: 'sr1'
  };

  const createPayload = {
    staffId: 's1',
    dutyDate: '2026-12-02',
    originalShiftTypeId: 'st1',
    amendedShiftTypeId: 'st2',
    amendmentType: 'shift_change',
    reason: 'Coverage',
    requestedById: null,
    acknowledgedWarnings: true
  };

  const existingAmendment = {
    id: 'amd1',
    code: 'RA-1',
    staffId: 's1',
    dutyDate,
    originalShiftTypeId: 'st1',
    amendedShiftTypeId: 'st2',
    amendmentType: 'shift_change',
    swapStaffId: null,
    dutyLocation: '',
    dutyLocationDepartmentId: null,
    dutyUnitId: null,
    reason: 'Coverage',
    remarks: '',
    requestedById: null,
    status: 'pending_approval'
  };

  const arrangeWritePath = () => {
    fn('rosterAllocation.findFirst').mockResolvedValue(publishedAllocation);
    fn('staff.findUnique').mockResolvedValue({ code: 'ST-1', name: 'Nimal' });
    fn('shiftType.findUnique').mockResolvedValue({
      name: 'Day',
      chipLabel: 'D',
      startTime: '07:00',
      endTime: '15:00'
    });
    fn('rosterAmendment.create').mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'amd-new',
        ...data
      })
    );
    fn('rosterAmendment.update').mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        ...existingAmendment,
        ...data
      })
    );
  };

  beforeEach(() => {
    resetAll();
    arrangeWritePath();
  });

  it.each(['approved', 'rejected', 'draft', 'pending_approval'])(
    'create ignores client status %s and persists pending_approval',
    async (status) => {
      const result = await createRosterAmendment({
        ...createPayload,
        status
      });

      expect(result.success).toBe(true);
      expect(fn('rosterAmendment.create')).toHaveBeenCalledTimes(1);
      expect(fn('rosterAmendment.create')).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'pending_approval' })
        })
      );
      expect(result.data?.status).toBe('pending_approval');
      // Creating never applies duty mutations.
      expect(fn('rosterAllocation.update')).not.toHaveBeenCalled();
      expect(fn('rosterAllocation.delete')).not.toHaveBeenCalled();
    }
  );

  it.each(['approved', 'rejected'])(
    'update rejects client status %s and never writes it',
    async (status) => {
      fn('rosterAmendment.findUnique').mockResolvedValue(existingAmendment);

      const result = await updateRosterAmendment('amd1', { status });

      expect(result.success).toBe(false);
      expect(result.error?.message).toMatch(/approve or reject/i);
      expect(result.error?.issues?.status).toBeDefined();
      expect(fn('rosterAmendment.update')).not.toHaveBeenCalled();
    }
  );

  it('update rejects unknown status values', async () => {
    fn('rosterAmendment.findUnique').mockResolvedValue(existingAmendment);

    const result = await updateRosterAmendment('amd1', { status: 'published' });

    expect(result.success).toBe(false);
    expect(fn('rosterAmendment.update')).not.toHaveBeenCalled();
  });

  it('update allows moving between draft and pending_approval', async () => {
    fn('rosterAmendment.findUnique').mockResolvedValue(existingAmendment);

    const result = await updateRosterAmendment('amd1', {
      status: 'draft',
      acknowledgedWarnings: true
    });

    expect(result.success).toBe(true);
    expect(fn('rosterAmendment.update')).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'draft' })
      })
    );
  });

  it('update keeps the existing status when none is sent', async () => {
    fn('rosterAmendment.findUnique').mockResolvedValue({
      ...existingAmendment,
      status: 'draft'
    });

    const result = await updateRosterAmendment('amd1', {
      reason: 'Updated reason',
      acknowledgedWarnings: true
    });

    expect(result.success).toBe(true);
    expect(fn('rosterAmendment.update')).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'draft' })
      })
    );
  });

  it('update refuses already approved/rejected records', async () => {
    fn('rosterAmendment.findUnique').mockResolvedValue({
      ...existingAmendment,
      status: 'approved'
    });

    const result = await updateRosterAmendment('amd1', {
      status: 'pending_approval'
    });

    expect(result.success).toBe(false);
    expect(fn('rosterAmendment.update')).not.toHaveBeenCalled();
  });

  it('approve refuses records that are already decided', async () => {
    fn('rosterAmendment.findMany').mockResolvedValue([
      { ...existingAmendment, status: 'approved' }
    ]);

    const result = await approveRosterAmendments(['amd1']);

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/already approved/i);
    expect(fn('rosterAmendment.update')).not.toHaveBeenCalled();
  });
});

describe('roster-amendment extra duty approval', () => {
  const dutyDate = new Date('2026-12-02T00:00:00.000Z');

  beforeEach(() => {
    resetAll();
    fn('rosterAmendment.findMany').mockResolvedValue([
      {
        id: 'amd-extra',
        code: 'RA-9',
        staffId: 's1',
        dutyDate,
        originalShiftTypeId: 'st1',
        amendedShiftTypeId: 'st-extra',
        amendmentType: 'extra_duty',
        staffCode: 'ST-1',
        staffName: 'Nimal',
        department: 'ENT',
        originalShiftLabel: '',
        amendedShiftLabel: 'Evening',
        swapStaffId: null,
        swapStaffName: '',
        dutyLocation: 'Ward A',
        dutyLocationDepartmentId: null,
        dutyUnitId: null,
        reason: 'Cover a gap',
        remarks: '',
        requestedById: null,
        requestedByName: '',
        decidedById: null,
        decidedAt: null,
        status: 'pending_approval',
        createdAt: dutyDate
      }
    ]);
    fn('staff.findUnique').mockResolvedValue({
      code: 'ST-1',
      name: 'Nimal',
      employmentDetails: { employment: { roster: 'ENT', department: 'ENT' } },
      shiftAssignments: []
    });
    fn('shiftType.findUnique').mockResolvedValue({
      name: 'Evening',
      chipLabel: 'E',
      startTime: '13:00',
      endTime: '21:00',
      durationHours: 8,
      holidayMode: 'works_through',
      holidayEligible: false
    });
    fn('holidayCalendar.findFirst').mockResolvedValue(null);
    fn('hrmTimeframePolicy.findUnique').mockResolvedValue(null);
    fn('rosterAllocation.findFirst').mockResolvedValue(null);
    fn('rosterAllocation.findMany').mockResolvedValue([]);
    fn('shiftRoster.findFirst').mockResolvedValue({
      id: 'sr-published',
      department: 'ENT',
      unit: 'Ward A',
      roster: 'ENT'
    });
    fn('rosterAllocation.create').mockResolvedValue({ id: 'alloc-extra' });
    fn('rosterAmendment.update').mockResolvedValue({ id: 'amd-extra' });
  });

  it('saves the new cell as extra duty with OT hours equal to the shift duration', async () => {
    const result = await approveRosterAmendments(
      ['amd-extra'],
      { id: 'u1', name: 'Admin' } as never,
      null,
      true
    );

    expect(result.success).toBe(true);
    expect(fn('rosterAllocation.create')).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          allocationSource: 'extra',
          hours: 8,
          otHours: 8,
          shiftTypeId: 'st-extra',
          status: 'amended'
        })
      })
    );
  });
});
