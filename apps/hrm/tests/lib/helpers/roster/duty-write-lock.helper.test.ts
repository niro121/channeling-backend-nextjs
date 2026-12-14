import { describe, expect, it } from 'vitest';
import { isDutyRowWriteLocked } from '@/lib/helpers/roster/duty-write-lock.helper';

describe('isDutyRowWriteLocked', () => {
  it('prefers the writeLocked flag when present', () => {
    expect(
      isDutyRowWriteLocked({ status: 'draft', writeLocked: true })
    ).toBe(true);
    expect(
      isDutyRowWriteLocked({ status: 'published', writeLocked: false })
    ).toBe(false);
  });

  it('falls back to status when writeLocked is missing', () => {
    expect(isDutyRowWriteLocked({ status: 'published' })).toBe(true);
    expect(isDutyRowWriteLocked({ status: 'amended' })).toBe(true);
    expect(isDutyRowWriteLocked({ status: 'draft' })).toBe(false);
  });

  it('returns false for nullish rows', () => {
    expect(isDutyRowWriteLocked(null)).toBe(false);
    expect(isDutyRowWriteLocked(undefined)).toBe(false);
  });
});
