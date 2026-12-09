import {
  clampDateTimeParts,
  type DateTimeParts
} from '@/components/custom/custom-datetime-parts/custom-datetime-parts';
import { parseHhMmToMinutes } from '@/lib/helpers/roster/shift-time-overlap.helper';
import type {
  ExtraTimeTimeType,
  OvertimeProcessShiftDuty
} from '@/types/overtime';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** True when end time is same-or-earlier clock than start (overnight window). */
export function isOvernightShiftTimes(
  shiftStart: string,
  shiftEnd: string
): boolean {
  const start = parseHhMmToMinutes(shiftStart);
  const end = parseHhMmToMinutes(shiftEnd);
  if (start == null || end == null) return false;
  return end <= start;
}

/** Split `yyyy-MM-dd` and apply a whole-day offset. */
export function civilIsoPlusDays(civilIso: string, days: number): string {
  const [y, m, d] = civilIso.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function partsFromCivilAndMinutes(
  civilIso: string,
  totalMinutes: number
): DateTimeParts {
  let dayOffset = Math.floor(totalMinutes / (24 * 60));
  let mins = totalMinutes % (24 * 60);
  if (mins < 0) {
    dayOffset -= 1;
    mins += 24 * 60;
  }
  const iso = civilIsoPlusDays(civilIso, dayOffset);
  const [year, month, day] = iso.split('-');
  const hour = Math.floor(mins / 60);
  const minute = mins % 60;
  return clampDateTimeParts({
    year,
    month,
    day,
    hour: pad2(hour),
    minute: pad2(minute),
    second: '00'
  });
}

export function partsFromCivilAndHhMm(
  civilIso: string,
  hhmm: string,
  addMinutes = 0
): DateTimeParts {
  const base = parseHhMmToMinutes(hhmm) ?? 0;
  return partsFromCivilAndMinutes(civilIso, base + addMinutes);
}

/**
 * Default Extra Time From/To when a roster duty is applied.
 * - outTime: from shift end → +1 hour (overnight end lands on next civil day)
 * - inTime: from shift start −1 hour → shift start
 */
export function defaultExtraTimeWindowParts(input: {
  shiftDateIso: string;
  duty: Pick<OvertimeProcessShiftDuty, 'shiftStart' | 'shiftEnd'>;
  timeType: ExtraTimeTimeType | '';
}): { fromParts: DateTimeParts; toParts: DateTimeParts } {
  const timeType = input.timeType === 'inTime' ? 'inTime' : 'outTime';
  const overnight = isOvernightShiftTimes(
    input.duty.shiftStart,
    input.duty.shiftEnd
  );

  if (timeType === 'inTime') {
    const start = parseHhMmToMinutes(input.duty.shiftStart) ?? 0;
    return {
      fromParts: partsFromCivilAndMinutes(input.shiftDateIso, start - 60),
      toParts: partsFromCivilAndMinutes(input.shiftDateIso, start)
    };
  }

  const endCivilIso = overnight
    ? civilIsoPlusDays(input.shiftDateIso, 1)
    : input.shiftDateIso;
  const end = parseHhMmToMinutes(input.duty.shiftEnd) ?? 0;
  return {
    fromParts: partsFromCivilAndMinutes(endCivilIso, end),
    toParts: partsFromCivilAndMinutes(endCivilIso, end + 60)
  };
}

export function dutyComboboxOptions(
  duties: OvertimeProcessShiftDuty[]
): Array<{ id: string; name: string }> {
  return duties.map((duty) => ({
    id: duty.rosterAllocationId,
    name: duty.shiftLabel
  }));
}
