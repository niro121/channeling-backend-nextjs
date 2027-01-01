import { placeOf } from '@/lib/collection-reports/places';
import { rupees, sum, weekList, type Centre, type CentreDays } from '../centre-days';
import type { Check } from '../check';

const QUIET_DAYS = 7;
const URGENT_DAYS = 14;
const LONG_DAYS = 60;
/** Regular: samples on at least 16 of the 56 days up to the last one. */
const WINDOW = 56;
const REGULAR_DAYS = 16;

const dayText = (day: string) => new Date(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const activeDays = (c: Centre, from: number, to: number) => c.count.slice(Math.max(0, from), to).filter((n) => n > 0).length;

/** A centre in the same town that started about when this one stopped: perhaps the same one under a new code. */
function successor(data: CentreDays, centre: Centre, last: number): Centre | undefined {
  const town = placeOf(centre.name)?.name;
  if (!town) return undefined;
  return data.centres.find((c) => {
    const first = c.count.findIndex((n) => n > 0);
    // Starting on the first days we have means it was there all along.
    return c !== centre && first >= 28 && first >= last - 7 && first <= last + 30 && activeDays(c, first, c.count.length) >= 5 && placeOf(c.name)?.name === town;
  });
}

export const goneQuiet: Check<CentreDays> = {
  id: 'gone-quiet',
  title: 'Gone quiet',
  rule: 'A regular centre with no samples for 7 days or more. Regular means it sent on at least 16 of the 56 days before.',
  amount: 'lost a week',
  reasons: ['Closed', 'Holiday', 'New code', 'Other'],
  run(data) {
    const end = data.days.length - 1;
    return data.centres.flatMap((c) => {
      const last = c.count.findLastIndex((n) => n > 0);
      const quiet = end - last;
      if (last < WINDOW - 1 || quiet < QUIET_DAYS) return [];
      const sent = activeDays(c, last - WINDOW + 1, last + 1);
      if (sent < REGULAR_DAYS) return [];
      const normal = sum(c.net, last - WINDOW + 1, last + 1) / 8;
      const next = successor(data, c, last);
      return [
        {
          subject: c.code,
          name: c.name,
          since: data.days[last + 1],
          level: quiet > LONG_DAYS ? 'long' : quiet >= URGENT_DAYS ? 'urgent' : 'normal',
          text: `No samples for ${quiet} days. Before that it sent on ${sent} of 56 days, about ${rupees(normal)} a week.`,
          hint: next && `May have a new code: ${next.name} (${next.code}) started in the same town on ${dayText(data.days[next.count.findIndex((n) => n > 0)])}.`,
          perWeek: normal,
          normal,
          weeks: weekList(data, c.net, Math.min(end, last + 28))
        }
      ];
    });
  }
};
