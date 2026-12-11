import { beforeEach, describe, expect, it, vi } from 'vitest';

// Lenient prisma mock: every model method is a vi.fn that resolves to [] unless a test
// sets it. Tests set the few calls the code path under test depends on.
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
// Auth modules need production secrets at import time; the service never uses them here.
vi.mock('@/lib/session', () => ({ getSession: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import {
  createShiftAssignment,
  deleteShiftAssignment,
  deleteShiftAssignments,
  updateShiftAssignment
} from '@/services/roster-services/shift-assignment.service';

const existing = {
  id: 'sa1',
  code: 'SA-1',
  staffId: 'staff1',
  shiftTypeId: 'st1',
  manageRosterId: 'mr1',
  staffCode: 'S1',
  staffName: 'Nimal',
  department: '',
  unit: '',
  designation: '',
  rotationPattern: 'fixed',
  effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
  effectiveTo: null as Date | null,
  weeklyOffDay: 'sunday',
  autoAssign: true,
  status: 'active',
  _count: { rosterAllocations: 3 }
};

/** Mocks the lookups a successful update walks through. */
function mockUpdatePassThrough(overrides: Partial<typeof existing> = {}) {
  const row = { ...existing, ...overrides };
  fn('staffShiftAssignment.findUnique').mockResolvedValue(row);
  fn('manageRoster.findUnique').mockResolvedValue({
    id: 'mr1',
    code: 'chn',
    departmentId: 'dept1'
  });
  fn('staff.findUnique').mockResolvedValue({
    employmentDetails: { employment: { roster: 'CHN' } }
  });
  fn('staffShiftAssignment.findMany').mockResolvedValue([]);
  fn('staffShiftAssignment.update').mockResolvedValue({ ...row });
  return row;
}

describe('shift-assignment rotation (Fixed only)', () => {
  beforeEach(() => resetAll());

  it('create rejects a rotation other than Fixed', async () => {
    const result = await createShiftAssignment({
      staffId: 'staff1',
      shiftTypeId: 'st1',
      manageRosterId: 'mr1',
      rotationPattern: 'weekly',
      effectiveFrom: new Date('2026-12-01'),
      weeklyOffDay: 'sunday',
      autoAssign: true,
      status: 'active'
    } as never);

    expect(result.success).toBe(false);
    expect(result.error?.issues?.rotationPattern?.length).toBeGreaterThan(0);
    expect(fn('staffShiftAssignment.create')).not.toHaveBeenCalled();
  });

  it('update rejects switching to a rotation other than Fixed', async () => {
    mockUpdatePassThrough();

    const result = await updateShiftAssignment('sa1', { rotationPattern: '3-shift' });

    expect(result.success).toBe(false);
    expect(result.error?.issues?.rotationPattern?.length).toBeGreaterThan(0);
    expect(fn('staffShiftAssignment.update')).not.toHaveBeenCalled();
  });

  it('update lets a legacy row keep its unchanged rotation', async () => {
    mockUpdatePassThrough({ rotationPattern: '2-shift', autoAssign: false });

    const result = await updateShiftAssignment('sa1', {
      rotationPattern: '2-shift',
      weeklyOffDay: 'monday'
    });

    expect(result.success).toBe(true);
  });

  it('update lets a legacy row move to Fixed', async () => {
    mockUpdatePassThrough({ rotationPattern: '2-shift', autoAssign: false });

    const result = await updateShiftAssignment('sa1', { rotationPattern: 'fixed' });

    expect(result.success).toBe(true);
  });
});

describe('shift-assignment Effective To guard', () => {
  beforeEach(() => resetAll());

  it('blocks shortening Effective To before a published duty', async () => {
    mockUpdatePassThrough();
    fn('rosterAllocation.findMany').mockResolvedValue([
      { date: new Date('2026-12-15T00:00:00.000Z'), status: 'published' },
      { date: new Date('2026-12-12T00:00:00.000Z'), status: 'draft' }
    ]);

    const result = await updateShiftAssignment('sa1', {
      effectiveTo: new Date('2026-12-10')
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues?.effectiveTo?.[0]).toContain('2026-12-15');
    expect(fn('staffShiftAssignment.update')).not.toHaveBeenCalled();
  });

  it('blocks it for amended duties too', async () => {
    mockUpdatePassThrough();
    fn('rosterAllocation.findMany').mockResolvedValue([
      { date: new Date('2026-12-20T00:00:00.000Z'), status: 'amended' }
    ]);

    const result = await updateShiftAssignment('sa1', {
      effectiveTo: new Date('2026-12-10')
    });

    expect(result.success).toBe(false);
    expect(fn('staffShiftAssignment.update')).not.toHaveBeenCalled();
  });

  it('allows it with a warning when only draft duties fall after the new end', async () => {
    mockUpdatePassThrough();
    fn('rosterAllocation.findMany').mockResolvedValue([
      { date: new Date('2026-12-12T00:00:00.000Z'), status: 'draft' },
      { date: new Date('2026-12-13T00:00:00.000Z'), status: 'draft' }
    ]);

    const result = await updateShiftAssignment('sa1', {
      effectiveTo: new Date('2026-12-10')
    });

    expect(result.success).toBe(true);
    expect(result.warning).toContain('2 draft duty(ies)');
    expect(fn('staffShiftAssignment.update')).toHaveBeenCalledTimes(1);
  });

  it('allows it with no warning when no duty falls after the new end', async () => {
    mockUpdatePassThrough();
    fn('rosterAllocation.findMany').mockResolvedValue([]);

    const result = await updateShiftAssignment('sa1', {
      effectiveTo: new Date('2026-12-31')
    });

    expect(result.success).toBe(true);
    expect(result.warning).toBeUndefined();
  });

  it('does not look at duties when Effective To is extended or removed', async () => {
    mockUpdatePassThrough({ effectiveTo: new Date('2026-12-10T00:00:00.000Z') });

    const extended = await updateShiftAssignment('sa1', {
      effectiveTo: new Date('2026-12-31')
    });
    const removed = await updateShiftAssignment('sa1', { effectiveTo: null });

    expect(extended.success).toBe(true);
    expect(removed.success).toBe(true);
    expect(fn('rosterAllocation.findMany')).not.toHaveBeenCalled();
  });

  it('does not look at duties for an unused assignment', async () => {
    mockUpdatePassThrough({ _count: { rosterAllocations: 0 } });

    const result = await updateShiftAssignment('sa1', {
      effectiveTo: new Date('2026-12-10')
    });

    expect(result.success).toBe(true);
    expect(fn('rosterAllocation.findMany')).not.toHaveBeenCalled();
  });
});

describe('shift-assignment weekly off and identity', () => {
  beforeEach(() => resetAll());

  it('weekly off day stays editable while duties exist', async () => {
    mockUpdatePassThrough();

    const result = await updateShiftAssignment('sa1', { weeklyOffDay: 'friday' });

    expect(result.success).toBe(true);
    expect(fn('staffShiftAssignment.update')).toHaveBeenCalledTimes(1);
  });

  it('identity fields stay locked while duties exist', async () => {
    mockUpdatePassThrough();

    const result = await updateShiftAssignment('sa1', { shiftTypeId: 'st2' });

    expect(result.success).toBe(false);
    expect(result.error?.issues?.shiftTypeId?.length).toBeGreaterThan(0);
    expect(fn('staffShiftAssignment.update')).not.toHaveBeenCalled();
  });
});

describe('shift-assignment delete guard', () => {
  beforeEach(() => resetAll());

  it('blocks deleting an assignment that has duties and points to the alternative', async () => {
    fn('staffShiftAssignment.findUnique').mockResolvedValue({ id: 'sa1' });
    fn('rosterAllocation.count').mockResolvedValue(2);

    const result = await deleteShiftAssignment('sa1');

    expect(result.success).toBe(false);
    expect(result.error?.message).toContain('2 roster duty(ies)');
    expect(result.error?.message).toContain('Inactive');
    expect(fn('staffShiftAssignment.delete')).not.toHaveBeenCalled();
  });

  it('blocks a bulk delete with the same hint', async () => {
    fn('rosterAllocation.count').mockResolvedValue(5);

    const result = await deleteShiftAssignments(['sa1', 'sa2']);

    expect(result.success).toBe(false);
    expect(result.error?.message).toContain('Inactive');
    expect(fn('staffShiftAssignment.deleteMany')).not.toHaveBeenCalled();
  });

  it('deletes an assignment that has no duties', async () => {
    fn('staffShiftAssignment.findUnique').mockResolvedValue({ id: 'sa1' });
    fn('rosterAllocation.count').mockResolvedValue(0);
    fn('staffShiftAssignment.delete').mockResolvedValue({ id: 'sa1' });

    const result = await deleteShiftAssignment('sa1');

    expect(result.success).toBe(true);
    expect(fn('staffShiftAssignment.delete')).toHaveBeenCalledTimes(1);
  });
});
