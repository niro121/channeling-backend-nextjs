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
vi.mock('@archmage/db-auth', () => ({
  authPrisma: { user: { findUnique: vi.fn().mockResolvedValue(null) } }
}));

import { getOvertimeHubItems } from '@/services/overtime-services/overtime-hub.service';

function claim(id: string, hours: number, createdAt: string) {
  return {
    id,
    formNumber: id,
    staffId: 's1',
    staffCode: 'ST-1',
    staffName: 'Nimal',
    roster: 'ENT',
    department: 'Ward',
    shiftDate: new Date('2026-12-02T00:00:00.000Z'),
    hours,
    comment: 'Cover',
    status: 'pending',
    approverId: null,
    approverName: null,
    decisionComment: null,
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt)
  };
}

describe('getOvertimeHubItems', () => {
  beforeEach(() => {
    resetAll();
  });

  it('merges the three roster OT registers and keeps each source', async () => {
    fn('overtimeExtraDuty.findMany').mockResolvedValue([
      claim('ED-1', 8, '2026-12-01T00:00:00.000Z')
    ]);
    fn('overtimeNight.findMany').mockResolvedValue([
      claim('NT-1', 2, '2026-12-03T00:00:00.000Z')
    ]);
    fn('overtimeOvernight.findMany').mockResolvedValue([
      claim('ON-1', 4, '2026-12-02T00:00:00.000Z')
    ]);

    const result = await getOvertimeHubItems({ status: 'all', kind: 'all' });

    expect(result.success).toBe(true);
    expect(result.data?.totalRecords).toBe(3);
    expect(result.data?.records.map((row) => [row.formNumber, row.kind, row.hours])).toEqual([
      ['NT-1', 'night_ot', 2],
      ['ON-1', 'overnight_ot', 4],
      ['ED-1', 'extra_duty', 8]
    ]);
    expect(fn('overtimeExtraTime.findMany')).not.toHaveBeenCalled();
    expect(fn('overtimeDayOffPh.findMany')).not.toHaveBeenCalled();
    expect(fn('overtimeExtraShiftNormal.findMany')).not.toHaveBeenCalled();
  });

  it('loads only the selected source', async () => {
    fn('overtimeNight.findMany').mockResolvedValue([
      claim('NT-1', 2, '2026-12-03T00:00:00.000Z')
    ]);

    const result = await getOvertimeHubItems({ status: 'all', kind: 'night_ot' });

    expect(result.data?.records.map((row) => row.kind)).toEqual(['night_ot']);
    expect(fn('overtimeExtraDuty.findMany')).not.toHaveBeenCalled();
    expect(fn('overtimeOvernight.findMany')).not.toHaveBeenCalled();
  });
});
