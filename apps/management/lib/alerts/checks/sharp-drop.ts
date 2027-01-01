import { median, rupees, sum, weekList, weeksUntil, type CentreDays } from '../centre-days';
import type { Check } from '../check';

const WEEKS_LOW = 3;
const LOW = 0.5;
/** Once reported it stays until the centre is back above this, or it would close by itself as the low weeks become "normal". */
const BACK = 0.6;
/** Smaller centres jump around too much. */
const MIN_NORMAL = 10_000;

export const sharpDrop: Check<CentreDays> = {
  id: 'sharp-drop',
  title: 'Sharp drop',
  rule: 'A centre below half of its normal week, 3 weeks in a row. Normal is the middle one of the 8 weeks before.',
  amount: 'lost a week',
  reasons: ['Holiday', 'New code', 'Sends elsewhere', 'Other'],
  run(data, active) {
    const end = data.days.length - 1;
    return data.centres.flatMap((c) => {
      if (!sum(c.count, end - 6, end + 1)) return []; // that is "gone quiet"
      const weeks = weeksUntil(c.net, end, 8 + WEEKS_LOW);
      const recent = weeks.slice(-WEEKS_LOW);
      const now = recent.reduce((t, n) => t + n, 0) / WEEKS_LOW;
      const before = active.get(c.code);
      const normal = before?.normal ?? median(weeks.slice(0, 8));
      const low = before ? now < BACK * normal : normal >= MIN_NORMAL && recent.every((w) => w < LOW * normal);
      if (!low) return [];
      return [
        {
          subject: c.code,
          name: c.name,
          since: before?.since ?? data.days[end + 1 - 7 * WEEKS_LOW],
          level: 'urgent' as const,
          text: `About ${rupees(now)} a week over the last 3 weeks. Its normal week was ${rupees(normal)}.`,
          perWeek: normal - now,
          normal,
          weeks: weekList(data, c.net, end)
        }
      ];
    });
  }
};
