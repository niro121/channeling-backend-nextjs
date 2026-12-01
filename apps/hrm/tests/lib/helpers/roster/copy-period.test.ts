import { format } from 'date-fns';
import { describe, expect, it } from 'vitest';
import {
  classifyCopyTarget,
  describeCopySkips,
  emptyCopyCounts,
  resolveCopyWindow,
  totalSkipped
} from '@/lib/helpers/roster/copy-period';

const d = (iso: string) => new Date(`${iso}T00:00:00`);
const iso = (date: Date) => format(date, 'yyyy-MM-dd');

describe('resolveCopyWindow', () => {
  it('previous_week shifts the window 7 days back and duties 7 days forward', () => {
    const result = resolveCopyWindow({
      source: 'previous_week',
      fromDate: d('2026-03-08'),
      toDate: d('2026-03-14')
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(iso(result.sourceFrom)).toBe('2026-03-01');
    expect(iso(result.sourceTo)).toBe('2026-03-07');
    expect(iso(result.toTargetDate(d('2026-03-03')))).toBe('2026-03-10');
  });

  it('previous_month maps a full month onto the next one', () => {
    const result = resolveCopyWindow({
      source: 'previous_month',
      fromDate: d('2026-03-01'),
      toDate: d('2026-03-31')
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(iso(result.sourceFrom)).toBe('2026-02-01');
    expect(iso(result.sourceTo)).toBe('2026-02-28');
    expect(iso(result.toTargetDate(d('2026-02-10')))).toBe('2026-03-10');
  });

  it('same_length ends the day before the range and lands duties one length later', () => {
    const result = resolveCopyWindow({
      source: 'same_length',
      fromDate: d('2026-03-10'),
      toDate: d('2026-03-14')
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(iso(result.sourceFrom)).toBe('2026-03-05');
    expect(iso(result.sourceTo)).toBe('2026-03-09');
    expect(iso(result.toTargetDate(d('2026-03-05')))).toBe('2026-03-10');
    expect(iso(result.toTargetDate(d('2026-03-09')))).toBe('2026-03-14');
  });

  it('custom lands the first source day on the first range day', () => {
    const result = resolveCopyWindow({
      source: 'custom',
      fromDate: d('2026-04-01'),
      toDate: d('2026-04-07'),
      customFrom: d('2026-01-12'),
      customTo: d('2026-01-18')
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(iso(result.toTargetDate(d('2026-01-12')))).toBe('2026-04-01');
    expect(iso(result.toTargetDate(d('2026-01-18')))).toBe('2026-04-07');
  });

  it('custom needs both dates and a valid order', () => {
    expect(
      resolveCopyWindow({
        source: 'custom',
        fromDate: d('2026-04-01'),
        toDate: d('2026-04-07')
      }).ok
    ).toBe(false);
    expect(
      resolveCopyWindow({
        source: 'custom',
        fromDate: d('2026-04-01'),
        toDate: d('2026-04-07'),
        customFrom: d('2026-01-18'),
        customTo: d('2026-01-12')
      }).ok
    ).toBe(false);
  });
});

describe('classifyCopyTarget', () => {
  const base = {
    rangeFrom: d('2026-03-08'),
    rangeTo: d('2026-03-14'),
    weeklyOff: false,
    occupied: false
  };

  it('copies onto an empty working day in range', () => {
    expect(classifyCopyTarget({ ...base, targetDate: d('2026-03-10') })).toBe(
      'copy'
    );
  });

  it('skips days outside the range first, even when weekly off', () => {
    expect(
      classifyCopyTarget({
        ...base,
        targetDate: d('2026-03-15'),
        weeklyOff: true,
        occupied: true
      })
    ).toBe('out_of_range');
  });

  it('weekly off wins over occupied', () => {
    expect(
      classifyCopyTarget({
        ...base,
        targetDate: d('2026-03-10'),
        weeklyOff: true,
        occupied: true
      })
    ).toBe('weekly_off');
  });

  it('skips days that already have a duty', () => {
    expect(
      classifyCopyTarget({
        ...base,
        targetDate: d('2026-03-10'),
        occupied: true
      })
    ).toBe('occupied');
  });

  it('treats the range ends as inside', () => {
    expect(classifyCopyTarget({ ...base, targetDate: d('2026-03-08') })).toBe(
      'copy'
    );
    expect(classifyCopyTarget({ ...base, targetDate: d('2026-03-14') })).toBe(
      'copy'
    );
  });
});

describe('copy skip summary', () => {
  it('is empty when nothing was skipped', () => {
    expect(describeCopySkips(emptyCopyCounts())).toEqual([]);
    expect(totalSkipped(emptyCopyCounts())).toBe(0);
  });

  it('lists only the reasons that happened', () => {
    const counts = {
      ...emptyCopyCounts(),
      copied: 4,
      skippedWeeklyOff: 2,
      skippedRuleFailed: 1
    };
    expect(describeCopySkips(counts)).toEqual([
      '2 weekly-off day(s)',
      '1 duty(ies) that failed a roster rule'
    ]);
    expect(totalSkipped(counts)).toBe(3);
  });
});
