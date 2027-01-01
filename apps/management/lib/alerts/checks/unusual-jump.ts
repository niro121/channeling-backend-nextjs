import { median, rupees, sum, weekList, weeksUntil, type CentreDays } from '../centre-days';
import type { Check } from '../check';

const TIMES = 3;
const MIN_EXTRA = 100_000;
const LOOK_BACK = 42;

export const unusualJump: Check<CentreDays> = {
  id: 'unusual-jump',
  title: 'Unusual jump',
  rule: 'One week in the last 6 that was at least 3 times the normal week and Rs 100,000 above it. A big job, or a wrong entry?',
  amount: 'above normal',
  reasons: ['Big job', 'Wrong entry', 'Other'],
  run(data) {
    const end = data.days.length - 1;
    return data.centres.flatMap((c) => {
      let best: { extra: number; week: number; normal: number; at: number } | null = null;
      for (let at = end - LOOK_BACK + 7; at <= end; at++) {
        const weeks = weeksUntil(c.net, at, 9);
        const week = weeks[8];
        const normal = median(weeks.slice(0, 8));
        const extra = week - normal;
        if (normal > 0 && week >= TIMES * normal && extra >= MIN_EXTRA && extra > (best?.extra ?? 0)) best = { extra, week, normal, at };
      }
      if (!best) return [];
      const { at, week, normal, extra } = best;
      // The highest day keeps the alert the same one while the week around it slides.
      let peak = at - 6;
      for (let i = at - 6; i <= at; i++) if (c.net[i] > c.net[peak]) peak = i;
      return [
        {
          subject: c.code,
          name: c.name,
          since: data.days[peak],
          level: 'normal' as const,
          text: `${rupees(week)} in one week, ${rupees(c.net[peak])} of it in a single day (count ${sum(c.count, peak, peak + 1)}). Its normal week is ${rupees(normal)}.`,
          perWeek: extra,
          normal,
          weeks: weekList(data, c.net, end)
        }
      ];
    });
  }
};
