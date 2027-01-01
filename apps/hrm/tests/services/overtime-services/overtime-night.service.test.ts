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
  generateRecordCode: vi.fn().mockResolvedValue({ success: true, code: 'NT-1' })
}));
vi.mock('@/lib/helpers/resolve-auth-users.helper', () => ({
  resolveAuthUsers: vi.fn(async (rows: unknown[]) => rows)
}));

import { createNightOtRecord } from '@/services/overtime-services/overtime-night.service';

const nightAllocation = {
  id: 'alloc-night',
  shiftTypeId: 'st-night',
  roster: 'ENT',
  department: 'Ward',
  allocationSource: 'template',
  otHours: 8,
  nightOt: 2,
  shiftType: {
    code: 'N',
    name: 'Night',
    startTime: '19:00',
    endTime: '07:00',
    isNightShift: true,
    isOvernight: true
  }
};

describe('createNightOtRecord', () => {
  beforeEach(() => {
    resetAll();
    fn('staff.findUnique').mockResolvedValue({
      id: 's1',
      code: 'ST-1',
      name: 'Nimal',
      employmentDetails: { employment: { roster: 'ENT' } }
    });
    fn('rosterAllocation.findFirst').mockResolvedValue(nightAllocation);
    fn('overtimeExtraDuty.findFirst').mockResolvedValue(null);
    fn('overtimeNight.findFirst').mockResolvedValue(null);
    fn('overtimeOvernight.findFirst').mockResolvedValue(null);
    fn('overtimeNight.create').mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'ot-night-1',
        ...data,
        createdAt: new Date('2026-12-02T00:00:00.000Z'),
        updatedAt: new Date('2026-12-02T00:00:00.000Z')
      })
    );
  });

  it('copies nightOt and ignores a client hour value', async () => {
    const result = await createNightOtRecord({
      staffId: 's1',
      shiftDate: new Date('2026-12-02T00:00:00.000Z'),
      rosterAllocationId: 'alloc-night',
      comment: 'Night cover',
      hours: 99
    } as never);

    expect(result.success).toBe(true);
    expect(fn('overtimeNight.create')).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          hours: 2,
          rosterAllocationId: 'alloc-night',
          formNumber: 'NT-1',
          status: 'pending'
        })
      })
    );
  });

  it('rejects an extra duty even when the shift type is night', async () => {
    fn('rosterAllocation.findFirst').mockResolvedValue({
      ...nightAllocation,
      allocationSource: 'extra'
    });

    const result = await createNightOtRecord({
      staffId: 's1',
      shiftDate: new Date('2026-12-02T00:00:00.000Z'),
      rosterAllocationId: 'alloc-night'
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/not a night OT duty/i);
    expect(fn('overtimeNight.create')).not.toHaveBeenCalled();
  });

  it('rejects a duty that has no night OT hours', async () => {
    fn('rosterAllocation.findFirst').mockResolvedValue({
      ...nightAllocation,
      nightOt: 0
    });

    const result = await createNightOtRecord({
      staffId: 's1',
      shiftDate: new Date('2026-12-02T00:00:00.000Z'),
      rosterAllocationId: 'alloc-night'
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/not a night OT duty/i);
    expect(fn('overtimeNight.create')).not.toHaveBeenCalled();
  });

  it('rejects a second open claim for the same duty', async () => {
    fn('overtimeExtraDuty.findFirst').mockResolvedValue({ id: 'extra-claim' });

    const result = await createNightOtRecord({
      staffId: 's1',
      shiftDate: new Date('2026-12-02T00:00:00.000Z'),
      rosterAllocationId: 'alloc-night'
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/already has a pending or approved/i);
    expect(fn('overtimeNight.create')).not.toHaveBeenCalled();
  });
});
