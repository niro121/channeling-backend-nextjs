import { beforeEach, describe, expect, it, vi } from 'vitest';

const { allocationFindMany, allocationDeleteMany, allocationCreate, assignmentFindMany } =
  vi.hoisted(() => ({
    allocationFindMany: vi.fn(),
    allocationDeleteMany: vi.fn(),
    allocationCreate: vi.fn(),
    assignmentFindMany: vi.fn()
  }));

vi.mock('@/lib/prisma', () => ({
  default: {
    rosterAllocation: {
      findMany: allocationFindMany,
      deleteMany: allocationDeleteMany,
      create: allocationCreate
    },
    staffShiftAssignment: { findMany: assignmentFindMany }
  },
  Prisma: {}
}));

// Auth modules need production secrets at import time; these paths never reach them.
vi.mock('@/lib/session', () => ({ getSession: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import {
  clearShiftRosterDrafts,
  copyFromPreviousPeriod,
  previewClearShiftRosterDrafts,
  previewCopyFromPreviousPeriod
} from '@/services/roster-services/shift-roster.service';

const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** A plain Shift Roster draft, the only kind clear and copy-with-drafts may touch. */
const draft = (overrides: Record<string, unknown> = {}) => ({
  status: 'draft',
  holidayId: null,
  nightHours: null,
  startAt: null,
  ...overrides
});

describe('clearShiftRosterDrafts', () => {
  beforeEach(() => {
    allocationFindMany.mockReset();
    allocationDeleteMany.mockReset().mockResolvedValue({ count: 1 });
    allocationCreate.mockReset();
    assignmentFindMany.mockReset().mockResolvedValue([]);
  });

  const rows = [
    // 1. Plain Shift Roster draft: deletable.
    {
      id: 'r1',
      staffId: 's1',
      ...draft(),
      shiftRoster: { status: 'draft' }
    },
    // 2. Published duty: never touched.
    {
      id: 'r2',
      staffId: 's2',
      ...draft({ status: 'published' }),
      shiftRoster: { status: 'draft' }
    },
    // 3. Public Holiday draft (belongs to another module): never touched.
    {
      id: 'r3',
      staffId: 's1',
      ...draft({ holidayId: 'hol-1' }),
      shiftRoster: { status: 'draft' }
    },
    // 4. Draft whose roster is already published: never touched.
    {
      id: 'r4',
      staffId: 's3',
      ...draft(),
      shiftRoster: { status: 'published' }
    }
  ];

  it('preview counts only the deletable drafts and reports the locked ones', async () => {
    allocationFindMany.mockResolvedValueOnce(rows);

    const result = await previewClearShiftRosterDrafts({
      fromDate: '2026-03-08',
      toDate: '2026-03-14',
      department: 'dept-1'
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      dryRun: true,
      deletedCount: 1,
      staffCount: 1,
      skippedLockedCount: 3
    });
    expect(allocationDeleteMany).not.toHaveBeenCalled();
    expect(allocationFindMany.mock.calls[0][0].where).toMatchObject({
      department: 'dept-1'
    });
  });

  it('save deletes only the deletable draft ids', async () => {
    allocationFindMany.mockResolvedValueOnce(rows);

    const result = await clearShiftRosterDrafts({
      fromDate: '2026-03-08',
      toDate: '2026-03-14'
    });

    expect(result.success).toBe(true);
    expect(result.data?.deletedCount).toBe(1);
    expect(allocationDeleteMany).toHaveBeenCalledTimes(1);
    expect(allocationDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['r1'] } }
    });
  });

  it('save with nothing deletable returns an error and deletes nothing', async () => {
    allocationFindMany.mockResolvedValueOnce([rows[1], rows[2]]);

    const result = await clearShiftRosterDrafts({
      fromDate: '2026-03-08',
      toDate: '2026-03-14'
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toBe(
      'There are no draft duties to clear in this range.'
    );
    expect(allocationDeleteMany).not.toHaveBeenCalled();
  });

  it('preview with nothing deletable returns zeros, not an error', async () => {
    allocationFindMany.mockResolvedValueOnce([rows[1]]);

    const result = await previewClearShiftRosterDrafts({
      fromDate: '2026-03-08',
      toDate: '2026-03-14'
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      dryRun: true,
      deletedCount: 0,
      staffCount: 0,
      skippedLockedCount: 1
    });
  });
});

describe('copyFromPreviousPeriod', () => {
  beforeEach(() => {
    allocationFindMany.mockReset();
    allocationDeleteMany.mockReset();
    allocationCreate.mockReset();
    assignmentFindMany.mockReset().mockResolvedValue([]);
  });

  // Target range: Sun 8 Mar – Sat 14 Mar 2026. Previous week is Sun 1 Mar – Sat 7 Mar.
  // Tue 10 Mar is the target of a Tue 3 Mar source duty.
  const range = { fromDate: '2026-03-08', toDate: '2026-03-14' };

  const publishedSource = {
    staffId: 's1',
    shiftTypeId: 'shift-1',
    date: utc('2026-03-03'),
    status: 'published',
    holidayId: null,
    nightHours: null,
    startAt: null,
    department: 'dept-1',
    unit: null,
    roster: 'roster-1',
    comments: null
  };

  const draftSource = {
    ...publishedSource,
    staffId: 's2',
    date: utc('2026-03-04'),
    status: 'draft'
  };

  /**
   * Prisma reads in the copy, in order: the source rows, then the existing duties in the
   * target range (used for the "already has a duty" check).
   */
  function mockReads(source: unknown[], existing: unknown[] = []) {
    allocationFindMany.mockReset();
    allocationFindMany
      .mockResolvedValueOnce(source)
      .mockResolvedValueOnce(existing);
  }

  it('preview counts a published source duty that lands on an empty working day', async () => {
    mockReads([publishedSource]);

    const result = await previewCopyFromPreviousPeriod({
      ...range,
      source: 'previous_week'
    });

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      dryRun: true,
      sourcePublished: 1,
      sourceDraft: 0,
      draftAvailable: 0,
      copied: 1,
      skipped: 0
    });
    expect(allocationCreate).not.toHaveBeenCalled();
  });

  it('skips the target day when it is the staff member’s weekly off', async () => {
    mockReads([publishedSource]);
    assignmentFindMany.mockResolvedValueOnce([
      { staffId: 's1', weeklyOffDay: 'tuesday' }
    ]);

    const result = await previewCopyFromPreviousPeriod({
      ...range,
      source: 'previous_week'
    });

    expect(result.data).toMatchObject({ copied: 0, skippedWeeklyOff: 1 });
  });

  it('skips the target day when the staff member already has a duty there', async () => {
    mockReads([publishedSource], [{ staffId: 's1', date: utc('2026-03-10') }]);

    const result = await previewCopyFromPreviousPeriod({
      ...range,
      source: 'previous_week'
    });

    expect(result.data).toMatchObject({ copied: 0, skippedOccupied: 1 });
  });

  it('leaves draft duties out by default and reports them as available', async () => {
    mockReads([publishedSource, draftSource]);

    const result = await previewCopyFromPreviousPeriod({
      ...range,
      source: 'previous_week'
    });

    expect(result.data).toMatchObject({
      sourcePublished: 1,
      sourceDraft: 1,
      draftAvailable: 1,
      copied: 1
    });
  });

  it('includes plain Shift Roster drafts when includeDrafts is on', async () => {
    mockReads([publishedSource, draftSource]);

    const result = await previewCopyFromPreviousPeriod({
      ...range,
      source: 'previous_week',
      includeDrafts: true
    });

    expect(result.data).toMatchObject({
      sourceDraft: 1,
      draftAvailable: 0,
      copied: 2
    });
  });

  it('never copies a Public Holiday draft, even with includeDrafts on', async () => {
    const holidayDraft = { ...draftSource, holidayId: 'hol-1' };
    mockReads([holidayDraft]);

    const result = await previewCopyFromPreviousPeriod({
      ...range,
      source: 'previous_week',
      includeDrafts: true
    });

    expect(result.data).toMatchObject({ sourceDraft: 0, copied: 0 });
  });

  it('save with no published source explains that drafts exist and how to use them', async () => {
    mockReads([draftSource]);

    const result = await copyFromPreviousPeriod({
      ...range,
      source: 'previous_week'
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toContain('No published duties found');
    expect(result.error?.message).toContain(
      '1 draft duty(ies) exist there; tick "Also use draft duties" to copy them.'
    );
    expect(allocationCreate).not.toHaveBeenCalled();
  });

  it('custom source without both dates is rejected', async () => {
    const result = await previewCopyFromPreviousPeriod({
      ...range,
      source: 'custom'
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toBe('Pick the dates to copy from.');
    expect(allocationFindMany).not.toHaveBeenCalled();
  });
});
