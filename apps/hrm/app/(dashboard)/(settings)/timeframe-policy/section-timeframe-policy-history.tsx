'use client';

import { minutesToHhMm, type TimeframePolicyChangeUiRecord } from '@/types/timeframe-policy';

type Props = {
  history: TimeframePolicyChangeUiRecord[];
};

export default function SectionTimeframePolicyHistory({ history }: Props) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold">Change history</h2>
      {history.length === 0 ? (
        <p className="text-sm text-muted-foreground">No saved changes yet.</p>
      ) : (
        <ul className="divide-y">
          {history.map((row) => (
            <li key={row.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{row.changeReason}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(row.createdAt).toLocaleString()} ·{' '}
                  {row.createdByUser?.name ?? '—'}
                </p>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Start {minutesToHhMm(row.before.rosterDayStartMinutes)} →{' '}
                {minutesToHhMm(row.after.rosterDayStartMinutes)}; rest{' '}
                {row.before.minRestMinutes} → {row.after.minRestMinutes} min
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
