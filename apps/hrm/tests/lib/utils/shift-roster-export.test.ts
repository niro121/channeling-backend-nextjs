import { describe, expect, it } from 'vitest';
import { buildShiftRosterExport } from '@/lib/utils/shift-roster-export';
import type { RosterStaffRow } from '@/types/roster';

const row = {
  staffCode: 'ST-2',
  staffName: 'A P Wasana',
  department: 'ENT Department',
  unit: 'Ward 1',
  designation: 'Nurse',
  totalHours: 25,
  otHours: 2,
  status: 'draft',
  shifts: {
    '2026-12-01': [{ code: 'MS', label: 'Morning Shift', isLeave: false }],
    '2026-12-02': [{ code: 'MS', label: 'Morning Shift', isLeave: true }]
  }
} as unknown as RosterStaffRow;

const dayIsos = ['2026-12-01', '2026-12-02', '2026-12-03'];

describe('buildShiftRosterExport', () => {
  it('fills duty codes, marks leave and totals in filled mode', () => {
    const { data } = buildShiftRosterExport({ rows: [row], dayIsos });
    expect(data[0]).toMatchObject({
      staffCode: 'ST-2',
      'day_2026-12-01': 'MS'
    });
    expect(data[0]['day_2026-12-02']).toBe('MS (L)');
    expect(data[0]['day_2026-12-03']).toBe('');
    expect(data[0].totalHours).toBe('25.0');
    expect(data[0].status).toBe('Draft');
  });

  it('keeps staff names but empties every duty, total and status in blank mode', () => {
    const { data } = buildShiftRosterExport({
      rows: [row],
      dayIsos,
      mode: 'blank'
    });
    expect(data[0].staffName).toBe('A P Wasana');
    for (const iso of dayIsos) expect(data[0][`day_${iso}`]).toBe('');
    expect(data[0].totalHours).toBe('');
    expect(data[0].otHours).toBe('');
    expect(data[0].status).toBe('');
  });

  it('adds Department, Unit and Designation only when staff details are on', () => {
    const on = buildShiftRosterExport({ rows: [row], dayIsos });
    const off = buildShiftRosterExport({
      rows: [row],
      dayIsos,
      includeStaffMeta: false
    });
    expect(on.columns).toEqual(
      expect.arrayContaining(['Department', 'Unit', 'Designation'])
    );
    expect(off.columns).not.toContain('Department');
    expect(off.keys).not.toContain('designation');
    expect(off.data[0].department).toBeUndefined();
    expect(off.columns).toHaveLength(on.columns.length - 3);
  });
});
