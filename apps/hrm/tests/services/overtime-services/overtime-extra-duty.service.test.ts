import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fn, prismaMock, resetAll } = vi.hoisted(() => {
  const fns = new Map<string, ReturnType<typeof vi.fn>>();
  const get = (path: string) => {
    let existing = fns.get(path);
    if (!existing) {
      existing = vi.fn().mockResolvedValue(null);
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
    for (const mock of fns.values()) mock.mockReset().mockResolvedValue(null);
  };
  return { fn: get, prismaMock, resetAll };
});

vi.mock('@/lib/prisma', () => ({ default: prismaMock, Prisma: {} }));
vi.mock('@/lib/session', () => ({ getSession: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@archmage/db-auth', () => ({
  authPrisma: { user: { findUnique: vi.fn().mockResolvedValue(null) } }
}));
vi.mock('@/lib/conventions/record-code-generator', () => ({
  generateRecordCode: vi.fn().mockResolvedValue({ success: true, code: 'ED-1' })
}));
vi.mock('@/lib/helpers/resolve-auth-users.helper', () => ({
  resolveAuthUsers: vi.fn(async (rows: unknown[]) => rows)
}));

import { createExtraDutyRecord } from '@/services/overtime-services/overtime-extra-duty.service';

const extraAllocation = {
  id: 'alloc-extra',
  shiftTypeId: 'st-extra',
  roster: 'ENT',
  department: 'Ward',
  allocationSource: 'extra',
  otHours: 8,
  nightOt: 0,
  shiftType: {
    code: 'E',
    name: 'Evening',
    startTime: '13:00',
    endTime: '21:00',
    isNightShift: false,
    isOvernight: false
  }
};

describe('createExtraDutyRecord', () => {
  beforeEach(() => {
    resetAll();
    fn('staff.findUnique').mockResolvedValue({
      id: 's1',
      code: 'ST-1',
      name: 'Nimal',
      employmentDetails: { employment: { roster: 'ENT' } }
    });
    fn('rosterAllocation.findFirst').mockResolvedValue(extraAllocation);
    fn('overtimeExtraDuty.findFirst').mockResolvedValue(null);
    fn('overtimeNight.findFirst').mockResolvedValue(null);
    fn('overtimeOvernight.findFirst').mockResolvedValue(null);
    fn('overtimeExtraDuty.create').mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'ot-1',
        ...data,
        createdAt: new Date('2026-12-02T00:00:00.000Z'),
        updatedAt: new Date('2026-12-02T00:00:00.000Z')
      })
    );
  });

  it('copies roster OT hours and ignores a client hour value', async () => {
    const result = await createExtraDutyRecord({
      staffId: 's1',
      shiftDate: new Date('2026-12-02T00:00:00.000Z'),
      rosterAllocationId: 'alloc-extra',
      comment: 'Cover',
      hours: 99
    } as never);

    expect(result.success).toBe(true);
    expect(fn('overtimeExtraDuty.create')).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          hours: 8,
          rosterAllocationId: 'alloc-extra',
          formNumber: 'ED-1',
          status: 'pending'
        })
      })
    );
  });

  it('rejects a duty that is not an extra duty', async () => {
    fn('rosterAllocation.findFirst').mockResolvedValue({
      ...extraAllocation,
      allocationSource: 'adhoc',
      otHours: 0
    });

    const result = await createExtraDutyRecord({
      staffId: 's1',
      shiftDate: new Date('2026-12-02T00:00:00.000Z'),
      rosterAllocationId: 'alloc-extra'
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/not an extra duty/i);
    expect(fn('overtimeExtraDuty.create')).not.toHaveBeenCalled();
  });

  it('rejects a second open claim for the same duty', async () => {
    fn('overtimeNight.findFirst').mockResolvedValue({ id: 'night-claim' });

    const result = await createExtraDutyRecord({
      staffId: 's1',
      shiftDate: new Date('2026-12-02T00:00:00.000Z'),
      rosterAllocationId: 'alloc-extra'
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/already has a pending or approved/i);
    expect(fn('overtimeExtraDuty.create')).not.toHaveBeenCalled();
  });
});
