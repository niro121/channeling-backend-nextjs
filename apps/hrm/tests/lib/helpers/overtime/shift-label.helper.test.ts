import { describe, expect, it } from 'vitest';
import { splitShiftLabel } from '@/lib/helpers/overtime/shift-label.helper';

describe('splitShiftLabel', () => {
  it('splits code from the shift name and times', () => {
    expect(splitShiftLabel('SHF-5 — General Shift (08:00–17:00)')).toEqual({
      code: 'SHF-5',
      detail: 'General Shift (08:00–17:00)'
    });
  });

  it('returns only the detail when there is no code', () => {
    expect(splitShiftLabel('Shift (08:00–17:00)')).toEqual({
      code: '',
      detail: 'Shift (08:00–17:00)'
    });
  });

  it('handles empty input', () => {
    expect(splitShiftLabel(null)).toEqual({ code: '', detail: '' });
    expect(splitShiftLabel('')).toEqual({ code: '', detail: '' });
  });
});
