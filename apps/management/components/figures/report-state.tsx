'use client';

import { CheckCircle2, TriangleAlert } from 'lucide-react';
import type { CollectionCentresData } from '@/types/collection-centres';
import { bucketLabel } from './centre-chart';
import { span } from './date-range-bar';
import { count, ModuleCard } from './format';

/** What every report read from Altrumo says about itself. */
type ReportState = Pick<CollectionCentresData, 'range' | 'missingDays' | 'audits' | 'lastReadAt' | 'passwordDays'>;

/** Figures are read every hour from 7am to 10pm; past this they need a warning. */
const STALE_MS = 12 * 3_600_000;

export function lastRead({ lastReadAt }: ReportState) {
  const when = lastReadAt && new Date(lastReadAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo' });
  return `From Altrumo, all branches${when ? ` · last read ${when}` : ''}`;
}

/** Why these figures may not be complete. */
export function Warnings({ data }: { data: ReportState }) {
  const read = data.lastReadAt ? new Date(data.lastReadAt) : null;
  const warnings = [
    read && Date.now() - read.getTime() > STALE_MS && 'These figures are old: nothing has been read from Altrumo for a while.',
    read && data.missingDays > 0 && data.missingDays < data.range.days && `${count(data.missingDays)} of ${count(data.range.days)} days are not in yet, so the totals are too low.`,
    data.passwordDays !== null && data.passwordDays <= 14 && `The Altrumo password was due to expire in ${data.passwordDays} days when last checked. The figures stop when it does.`
  ].filter((w) => typeof w === 'string');
  return warnings.map((w) => (
    <p key={w} className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
      {w}
    </p>
  ));
}

/** Whether our days add up to Altrumo's own full-month report. */
export function Audit({ data, of }: { data: ReportState; of: 'centre' | 'package' }) {
  if (!data.audits.length) return null;
  return (
    <ModuleCard title="Checked against Altrumo" description={`Every ${of}’s days, added up and compared with Altrumo’s full-month report`}>
      <ul className="flex flex-col gap-2 text-sm">
        {[...data.audits].reverse().map((a) => (
          <li key={a.month}>
            <span className="flex flex-wrap items-center gap-x-2">
              {a.same ? <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden /> : <TriangleAlert className="h-4 w-4 text-destructive" aria-hidden />}
              <span className="font-medium">{bucketLabel(a.month)}</span>
              <span className="text-muted-foreground">
                {a.same ? 'Matches' : `${count(a.differences.length)} differences`} · {span(`${a.month}-01`, a.until)}
              </span>
            </span>
            {!a.same && (
              <ul className="ml-6 mt-1 list-disc pl-4 text-xs text-muted-foreground">
                {a.differences.slice(0, 5).map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </ModuleCard>
  );
}
