import { describe, expect, it } from 'vitest';
import {
  decideFillDay,
  derivedOtHours,
  dutyOwnerModule,
  classifyAllocateRangeDay,
  extraDutyAvailability,
  isDutyInsideStandingWindow,
  isShiftRosterDutyEditable,
  isWeeklyOffOnCivilDay,
  listPlannedAssignmentsForDay,
  pickHomeRosterCode,
  pickPlannedAssignmentForDay,
  shiftTypesAllowedForExtra
} from '@/lib/helpers/roster/roster-day-rules';

describe('isShiftRosterDutyEditable', () => {
  it('allows a plain draft duty (standing, ad-hoc or extra)', () => {
    expect(
      isShiftRosterDutyEditable({ status: 'draft', holidayId: null, nightHours: null, startAt: null })
    ).toBe(true);
  });

  it('refuses published and amended duties', () => {
    expect(isShiftRosterDutyEditable({ status: 'published' })).toBe(false);
    expect(isShiftRosterDutyEditable({ status: 'amended' })).toBe(false);
  });

  it('refuses drafts owned by Public Holiday, Night or Overnight', () => {
    expect(isShiftRosterDutyEditable({ status: 'draft', holidayId: 'hol1' })).toBe(false);
    expect(isShiftRosterDutyEditable({ status: 'draft', nightHours: 8 })).toBe(false);
    expect(
      isShiftRosterDutyEditable({ status: 'draft', startAt: new Date('2026-12-03T19:00:00Z') })
    ).toBe(false);
  });
});

describe('dutyOwnerModule', () => {
  it('is null for a Shift Roster draft', () => {
    expect(dutyOwnerModule({ status: 'draft' })).toBeNull();
  });

  it('names the owning module for read-only duties', () => {
    expect(dutyOwnerModule({ status: 'published' })).toBe('roster_amendments');
    expect(dutyOwnerModule({ status: 'draft', holidayId: 'hol1' })).toBe('public_holiday');
    expect(dutyOwnerModule({ status: 'draft', nightHours: 8 })).toBe('night');
    expect(dutyOwnerModule({ status: 'draft', startAt: new Date() })).toBe('overnight');
  });
});

describe('isWeeklyOffOnCivilDay', () => {
  // 2026-11-29 is a Sunday (UTC midnight, RosterAllocation.date convention).
  const sunday = new Date(Date.UTC(2026, 10, 29));
  const monday = new Date(Date.UTC(2026, 10, 30));

  it('matches the weekly off day id', () => {
    expect(isWeeklyOffOnCivilDay('sunday', sunday)).toBe(true);
    expect(isWeeklyOffOnCivilDay('SUNDAY', sunday)).toBe(true);
    expect(isWeeklyOffOnCivilDay('sunday', monday)).toBe(false);
  });

  it('never treats empty or unknown ids as weekly off', () => {
    expect(isWeeklyOffOnCivilDay('', sunday)).toBe(false);
    expect(isWeeklyOffOnCivilDay(null, sunday)).toBe(false);
    expect(isWeeklyOffOnCivilDay(undefined, sunday)).toBe(false);
    expect(isWeeklyOffOnCivilDay('funday', sunday)).toBe(false);
  });
});

describe('decideFillDay', () => {
  it('skips holiday before occupied before weekly off', () => {
    expect(
      decideFillDay({ holidayBlocked: true, occupied: true, weeklyOff: true })
    ).toBe('skip_holiday');
    expect(
      decideFillDay({ holidayBlocked: false, occupied: true, weeklyOff: true })
    ).toBe('skip_occupied');
    expect(
      decideFillDay({ holidayBlocked: false, occupied: false, weeklyOff: true })
    ).toBe('skip_weekly_off');
  });

  it('writes when nothing blocks the day', () => {
    expect(
      decideFillDay({ holidayBlocked: false, occupied: false, weeklyOff: false })
    ).toBe('write');
  });
});

describe('pickHomeRosterCode', () => {
  it('prefers the active assignment roster over the employment roster', () => {
    expect(
      pickHomeRosterCode({ assignmentRoster: 'ward-a', employmentRoster: 'ICU' })
    ).toBe('WARD-A');
  });

  it('falls back to the employment roster', () => {
    expect(
      pickHomeRosterCode({ assignmentRoster: '  ', employmentRoster: 'icu' })
    ).toBe('ICU');
  });

  it('keeps legacy placeholders containing underscores as-is', () => {
    expect(pickHomeRosterCode({ employmentRoster: 'roster_a' })).toBe(
      'roster_a'
    );
  });

  it('returns empty when no roster exists', () => {
    expect(pickHomeRosterCode({})).toBe('');
    expect(
      pickHomeRosterCode({ assignmentRoster: null, employmentRoster: '' })
    ).toBe('');
  });
});

describe('derivedOtHours', () => {
  it('counts extra duty hours as OT', () => {
    expect(derivedOtHours({ allocationSource: 'extra', hours: 8 })).toBe(8);
  });

  it('gives template, manual and standing duties zero OT', () => {
    expect(derivedOtHours({ allocationSource: 'standing', hours: 8 })).toBe(0);
    expect(derivedOtHours({ allocationSource: 'adhoc', hours: 8 })).toBe(0);
    expect(derivedOtHours({ allocationSource: null, hours: 8 })).toBe(0);
  });
});

describe('extraDutyAvailability', () => {
  const ok = {
    published: false,
    onApprovedLeave: false,
    hasHomeRoster: true,
    holidayName: null,
    worksThroughShiftCount: 2,
    rosterUsed: 0,
    rosterLimit: 1,
    rosterCode: 'WARD-A'
  };

  it('is available on a plain draft day with room under the limit', () => {
    expect(extraDutyAvailability(ok)).toEqual({ ok: true });
  });

  it('refuses on published periods first', () => {
    const result = extraDutyAvailability({
      ...ok,
      published: true,
      onApprovedLeave: true,
      hasHomeRoster: false
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/Roster Amendments/);
  });

  it('refuses on approved leave before checking roster', () => {
    const result = extraDutyAvailability({
      ...ok,
      onApprovedLeave: true,
      hasHomeRoster: false
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/approved leave/);
  });

  it('refuses staff with no Manage Roster', () => {
    const result = extraDutyAvailability({ ...ok, hasHomeRoster: false });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/No Manage Roster/);
  });

  it('refuses observes-only holidays but allows works-through holidays', () => {
    const observesOnly = extraDutyAvailability({
      ...ok,
      holidayName: 'Vesak',
      worksThroughShiftCount: 0
    });
    expect(observesOnly.ok).toBe(false);
    if (!observesOnly.ok) expect(observesOnly.reason).toMatch(/Vesak/);

    expect(
      extraDutyAvailability({
        ...ok,
        holidayName: 'Vesak',
        worksThroughShiftCount: 1
      })
    ).toEqual({ ok: true });
  });

  it('refuses when the home roster day limit is reached', () => {
    const result = extraDutyAvailability({
      ...ok,
      rosterUsed: 1,
      rosterLimit: 1
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/Limit 1 shift\(s\)/);
  });
});

describe('shiftTypesAllowedForExtra', () => {
  const shifts = [
    { id: 'a', holidayMode: 'observes' },
    { id: 'b', holidayMode: 'works_through' },
    { id: 'c', holidayMode: null }
  ];

  it('offers every shift type on a normal day', () => {
    expect(shiftTypesAllowedForExtra(shifts, false)).toHaveLength(3);
  });

  it('offers only works-through shift types on a holiday', () => {
    expect(shiftTypesAllowedForExtra(shifts, true).map((s) => s.id)).toEqual([
      'b'
    ]);
  });
});

describe('isDutyInsideStandingWindow', () => {
  // Date picker stores Colombo midnight, which is 18:30 the previous UTC day.
  const from = new Date('2026-11-30T18:30:00.000Z'); // 1 Dec 2026
  const to = new Date('2026-12-09T18:30:00.000Z'); // 10 Dec 2026

  it('includes the first and last civil day of the assignment', () => {
    expect(
      isDutyInsideStandingWindow({
        dutyDate: new Date('2026-12-01T00:00:00.000Z'),
        effectiveFrom: from,
        effectiveTo: to
      })
    ).toBe(true);
    expect(
      isDutyInsideStandingWindow({
        dutyDate: new Date('2026-12-10T00:00:00.000Z'),
        effectiveFrom: from,
        effectiveTo: to
      })
    ).toBe(true);
  });

  it('excludes the day before it starts and the day after it ends', () => {
    expect(
      isDutyInsideStandingWindow({
        dutyDate: new Date('2026-11-30T00:00:00.000Z'),
        effectiveFrom: from,
        effectiveTo: to
      })
    ).toBe(false);
    expect(
      isDutyInsideStandingWindow({
        dutyDate: new Date('2026-12-11T00:00:00.000Z'),
        effectiveFrom: from,
        effectiveTo: to
      })
    ).toBe(false);
  });

  it('treats a missing end date as open', () => {
    expect(
      isDutyInsideStandingWindow({
        dutyDate: new Date('2027-06-01T00:00:00.000Z'),
        effectiveFrom: from,
        effectiveTo: null
      })
    ).toBe(true);
  });
});

describe('pickPlannedAssignmentForDay', () => {
  const base = {
    effectiveFromIso: '2026-12-01',
    effectiveToIso: '2026-12-31' as string | null,
    weeklyOffDay: 'sunday',
    rotationPattern: 'fixed',
    shiftActive: true
  };

  it('plans an empty day inside the assignment dates', () => {
    const a = { ...base, id: 'sa1' };
    expect(
      pickPlannedAssignmentForDay({ dayIso: '2026-12-02', assignments: [a] })
    ).toBe(a);
  });

  it('plans nothing before it starts or after it ends', () => {
    const a = { ...base, id: 'sa1' };
    expect(
      pickPlannedAssignmentForDay({ dayIso: '2026-11-30', assignments: [a] })
    ).toBeNull();
    expect(
      pickPlannedAssignmentForDay({ dayIso: '2027-01-01', assignments: [a] })
    ).toBeNull();
  });

  it('includes both boundary days and treats a null end as open', () => {
    const a = { ...base, id: 'sa1' };
    expect(
      pickPlannedAssignmentForDay({ dayIso: '2026-12-01', assignments: [a] })
    ).toBe(a);
    expect(
      pickPlannedAssignmentForDay({ dayIso: '2026-12-31', assignments: [a] })
    ).toBe(a);
    const open = { ...base, id: 'sa2', effectiveToIso: null };
    expect(
      pickPlannedAssignmentForDay({ dayIso: '2030-06-15', assignments: [open] })
    ).toBe(open);
  });

  it('skips the weekly off day (2026-12-06 is a Sunday)', () => {
    const a = { ...base, id: 'sa1' };
    expect(
      pickPlannedAssignmentForDay({ dayIso: '2026-12-06', assignments: [a] })
    ).toBeNull();
  });

  it('skips non-fixed patterns and inactive shift types', () => {
    expect(
      pickPlannedAssignmentForDay({
        dayIso: '2026-12-02',
        assignments: [{ ...base, id: 'x', rotationPattern: 'rotating' }]
      })
    ).toBeNull();
    expect(
      pickPlannedAssignmentForDay({
        dayIso: '2026-12-02',
        assignments: [{ ...base, id: 'y', shiftActive: false }]
      })
    ).toBeNull();
  });

  it('prefers the assignment that started most recently', () => {
    const older = { ...base, id: 'old', effectiveFromIso: '2026-12-01' };
    const newer = { ...base, id: 'new', effectiveFromIso: '2026-12-15' };
    expect(
      pickPlannedAssignmentForDay({
        dayIso: '2026-12-21',
        assignments: [older, newer]
      })?.id
    ).toBe('new');
    expect(
      pickPlannedAssignmentForDay({
        dayIso: '2026-12-10',
        assignments: [older, newer]
      })?.id
    ).toBe('old');
  });
});

describe('listPlannedAssignmentsForDay', () => {
  const base = {
    effectiveFromIso: '2026-12-01',
    effectiveToIso: '2026-12-31' as string | null,
    weeklyOffDay: 'sunday',
    rotationPattern: 'fixed',
    shiftActive: true
  };

  it('lists every covering assignment in start-time order', () => {
    const night = { ...base, id: 'n', shiftTypeId: 'N', timeRange: '19:00-07:00' };
    const day = { ...base, id: 'd', shiftTypeId: 'D', timeRange: '07:00-13:00' };
    const evening = { ...base, id: 'e', shiftTypeId: 'E', timeRange: '13:00-19:00' };
    expect(
      listPlannedAssignmentsForDay({
        dayIso: '2026-12-02',
        assignments: [night, day, evening]
      }).map((a) => a.id)
    ).toEqual(['d', 'e', 'n']);
  });

  it('leaves out assignments that do not cover the day', () => {
    const covering = { ...base, id: 'a', timeRange: '07:00-13:00' };
    const later = {
      ...base,
      id: 'b',
      timeRange: '13:00-19:00',
      effectiveFromIso: '2026-12-15'
    };
    const offToday = {
      ...base,
      id: 'c',
      timeRange: '19:00-07:00',
      weeklyOffDay: 'wednesday'
    };
    const rotating = { ...base, id: 'r', rotationPattern: '2-shift' };
    expect(
      listPlannedAssignmentsForDay({
        dayIso: '2026-12-02',
        assignments: [covering, later, offToday, rotating]
      }).map((a) => a.id)
    ).toEqual(['a']);
  });

  it('breaks start-time ties by start date then id', () => {
    const b = { ...base, id: 'b', timeRange: '07:00-13:00' };
    const a = { ...base, id: 'a', timeRange: '07:00-13:00' };
    const older = {
      ...base,
      id: 'z',
      timeRange: '07:00-13:00',
      effectiveFromIso: '2026-11-01'
    };
    expect(
      listPlannedAssignmentsForDay({
        dayIso: '2026-12-02',
        assignments: [b, a, older]
      }).map((x) => x.id)
    ).toEqual(['z', 'a', 'b']);
  });

  it('returns an empty list when nothing plans the day', () => {
    expect(
      listPlannedAssignmentsForDay({ dayIso: '2026-12-06', assignments: [base] })
    ).toEqual([]);
  });
});

describe('classifyAllocateRangeDay', () => {
  const base = {
    published: false,
    occupied: false,
    holidayBlocked: false,
    weeklyOff: false,
    onApprovedLeave: false
  };

  it('creates a plain day in both modes', () => {
    for (const mode of ['standing', 'adhoc'] as const) {
      const r = classifyAllocateRangeDay({ ...base, mode });
      expect(r).toMatchObject({
        status: 'create',
        selectable: true,
        defaultSelected: true
      });
    }
  });

  it('blocks days outside the assignment window (standing only)', () => {
    const r = classifyAllocateRangeDay({
      ...base,
      mode: 'standing',
      outsideWindow: true
    });
    expect(r).toMatchObject({ status: 'outside_window', selectable: false });
    expect(
      classifyAllocateRangeDay({ ...base, mode: 'adhoc', outsideWindow: true })
        .status
    ).toBe('create');
  });

  it('blocks published, occupied and holiday days', () => {
    expect(
      classifyAllocateRangeDay({ ...base, mode: 'adhoc', published: true })
    ).toMatchObject({ status: 'published', selectable: false });
    expect(
      classifyAllocateRangeDay({ ...base, mode: 'standing', occupied: true })
    ).toMatchObject({ status: 'occupied', selectable: false });
    const h = classifyAllocateRangeDay({
      ...base,
      mode: 'standing',
      holidayBlocked: true,
      holidayName: 'Poya'
    });
    expect(h).toMatchObject({ status: 'holiday', selectable: false });
    expect(h.reason).toContain('Poya');
  });

  it('published wins over every other reason', () => {
    expect(
      classifyAllocateRangeDay({
        ...base,
        mode: 'standing',
        published: true,
        occupied: true,
        weeklyOff: true
      }).status
    ).toBe('published');
  });

  it('standing: weekly off is skipped, approved leave is written as leave', () => {
    expect(
      classifyAllocateRangeDay({ ...base, mode: 'standing', weeklyOff: true })
    ).toMatchObject({ status: 'weekly_off', selectable: false });
    expect(
      classifyAllocateRangeDay({
        ...base,
        mode: 'standing',
        onApprovedLeave: true
      })
    ).toMatchObject({
      status: 'create_on_leave',
      selectable: true,
      defaultSelected: true
    });
  });

  it('ad-hoc: approved leave is a hard block', () => {
    expect(
      classifyAllocateRangeDay({ ...base, mode: 'adhoc', onApprovedLeave: true })
    ).toMatchObject({ status: 'on_leave', selectable: false });
  });

  it('ad-hoc: weekly off is tickable but unticked by default', () => {
    expect(
      classifyAllocateRangeDay({ ...base, mode: 'adhoc', weeklyOff: true })
    ).toMatchObject({
      status: 'weekly_off',
      selectable: true,
      defaultSelected: false
    });
  });

  it('ad-hoc: a day planned by a standing assignment starts unticked', () => {
    const r = classifyAllocateRangeDay({
      ...base,
      mode: 'adhoc',
      coveredByAssignmentCode: 'SA-001'
    });
    expect(r).toMatchObject({
      status: 'covered_by_standing',
      selectable: true,
      defaultSelected: false
    });
    expect(r.reason).toContain('SA-001');
  });
});
